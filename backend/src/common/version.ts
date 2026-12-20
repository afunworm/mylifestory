import * as fs from 'fs';
import * as path from 'path';

/** The app version, from backend/package.json (in Docker: /app/backend/package.json). Bump it with every change. */
export const VERSION: string = (() => {
  for (const p of [path.join(__dirname, '..', '..', 'package.json'), path.join(__dirname, '..', 'package.json')]) {
    try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); if (j.version) return String(j.version); } catch { /* next */ }
  }
  return '0.0.0';
})();
