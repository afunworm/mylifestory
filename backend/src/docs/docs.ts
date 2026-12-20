/**
 * The public API reference at /docs, rendered here on the server from one Markdown file (frontend/public/docs/api.md), so the
 * page is complete HTML: it reads without JavaScript, in "view source", and for AI assistants and crawlers that fetch it.
 * /docs/api.md serves the same Markdown. `{{BASE}}`, `{{SITE}}` and `{{VERSION}}` are filled in for this site.
 */
export interface MdHeading { level: number; id: string; text: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ICON = {
  copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  file: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  code: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg>',
};

/** Markdown → HTML for our own docs: headings with ids, paragraphs, fenced code with a copy button, tables, lists, `code`, **bold**,
 *  *italics*, [links](…) and bare `<a id="…"></a>` anchors. Everything else is escaped. */
export function renderMarkdown(md: string, origin: string): { html: string; headings: MdHeading[]; code: string[] } {
  const inline = (s: string): string => {
    const codes: string[] = [];
    let t = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
    t = esc(t)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => {
        const u = url.replace(/&amp;/g, '&');
        if (!/^(https?:\/\/|\/|#)/.test(u)) return text;
        const ext = /^https?:\/\//.test(u) && !u.startsWith(origin);
        return `<a href="${esc(u)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${text}</a>`;
      });
    return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
  };
  const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [], headings: MdHeading[] = [], code: string[] = [], used = new Set<string>();
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = l.match(/^```(\w*)\s*$/);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      const n = code.push(body.join('\n')) - 1;
      out.push(`<div class="code"${fence[1] ? ` data-lang="${esc(fence[1])}"` : ''}><pre>${esc(body.join('\n'))}</pre><button class="copy" data-copy="${n}" title="Copy" aria-label="Copy">${ICON.copy}</button></div>`);
      continue;
    }
    const anchor = l.match(/^<a id="([\w-]+)"><\/a>\s*$/);
    if (anchor) { flush(); out.push(`<a id="${anchor[1]}" class="anchor"></a>`); continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flush();
      const level = h[1].length, html = inline(h[2]);
      let id = slug(html) || 'section';
      for (let k = 2; used.has(id); k++) id = `${slug(html)}-${k}`;
      used.add(id);
      headings.push({ level, id, text: html.replace(/<[^>]+>/g, '') });
      out.push(`<h${level} id="${id}">${html}${level > 1 ? `<a class="hash" href="#${id}" aria-label="Link to this section">#</a>` : ''}</h${level}>`);
      continue;
    }
    if (l.trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      flush();
      const head = cells(l), rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(cells(lines[i]));
      i--;
      out.push(`<div class="tbl-wrap"><table><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table></div>`);
      continue;
    }
    const li = l.match(/^(\s*)(-|\d+\.)\s+(.*)$/);
    if (li) {
      flush();
      const ordered = li[2] !== '-', items: string[] = [li[3]];
      for (i++; i < lines.length; i++) {
        const m = lines[i].match(/^\s*(-|\d+\.)\s+(.*)$/);
        if (m) items.push(m[2]);
        else if (/^\s{2,}\S/.test(lines[i]) && items.length) items[items.length - 1] += ' ' + lines[i].trim();
        else break;
      }
      i--;
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (!l.trim()) { flush(); continue; }
    para.push(l.trim());
  }
  flush();
  return { html: out.join('\n'), headings, code };
}

/** JSON that is safe inside a <script> element. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028').replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');

export function docsPage(o: { md: string; base: string; site: string; version: string; css: string; dark: boolean }) {
  const { html, headings, code } = renderMarkdown(o.md, o.base);
  const toc = headings.filter(h => h.level === 2 || h.level === 3)
    .map(h => `<a href="#${h.id}" class="${h.level === 3 ? 'sub' : ''}" data-id="${h.id}">${esc(h.text)}</a>`).join('');
  const site = esc(o.site);
  return `<!doctype html>
<html lang="en"${o.dark ? '' : ' data-theme="light"'}>
<head>
<meta charset="utf-8">
<title>API reference · ${site}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${site} API reference: every endpoint with examples and errors.">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="alternate" type="text/markdown" href="/docs/api.md" title="This reference as Markdown">
<link rel="describedby" type="application/json" href="/api/openapi.json" title="OpenAPI 3.1">
${o.dark ? `<script>try{var t=localStorage.getItem('cb-theme');if(t&&t!=='system')document.documentElement.setAttribute('data-theme',t)}catch(e){}</script>` : ''}
${o.css ? `<link rel="stylesheet" href="${esc(o.css)}">` : ''}
<style>
*{box-sizing:border-box}html{scroll-padding-top:76px}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.65 var(--font);-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.top{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:8px;padding:10px 24px;background:color-mix(in srgb,var(--bg) 88%,transparent);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-bottom:1px solid var(--line);flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;font-weight:750;font-size:16px;color:var(--ink);letter-spacing:-.02em}.brand:hover{text-decoration:none}
.mark{width:30px;height:30px;border-radius:9px;background:var(--grad);color:#fff;display:grid;place-items:center;font-weight:800;font-size:15px}
.ver{font-size:12px;color:var(--muted);padding:3px 9px;border:1px solid var(--line);border-radius:99px}.grow{flex:1}
.btn{display:inline-flex;align-items:center;gap:7px;font:550 13px var(--font);color:var(--ink2);background:transparent;border:1px solid transparent;border-radius:10px;padding:7px 12px;cursor:pointer;white-space:nowrap}
.btn:hover{background:var(--surface2);color:var(--ink);text-decoration:none}.btn.primary{background:var(--grad);color:#fff}.btn.primary:hover{filter:brightness(1.08)}
.layout{display:grid;grid-template-columns:240px minmax(0,1fr);gap:40px;max-width:1180px;margin:0 auto;padding:28px 24px 80px;align-items:start}
nav{position:sticky;top:76px;max-height:calc(100vh - 96px);overflow:auto;display:flex;flex-direction:column;gap:1px;font-size:13.5px}
nav a{padding:6px 10px;border-radius:7px;color:var(--muted)}nav a.sub{padding-left:22px;font-size:12.5px}
nav a:hover{color:var(--ink);background:var(--surface2);text-decoration:none}nav a.on{color:var(--ink);background:var(--accent-soft)}
main{min-width:0;max-width:860px}
h1{font-size:34px;letter-spacing:-.03em;line-height:1.2;margin:0 0 8px}h1+p{color:var(--muted);font-size:13.5px}
h2{font-size:24px;letter-spacing:-.02em;margin:52px 0 12px;padding-top:22px;border-top:1px solid var(--line)}
h3{font-size:17px;margin:32px 0 10px}h4{font:650 15px var(--mono);margin:28px 0 8px}
h4 code{font-size:14px;background:var(--accent-soft);color:var(--accent);padding:2px 7px;border-radius:6px}
.hash{margin-left:8px;color:var(--muted);opacity:0;font-weight:400}h2:hover .hash,h3:hover .hash,h4:hover .hash{opacity:.7}
p{margin:0 0 14px}ul,ol{margin:0 0 16px;padding-left:22px}li{margin:4px 0}
code{font:.88em var(--mono);background:var(--surface2);padding:1px 6px;border-radius:5px}
.code{position:relative;margin:0 0 18px;background:var(--sunken);border:1px solid var(--line);border-radius:10px}
.code pre{margin:0;padding:12px 44px 12px 14px;font:12.5px/1.6 var(--mono);white-space:pre-wrap;word-break:break-word;color:var(--ink2)}
.copy{position:absolute;top:6px;right:6px;width:30px;height:30px;display:grid;place-items:center;border:0;border-radius:8px;background:transparent;color:var(--muted);cursor:pointer}
.copy:hover{background:var(--surface2);color:var(--ink)}
.tbl-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface);margin:0 0 18px}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th{text-align:left;font-size:11.5px;font-weight:650;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}td:first-child{white-space:nowrap}
.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--surface2);border:1px solid var(--line2);color:var(--ink);padding:9px 16px;border-radius:10px;font-size:13.5px;opacity:0;transition:opacity .2s;pointer-events:none}.toast.show{opacity:1}
@media (max-width:900px){.layout{grid-template-columns:1fr;gap:10px}nav{position:static;max-height:none;flex-direction:row;flex-wrap:wrap}nav a.sub{display:none}td:first-child{white-space:normal}.top .lbl{display:none}}
</style>
</head>
<body>
<header class="top">
  <a class="brand" href="/docs"><span class="mark">${esc(o.site.slice(0, 1).toUpperCase() || '?')}</span>${site}</a>
  <span class="ver">API · v${esc(o.version)}</span>
  <span class="grow"></span>
  <a class="btn" href="/docs/api.md" target="_blank">${ICON.file}<span class="lbl">Markdown</span></a>
  <a class="btn" href="/api/openapi.json" target="_blank">${ICON.code}<span class="lbl">OpenAPI</span></a>
  <button class="btn" id="copy-ai" type="button" title="Copy the whole reference as Markdown, to paste into an AI assistant">${ICON.copy}Copy for AI</button>
  <a class="btn primary" id="app-link" href="/login">Sign in</a>
</header>
<div class="layout">
  <nav aria-label="Contents">${toc}</nav>
  <main>
${html}
  </main>
</div>
<div class="toast" id="toast" role="status"></div>
<script type="application/json" id="cb-docs">${scriptJson({ md: o.md, code })}</script>
<script>
(function () {
  var data = JSON.parse(document.getElementById('cb-docs').textContent);
  var toast = document.getElementById('toast'), timer;
  function say(t) { toast.textContent = t; toast.classList.add('show'); clearTimeout(timer); timer = setTimeout(function () { toast.classList.remove('show'); }, 1800); }
  function copy(text, what) {
    function done() { say(what + ' copied'); }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() { var a = document.createElement('textarea'); a.value = text; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) { say("Couldn't copy"); } a.remove(); }
  }
  document.getElementById('copy-ai').addEventListener('click', function () { copy(data.md, 'The whole reference (Markdown)'); });
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-copy]'); if (b) copy(data.code[+b.getAttribute('data-copy')], 'Code'); });
  try { if (localStorage.getItem('cb-token')) { var l = document.getElementById('app-link'); l.textContent = 'Open the app'; l.href = '/'; } } catch (e) {}
  var links = Array.prototype.slice.call(document.querySelectorAll('nav a[data-id]'));
  function spy() {
    var cur = null;
    links.forEach(function (a) { var el = document.getElementById(a.getAttribute('data-id')); if (el && el.getBoundingClientRect().top < 120) cur = a; });
    links.forEach(function (a) { a.classList.toggle('on', a === cur); });
  }
  addEventListener('scroll', spy, { passive: true }); spy();
})();
</script>
</body>
</html>`;
}
