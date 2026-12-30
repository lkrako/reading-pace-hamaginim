// Vercel serverless function: every /api/* request is rewritten here (see vercel.json).
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createVisitDocumentSync } from '../server/visit-document.js';

for (const name of ['DATABASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) {
  if (!process.env[name]) console.error(`Missing environment variable: ${name}`);
}

// Without DATABASE_URL, createDb would fall back to a throwaway in-memory database – never allow that in production.
const app = !process.env.DATABASE_URL
  ? (req, res) => {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'מסד הנתונים עדיין לא חובר' }));
  }
  // Created lazily on first request and retried if a transient cold-start connection fails.
  : createApp(() => createDb(process.env.DATABASE_URL), {
  secureCookies: true,
  ownerEmail: process.env.OWNER_EMAIL || undefined,
  google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET },
  publicUrl: process.env.PUBLIC_URL || undefined,
  devLogin: false, // never in production
  openAccess: process.env.OPEN_ACCESS === '1',
  push: { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY },
  cronSecret: process.env.CRON_SECRET,
  visitDocumentSync: process.env.VISIT_DOCS_CREDENTIALS ? createVisitDocumentSync({
    credentials: JSON.parse(process.env.VISIT_DOCS_CREDENTIALS),
    publicUrl: process.env.PUBLIC_URL,
  }) : undefined,
});

export default function handler(req, res) {
  // The rewrite passes the original path as ?path=...; restore it so the router sees /api/....
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/') || url.pathname === '/api/index' || url.pathname === '/api/index.js') {
    const original = url.searchParams.get('path') || '';
    url.searchParams.delete('path');
    req.url = `/api/${original}${url.search}`;
  }
  return app(req, res);
}
