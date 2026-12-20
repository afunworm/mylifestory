# {{SITE}} API

Version {{VERSION}}. Everything the web app does goes through this API, at `{{BASE}}/api`. Requests and responses are JSON.
A machine-readable description is at [`{{BASE}}/api/openapi.json`]({{BASE}}/api/openapi.json).

## Authentication

Sign in to get a token, then send it with every request:

```
Authorization: Bearer <token>
```

Tokens last 30 days. "Sign out everywhere" ends every token of the account.

## Errors

Errors use the HTTP status and a JSON body with a `message` a person can act on:

```json
{ "statusCode": 401, "message": "Wrong username or password" }
```

| Status | Meaning |
| --- | --- |
| 400 | Something in the request is wrong (the message says what) |
| 401 | Not signed in, or the token expired |
| 403 | Signed in, but not allowed |
| 404 | No such thing |
| 429 | Too many wrong tries; wait a few minutes |

## Account

#### `GET /api/auth/status`

No token needed. The version, the site name, whether the first account still has to be made, and who is signed in (when a token is sent).

```bash
curl {{BASE}}/api/auth/status
```

```json
{ "version": "{{VERSION}}", "site": "{{SITE}}", "setup": false, "bookAccess": "members", "darkMode": true, "user": null }
```

#### `POST /api/auth/login`

```bash
curl -X POST {{BASE}}/api/auth/login -H "content-type: application/json" -d '{"username":"alex","password":"…"}'
```

```json
{ "token": "eyJ…", "user": { "id": 1, "username": "alex", "displayName": "alex", "role": "admin", "createdAt": "2026-01-01T00:00:00.000Z" } }
```

#### `GET /api/auth/me`

The signed-in account (the `user` object above).

#### `POST /api/auth/invite` and `POST /api/auth/join`

No token needed. `invite` with `{ "token": "…" }` (the part after `#` in an invite link) says which role it gives. `join` with
`{ "token", "username", "password" }` makes the account, uses the invite up and returns a session like `login`.

## Reading the book

Who may read is a setting: people with an account, anyone with the book's password, or everyone. With an account, send your token.
With the password, get a reader token and send it as `x-reader`:

#### `POST /api/book/unlock`

```bash
curl -X POST {{BASE}}/api/book/unlock -H "content-type: application/json" -d '{"password":"…"}'
```

```json
{ "reader": "eyJ…" }
```

It lasts 30 days, or until the password changes.

#### `GET /api/book`

The details and the table of contents. `rev` goes up with every change; a chapter's own `rev` changes when the chapter does.

```json
{
  "rev": 42, "title": "The Salt Road", "subtitle": "", "author": "A. Writer", "description": "…",
  "cover": { "image": "/api/book/images/3f….png", "state": "ready" },
  "chapters": [
    { "id": 1, "number": 1, "title": "Departure", "status": "done", "words": 2310, "rev": 40, "updatedAt": "2026-01-01T00:00:00.000Z", "cover": { "image": "", "state": "none" } }
  ]
}
```

`status` is `planned`, `writing` or `done`; a cover's `state` is `none`, `generating`, `ready` or `failed`.

#### `GET /api/book/chapters/{id}`

A chapter's text as HTML: `{ "id": 1, "rev": 40, "html": "<p>…</p>" }`.

#### `GET /api/book/events`

Server-sent events: `data: {"rev":42}` at once, and again after every change.

#### `GET /api/book/images/{name}`

A cover. No token needed: the random name is only listed to people who may read.

## Writing the book (MCP)

The book is written through an MCP server (Streamable HTTP) at `{{BASE}}/api/mcp`. Apps that support OAuth only need that address.
With a key from the Connect page:

```bash
claude mcp add --transport http book {{BASE}}/api/mcp --header "Authorization: Bearer cb_…"
```

Keys and app tokens only open the MCP server, act as the person who made them, and need an editor or admin account.

| Tool | What it does |
| --- | --- |
| `get_book` | Details, table of contents, default cover instructions |
| `update_book` | Title, subtitle, author, description, cover style |
| `add_chapters` | Add chapters, at the end or at a place |
| `get_chapter` | A chapter's text (Markdown) |
| `write_chapter` | Append to a chapter or replace its text; `done: true` finishes it, `cover_prompt` says what its cover shows |
| `edit_chapter` | Replace one exact passage |
| `list_revisions` | Earlier versions of a chapter's text (the last 100), kept whenever text is replaced |
| `get_revision` | The text of an earlier version |
| `restore_revision` | Bring an earlier version back; the text it replaces is kept too |
| `update_chapter` | Title, summary, status, place |
| `delete_chapter` | Delete a chapter for good |
| `search_book` | Find a word or phrase |
| `generate_cover` | Have the image service make a cover, or make it again |
| `set_cover` | Use an SVG, PNG, JPEG or WebP as a cover |
| `add_picture` | Put a picture after a paragraph, from a description, as SVG, PNG, JPEG or WebP, or a photo from a note (`photo_id`). In the text it is a line `![caption](picture:5)` |
| `redo_picture` | Make a picture in the text again, from the same idea or a new one |
| `remove_picture` | Take a picture out and delete it |
| `list_notes` | Notes waiting to be written from |
| `get_note` | A note's text, and its photos with their captions |
| `get_photo` | Look at a photo from a note |
| `mark_note_used` | Say that a note is in the book now |
| `list_people`, `invite_person`, `remove_access` | Admins only |

## Notes

For editors and admins: text and photos for the assistant to write from. Readers never see them. Every call answers with all notes,
newest first:

```json
[{ "id": 3, "author": "Anna", "text": "We left before sunrise…", "photos": [{ "id": 7, "image": "/api/book/images/9c….jpg", "caption": "The harbour" }], "usedAt": null, "createdAt": "2026-01-01T00:00:00.000Z" }]
```

- `GET /api/notes`
- `POST /api/notes` with `{ "text", "photos": [{ "data", "caption" }] }`: `data` is a PNG, JPEG or WebP as base64, up to 750 KB each, 12 photos a note.
  Text or at least one photo is needed
- `PATCH /api/notes/{id}` with `{ "text", "used": true }`: `used` says it is in the book
- `DELETE /api/notes/{id}`: deletes it with its photos; those already in the book stay

## Connections

For editors and admins: what may write as you.

- `GET /api/connections`: your keys and connected apps
- `POST /api/connections` with `{ "name" }`: makes a key, `{ "key": "cb_…" }`, shown only this once
- `DELETE /api/connections/{id}`: disconnects it

Apps connect with OAuth 2.1: authorization code with PKCE (S256), public clients, dynamic registration. Everything is described at
`{{BASE}}/.well-known/oauth-authorization-server`. Access tokens last 12 hours; a refresh token works once and comes with a new one.

## Admin

Admins only, with a session token.

- `GET /api/people`: `{ "people": […], "invites": […] }`
- `PATCH /api/people/{id}` with `{ "role": "reader" | "editor" | "admin", "disabled": true }`
- `DELETE /api/people/{id}`
- `POST /api/people/invites` with `{ "role", "note" }`: returns the `link`, shown only this once
- `DELETE /api/people/invites/{id}`
- `GET` and `PUT /api/admin/settings`: the site's settings. Secrets never come back; `bookPasswordSaved` and `imageApiKeySaved` say
  whether one is stored. `writingInstructions` is what assistants are told about writing (in the MCP
  server's instructions and in `get_book`); `bookCoverPrompt`, `chapterCoverPrompt` and
  `picturePrompt` are the default instructions for covers and pictures in the text; any of them left empty goes back to the
  original
- `GET /api/admin/cover-photos`: the reference photos, `{ "book": [{ "id", "image" }], "chapter": […], "picture": […] }`
- `POST /api/admin/cover-photos/{book, chapter or picture}`: adds one; the body is the PNG, JPEG or WebP itself, with its `content-type`
  (up to 12 MB, 8 photos each)
- `DELETE /api/admin/cover-photos/{id}`
- `POST /api/admin/book/empty` with `{ "confirm": "EMPTY" }`: deletes all chapters, covers, pictures and book details for good. People, notes,
  settings and reference photos stay
