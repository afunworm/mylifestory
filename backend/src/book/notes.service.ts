import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { clampStr, now } from '../common/util';
import { DbService } from '../db/db.service';
import { CoversService } from './covers.service';

const MAX_TEXT = 100_000;
const MAX_PHOTOS = 12;
/** Assistants refuse answers over about 1 MB, and a photo grows by a third on its way there. The web app shrinks photos to fit. */
const MAX_PHOTO_BYTES = 750_000;
const SELECT = `SELECT n.*, coalesce(nullif(u.display_name, ''), u.username) AS author FROM notes n LEFT JOIN users u ON u.id = n.user_id`;

interface NoteRow { id: number; text: string; used_at: string | null; created_at: string; author: string | null }
interface PhotoRow { id: number; note_id: number; image: string; caption: string }

/** What people hand the assistant to write from: their own words, and photos. Everyone who can write sees them; readers never do. */
@Injectable()
export class NotesService {
  constructor(private readonly dbs: DbService, private readonly covers: CoversService) {}

  list() {
    return this.dbs.all<NoteRow>(`${SELECT} ORDER BY n.id DESC`).map(n => this.full(n));
  }
  get(id: unknown) {
    const n = this.dbs.get<NoteRow>(`${SELECT} WHERE n.id = ?`, Number(id) || 0);
    if (!n) throw new NotFoundException(`There is no note with id ${id}`);
    return this.full(n);
  }
  /** How many are waiting to be written from. */
  open() { return this.dbs.get<{ n: number }>('SELECT count(*) AS n FROM notes WHERE used_at IS NULL')!.n; }

  add(userId: number, o: { text?: unknown; photos?: unknown }) {
    const text = this.text(o?.text), photos = (o?.photos ?? []) as { data?: unknown; caption?: unknown }[];
    if (!Array.isArray(photos) || photos.length > MAX_PHOTOS) throw new BadRequestException(`Up to ${MAX_PHOTOS} photos in one note`);
    if (!text && !photos.length) throw new BadRequestException('Write something or add a photo');
    // All photos are checked before the first is saved, so that a refused note leaves no files behind.
    const read = photos.map(p => ({ img: this.covers.read({ image_base64: p?.data }, MAX_PHOTO_BYTES), caption: clampStr(p?.caption, 2000) }));
    this.dbs.tx(() => {
      const id = this.dbs.run('INSERT INTO notes (user_id, text) VALUES (?, ?)', userId, text).lastInsertRowid;
      for (const p of read) this.dbs.run('INSERT INTO note_photos (note_id, image, caption) VALUES (?, ?, ?)', id, this.covers.save(p.img), p.caption);
    });
  }

  update(id: unknown, p: { text?: unknown; used?: unknown }) {
    const n = this.get(id), text = p?.text === undefined ? n.text : this.text(p.text);
    if (!text && !n.photos.length) throw new BadRequestException('A note needs some text or a photo');
    const used = p?.used === undefined ? n.usedAt : p.used === true ? n.usedAt ?? now() : null;
    this.dbs.run('UPDATE notes SET text = ?, used_at = ? WHERE id = ?', text, used, n.id);
  }

  /** Photos already put in the book stay there: the book has its own copy. */
  remove(id: unknown) {
    const n = this.get(id);
    this.dbs.run('DELETE FROM notes WHERE id = ?', n.id);
    n.photos.forEach(p => this.covers.removeFile(p.image));
  }

  private text(v: unknown) {
    const s = String(v ?? '').replace(/\r\n?/g, '\n').trim();
    if (s.length > MAX_TEXT) throw new BadRequestException(`A note can have up to ${MAX_TEXT.toLocaleString('en')} characters; split it`);
    return s;
  }
  private full(n: NoteRow) {
    const photos = this.dbs.all<PhotoRow>('SELECT * FROM note_photos WHERE note_id = ? ORDER BY id', n.id).map(({ id, image, caption }) => ({ id, image, caption }));
    return { id: n.id, author: n.author ?? '', text: n.text, photos, usedAt: n.used_at, createdAt: n.created_at };
  }
}
