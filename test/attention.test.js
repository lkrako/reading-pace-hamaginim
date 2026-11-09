import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb, SCHEMA_FOR_TESTS } from '../server/db.js';
import { createApp } from '../server/app.js';
import { attentionSignals, attentionWeek } from '../server/attention.js';

const pupil = { active: true, created_at: '2026-09-01T12:00:00Z' };
const check = (id, read_on, words = 80, extra = {}) => ({ id, read_on, source: 'staff', listener_type: 'homeroom', timed_words: words, timed_seconds: 60, errors: 0, text_id: 1, ...extra });

test('signals distinguish missing reports, old assessments, new pupils and future records', () => {
  const keys = (s, r) => attentionSignals(s, r, '2026-11-09').map((a) => a.key);
  assert.deepEqual(keys(pupil, []), ['no_record', 'assessment']);
  assert.deepEqual(keys({ ...pupil, created_at: '2026-11-08T12:00:00Z' }, []), []);
  assert.deepEqual(keys({ ...pupil, active: false }, []), []);
  assert.deepEqual(keys(pupil, [check(1, '2026-11-10')]), ['no_record', 'assessment']);
  assert.deepEqual(keys(pupil, [check(1, '2026-11-04')]), ['no_record']);
  assert.deepEqual(keys(pupil, [check(1, '2026-10-19'), { id: 2, read_on: '2026-11-09', source: 'parent' }]), ['assessment']);
  assert.deepEqual(keys(pupil, [check(1, '2026-11-09', 80, { source: 'parent' })]), ['assessment']);
});

test('decline needs three distinct days of staff measurements of the same known text', () => {
  const rows = [check(1, '2026-11-01', 90), check(2, '2026-11-05', 80), check(3, '2026-11-09', 70)];
  const declining = (r) => attentionSignals(pupil, r, '2026-11-09').some((a) => a.key === 'pace');
  assert.equal(declining(rows), true);
  assert.equal(declining(rows.map((r) => ({ ...r, text_id: r.id }))), false);
  assert.equal(declining(rows.map((r) => ({ ...r, text_id: null }))), false);
  assert.equal(declining(rows.map((r) => ({ ...r, read_on: '2026-11-09' }))), false);
  assert.equal(declining(rows.map((r) => ({ ...r, source: 'parent' }))), false);
});

test('understanding concerns need repeated recent staff evidence and weeks start on Sunday', () => {
  const rows = [check(1, '2026-11-01', 80, { comprehension: 2 }), check(2, '2026-11-05', 80, { comprehension: 1 }), check(3, '2026-11-09', 80, { comprehension: 2 })];
  assert.ok(attentionSignals(pupil, rows, '2026-11-09').some((a) => a.key === 'comprehension'));
  assert.ok(!attentionSignals(pupil, rows.slice(1), '2026-11-09').some((a) => a.key === 'comprehension'));
  assert.deepEqual(attentionWeek('2026-11-09'), { today: '2026-11-09', from: '2026-11-08', to: '2026-11-14' });
});

let db, server, base, cookie, student, token, item;
const payload = { category: 'emotional', reason: 'דאגה פנימית לצוות', priority: 'high', action: 'שיחה אישית מתוכננת', assignee: 'מחנכת', review_on: '2026-11-12', status: 'open', outcome: '' };
async function call(method, path, body, auth = cookie) {
  const res = await fetch(base + path, { method, headers: { ...(auth ? { Cookie: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json(), headers: res.headers };
}
before(async () => {
  db = await createDb(undefined);
  await db.query(`INSERT INTO users (email, role) VALUES ('followup@school.org', 'teacher')`);
  server = http.createServer(createApp(db, { devLogin: true })).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await call('POST', '/api/auth/dev', { email: 'followup@school.org' }, null);
  cookie = login.headers.get('set-cookie').split(';')[0];
  student = (await call('POST', '/api/students', { first_name: 'בדיקה', last_name: 'מעקב' })).data.id;
  token = (await call('GET', `/api/students/${student}/parent-link`)).data.token;
});
after(async () => { await new Promise((resolve) => server.close(resolve)); await db.close(); });

test('staff create a concern for any category with attribution and an immutable initial snapshot', async () => {
  const r = await call('POST', `/api/students/${student}/attention`, payload);
  assert.equal(r.status, 200);
  item = r.data.item;
  assert.equal(item.category, 'emotional');
  assert.equal(item.version, 1);
  assert.ok(item.created_by);
  const card = await call('GET', `/api/students/${student}/attention`);
  assert.equal(card.data.history.length, 1);
  assert.equal(card.data.history[0].snapshot.reason, payload.reason);
  const board = await call('GET', '/api/attention');
  assert.equal(board.data.items[0].id, item.id);
  assert.equal(board.headers.get('cache-control'), 'no-store');
});

test('parent tokens and anonymous users cannot read or mutate concerns; parent payloads never leak them', async () => {
  for (const auth of [null, `rc_session=${token}`]) {
    for (const [method, path, body] of [
      ['GET', '/api/attention'], ['GET', `/api/students/${student}/attention`],
      ['POST', `/api/students/${student}/attention`, payload], ['PUT', `/api/attention/${item.id}`, { ...payload, version: 1 }],
    ]) assert.equal((await call(method, path, body, auth)).status, 401);
  }
  const family = await call('GET', `/api/family/${token}`, undefined, null);
  assert.equal(family.status, 200);
  assert.ok(!JSON.stringify(family.data).includes(payload.reason));
  assert.equal(family.data.items, undefined);
  assert.equal((await call('GET', `/api/family/${token}/attention`, undefined, null)).status, 404);
});

test('validate dates, category, reason and closure summary without changing saved data', async () => {
  for (const bad of [{ category: 'bogus' }, { reason: '  ' }, { priority: 'urgent' }, { review_on: '2026-02-30' }, { status: 'resolved' }, { action: 'x'.repeat(2001) }]) {
    assert.equal((await call('PUT', `/api/attention/${item.id}`, { ...payload, version: 1, ...bad })).status, 400);
  }
  assert.equal((await call('GET', `/api/students/${student}/attention`)).data.history.length, 1);
});

test('updates preserve history, stale writes fail, closing and reopening are supported', async () => {
  const body = { ...payload, status: 'resolved', outcome: 'התקיימה שיחה ונקבע המשך', version: 1 };
  const updated = await call('PUT', `/api/attention/${item.id}`, body);
  assert.equal(updated.status, 200);
  assert.equal(updated.data.item.version, 2);
  assert.equal((await call('PUT', `/api/attention/${item.id}`, { ...payload, version: 1 })).status, 409);
  let history = (await call('GET', `/api/students/${student}/attention`)).data.history;
  assert.equal(history.length, 2);
  assert.equal(history[1].snapshot.status, 'open');
  assert.equal((await call('PUT', `/api/attention/${item.id}`, { ...payload, version: 2 })).status, 200);
  history = (await call('GET', `/api/students/${student}/attention`)).data.history;
  assert.equal(history.length, 3);
  // Re-running migrations leaves existing follow-up data intact.
  for (const statement of SCHEMA_FOR_TESTS) await db.query(statement);
  assert.equal((await call('GET', `/api/students/${student}/attention`)).data.history.length, 3);
});

test('inactive pupils leave the weekly board, keep their history, and cannot get a new concern', async () => {
  await call('PUT', `/api/students/${student}`, { first_name: 'בדיקה', last_name: 'מעקב', active: false });
  const board = await call('GET', '/api/attention');
  assert.equal(board.data.students.length, 0);
  assert.equal(board.data.items.length, 0);
  assert.equal((await call('POST', `/api/students/${student}/attention`, payload)).status, 400);
  assert.equal((await call('GET', `/api/students/${student}/attention`)).data.history.length, 3);
});
