#!/usr/bin/env node
// Smoke test: the wormkit check, then a server on an empty data folder and a walk through the API.
//   node tools/smoke.mjs                 (build first: npx tsc -p backend/tsconfig.json, cd frontend && npx ng build)
//   node tools/smoke.mjs http://host:port   against a server you started yourself (skips starting one). In Docker, also
//     set IMAGE_HOST=host.docker.internal, so the container finds the pretend image service of this test
// Add a request here for every endpoint you add (and a refusal for routes that need a role or scope).
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0, passed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.error(`  \x1b[31mFAIL\x1b[0m ${what}`); } };

// 1. The app follows the kit.
const check = spawnSync(process.execPath, [join(ROOT, 'frontend', 'src', 'wormkit', 'check.mjs')], { stdio: 'inherit' });
ok(check.status === 0, 'wormkit check');

// 2. A server on an empty data folder.
let base = process.argv[2], srv, data;
if (!base) {
  data = mkdtempSync(join(tmpdir(), 'claudebook-smoke-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  srv = spawn(process.execPath, [join(ROOT, 'backend', 'dist', 'main.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: ['ignore', 'pipe', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/auth/status`)).ok) break; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 150));
  }
}

const call = async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, type: r.headers.get('content-type') || '' };
};

try {
  let r = await call('GET', '/api/auth/status');
  ok(r.status === 200 && r.json.setup === true && r.json.version, 'status: needs setup on an empty database');

  r = await call('POST', '/api/auth/setup', { username: 'admin', password: 'short' });
  ok(r.status === 400, 'setup: refuses a short password');
  r = await call('POST', '/api/auth/setup', { username: 'admin', password: 'correct horse battery' });
  ok(r.status === 201 && r.json.token && r.json.user.role === 'admin', 'setup: first account is the admin');
  const admin = r.json?.token;
  r = await call('POST', '/api/auth/setup', { username: 'again', password: 'correct horse battery' });
  ok(r.status === 403, 'setup: only once');

  r = await call('POST', '/api/auth/login', { username: 'admin', password: 'wrong password' });
  ok(r.status === 401, 'login: wrong password refused');
  r = await call('POST', '/api/auth/login', { username: 'ADMIN', password: 'correct horse battery' });
  ok(r.status === 201 && r.json.token, 'login: works (username is case-insensitive)');

  r = await call('GET', '/api/auth/me');
  ok(r.status === 401, 'me: needs a session');
  r = await call('GET', '/api/auth/me', null, admin);
  ok(r.status === 200 && r.json.username === 'admin', 'me: returns the account');

  r = await call('PUT', '/api/admin/settings', { siteName: 'Smoke', timezone: 'Not/AZone' }, admin);
  ok(r.status === 400, 'settings: refuses an unknown time zone');
  r = await call('PUT', '/api/admin/settings', { siteName: 'Smoke', timezone: 'Europe/Berlin' }, admin);
  ok(r.status === 200 && r.json.siteName === 'Smoke', 'settings: saved');

  /* ---------- invites and people ---------- */
  r = await call('POST', '/api/people/invites', { role: 'reader', note: 'Bob' }, admin);
  const link = r.json?.link ?? '', invite = link.split('#')[1];
  ok(r.status === 201 && link.startsWith(`${base}/join#`), 'invite: gives a link');
  r = await call('POST', '/api/auth/invite', { token: 'nope' });
  ok(r.status === 404, 'invite: unknown token refused');
  r = await call('POST', '/api/auth/invite', { token: invite });
  ok(r.status === 201 && r.json.role === 'reader', 'invite: says what it is for');
  r = await call('POST', '/api/auth/join', { token: invite, username: 'bob', password: 'short' });
  ok(r.status === 400, 'join: a bad password does not use the invite up');
  r = await call('POST', '/api/auth/join', { token: invite, username: 'bob', password: 'another long one' });
  ok(r.status === 201 && r.json.user.role === 'reader', 'join: makes the account');
  const bob = r.json?.token;
  r = await call('POST', '/api/auth/join', { token: invite, username: 'eve', password: 'another long one' });
  ok(r.status === 404, 'join: an invite works once');
  r = await call('GET', '/api/people', null, bob);
  ok(r.status === 403, 'people: admins only');
  r = await call('PATCH', '/api/people/1', { role: 'reader' }, admin);
  ok(r.status === 400, 'people: admins cannot demote themselves');
  r = await call('POST', '/api/connections', { name: 'x' }, bob);
  ok(r.status === 403, 'connections: not for readers');

  /* ---------- the MCP server ---------- */
  r = await call('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  ok(r.status === 401, 'mcp: needs a key');
  r = await call('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, admin);
  ok(r.status === 401, 'mcp: a web session is not a key');
  r = await call('POST', '/api/connections', { name: 'smoke' }, admin);
  const key = r.json?.key;
  ok(key?.startsWith('cb_'), 'connections: makes a key');
  r = await call('GET', '/api/auth/me', null, key);
  ok(r.status === 401, 'a key only opens the MCP server');
  const rpc = async (method, params, k = key) => (await call('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, method, params }, k)).json;
  const tool = async (name, args = {}, k) => {
    const j = await rpc('tools/call', { name, arguments: args }, k), text = j?.result?.content?.[0]?.text ?? '';
    let json = null; try { json = JSON.parse(text); } catch { /* plain text */ }
    return { bad: !!j?.error || !!j?.result?.isError, text: text || j?.error?.message, json };
  };
  r = await rpc('initialize', { protocolVersion: '2025-06-18' });
  ok(r.result?.protocolVersion === '2025-06-18' && r.result.instructions, 'mcp: initialize');
  r = await call('POST', '/api/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, key);
  ok(r.status === 202, 'mcp: notifications get no answer');
  r = await rpc('tools/list');
  ok(r.result?.tools.length === 24 && r.result.tools.every(t => t.inputSchema && !('admin' in t)), 'mcp: lists the tools');

  await tool('update_book', { title: 'The Smoke', author: 'A. Tester', description: 'A test.' });
  r = await tool('add_chapters', { chapters: [{ title: 'One', summary: 'secret plan' }, { title: 'Two' }, { title: 'Three' }] });
  const [one, two, three] = r.json?.added ?? [];
  ok(one && two && three, 'mcp: add_chapters');
  ok((await tool('update_chapter', { chapter_id: two, status: 'done' })).bad, 'mcp: an empty chapter cannot be done');
  r = await tool('update_chapter', { chapter_id: three, position: 1 });
  ok(r.json?.map(c => c.id).join() === [three, one, two].join(), 'mcp: moving a chapter');
  await tool('write_chapter', { chapter_id: one, mode: 'append', content: 'It was *dark*.' });
  r = await tool('write_chapter', { chapter_id: one, mode: 'append', content: '<script>alert(1)</script> [x](javascript:alert(1)) ![p](https://example.com/p.png)' });
  ok(r.json?.status === 'writing', 'mcp: write_chapter appends');
  ok((await tool('write_chapter', { chapter_id: one, content: 'x' })).bad, 'mcp: write_chapter wants a mode');
  ok((await tool('edit_chapter', { chapter_id: one, old_text: 'missing', new_text: '' })).bad, 'mcp: edit_chapter wants an exact passage');
  ok(!(await tool('edit_chapter', { chapter_id: one, old_text: 'was *dark*', new_text: 'was *$& bright*' })).bad, 'mcp: edit_chapter');
  r = await tool('get_chapter', { chapter_id: one });
  ok(r.json?.content.startsWith('It was *$& bright*.\n\n<script>'), 'mcp: get_chapter has the edit, word for word');
  r = await tool('search_book', { query: 'BRIGHT' });
  ok(r.json?.length === 1 && r.json[0].chapter_id === one, 'mcp: search_book');

  /* ---------- covers, from a pretend image service ---------- */
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  let asked = null;
  const images = createServer((req, res) => {
    const parts = [];
    req.on('data', d => parts.push(d)).on('end', async () => {
      const body = Buffer.concat(parts), form = !req.headers['content-type'].includes('json');
      const sent = form ? await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData() : null;
      asked = { url: req.url, auth: req.headers.authorization, googleKey: req.headers['x-goog-api-key'], ...(form ? { ...Object.fromEntries(sent), photos: sent.getAll('image[]') } : JSON.parse(body)) };
      if (req.url.endsWith('/interactions')) {
        const no = asked.input.at(-1).text.includes('FAIL'), content = no ? [{ type: 'text', text: 'I would rather not' }] : [{ type: 'image', mime_type: 'image/png', data: png }];
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ steps: [{ type: 'thought' }, { type: 'model_output', content }] }));
      }
      const bad = asked.prompt.includes('FAIL');
      res.writeHead(bad ? 400 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(bad ? { error: { message: 'refused' } } : { data: [{ b64_json: png }] }));
    });
  });
  await new Promise(done => images.listen(0, process.env.IMAGE_HOST ? '0.0.0.0' : '127.0.0.1', done));
  const coverOf = async id => {
    for (let i = 0; i < 50; i++) {
      const b = (await tool('get_book')).json, c = id ? b.chapters.find(x => x.id === id).cover : b.cover;
      if (c.state !== 'generating') return c;
      await new Promise(s => setTimeout(s, 60));
    }
    return {};
  };
  ok((await tool('generate_cover')).bad, 'covers: generating needs an image service');
  r = await call('PUT', '/api/admin/settings', { imageProvider: 'openai', imageApiUrl: `http://${process.env.IMAGE_HOST || '127.0.0.1'}:${images.address().port}/v1`, imageApiKey: 'sk-smoke' }, admin);
  ok(r.json?.imageProvider === 'openai' && r.json?.imageApiKeySaved === true && r.json.imageApiKey === '', 'settings: the image key never comes back');
  await tool('update_chapter', { chapter_id: one, status: 'done' });
  const cover = await coverOf(one);
  ok(cover.state === 'ready' && cover.image.endsWith('.png') && asked?.auth === 'Bearer sk-smoke' && asked.prompt.includes('secret plan'), 'covers: a done chapter gets one by itself');
  ok(asked?.url === '/v1/images/generations' && asked.prompt.includes('*$& bright*') && asked.prompt.includes('Read the chapter'), 'covers: without an idea, the image service gets the chapter to choose from');
  r = await fetch(`${base}/api/book/images/${cover.image}`);
  ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && r.headers.get('content-security-policy')?.includes('sandbox'), 'covers: served');
  await tool('generate_cover', { chapter_id: one, prompt: 'FAIL' });
  const failedCover = await coverOf(one);
  ok(failedCover.state === 'failed' && failedCover.error.includes('refused') && failedCover.image === cover.image, 'covers: a failure says why and keeps the old picture');
  ok((await tool('set_cover', { svg: '<p>no</p>' })).bad && (await tool('set_cover', { image_base64: 'aGVsbG8=' })).bad, 'covers: refuses what is not a picture');
  ok(!(await tool('set_cover', { svg: '<svg viewBox="0 0 2 3"><rect width="2" height="3"/></svg>' })).bad && (await coverOf()).image.endsWith('.svg'), 'covers: takes an SVG for the book');

  const photo = (kind, data, type = 'image/png', t = admin) => fetch(`${base}/api/admin/cover-photos/${kind}`, { method: 'POST', headers: { 'content-type': type, authorization: `Bearer ${t}` }, body: data });
  ok((await photo('chapter', Buffer.from(png, 'base64'), 'image/png', bob)).status === 403, 'cover photos: admins only');
  ok((await photo('chapter', 'not a picture')).status === 400 && (await photo('other', Buffer.from(png, 'base64'))).status === 400 && (await photo('chapter', '{}', 'application/json')).status === 400, 'cover photos: refuses anything else');
  await photo('chapter', Buffer.from(png, 'base64'));
  r = await (await photo('chapter', Buffer.from(png, 'base64'))).json();
  ok(r.chapter?.length === 2 && r.book.length === 0 && (await fetch(base + r.chapter[0].image)).status === 200, 'cover photos: added');
  const [p1, p2] = r.chapter;
  r = await call('PUT', '/api/admin/settings', { chapterCoverPrompt: 'HOUSE STYLE', bookCoverPrompt: 'BOOK STYLE' }, admin);
  ok(r.json?.chapterCoverPrompt === 'HOUSE STYLE', 'settings: cover instructions');
  r = (await tool('get_book')).json?.coverDefaults;
  ok(r?.chapter.instructions === 'HOUSE STYLE' && r.chapter.referencePhotos === 2 && r.book.referencePhotos === 0, 'mcp: get_book tells the cover defaults');
  const [four] = (await tool('add_chapters', { chapters: [{ title: 'Four' }] })).json.added;
  await tool('write_chapter', { chapter_id: four, mode: 'append', content: 'The unsent text.', done: true, cover_prompt: 'a red kite' });
  ok((await coverOf(four)).state === 'ready' && asked.url === '/v1/images/edits' && asked.photos?.length === 2 && asked.photos[0].type === 'image/png', 'covers: reference photos go along');
  ok(asked.prompt.startsWith('HOUSE STYLE') && asked.prompt.includes('Show this: a red kite') && !asked.prompt.includes('unsent'), "covers: the instructions, then the writer's idea");
  await tool('generate_cover');
  await coverOf();
  ok(asked.url === '/v1/images/generations' && asked.prompt.startsWith('BOOK STYLE'), 'covers: the book has its own instructions and photos');

  r = await call('PUT', '/api/admin/settings', { imageProvider: 'gemini' }, admin);
  ok(r.json?.imageApiKeySaved === false && r.json.imageApiUrl === '', "settings: another image service never gets the old one's key");
  ok((await call('PUT', '/api/admin/settings', { imageSize: '1024x1536' }, admin)).status === 400, 'settings: sizes fit the service');
  await call('PUT', '/api/admin/settings', { imageApiUrl: `http://${process.env.IMAGE_HOST || '127.0.0.1'}:${images.address().port}/v1beta`, imageApiKey: 'g-smoke' }, admin);
  await tool('generate_cover', { chapter_id: four, prompt: 'a blue kite' });
  ok((await coverOf(four)).state === 'ready' && asked.url === '/v1beta/interactions' && asked.googleKey === 'g-smoke' && !asked.auth && asked.model === 'gemini-3.1-flash-image' && asked.store === false, 'covers: Gemini makes one');
  ok(asked.input?.length === 3 && asked.input[0].type === 'image' && asked.input[0].data === png && asked.input[2].text.includes('a blue kite') && asked.response_format.aspect_ratio === '2:3', 'covers: Gemini gets the photos and the instructions');
  await tool('generate_cover', { chapter_id: four, prompt: 'FAIL' });
  r = await coverOf(four);
  ok(r.state === 'failed' && r.error.includes('rather not'), 'covers: when Gemini refuses, its reason shows');

  await call('DELETE', `/api/admin/cover-photos/${p1.id}`, null, admin);
  r = await call('DELETE', `/api/admin/cover-photos/${p2.id}`, null, admin);
  ok(r.json?.chapter.length === 0 && (await fetch(base + p1.image)).status === 404, 'cover photos: removed with their files');
  r = await call('PUT', '/api/admin/settings', { chapterCoverPrompt: '' }, admin);
  ok(r.json?.chapterCoverPrompt.includes('Read the chapter'), 'settings: emptying the instructions brings the original back');

  /* ---------- pictures in the text ---------- */
  const chapter = async id => (await tool('get_chapter', { chapter_id: id })).json;
  const shown = async id => (await call('GET', `/api/book/chapters/${id}`, null, admin)).json.html;
  const pictureOf = async (chapterId, id) => { for (let i = 0; i < 50; i++) { const p = (await chapter(chapterId)).pictures.find(x => x.id === id); if (p?.state !== 'generating') return p; await new Promise(s => setTimeout(s, 60)); } };
  const [five] = (await tool('add_chapters', { chapters: [{ title: 'Five', content: 'First one.\n\nSecond one, longer.\n\nThird one.' }] })).json.added;
  ok((await tool('add_picture', { chapter_id: five, prompt: 'x', after: 'one' })).bad && (await tool('add_picture', { chapter_id: five })).bad && (await tool('add_picture', { chapter_id: five, prompt: 'x', shape: 'round' })).bad && (await chapter(five)).pictures.length === 0, 'pictures: refused without leaving anything behind');
  const wordsBefore = (await tool('get_book')).json.chapters.find(c => c.id === five).words;
  r = await tool('add_picture', { chapter_id: five, prompt: 'a green boat', after: 'Second one', caption: 'The [old] boat <b>' });
  const pic = r.json?.picture_id, line = `![The \\[old\\] boat <b>](picture:${pic})`;
  ok(r.json?.state === 'generating' && (await pictureOf(five, pic)).state === 'ready' && (await chapter(five)).content === `First one.\n\nSecond one, longer.\n\n${line}\n\nThird one.`, 'pictures: goes after the paragraph with the passage');
  ok(asked.response_format.aspect_ratio === '3:2' && asked.input.at(-1).text.includes('a green boat') && asked.input.at(-1).text.includes('between the paragraphs'), 'pictures: the shape, the idea and the default instructions are sent');
  r = await shown(five);
  const file = /<figure class="landscape"><img src="(\/api\/book\/images\/[0-9a-f]{32}\.png)" alt="The \[old\] boat &lt;b&gt;"><figcaption>The \[old\] boat &lt;b&gt;<\/figcaption><\/figure>/.exec(r)?.[1];
  ok(file && (await fetch(base + file)).status === 200, 'pictures: readers see it with its caption');
  ok((await tool('get_book')).json.chapters.find(c => c.id === five).words === wordsBefore, 'pictures: not counted as words');
  await tool('redo_picture', { picture_id: pic });
  await pictureOf(five, pic);
  ok(asked.input.at(-1).text.includes('a green boat') && !(await shown(five)).includes(file) && (await fetch(base + file)).status === 404, 'pictures: made again from the same idea, the old file is gone');
  await tool('redo_picture', { picture_id: pic, prompt: 'FAIL' });
  r = await pictureOf(five, pic);
  ok(r.state === 'failed' && r.error.includes('rather not') && (await shown(five)).includes('<img'), 'pictures: a failure keeps the old one');
  await tool('edit_chapter', { chapter_id: five, old_text: line + '\n\n', new_text: '' });
  ok((await chapter(five)).pictures[0].placed === false && !(await shown(five)).includes('<figure'), 'pictures: taken out of the text, it can still be put back');
  await tool('write_chapter', { chapter_id: four, mode: 'append', content: `Moved here.\n![](picture:${pic})\nAnd on.` });
  ok((await chapter(four)).pictures[0]?.placed && /<p>Moved here\.<\/p>\s*<figure.*<\/figure>\s*<p>And on/.test(await shown(four)) && (await chapter(five)).pictures.length === 0, 'pictures: can move to another chapter');
  r = (await tool('add_picture', { chapter_id: four, shape: 'square', svg: '<svg viewBox="0 0 2 2"><rect width="2" height="2"/></svg>' })).json;
  ok(r?.state === 'ready' && (await chapter(four)).content.endsWith(`![](picture:${r.picture_id})`) && (await tool('redo_picture', { picture_id: r.picture_id })).bad, 'pictures: a drawn one, at the end');
  const drawn = /square"><img src="([^"]+)"/.exec(await shown(four))?.[1];
  await tool('remove_picture', { picture_id: r.picture_id });
  ok(!(await chapter(four)).content.includes(`picture:${r.picture_id}`) && (await fetch(base + drawn)).status === 404 && (await chapter(four)).pictures.length === 1, 'pictures: removed with its line and file');
  const kept = /<img src="([^"]+)"/.exec(await shown(four))?.[1];
  await tool('delete_chapter', { chapter_id: five });
  await tool('delete_chapter', { chapter_id: four });
  ok(kept && (await fetch(base + kept)).status === 404, 'pictures: go with their chapter');

  /* ---------- revisions ---------- */
  const [six] = (await tool('add_chapters', { chapters: [{ title: 'Six', content: 'Draft one.' }] })).json.added;
  const revisions = async () => (await tool('list_revisions', { chapter_id: six })).json;
  await tool('write_chapter', { chapter_id: six, mode: 'append', content: 'Its end.' });
  ok((await revisions()).length === 0, 'revisions: writing on makes none');
  await tool('write_chapter', { chapter_id: six, mode: 'replace', content: 'Draft two.' });
  await tool('edit_chapter', { chapter_id: six, old_text: 'two', new_text: 'three' });
  r = await revisions();
  ok(r.length === 2 && r[0].replacedBy === 'Passage changed: "two"' && r[1].words === 4 && !('content' in r[0]), 'revisions: one for each change, newest first');
  const first = r[1].revision_id;
  ok((await tool('get_revision', { revision_id: first })).json?.content === 'Draft one.\n\nIts end.', 'revisions: get_revision has the old text');
  await tool('restore_revision', { revision_id: first });
  ok((await chapter(six)).content === 'Draft one.\n\nIts end.' && (await tool('get_revision', { revision_id: (await revisions())[0].revision_id })).json.content === 'Draft three.', 'revisions: restored, and what it replaced is kept');
  await tool('restore_revision', { revision_id: first });
  ok((await revisions()).length === 3, 'revisions: restoring the same text again changes nothing');
  await tool('update_chapter', { chapter_id: six, status: 'done' });
  await tool('write_chapter', { chapter_id: six, mode: 'append', content: 'An afterthought.', done: true });
  ok((await revisions())[0].replacedBy === 'Text added at the end', 'revisions: adding to a finished chapter makes one');
  r = (await tool('add_picture', { chapter_id: six, after: 'Draft one', svg: '<svg viewBox="0 0 2 2"></svg>' })).json;
  await tool('remove_picture', { picture_id: r.picture_id });
  await tool('restore_revision', { revision_id: (await revisions())[0].revision_id });
  ok((await chapter(six)).content === 'Draft one.\n\nIts end.\n\nAn afterthought.', "revisions: a deleted picture doesn't come back as an empty place");
  const last = (await revisions())[0].revision_id;
  await tool('delete_chapter', { chapter_id: six });
  ok((await tool('get_revision', { revision_id: last })).bad && (await tool('restore_revision', { revision_id: last })).bad, 'revisions: go with their chapter');

  /* ---------- notes to write from ---------- */
  ok((await call('GET', '/api/notes', null, bob)).status === 403 && (await call('POST', '/api/notes', { text: 'x' })).status === 401, 'notes: not for readers');
  ok((await call('POST', '/api/notes', { text: ' ' }, admin)).status === 400 && (await call('POST', '/api/notes', { text: 'x', photos: [{ data: png }, { data: 'aGVsbG8=' }] }, admin)).status === 400
    && (await call('POST', '/api/notes', { photos: [{ data: Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(800_000)]).toString('base64') }] }, admin)).status === 400 && (await call('GET', '/api/notes', null, admin)).json.length === 0, 'notes: refuses empty ones and what is no photo');
  r = await call('POST', '/api/notes', { text: 'We left before sunrise.', photos: [{ data: `data:image/png;base64,${png}`, caption: 'Anna at the harbour' }] }, admin);
  const note = r.json?.[0];
  ok(r.status === 201 && note.author === 'admin' && note.photos.length === 1 && (await fetch(base + note.photos[0].image)).status === 200, 'notes: saved with the photo');
  ok((await tool('get_book')).json.openNotes === 1 && (await tool('list_notes')).json?.[0].note_id === note.id, 'notes: the assistant sees one is waiting');
  r = (await tool('get_note', { note_id: note.id })).json;
  ok(r?.text === 'We left before sunrise.' && r.photos[0].caption === 'Anna at the harbour', 'notes: get_note');
  const photo_id = r.photos[0].photo_id;
  r = (await rpc('tools/call', { name: 'get_photo', arguments: { photo_id } })).result.content;
  ok(r[1]?.type === 'image' && r[1].data === png && r[1].mimeType === 'image/png', 'notes: get_photo shows the photo');
  const [seven] = (await tool('add_chapters', { chapters: [{ title: 'Seven', content: 'They left early.' }] })).json.added;
  ok((await tool('add_picture', { chapter_id: seven, photo_id: 999 })).bad && (await tool('add_picture', { chapter_id: seven, photo_id, image_base64: png })).bad, 'notes: one photo that exists');
  r = (await tool('add_picture', { chapter_id: seven, photo_id, caption: 'The harbour' })).json;
  ok(r?.state === 'ready', 'notes: the photo goes in the chapter');
  ok((await tool('mark_note_used', { note_id: note.id })).json?.openNotes === 0 && (await tool('list_notes')).json.length === 0 && (await tool('list_notes', { include_used: true })).json.length === 1, 'notes: no longer waiting');
  r = await call('PATCH', `/api/notes/${note.id}`, { text: 'Later.', used: false }, admin);
  ok(r.json?.[0].text === 'Later.' && r.json[0].usedAt === null, 'notes: changed');
  const inBook = /<img src="([^"]+)"/.exec(await shown(seven))?.[1];
  r = await call('DELETE', `/api/notes/${note.id}`, null, admin);
  ok(r.json?.length === 0 && (await fetch(base + note.photos[0].image)).status === 404 && (await fetch(base + inBook)).status === 200, 'notes: deleted with its photos, those in the book stay');
  await tool('delete_chapter', { chapter_id: seven });
  images.close();

  /* ---------- reading ---------- */
  r = await call('GET', '/api/book');
  ok(r.status === 401, 'book: members only by default');
  r = await call('GET', '/api/book', null, bob);
  ok(r.status === 200 && r.json.title === 'The Smoke' && r.json.chapters.length === 3, 'book: a reader reads it');
  ok(!r.text.includes('secret plan') && !('coverStyle' in r.json), 'book: the plan stays with the writers');
  r = await call('GET', `/api/book/chapters/${one}`, null, bob);
  ok(r.json?.html.includes('<em>') && !/<script|<img|href="javascript/i.test(r.json.html), 'book: chapter as safe HTML');
  r = await call('PUT', '/api/admin/settings', { bookAccess: 'password' }, admin);
  ok(r.status === 400, 'settings: password access needs a password');
  await call('PUT', '/api/admin/settings', { bookAccess: 'password', bookPassword: 'open sesame' }, admin);
  r = await call('POST', '/api/book/unlock', { password: 'wrong' });
  ok(r.status === 401, 'unlock: wrong password');
  const pass = (await call('POST', '/api/book/unlock', { password: 'open sesame' })).json?.reader;
  const read = async t => (await fetch(`${base}/api/book`, { headers: t ? { 'x-reader': t } : {} })).status;
  ok(await read(pass) === 200 && await read() === 401, 'unlock: the password opens the book');
  r = await call('GET', '/api/auth/me', null, pass);
  ok(r.status === 401, 'unlock: a reader token is not an account');

  const stream = new AbortController();
  const events = (await fetch(`${base}/api/book/events`, { headers: { 'x-reader': pass }, signal: stream.signal })).body.getReader();
  const nextRev = async () => JSON.parse(new TextDecoder().decode((await events.read()).value).replace('data: ', '')).rev;
  const before = await nextRev();
  await tool('write_chapter', { chapter_id: two, mode: 'append', content: 'More.' });
  ok(await nextRev() > before, 'events: a change is announced');
  stream.abort();

  await call('PUT', '/api/admin/settings', { bookPassword: 'another one' }, admin);
  ok(await read(pass) === 401, 'unlock: a new password ends old access');
  await call('PUT', '/api/admin/settings', { bookAccess: 'public' }, admin);
  ok(await read() === 200, 'book: public when set so');
  await call('PUT', '/api/admin/settings', { bookAccess: 'members' }, admin);
  ok((await tool('delete_chapter', { chapter_id: one })).json?.length === 2 && (await fetch(`${base}/api/book/images/${cover.image}`)).status === 404, 'mcp: delete_chapter removes its cover too');

  /* ---------- writing instructions ---------- */
  const hello = async () => (await call('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } }, key)).json.result.instructions;
  ok((await hello()).includes('the whole chapter after it') && (await tool('get_book')).json.writingInstructions.includes('the whole chapter before it'), 'writing instructions: there from the start');
  await call('PUT', '/api/admin/settings', { writingInstructions: 'Never use the word suddenly.' }, admin);
  ok((await hello()).endsWith('Never use the word suddenly.') && (await tool('get_book')).json.writingInstructions === 'Never use the word suddenly.', 'writing instructions: the owner decides');
  ok(!(await call('GET', '/api/book', null, admin)).text.includes('suddenly'), 'writing instructions: not sent to readers');
  r = await call('PUT', '/api/admin/settings', { writingInstructions: '' }, admin);
  ok(r.json.writingInstructions.includes('the whole chapter after it'), 'writing instructions: emptying them brings the original back');

  /* ---------- dark mode off, and emptying the book ---------- */
  ok((await call('GET', '/api/auth/status')).json.darkMode === true && !(await call('GET', '/')).text.includes('<html data-theme'), 'dark mode: allowed by default');
  await call('PUT', '/api/admin/settings', { darkMode: false }, admin);
  ok((await call('GET', '/api/auth/status')).json.darkMode === false && (await call('GET', '/')).text.includes('<html data-theme="light" data-light-only ') && (await call('GET', '/docs')).text.includes('data-theme="light"'), 'dark mode: off, pages are light from the start');
  await call('PUT', '/api/admin/settings', { darkMode: true }, admin);
  const art = (await tool('get_book')).json.cover.image;
  r = await call('POST', '/api/admin/book/empty', { confirm: 'EMPTY' }, bob);
  ok(r.status === 403, 'empty the book: admins only');
  r = await call('POST', '/api/admin/book/empty', {}, admin);
  ok(r.status === 400 && (await tool('get_book')).json.chapters.length === 2, 'empty the book: has to be confirmed');
  r = await call('POST', '/api/admin/book/empty', { confirm: 'EMPTY' }, admin);
  const blank = (await tool('get_book')).json;
  ok(r.status === 201 && blank.chapters.length === 0 && blank.title === 'Untitled' && blank.cover.state === 'none', 'empty the book: nothing left');
  ok(art && (await fetch(`${base}/api/book/images/${art}`)).status === 404 && (await call('GET', '/api/people', null, admin)).json.people.length === 2, 'empty the book: covers are deleted, people stay');

  /* ---------- connecting an app (OAuth) ---------- */
  r = await call('GET', '/.well-known/oauth-protected-resource/api/mcp');
  ok(r.json?.resource === `${base}/api/mcp`, 'oauth: resource metadata');
  const meta = (await call('GET', '/.well-known/oauth-authorization-server')).json;
  r = await call('POST', '/api/oauth/register', { client_name: 'Bad', redirect_uris: ['http://evil.example/cb'] });
  ok(r.status === 400 && r.json.error === 'invalid_redirect_uri', 'oauth: refuses plain http addresses');
  r = await call('POST', new URL(meta.registration_endpoint).pathname, { client_name: 'App', redirect_uris: ['https://app.example/cb'] });
  const client_id = r.json?.client_id, verifier = 'v'.repeat(50);
  const ask = { client_id, redirect_uri: 'https://app.example/cb', response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 's1' };
  r = await call('POST', '/api/oauth/check', { ...ask, redirect_uri: 'https://evil.example/cb' }, admin);
  ok(r.status === 400, 'oauth: refuses another address');
  r = await call('POST', '/api/oauth/decide', { request: ask, allow: true }, bob);
  ok(r.status === 403, 'oauth: readers cannot connect apps');
  const back = new URL((await call('POST', '/api/oauth/decide', { request: ask, allow: true }, admin)).json.redirect);
  ok(back.host === 'app.example' && back.searchParams.get('state') === 's1', 'oauth: back to the app');
  const token = async b => { const x = await fetch(`${base}/api/oauth/token`, { method: 'POST', body: new URLSearchParams(b) }); return { status: x.status, json: await x.json() }; };
  const grant = { grant_type: 'authorization_code', client_id, redirect_uri: ask.redirect_uri, code: back.searchParams.get('code'), code_verifier: verifier };
  const t1 = await token(grant);
  ok(t1.status === 200 && (await rpc('ping', {}, t1.json.access_token)).result, 'oauth: the token opens the MCP server');
  ok((await token(grant)).status === 400, 'oauth: a code works once');
  const refresh = { grant_type: 'refresh_token', client_id, refresh_token: t1.json.refresh_token };
  const t2 = await token(refresh);
  ok(t2.status === 200 && (await token(refresh)).status === 400 && (await rpc('ping', {}, t1.json.access_token))?.error === 'invalid_token', 'oauth: refreshing replaces both tokens');

  /* ---------- inviting through MCP, and losing access ---------- */
  ok((await tool('invite_person', { role: 'admin' })).bad, 'mcp: no admin invites');
  const editorLink = (await tool('invite_person', { role: 'editor' })).json?.link;
  const ed = (await call('POST', '/api/auth/join', { token: editorLink.split('#')[1], username: 'edith', password: 'another long one' })).json;
  const edKey = (await call('POST', '/api/connections', {}, ed.token)).json.key;
  ok((await tool('get_book', {}, edKey)).json && (await tool('invite_person', { role: 'reader' }, edKey)).bad, 'mcp: editors write but do not invite');
  await call('PATCH', `/api/people/${ed.user.id}`, { role: 'reader' }, admin);
  ok((await rpc('ping', {}, edKey))?.error === 'invalid_token', 'mcp: a demoted editor loses access');
  ok(!(await tool('remove_access', { person_id: ed.user.id })).bad && (await call('GET', '/api/auth/me', null, ed.token)).status === 401, 'mcp: remove_access');

  r = await call('GET', '/api/admin/settings', null, bob);
  ok(r.status === 403, 'settings: admins only');

  r = await call('POST', '/api/auth/logout-everywhere', null, bob);
  ok(r.status === 201, 'logout everywhere');
  r = await call('GET', '/api/auth/me', null, bob);
  ok(r.status === 401, 'old token no longer works');

  r = await call('GET', '/api/auth/status');
  ok(r.json.site === 'Smoke' && r.json.setup === false, 'status: site name, setup done');

  r = await call('GET', '/docs');
  ok(r.status === 200 && r.type.includes('html') && r.text.includes('Smoke'), '/docs renders');
  r = await call('GET', '/docs/api.md');
  ok(r.status === 200 && r.type.includes('markdown') && !r.text.includes('{{BASE}}'), '/docs/api.md with placeholders filled');
  r = await call('GET', '/api/openapi.json');
  ok(r.status === 200 && r.json.openapi?.startsWith('3.'), '/api/openapi.json');

  r = await call('GET', '/');
  ok(r.status === 200 && r.text.includes('<app-root'), 'the web app');
  r = await call('GET', '/some/deep/link');
  ok(r.status === 200 && r.text.includes('<app-root'), 'deep links get the web app');
  r = await call('GET', '/api/nope');
  ok(r.status === 404, 'unknown API route is a 404');
} catch (e) {
  failed++; console.error(e);
} finally {
  srv?.kill();
  if (data) setTimeout(() => { try { rmSync(data, { recursive: true, force: true }); } catch { /* still locked */ } }, 300);
}

console.log(failed ? `\x1b[31m${failed} failed\x1b[0m, ${passed} passed` : `\x1b[32mall ${passed} passed\x1b[0m`);
process.exitCode = failed ? 1 : 0;
