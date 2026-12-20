import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Database from 'better-sqlite3';
import path from 'node:path';
import { DATA_DIR } from '../common/util';

export const DB_FILE = 'claudebook.sqlite';
const SCHEMA_VERSION = 1;
const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/**
 * SQLite in WAL mode (one file in the data folder). Migrations are numbered steps: bump SCHEMA_VERSION and add an `if (v < N)`
 * step at the end; never edit a step that has shipped (existing databases already ran it).
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly log = new Logger('Db');
  readonly db: Database.Database;

  constructor() {
    const file = path.join(DATA_DIR, DB_FILE);
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.migrate();
    this.log.log(`SQLite at ${file}`);
  }

  onModuleDestroy() { this.db.close(); }

  get<T = any>(sql: string, ...p: any[]): T | undefined { return this.db.prepare(sql).get(...p) as T | undefined; }
  all<T = any>(sql: string, ...p: any[]): T[] { return this.db.prepare(sql).all(...p) as T[]; }
  run(sql: string, ...p: any[]) { return this.db.prepare(sql).run(...p); }
  tx<T>(fn: () => T): T { return this.db.transaction(fn)(); }

  meta(k: string): string | undefined { return this.get<{ v: string }>('SELECT v FROM meta WHERE k = ?', k)?.v; }
  setMeta(k: string, v: string) { this.run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v); }

  private migrate() {
    this.db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    const v = Number(this.meta('schema') || 0);
    if (v < 1) {
      this.db.exec(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          display_name TEXT NOT NULL DEFAULT '',
          pass TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',              -- admin | user
          disabled INTEGER NOT NULL DEFAULT 0,
          token_version INTEGER NOT NULL DEFAULT 0,       -- bump to sign the account out everywhere
          created_at TEXT NOT NULL DEFAULT ${NOW}
        );
        CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      `);
    }
    // Next change: `if (v < 2) { ... }` here, and SCHEMA_VERSION = 2.
    if (v !== SCHEMA_VERSION) this.setMeta('schema', String(SCHEMA_VERSION));
  }
}
