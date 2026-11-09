import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

const CLIENT_ID = 'cid.apps.googleusercontent.com';
let server, base, db, nextIdentity;

// Fake Google token endpoint: returns an ID token for `nextIdentity`.
const fakeFetch = async (url, init) => {
  assert.equal(url, 'https://oauth2.googleapis.com/token');
  const form = new URLSearchParams(init.body);
  assert.ok(form.get('code_verifier'), 'PKCE verifier is sent');
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Date.now() / 1000 + 600, email_verified: true, ...nextIdentity };
  const idToken = ['x', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
  return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
};

before(async () => {
  db = await createDb(undefined);
  const app = createApp(db, { google: { clientId: CLIENT_ID, clientSecret: 'secret' }, fetchImpl: fakeFetch });
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const cookieOf = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0];

async function googleLogin(identity, { tamperState = false } = {}) {
  nextIdentity = identity;
  const start = await get('/api/auth/google');
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get('location'));
  assert.equal(google.host, 'accounts.google.com');
  assert.equal(google.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(google.searchParams.get('code_challenge_method'), 'S256');
  const state = tamperState ? 'evil' : google.searchParams.get('state');
  const cb = await get(`/api/auth/google/callback?code=abc&state=${state}`, cookieOf(start, 'rc_oauth'));
  assert.equal(cb.status, 302);
  return { location: cb.headers.get('location'), session: cookieOf(cb, 'rc_session'), failure: cookieOf(cb, 'rc_login_failure'), headers: cb.headers };
}

test('the owner (lkrako@gmail.com) exists automatically and can sign in with Google', async () => {
  const { location, session } = await googleLogin({ sub: 'owner-1', email: 'LKrako@gmail.com', name: 'Lilach' });
  assert.equal(location, '/');
  const me = await (await get('/api/me', session)).json();
  assert.equal(me.user.role, 'owner');
  assert.equal(me.user.email, 'lkrako@gmail.com');
});

test('an email without access is refused', async () => {
  const r = await googleLogin({ sub: 'x', email: 'random@gmail.com' });
  assert.equal(r.location, '/?login_error=not_allowed');
  assert.equal(r.session, undefined);
  assert.ok(!r.location.includes('random@gmail.com'), 'email is never added to the redirect URL');
  const config = await get('/api/auth/config', r.failure);
  assert.deepEqual((await config.json()).loginFailure, { code: 'not_allowed', email: 'random@gmail.com' });
  assert.match(config.headers.get('cache-control'), /no-store/);
  assert.match(config.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await (await get('/api/auth/config')).json()).loginFailure, undefined);
  assert.equal((await get('/api/me', r.failure)).status, 401, 'diagnostic cookie never grants access');
});

test('unverified emails and bad state are refused', async () => {
  assert.equal((await googleLogin({ sub: 'owner-1', email: 'lkrako@gmail.com', email_verified: false })).location, '/?login_error=failed');
  assert.equal((await googleLogin({ sub: 'owner-1', email: 'lkrako@gmail.com' }, { tamperState: true })).location, '/?login_error=failed');
});

test('a different Google account using the same email is refused once bound', async () => {
  const r = await googleLogin({ sub: 'someone-else', email: 'lkrako@gmail.com' });
  assert.equal(r.location, '/?login_error=account_mismatch');
  assert.equal(r.session, undefined);
  assert.deepEqual((await (await get('/api/auth/config', r.failure)).json()).loginFailure,
    { code: 'account_mismatch', email: 'lkrako@gmail.com' });
  const good = await googleLogin({ sub: 'owner-1', email: 'lkrako@gmail.com' });
  assert.ok(good.session, 'failed login must not change the stored account binding');
  assert.match(good.headers.getSetCookie().find(c => c.startsWith('rc_login_failure=')), /Max-Age=0/);
});

test('invalid or expired login diagnostics are ignored', async () => {
  for (const value of ['invalid', Buffer.from(JSON.stringify({ code: 'not_allowed', email: 'random@gmail.com', expiresAt: Date.now() - 1000 })).toString('base64url')]) {
    const r = await get('/api/auth/config', `rc_login_failure=${value}`);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).loginFailure, undefined);
  }
});

test('owner grants access by email; admins manage teachers only; the owner is protected', async () => {
  const { session: owner } = await googleLogin({ sub: 'owner-1', email: 'lkrako@gmail.com' });
  const post = (cookie, body) => fetch(`${base}/api/users`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  assert.equal((await post(owner, { email: 'Principal@school.org', role: 'admin' })).status, 200);
  assert.equal((await post(owner, { email: 'not-an-email', role: 'teacher' })).status, 400);

  const { session: principal } = await googleLogin({ sub: 'p-1', email: 'principal@school.org', name: 'Principal' });
  assert.equal((await post(principal, { email: 'teacher@school.org', role: 'teacher' })).status, 200);
  assert.equal((await post(principal, { email: 'other-admin@school.org', role: 'admin' })).status, 403);

  const users = (await (await get('/api/users', principal)).json()).users;
  const ownerRow = users.find((u) => u.role === 'owner');
  const del = (cookie, id) => fetch(`${base}/api/users/${id}`, { method: 'DELETE', headers: { Cookie: cookie } });
  assert.equal((await del(principal, ownerRow.id)).status, 403);
  assert.equal((await del(owner, ownerRow.id)).status, 403);

  const { session: teacher } = await googleLogin({ sub: 't-1', email: 'teacher@school.org' });
  assert.equal((await get('/api/students', teacher)).status, 200);
  assert.equal((await get('/api/users', teacher)).status, 403);

  // Removing access ends the teacher's session immediately.
  const teacherRow = users.find((u) => u.email === 'teacher@school.org');
  assert.equal((await del(principal, teacherRow.id)).status, 200);
  assert.equal((await get('/api/students', teacher)).status, 401);
});

test('dev login is disabled unless explicitly enabled', async () => {
  const r = await fetch(`${base}/api/auth/dev`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'lkrako@gmail.com' }) });
  assert.equal(r.status, 404);
});
