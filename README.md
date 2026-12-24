# My Life Story

A book that writes itself: a writing assistant fills the chapters over MCP, readers turn the pages as they appear.

## Run it

```bash
npm start
```

Installs what's needed, builds what changed and starts on http://localhost:3700. The first visit asks you to create the admin
account. Needs Node 22.22 or newer (a newer one installed with nvm is picked up automatically).

Everything it keeps (the SQLite database, cover pictures and generated secrets) lives in `./data` (`DATA_DIR` to change it).

## Docker

| File | For |
| --- | --- |
| `docker-compose.yml` | On its own: `docker compose up -d --build`, then http://localhost:3700 (this computer only, unless `BIND=0.0.0.0`) |
| `docker-compose-dokploy.yml` | The same plus Dokploy's network. Set it as the Compose Path; the domain goes to service `claudebook`, port 3700 |
| `docker-compose-pangolin.yml` | The same plus Pangolin's network; the target is `http://claudebook:3700` |

One container; data in the named volume `claudebook_data` at `/data`. Optional settings are in `.env.example`.

## Writing the book

Open **Connect** and add the address shown there (`https://your-site/api/mcp`) to the assistant as an MCP server. It signs in through
the browser, or uses a key made on that page. The assistant plans chapters, writes them part by part and finishes them; people who have
the book open see the text appear without reloading.

| Tools | |
| --- | --- |
| `get_book`, `update_book`, `search_book` | Details, table of contents, finding a passage |
| `add_chapters`, `get_chapter`, `write_chapter`, `edit_chapter`, `update_chapter`, `delete_chapter` | Chapters (planned, writing, done) |
| `list_revisions`, `get_revision`, `restore_revision` | Earlier versions of a chapter's text: every change that replaces text keeps the one before it (the last 100 per chapter) |
| `generate_cover`, `set_cover` | Covers for chapters and the book: from an image service, or a picture the assistant drew |
| `add_picture`, `redo_picture`, `remove_picture` | Pictures between the paragraphs: made by the image service, drawn by the assistant, or a photo from a note |
| `list_notes`, `get_note`, `get_photo`, `mark_note_used` | What people left under Notes to write from |
| `list_people`, `invite_person`, `remove_access` | Admins only |

### From your own words and photos

Under **Notes**, editors and admins tell what happened in their own words and add photos (up to 12 a note), each with a line about it. Then ask
the assistant to write from it: it reads the note, looks at the photos, writes the chapter and puts the photos between the paragraphs.
Photos are made smaller in the browser, which also drops the place they were taken. Readers never see notes.

## Reading it, and who may

`/` is the book: peel a page over by its corner, or turn with the arrows beside the book, a click on either side, a swipe or the arrow keys. In the contents, the chapter titles are links. It offers full screen when it opens; `F` switches it at any time. The contents button (or `C`) opens a small
panel to jump to a chapter, a page number, or the first or last page; `Home` and `End` do the last two too. **Follow** turns to the newest page while a chapter is being
written. **Settings** decides who can read: people with an account (the default), anyone with the book's password, or everyone.

**Settings → Writing instructions** is what the assistant is told before it writes: what to read first, the tone, what to avoid.

**Settings** can also turn dark mode off for everyone, and empty the book to start over (admins only, can't be undone).

**People** makes invite links (one account each, 7 days). Readers read; editors can also connect an assistant; admins do everything.

**Settings, Pictures** takes a key for Google Gemini (Nano Banana 2 unless you choose another model),
or for OpenAI or a service with the same images API. With it, every chapter gets a cover when it
is done. The book cover, the chapter covers and the pictures in the text each have default instructions and up to 8 reference photos (a style, a character's
face), which are sent along every time. The assistant says what the picture should show; when it doesn't, the image service gets the
chapter's text and chooses.

## API

The reference is at `/docs` on a running server (also `/docs/api.md` and `/api/openapi.json`).

## Development

- `cd frontend && npm start`: the Angular dev server on http://localhost:4200, proxying the API to a running backend.
- `node tools/smoke.mjs`: starts a server on an empty data folder and runs through the API.
