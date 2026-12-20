import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { DbService } from '../db/db.service';
import { SettingsService } from '../settings/settings.service';
import { clampStr } from '../common/util';

export type Role = 'admin' | 'user';
export interface User { id: number; username: string; displayName: string; role: Role; createdAt: string }
interface Row { id: number; username: string; display_name: string; pass: string; role: Role; disabled: number; token_version: number; created_at: string }

/** A real hash to compare against when the username doesn't exist (same cost, same timing). */
const DUMMY = bcrypt.hashSync('not a password', 10);
const pub = (r: Row): User => ({ id: r.id, username: r.username, displayName: r.display_name || r.username, role: r.role, createdAt: r.created_at });

@Injectable()
export class AuthService {
  constructor(private readonly dbs: DbService, private readonly jwt: JwtService, private readonly settings: SettingsService) {}

  needsSetup() { return !this.dbs.get('SELECT 1 FROM users LIMIT 1'); }

  /** The first account, made on the setup screen, is the admin. */
  setup(username: unknown, password: unknown) {
    if (!this.needsSetup()) throw new ForbiddenException('Setup is already done; sign in instead');
    return this.create(username, password, 'admin');
  }

  register(username: unknown, password: unknown) {
    if (!this.settings.get().allowSignup) throw new ForbiddenException('Sign-ups are closed on this site');
    return this.create(username, password, 'user');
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
