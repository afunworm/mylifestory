import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Database from 'better-sqlite3';
import path from 'node:path';
import { DATA_DIR } from '../common/util';

export const DB_FILE = 'claudebook.sqlite';
const SCHEMA_VERSION = 6;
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
    if (v < 2) {
      this.db.exec(`
        -- roles are admin | editor (may connect an assistant and write) | reader
        UPDATE users SET role = 'reader' WHERE role = 'user';

        CREATE TABLE book (
          id INTEGER PRIMARY KEY CHECK (id = 1),          -- one site, one book
          title TEXT NOT NULL DEFAULT 'Untitled',
          subtitle TEXT NOT NULL DEFAULT '',
          author TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          cover_style TEXT NOT NULL DEFAULT '',           -- the look every generated cover shares
          rev INTEGER NOT NULL DEFAULT 1                  -- goes up with every change to anything in the book
        );
        INSERT INTO book (id) VALUES (1);

        CREATE TABLE chapters (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          position INTEGER NOT NULL,
          title TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '',               -- Markdown
          status TEXT NOT NULL DEFAULT 'planned',         -- planned | writing | done
          rev INTEGER NOT NULL DEFAULT 1,                 -- book.rev when it last changed
          created_at TEXT NOT NULL DEFAULT ${NOW},
          updated_at TEXT NOT NULL DEFAULT ${NOW}
        );
        CREATE INDEX chapters_position ON chapters (position);

        CREATE TABLE covers (
          owner INTEGER PRIMARY KEY,                      -- a chapter id, or 0 for the book itself
          image TEXT NOT NULL DEFAULT '',                 -- file name in DATA_DIR/images
          state TEXT NOT NULL DEFAULT 'none',             -- none | generating | ready | failed
          error TEXT NOT NULL DEFAULT '',
          prompt TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE invites (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          hash TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT ${NOW}
        );

        -- What may call the MCP server for someone: a key they made, or an app they allowed (OAuth).
        CREATE TABLE connections (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          hash TEXT NOT NULL UNIQUE,
          client_id TEXT,                                 -- OAuth only
          refresh_hash TEXT UNIQUE,                       -- OAuth only
          expires_at TEXT,                                -- OAuth only: when the access token ends
          last_used_at TEXT,
          created_at TEXT NOT NULL DEFAULT ${NOW}
        );
        CREATE TABLE oauth_clients (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          redirect_uris TEXT NOT NULL,                    -- JSON array
          created_at TEXT NOT NULL DEFAULT ${NOW}
        );
        CREATE TABLE oauth_codes (
          hash TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          redirect_uri TEXT NOT NULL,
          challenge TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
      `);
    }
    if (v < 3) {
      this.db.exec(`
        -- Reference photos that go along when a cover is made.
        CREATE TABLE cover_photos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,                             -- book | chapter
          image TEXT NOT NULL                             -- file name in DATA_DIR/images
        );
      `);
    }
    if (v < 4) {
      this.db.exec(`
        -- Pictures in the text. Where one goes is a line in the chapter's content: ![caption](picture:<id>)
        CREATE TABLE pictures (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
          shape TEXT NOT NULL,                            -- landscape | portrait | square
          image TEXT NOT NULL DEFAULT '',                 -- file name in DATA_DIR/images
          state TEXT NOT NULL DEFAULT 'none',             -- none | generating | ready | failed
          error TEXT NOT NULL DEFAULT '',
          prompt TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX pictures_chapter ON pictures (chapter_id);
      `);
    }
    if (v < 5) {
      this.db.exec(`
        -- The text a chapter had before each change that replaced some of it.
        CREATE TABLE revisions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          change TEXT NOT NULL,                           -- what replaced it, in words
          created_at TEXT NOT NULL DEFAULT ${NOW}
        );
        CREATE INDEX revisions_chapter ON revisions (chapter_id);
      `);
    }
    if (v < 6) {
      this.db.exec(`
        -- What people hand the assistant to write from.
        CREATE TABLE notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          text TEXT NOT NULL,
          used_at TEXT,                                   -- when it went into the book; NULL: waiting
          created_at TEXT NOT NULL DEFAULT ${NOW}
        );
        CREATE TABLE note_photos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
          image TEXT NOT NULL,                            -- file name in DATA_DIR/images
          caption TEXT NOT NULL DEFAULT ''                -- what the person said about it
        );
        CREATE INDEX note_photos_note ON note_photos (note_id);
      `);
    }
    // Next change: `if (v < 7) { ... }` here, and SCHEMA_VERSION = 7.
    if (v !== SCHEMA_VERSION) this.setMeta('schema', String(SCHEMA_VERSION));
  }
}
