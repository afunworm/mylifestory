import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { DbService } from '../db/db.service';
import { clampStr, inMs, now, randomToken, sha256 } from '../common/util';

/** admin: everything. editor: reads, and connects an assistant that writes. reader: reads. */
export type Role = 'admin' | 'editor' | 'reader';
export const ROLES: Role[] = ['admin', 'editor', 'reader'];
const INVITE_DAYS = 7;
export interface User { id: number; username: string; displayName: string; role: Role; createdAt: string }
interface Row { id: number; username: string; display_name: string; pass: string; role: Role; disabled: number; token_version: number; created_at: string }

/** A real hash to compare against when the username doesn't exist (same cost, same timing). */
const DUMMY = bcrypt.hashSync('not a password', 10);
const pub = (r: Row): User => ({ id: r.id, username: r.username, displayName: r.display_name || r.username, role: r.role, createdAt: r.created_at });

@Injectable()
export class AuthService {
  constructor(private readonly dbs: DbService, private readonly jwt: JwtService) {}

  needsSetup() { return !this.dbs.get('SELECT 1 FROM users LIMIT 1'); }

  /** The first account, made on the setup screen, is the admin. */
  setup(username: unknown, password: unknown) {
    if (!this.needsSetup()) throw new ForbiddenException('Setup is already done; sign in instead');
    return this.create(username, password, 'admin');
  }

  /* ---------- invites: a link that makes one account, with the role chosen by the admin ---------- */

  /** Returns the token for the link; only its hash is kept, so it can't be shown again. */
  invite(role: unknown, note: unknown) {
    if (!ROLES.includes(role as Role)) throw new BadRequestException(`Role: ${ROLES.join(', ')}`);
    const token = randomToken(), expiresAt = inMs(INVITE_DAYS * 864e5);
    const id = Number(this.dbs.run('INSERT INTO invites (hash, role, note, expires_at) VALUES (?, ?, ?, ?)', sha256(token), role, clampStr(note, 100), expiresAt).lastInsertRowid);
    return { id, role: role as Role, token, expiresAt };
  }
  invites() {
    this.dbs.run('DELETE FROM invites WHERE expires_at < ?', now());
    return this.dbs.all('SELECT id, role, note, expires_at AS expiresAt, created_at AS createdAt FROM invites ORDER BY id DESC');
  }
  removeInvite(id: number) { if (!this.dbs.run('DELETE FROM invites WHERE id = ?', id).changes) throw new NotFoundException('No such invite'); }
  checkInvite(token: unknown): { id: number; role: Role } {
    const row = this.dbs.get<{ id: number; role: Role }>('SELECT id, role FROM invites WHERE hash = ? AND expires_at > ?', sha256(String(token ?? '')), now());
    if (!row) throw new NotFoundException('This invite was used, removed or has expired. Ask for a new one.');
    return row;
  }
  join(token: unknown, username: unknown, password: unknown) {
    return this.dbs.tx(() => {
      const inv = this.checkInvite(token);
      const session = this.create(username, password, inv.role);
      this.removeInvite(inv.id);
      return session;
    });
  }

  /* ---------- people ---------- */

  people() { return this.dbs.all<Row>('SELECT * FROM users ORDER BY id').map(r => ({ ...pub(r), disabled: !!r.disabled })); }
  byId(id: number): User | null {
    const row = this.dbs.get<Row>('SELECT * FROM users WHERE id = ? AND disabled = 0', id);
    return row ? pub(row) : null;
  }
  /** Admins can't change themselves, so there is always one left. */
  updatePerson(me: User, id: number, patch: { role?: unknown; disabled?: unknown }) {
    this.other(me, id);
    if (patch.role !== undefined) {
      if (!ROLES.includes(patch.role as Role)) throw new BadRequestException(`Role: ${ROLES.join(', ')}`);
      this.dbs.run('UPDATE users SET role = ? WHERE id = ?', patch.role, id);
    }
    if (patch.disabled !== undefined) this.dbs.run('UPDATE users SET disabled = ? WHERE id = ?', patch.disabled ? 1 : 0, id);
  }
  removePerson(me: User, id: number) { this.other(me, id); this.dbs.run('DELETE FROM users WHERE id = ?', id); }
  private other(me: User, id: number) {
    if (me.id === id) throw new BadRequestException("You can't change your own access; ask another admin");
    if (!this.dbs.get('SELECT 1 FROM users WHERE id = ?', id)) throw new NotFoundException('No such person');
  }

  login(username: unknown, password: unknown) {
    const row = this.dbs.get<Row>('SELECT * FROM users WHERE username = ?', clampStr(username, 40));
    // Compare even when the account doesn't exist, so timing doesn't reveal which usernames are taken.
    const okPass = bcrypt.compareSync(String(password ?? ''), row?.pass ?? DUMMY);
    if (!row || !okPass) throw new UnauthorizedException('Wrong username or password');
    if (row.disabled) throw new ForbiddenException('This account is turned off');
    return this.session(row);
  }

  /** The user behind a session token, or null (expired, signed out everywhere, turned off). */
  verify(token: string): User | null {
    try {
      const p = this.jwt.verify<{ sub: number; tv: number }>(token);
      const row = this.dbs.get<Row>('SELECT * FROM users WHERE id = ?', p.sub);
      if (!row || row.disabled || row.token_version !== p.tv) return null;
      return pub(row);
    } catch { return null; }
  }

  logoutEverywhere(userId: number) { this.dbs.run('UPDATE users SET token_version = token_version + 1 WHERE id = ?', userId); }

  private create(username: unknown, password: unknown, role: Role) {
    const name = clampStr(username, 40);
    const pass = String(password ?? '');
    if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(name)) throw new BadRequestException('Username: 3-40 letters, digits, dots, dashes or underscores');
    if (pass.length < 10) throw new BadRequestException('Password: at least 10 characters');
    if (this.dbs.get('SELECT 1 FROM users WHERE username = ?', name)) throw new ConflictException('That username is taken');
    const id = Number(this.dbs.run('INSERT INTO users (username, pass, role) VALUES (?, ?, ?)', name, bcrypt.hashSync(pass, 10), role).lastInsertRowid);
    return this.session(this.dbs.get<Row>('SELECT * FROM users WHERE id = ?', id)!);
  }

  private session(row: Row) {
    return { token: this.jwt.sign({ sub: row.id, tv: row.token_version }), user: pub(row) };
  }
}
