import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import crypto from 'node:crypto';
import { AuthService, User } from '../auth/auth.service';
import { DbService } from '../db/db.service';
import { clampStr, inMs, json, now, randomToken, sha256 } from '../common/util';

const HOUR = 3600_000;
const ACCESS_MS = 12 * HOUR;
const CODE_MS = 10 * 60_000;

/** An error in the shape OAuth clients expect. */
export class OAuthError extends HttpException {
  constructor(code: string, description: string) { super({ error: code, error_description: description }, 400); }
}
interface Client { id: string; name: string; redirect_uris: string }
export interface AuthorizeRequest { client_id?: string; redirect_uri?: string; response_type?: string; code_challenge?: string; code_challenge_method?: string; state?: string }

const loopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
const parse = (s: unknown) => { try { return new URL(String(s)); } catch { return null; } };

/**
 * What may write to the book for someone: keys (pasted into the assistant's config), and apps allowed through OAuth 2.1 (public
 * clients that register themselves, authorization code with PKCE, refresh tokens that change at every use). Only hashes are kept.
 */
@Injectable()
export class ConnectService {
  constructor(private readonly dbs: DbService, private readonly auth: AuthService) {}

  list(userId: number) {
    return this.dbs.all('SELECT id, name, client_id IS NOT NULL AS app, last_used_at AS lastUsedAt, created_at AS createdAt FROM connections WHERE user_id = ? ORDER BY id DESC', userId)
      .map(c => ({ ...c, app: !!c.app }));
  }
  createKey(userId: number, name: unknown) {
    const key = randomToken('cb_');
    this.dbs.run('INSERT INTO connections (user_id, name, hash) VALUES (?, ?, ?)', userId, clampStr(name, 60) || 'Key', sha256(key));
    return { key };
  }
  remove(userId: number, id: number) {
    if (!this.dbs.run('DELETE FROM connections WHERE id = ? AND user_id = ?', id, userId).changes) throw new NotFoundException('No such connection');
  }

  /** The person behind a key or access token, if they may write; null otherwise. */
  verify(token: string | undefined): User | null {
    if (!token) return null;
    const c = this.dbs.get<{ id: number; user_id: number }>('SELECT id, user_id FROM connections WHERE hash = ? AND (expires_at IS NULL OR expires_at > ?)', sha256(token), now());
    const user = c && this.auth.byId(c.user_id);
    if (!user || user.role === 'reader') return null;
    this.dbs.run('UPDATE connections SET last_used_at = ? WHERE id = ?', now(), c.id);
    return user;
  }

  /* ---------- OAuth ---------- */

  register(b: { client_name?: unknown; redirect_uris?: unknown }) {
    const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris.slice(0, 10).map(String) : [];
    if (!uris.length || !uris.every(s => { const u = parse(s); return u && s.length < 500 && !u.hash && (u.protocol === 'https:' || loopback(u)); }))
      throw new OAuthError('invalid_redirect_uri', 'redirect_uris: https addresses, or http on localhost');
    // Anyone can register, so registrations that never led to a connection don't stay.
    this.dbs.run('DELETE FROM oauth_clients WHERE created_at < ? AND id NOT IN (SELECT client_id FROM connections WHERE client_id IS NOT NULL)', inMs(-24 * HOUR));
    const id = crypto.randomUUID(), name = clampStr(b.client_name, 80) || 'An app';
    this.dbs.run('INSERT INTO oauth_clients (id, name, redirect_uris) VALUES (?, ?, ?)', id, name, JSON.stringify(uris));
    return { client_id: id, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
  }

  /** Checks a request for the consent screen: who is asking, and where the answer goes. */
  check(q: AuthorizeRequest) {
    const client = this.dbs.get<Client>('SELECT * FROM oauth_clients WHERE id = ?', String(q?.client_id ?? ''));
    if (!client) throw new BadRequestException("This app isn't registered here (any more). Remove the connection in the app and add it again.");
    const to = parse(q.redirect_uri);
    // A program on this computer may listen on another port each time (RFC 8252); everything else has to match exactly.
    const known = json<string[]>(client.redirect_uris, []).some(s => {
      if (s === q.redirect_uri) return true;
      const u = parse(s);
      return !!u && !!to && loopback(u) && loopback(to) && u.hostname === to.hostname && u.pathname === to.pathname && u.search === to.search;
    });
    if (!to || !known) throw new BadRequestException("The app asked to send the answer to an address it didn't register");
    if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(String(q.code_challenge ?? '')))
      throw new BadRequestException('The app has to use the code flow with PKCE (S256)');
    return { name: client.name, host: to.host };
  }

  /** The person said yes or no: where to send the browser. */
  decide(userId: number, q: AuthorizeRequest, allow: boolean) {
    this.check(q);
    const to = new URL(q.redirect_uri!);
    if (allow) {
      const code = randomToken();
      this.dbs.run('DELETE FROM oauth_codes WHERE expires_at < ?', now());
      this.dbs.run('INSERT INTO oauth_codes (hash, client_id, user_id, redirect_uri, challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?)', sha256(code), q.client_id, userId, q.redirect_uri, q.code_challenge, inMs(CODE_MS));
      to.searchParams.set('code', code);
    } else to.searchParams.set('error', 'access_denied');
    if (q.state) to.searchParams.set('state', String(q.state));
    return { redirect: to.toString() };
  }

  token(b: Record<string, unknown>) {
    const clientId = String(b?.client_id ?? '');
    if (b?.grant_type === 'authorization_code') {
      // Taking the code out first makes it work once, whatever happens next.
      const c = this.dbs.get<{ client_id: string; user_id: number; redirect_uri: string; challenge: string; expires_at: string }>('DELETE FROM oauth_codes WHERE hash = ? RETURNING *', sha256(String(b.code ?? '')));
      const proof = crypto.createHash('sha256').update(String(b.code_verifier ?? '')).digest('base64url');
      if (!c || c.expires_at < now() || c.client_id !== clientId || c.redirect_uri !== b.redirect_uri || c.challenge !== proof) throw new OAuthError('invalid_grant', 'The code is wrong, used or expired');
      const name = this.dbs.get<Client>('SELECT * FROM oauth_clients WHERE id = ?', clientId)?.name ?? 'An app';
      const id = Number(this.dbs.run('INSERT INTO connections (user_id, name, hash, client_id) VALUES (?, ?, ?, ?)', c.user_id, name, sha256(randomToken()), clientId).lastInsertRowid);
      return this.issue(id);
    }
    if (b?.grant_type === 'refresh_token') {
      const c = this.dbs.get<{ id: number }>('SELECT id FROM connections WHERE refresh_hash = ? AND client_id = ?', sha256(String(b.refresh_token ?? '')), clientId);
      if (!c) throw new OAuthError('invalid_grant', 'The refresh token is no longer valid; connect again');
      return this.issue(c.id);
    }
    throw new OAuthError('unsupported_grant_type', 'grant_type: authorization_code or refresh_token');
  }

  private issue(id: number) {
    const access = randomToken('cbo_'), refresh = randomToken('cbr_');
    this.dbs.run('UPDATE connections SET hash = ?, refresh_hash = ?, expires_at = ? WHERE id = ?', sha256(access), sha256(refresh), inMs(ACCESS_MS), id);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh };
  }
}
