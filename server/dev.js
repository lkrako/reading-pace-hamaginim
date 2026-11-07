// Local development server: serves public/ and the API, like Vercel does in production.
// Uses DATABASE_URL if set, otherwise a local PGlite database in ./data/pglite.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';
import { createApp } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || 3000);

export async function openLocalDb() {
  const dataDir = path.join(root, 'data', 'pglite');
  if (!process.env.DATABASE_URL) fs.mkdirSync(dataDir, { recursive: true });
  return createDb(process.env.DATABASE_URL, { dataDir });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = await openLocalDb();
  const google = { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET };
  const devLogin = !google.clientId; // without Google credentials, allow typing an email (local only)
  const api = createApp(db, { ownerEmail: process.env.OWNER_EMAIL || undefined, google, devLogin });
  if (devLogin) console.log('מצב פיתוח: כניסה באמצעות הקלדת מייל (ללא Google).');
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const securityHeaders = vercel.headers[0].headers;
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

  http.createServer((req, res) => {
    for (const { key, value } of securityHeaders) if (key !== 'Strict-Transport-Security') res.setHeader(key, value);
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/api/')) return api(req, res);
    if (/^\/s\/[A-Za-z0-9_-]+$/.test(pathname)) { req.url = `/api/share-page/${pathname.slice(3)}`; return api(req, res); }
    let file = pathname === '/' || /^\/p\/[A-Za-z0-9_-]+$/.test(pathname) ? 'index.html' : pathname.slice(1);
    const full = path.join(publicDir, path.normalize(file));
    if (!full.startsWith(publicDir + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  }).listen(port, () => console.log(`http://localhost:${port}`));
}
