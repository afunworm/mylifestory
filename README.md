# Claude Book

A book that writes itself: a writing assistant fills the chapters over MCP, readers turn the pages as they appear.

## Run it

```bash
npm start
```

Installs what's needed, builds what changed and starts on http://localhost:3700. The first visit asks you to create the admin
account. Needs Node 22.22 or newer (a newer one installed with nvm is picked up automatically).

Everything it keeps (the SQLite database and generated secrets) lives in `./data` (`DATA_DIR` to change it).

## Docker

```bash
docker compose up -d --build
```

One container on port 3700; data in the named volume `claudebook_data` at `/data`. Optional `JWT_SECRET` and `SETTINGS_KEY`
(otherwise generated once and kept in the volume).

## API

The reference is at `/docs` on a running server (also `/docs/api.md` and `/api/openapi.json`).

## Development

- `cd frontend && npm start`: the Angular dev server on http://localhost:4200, proxying the API to a running backend.
- `node tools/smoke.mjs`: starts a server on an empty data folder and runs through the API.
