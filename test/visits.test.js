import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createVisitReporter } from '../public/family-visits.js';
import { createVisitDocumentSync, visitUpdates, VISIT_HEADER } from '../server/visit-document.js';

const token = 'A'.repeat(32), otherToken = 'B'.repeat(32);
const origin = 'https://reading.example';
function cell(text, startIndex, link) {
  return { content: [{ startIndex, endIndex: startIndex + text.length + 1,
    paragraph: { elements: [{ textRun: { content: text + '\n', textStyle: link ? { link: { url: link } } : {} } }] } } ] };
}
function document(text = 'old') {
  return { revisionId: 'revision-1', body: { content: [{ startIndex: 10, table: { tableRows: [
    { tableCells: [cell('link', 12), cell(VISIT_HEADER, 20)] },
    { tableCells: [cell('personal card', 50, `${origin}/p/${token}`), cell(text, 80)] },
    { tableCells: [cell('other card', 150, `${origin}/p/${otherToken}`), cell('leave me alone', 180)] },
  ] } }] } };
}

test('visible page reporting deduplicates renders and concurrent calls; retries use the same id', async () => {
  let fail = true;
  const calls = [];
  const report = createVisitReporter(async (t, id) => { calls.push([t, id]); if (fail) throw new Error('offline'); }, () => 'same-id');
  await assert.rejects(report(token));
  fail = false;
  await Promise.all([report(token), report(token)]);
  await report(token);
  assert.deepEqual(calls, [[token, 'same-id'], [token, 'same-id']]);
  await createVisitReporter(async () => calls.push('new page'))(token);
  assert.equal(calls.at(-1), 'new page');
});

test('a visit requires a valid active link, excludes staff, persists once with server time, and survives a Docs outage', async () => {
  const db = await createDb();
  let syncFails = true, syncCalls = 0;
  const app = createApp(db, { devLogin: true, cronSecret: 'test-only', visitDocumentSync: async () => {
    syncCalls++;
    if (syncFails) throw new Error('unavailable');
  } });
  const server = http.createServer(app).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, body, cookie) => fetch(base + path, {
    method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    const kid = await db.one(`INSERT INTO students (first_name, last_name, access_token) VALUES ('Example', 'Test', $1) RETURNING id`, [token]);
    await db.query(`INSERT INTO students (first_name, last_name, access_token, active) VALUES ('Inactive', 'Test', $1, false)`, [otherToken]);
    const path = `/api/family/${token}`;
    await call(path);
    assert.equal((await db.one('SELECT count(*)::int AS n FROM family_visits')).n, 0);
    assert.equal((await call(path + '/visits', { visit_id: 'bad' })).status, 400);
    assert.equal((await call(`/api/family/${otherToken}/visits`, { visit_id: crypto.randomUUID() })).status, 404);
    const body = { visit_id: crypto.randomUUID(), student_id: kid.id + 1, visited_at: '2000-01-01' };
    const before = Date.now();
    assert.deepEqual(await (await call(path + '/visits', body)).json(), { counted: true, synced: false });
    await call(path + '/visits', body);
    const rows = await db.query('SELECT * FROM family_visits');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].student_id, kid.id);
    assert.ok(new Date(rows[0].visited_at).getTime() >= before - 1000);
    assert.equal(rows[0].synced_at, null);
    const login = await call('/api/auth/dev', { email: 'lkrako@gmail.com' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.deepEqual(await (await call(path + '/visits', { visit_id: crypto.randomUUID() }, cookie)).json(), { counted: false });
    assert.equal((await db.query('SELECT * FROM family_visits')).length, 1);
    assert.equal((await (await call(path)).json()).student.visits, undefined);
    syncFails = false;
    assert.equal((await fetch(base + '/api/cron/reminders', { headers: { Authorization: 'Bearer test-only' } })).status, 200);
    assert.equal(syncCalls, 3);
    assert.equal((await fetch(base + '/api/cron/reminders')).status, 401);
    await call(path + '/visits', { visit_id: crypto.randomUUID() });
    assert.equal((await db.query('SELECT * FROM family_visits')).length, 2);
  } finally { server.close(); await db.close(); }
});

test('document updates only the matched personal-link row, with Israel time and all visits', () => {
  const rows = [{ id: 1, student_id: 1, access_token: token, visited_at: '2026-11-15T10:00:00Z' },
    { id: 2, student_id: 1, access_token: token, visited_at: '2026-11-15T11:00:00Z' }];
  const result = visitUpdates(document(), rows, origin);
  assert.deepEqual(result.studentIds, [1]);
  assert.equal(result.requests[0].deleteContentRange.range.startIndex, 80);
  assert.match(result.requests[1].insertText.text, /^2 כניסות/);
  assert.match(result.requests[1].insertText.text, /12:00:00/);
  assert.match(result.requests[1].insertText.text, /13:00:00/);
  assert.equal(result.requests.length, 3);
  assert.equal(visitUpdates(document(result.requests[1].insertText.text), rows, origin).requests.length, 0);
  assert.equal(visitUpdates(document(), rows, 'https://wrong.example').requests.length, 0);
  assert.throws(() => visitUpdates({ body: { content: [] } }, rows, origin));
});

test('sync retries revision conflicts, then marks only its matched snapshot; failed writes remain pending', async () => {
  const db = await createDb();
  try {
    const kid = await db.one(`INSERT INTO students (first_name, last_name, access_token) VALUES ('Example', 'Test', $1) RETURNING id`, [token]);
    await db.query('INSERT INTO family_visits (student_id, visit_id) VALUES ($1, $2)', [kid.id, crypto.randomUUID()]);
    let writes = 0, reads = 0, fail = false;
    const sync = createVisitDocumentSync({ credentials: { refresh_token: 'test-only' }, publicUrl: origin, fetchImpl: async (url, options) => {
      if (url.includes('oauth2')) return Response.json({ access_token: 'test-only', expires_in: 3600 });
      if (!url.endsWith('batchUpdate')) { reads++; return Response.json(document()); }
      assert.equal(JSON.parse(options.body).writeControl.requiredRevisionId, 'revision-1');
      writes++;
      if (fail) return Response.json({}, { status: 503 });
      if (writes === 1) return Response.json({}, { status: 400 });
      return Response.json({});
    } });
    await sync(db);
    assert.equal(reads, 2);
    assert.equal(writes, 2);
    assert.ok((await db.one('SELECT synced_at FROM family_visits')).synced_at);
    fail = true;
    await db.query('INSERT INTO family_visits (student_id, visit_id) VALUES ($1, $2)', [kid.id, crypto.randomUUID()]);
    await assert.rejects(sync(db), /503/);
    assert.equal((await db.one('SELECT count(*)::int AS n FROM family_visits WHERE synced_at IS NULL')).n, 1);
  } finally { await db.close(); }
});
