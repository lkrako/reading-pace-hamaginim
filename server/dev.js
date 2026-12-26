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

// Injected only by this server; the production HTML stays unchanged.
export function renderDevPage(html) {
  return html.replace('<header class="topbar">', `<header class="topbar dev-topbar">
    <div class="dev-banner" role="note">🚧 <span dir="ltr">DEV SERVER</span> · סביבת פיתוח — עובדים כאן על האפליקציה</div>`);
}

/** VAPID keys for local Web Push: from the environment, or generated once into data/vapid.json (git-ignored). */
async function localVapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  const file = path.join(root, 'data', 'vapid.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const { default: webpush } = await import('web-push');
  const keys = webpush.generateVAPIDKeys();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}

export async function openLocalDb() {
  const dataDir = path.join(root, 'data', 'pglite');
  if (!process.env.DATABASE_URL) fs.mkdirSync(dataDir, { recursive: true });
  return createDb(process.env.DATABASE_URL, { dataDir });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = await openLocalDb();
  const google = { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET };
  const devLogin = !google.clientId; // without Google credentials, allow typing an email (local only)
  const api = createApp(db, { ownerEmail: process.env.OWNER_EMAIL || undefined, google, devLogin, push: await localVapidKeys() });
  // Vercel Cron calls /api/cron/reminders in production; locally, check every 5 minutes.
  setInterval(() => api.runReminders().then((r) => r?.sent && console.log('reminders sent:', r.sent)).catch(console.error), 5 * 60_000);
  if (devLogin) console.log('מצב פיתוח: כניסה באמצעות הקלדת מייל (ללא Google).');
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const securityHeaders = vercel.headers[0].headers;
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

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
    res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (file === 'index.html') return res.end(renderDevPage(fs.readFileSync(full, 'utf8')));
    fs.createReadStream(full).pipe(res);
  }).listen(port, () => console.log(`http://localhost:${port}`));
}
