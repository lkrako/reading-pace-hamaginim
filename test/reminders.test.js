import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { sendDailyReminders, israelClock, parseSubscription } from '../server/reminders.js';

let server, base, db, sent, teacher, kidA, kidB, tokenA, tokenB;
const sender = async (row, payload) => {
  if (row.endpoint.includes('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
  sent.push({ endpoint: row.endpoint, payload });
};
const sub = (id) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: 'BPx1-aaa_bbb', auth: 'abc_DEF-123' } });

// 2026-11-10 is in Israel winter time (UTC+2): 17:30 UTC = 19:30 in Israel, 15:00 UTC = 17:00.
const EVENING = new Date('2026-11-10T17:30:00Z');
const AFTERNOON = new Date('2026-11-10T15:00:00Z');
const TODAY = '2026-11-10';

before(async () => {
  db = await createDb(undefined);
  await db.query(`INSERT INTO users (email, role) VALUES ('teach@school.org', 'teacher')`);
  server = http.createServer(createApp(db, { devLogin: true, pushSender: sender, cronSecret: 's3cret' })).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

async function call(method, path, { body, cookie, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}

test('setup: two students with parent links', async () => {
  const r = await call('POST', '/api/auth/dev', { body: { email: 'teach@school.org' } });
  teacher = r.headers.get('set-cookie').split(';')[0];
  kidA = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'נועה', last_name: 'כהן', gender: 'f' } })).data.id;
  kidB = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'איתי', last_name: 'לוי', gender: 'm' } })).data.id;
  tokenA = (await call('GET', `/api/students/${kidA}/parent-link`, { cookie: teacher })).data.token;
  tokenB = (await call('GET', `/api/students/${kidB}/parent-link`, { cookie: teacher })).data.token;
});

test('only real push-service endpoints are accepted', () => {
  assert.ok(parseSubscription(sub('x')));
  assert.ok(parseSubscription({ ...sub('x'), endpoint: 'https://web.push.apple.com/abc' }));
  assert.equal(parseSubscription({ ...sub('x'), endpoint: 'https://evil.example.com/fcm.googleapis.com' }), null);
  assert.equal(parseSubscription({ ...sub('x'), endpoint: 'http://fcm.googleapis.com/x' }), null);
  assert.equal(parseSubscription({ ...sub('x'), keys: { p256dh: '<script>', auth: 'a' } }), null);
});

test('a family device subscribes through its own link only', async () => {
  assert.equal((await call('POST', `/api/family/${tokenA}/push/subscribe`, { body: { subscription: { ...sub('a'), endpoint: 'https://127.0.0.1/x' } } })).status, 400);
  assert.equal((await call('POST', `/api/family/${'x'.repeat(32)}/push/subscribe`, { body: { subscription: sub('a') } })).status, 404);
  assert.equal((await call('POST', `/api/family/${tokenA}/push/subscribe`, { body: { subscription: sub('a') } })).status, 200);
  assert.equal((await call('POST', `/api/family/${tokenA}/push/subscribe`, { body: { subscription: sub('a2') } })).status, 200);
  assert.equal((await call('POST', `/api/family/${tokenB}/push/subscribe`, { body: { subscription: sub('b') } })).status, 200);
  const st = await call('POST', `/api/family/${tokenA}/push/status`, { body: { endpoint: sub('a').endpoint } });
  assert.deepEqual([st.data.enabled, st.data.subscribed], [true, true]);
  assert.match(st.data.schedule, /שבת ב-20:00/);
  // Another child's device isn't reported as subscribed on this link.
  assert.equal((await call('POST', `/api/family/${tokenA}/push/status`, { body: { endpoint: sub('b').endpoint } })).data.subscribed, false);
});

test('the cron endpoint requires the secret', async () => {
  assert.equal((await call('GET', '/api/cron/reminders')).status, 401);
  assert.equal((await call('GET', '/api/cron/reminders', { headers: { Authorization: 'Bearer nope!!' } })).status, 401);
  assert.equal((await call('GET', '/api/cron/reminders', { headers: { Authorization: 'Bearer s3cret' } })).status, 200);
});

test('nothing is sent before 19:00 Israel time', async () => {
  sent = [];
  assert.deepEqual(israelClock(AFTERNOON), { date: TODAY, hour: 17, weekday: 2 }); // Tuesday
  const r = await sendDailyReminders(db, sender, { now: AFTERNOON });
  assert.equal(r.sent, 0);
  assert.equal(sent.length, 0);
});

test('at 19:00: reminds only families with no home reading today, once per device per day', async () => {
  // Noa read to grandma today -> no reminder. Itay read only at school today -> still reminded.
  await call('POST', `/api/family/${tokenA}/readings`, { body: { read_on: TODAY, listener_type: 'grandparent', minutes: 10 } });
  await call('POST', `/api/students/${kidB}/readings`, { cookie: teacher, body: { read_on: TODAY, listener_type: 'homeroom', minutes: 10 } });
  sent = [];
  const r = await sendDailyReminders(db, sender, { now: EVENING });
  assert.equal(r.sent, 1);
  assert.equal(sent[0].endpoint, sub('b').endpoint);
  assert.match(sent[0].payload.title, /איתי קורא/);
  assert.equal(sent[0].payload.url, `/p/${tokenB}#add`);
  // A second cron run the same evening sends nothing more.
  sent = [];
  assert.equal((await sendDailyReminders(db, sender, { now: new Date('2026-11-10T18:10:00Z') })).sent, 0);
  // Next evening, both families (no readings yet) get it, on every registered device.
  const r2 = await sendDailyReminders(db, sender, { now: new Date('2026-11-11T17:05:00Z') });
  assert.equal(r2.sent, 3);
});

test('no reminder on Friday; on Saturday only from 20:00', async () => {
  sent = [];
  // Friday 2026-11-13, 19:30 and 21:30 Israel time.
  assert.equal(israelClock(new Date('2026-11-13T17:30:00Z')).weekday, 5);
  assert.equal((await sendDailyReminders(db, sender, { now: new Date('2026-11-13T17:30:00Z') })).sent, 0);
  assert.equal((await sendDailyReminders(db, sender, { now: new Date('2026-11-13T19:30:00Z') })).sent, 0);
  // Saturday 2026-11-14: 19:30 is too early, 20:10 sends.
  assert.equal((await sendDailyReminders(db, sender, { now: new Date('2026-11-14T17:30:00Z') })).sent, 0);
  assert.equal((await sendDailyReminders(db, sender, { now: new Date('2026-11-14T18:10:00Z') })).sent, 3);
  // Summer Saturday (UTC+3): the 17:00 UTC cron run is 20:00 in Israel.
  assert.deepEqual(israelClock(new Date('2027-06-05T17:05:00Z')), { date: '2027-06-05', hour: 20, weekday: 6 });
  assert.equal(sent.length, 3);
});

test('expired devices are removed; regenerating the link drops its devices', async () => {
  await call('POST', `/api/family/${tokenA}/push/subscribe`, { body: { subscription: sub('gone') } });
  const r = await sendDailyReminders(db, sender, { now: new Date('2026-11-12T17:05:00Z') });
  assert.equal(r.removed, 1);
  assert.equal((await db.one(`SELECT count(*)::int AS n FROM push_subscriptions WHERE endpoint LIKE '%gone'`)).n, 0);
  await call('POST', `/api/students/${kidA}/parent-link`, { cookie: teacher });
  assert.equal((await db.one('SELECT count(*)::int AS n FROM push_subscriptions WHERE student_id = $1', [kidA])).n, 0);
});

test('unsubscribe removes only this link\'s registration', async () => {
  assert.equal((await call('POST', `/api/family/${tokenB}/push/unsubscribe`, { body: { endpoint: sub('b').endpoint } })).status, 200);
  assert.equal((await db.one('SELECT count(*)::int AS n FROM push_subscriptions WHERE student_id = $1', [kidB])).n, 0);
});
