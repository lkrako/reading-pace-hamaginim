import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let server, base, db;

before(async () => {
  db = await createDb(undefined); // in-memory PGlite
  await db.query(`INSERT INTO users (email, display_name, role) VALUES
    ('boss@school.org', 'Boss', 'admin'), ('teach@school.org', 'Teacher', 'teacher')`);
  server = http.createServer(createApp(db, { devLogin: true })).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

async function call(method, path, { body, cookie } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}
async function login(email) {
  const r = await call('POST', '/api/auth/dev', { body: { email } });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}
const reading = (extra = {}) => ({ read_on: '2026-11-01', listener_type: 'parent', minutes: 10, ...extra });

let admin, teacher, kidA, kidB, tokenA, tokenB;

test('staff with granted emails can log in; others cannot', async () => {
  admin = await login('boss@school.org');
  teacher = await login('TEACH@school.org'); // case-insensitive
  assert.equal((await call('POST', '/api/auth/dev', { body: { email: 'stranger@gmail.com' } })).status, 403);
});

test('teacher creates students; each gets a random link without the name', async () => {
  kidA = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'נועה', last_name: 'כהן', notes: 'secret staff note' } })).data.id;
  kidB = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'איתי', last_name: 'לוי' } })).data.id;
  tokenA = (await call('GET', `/api/students/${kidA}/parent-link`, { cookie: teacher })).data.token;
  tokenB = (await call('GET', `/api/students/${kidB}/parent-link`, { cookie: teacher })).data.token;
  assert.match(tokenA, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(tokenA, tokenB);
});

test('anonymous users cannot reach any staff endpoint', async () => {
  for (const [m, p] of [['GET', '/api/students'], ['GET', `/api/students/${kidA}`], ['GET', `/api/students/${kidA}/parent-link`],
    ['POST', `/api/students/${kidA}/readings`], ['GET', '/api/users'], ['DELETE', `/api/students/${kidA}`]]) {
    assert.equal((await call(m, p, { body: m === 'GET' ? undefined : reading() })).status, 401, `${m} ${p}`);
  }
});

test('the parent link shows only that child, without staff notes or the token', async () => {
  const r = await call('GET', `/api/family/${tokenA}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.student.id, kidA);
  assert.equal(r.data.student.notes, undefined);
  assert.equal(r.data.student.access_token, undefined);
  assert.ok(!JSON.stringify(r.data).includes('secret staff note'));
});

test('parents can add readings only to their own child', async () => {
  const add = await call('POST', `/api/family/${tokenA}/readings`, { body: reading({ enjoyment: 5 }) });
  assert.equal(add.status, 200);
  assert.equal(add.data.reading.student_id, kidA);
  assert.equal(add.data.reading.enjoyment, 5);
  // A student_id in the body is ignored – the token decides the student.
  const sneaky = await call('POST', `/api/family/${tokenA}/readings`, { body: reading({ student_id: kidB }) });
  assert.equal(sneaky.data.reading.student_id, kidA);
  assert.equal((await call('GET', `/api/family/${tokenB}`)).data.readings.length, 0);
});

test("a parent cannot delete another child's reading or a staff reading", async () => {
  const bReading = (await call('POST', `/api/family/${tokenB}/readings`, { body: reading() })).data.reading.id;
  assert.equal((await call('DELETE', `/api/family/${tokenA}/readings/${bReading}`)).status, 404);
  const staffReading = (await call('POST', `/api/students/${kidA}/readings`, { cookie: teacher, body: reading({ listener_type: 'homeroom' }) })).data.reading.id;
  assert.equal((await call('DELETE', `/api/family/${tokenA}/readings/${staffReading}`)).status, 404);
  const own = (await call('POST', `/api/family/${tokenA}/readings`, { body: reading() })).data.reading.id;
  assert.equal((await call('DELETE', `/api/family/${tokenA}/readings/${own}`)).status, 200);
});

test('a parent link does not grant staff access', async () => {
  assert.equal((await call('GET', `/api/students/${kidB}`, { cookie: `rc_session=${tokenA}` })).status, 401);
});

test('invalid / guessed tokens are rejected', async () => {
  assert.equal((await call('GET', '/api/family/abc')).status, 404);
  assert.equal((await call('GET', `/api/family/${'A'.repeat(32)}`)).status, 404);
});

test('regenerating a link revokes the old one immediately', async () => {
  const fresh = (await call('POST', `/api/students/${kidA}/parent-link`, { cookie: teacher })).data.token;
  assert.notEqual(fresh, tokenA);
  assert.equal((await call('GET', `/api/family/${tokenA}`)).status, 404);
  assert.equal((await call('GET', `/api/family/${fresh}`)).status, 200);
  tokenA = fresh;
});

test('deactivating a student disables the parent link', async () => {
  await call('PUT', `/api/students/${kidB}`, { cookie: teacher, body: { first_name: 'איתי', last_name: 'לוי', active: false } });
  assert.equal((await call('GET', `/api/family/${tokenB}`)).status, 404);
});

test('staff see every card; only admins manage users and delete students', async () => {
  assert.equal((await call('GET', '/api/students', { cookie: teacher })).data.students.length, 2);
  assert.equal((await call('GET', `/api/students/${kidB}`, { cookie: teacher })).status, 200);
  assert.equal((await call('GET', '/api/students', { cookie: teacher })).data.students[0].access_token, undefined);
  assert.equal((await call('GET', '/api/users', { cookie: teacher })).status, 403);
  assert.equal((await call('DELETE', `/api/students/${kidB}`, { cookie: teacher })).status, 403);
  assert.equal((await call('GET', '/api/users', { cookie: admin })).status, 200);
});

test('form posts (non-JSON) are refused (CSRF protection)', async () => {
  const res = await fetch(`${base}/api/students/${kidA}/readings`, {
    method: 'POST', headers: { Cookie: teacher, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'minutes=5',
  });
  assert.equal(res.status, 415);
});

test('logout invalidates the session', async () => {
  await call('POST', '/api/logout', { cookie: teacher });
  assert.equal((await call('GET', '/api/students', { cookie: teacher })).status, 401);
});

test('parent link: family listeners only, and no pace/fluency/comprehension', async () => {
  for (const t of ['homeroom', 'principal', 'aide', 'teacher', 'sibling']) {
    assert.equal((await call('POST', `/api/family/${tokenA}/readings`, { body: reading({ listener_type: t }) })).status, 400, t);
  }
  const r = (await call('POST', `/api/family/${tokenA}/readings`, {
    body: reading({ listener_type: 'grandparent', timed_words: 80, errors: 2, fluency: 6, comprehension: 6, enjoyment: 4 }),
  })).data.reading;
  assert.equal(r.timed_words, null);
  assert.equal(r.wcpm, null);
  assert.equal(r.fluency, null);
  assert.equal(r.comprehension, null);
  assert.equal(r.enjoyment, 4);
  assert.equal((await call('POST', `/api/family/${tokenA}/readings`, { body: reading({ enjoyment: 6 }) })).status, 400);
});

test('school staff readings record pace, 6-level fluency & comprehension; families see only the pace', async () => {
  const admin2 = await login('boss@school.org');
  const r = (await call('POST', `/api/students/${kidA}/readings`, {
    cookie: admin2, body: reading({ listener_type: 'language_coord', timed_words: 63, errors: 3, fluency: 6, comprehension: 5, enjoyment: 5, notes: 'staff only' }),
  })).data.reading;
  assert.equal(r.wcpm, 60);
  assert.equal(r.fluency, 6);
  assert.equal((await call('POST', `/api/students/${kidA}/readings`, { cookie: admin2, body: reading({ listener_type: 'homeroom', fluency: 7 }) })).status, 400);
  // Staff logging a family reading: assessments are dropped.
  const fam = (await call('POST', `/api/students/${kidA}/readings`, { cookie: admin2, body: reading({ listener_type: 'uncle', fluency: 3 }) })).data.reading;
  assert.equal(fam.fluency, null);
  const seen = (await call('GET', `/api/family/${tokenA}`)).data.readings.find((x) => x.id === r.id);
  assert.equal(seen.wcpm, 60);
  assert.equal(seen.notes, undefined);
  assert.equal(seen.fluency, undefined);
  assert.equal(seen.comprehension, undefined);
});

test('sharing: a parent uploads an image and gets a separate link that shows only the picture', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  const image = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  const r = await call('POST', `/api/family/${tokenA}/share`, { body: { image, title: 'ההתקדמות של נועה' } });
  assert.equal(r.status, 200);
  assert.match(r.data.url, /\/s\/[A-Za-z0-9_-]{22}$/);
  assert.ok(!r.data.url.includes(tokenA), 'share link must not contain the parent token');

  const img = await fetch(`${base}/api/share/${r.data.id}.jpg`);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), jpeg);

  const page = await (await fetch(`${base}/api/share-page/${r.data.id}`)).text();
  assert.match(page, /og:image" content="http:\/\/[^"]+\/api\/share\/[A-Za-z0-9_-]{22}\.jpg"/);
  assert.ok(!page.includes(tokenA));
  assert.ok(page.includes('ההתקדמות של נועה'));

  // Not an image / wrong token / missing share
  assert.equal((await call('POST', `/api/family/${tokenA}/share`, { body: { image: 'data:image/jpeg;base64,AAAA' } })).status, 400);
  assert.equal((await call('POST', `/api/family/${'B'.repeat(32)}/share`, { body: { image } })).status, 404);
  assert.equal((await fetch(`${base}/api/share-page/${'x'.repeat(22)}`)).status, 404);
});

test('share titles are HTML-escaped on the public page', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const r = await call('POST', `/api/family/${tokenA}/share`, { body: { image: `data:image/jpeg;base64,${jpeg.toString('base64')}`, title: '<script>alert(1)</script>' } });
  const page = await (await fetch(`${base}/api/share-page/${r.data.id}`)).text();
  assert.ok(!page.includes('<script>alert'));
  assert.ok(page.includes('&lt;script&gt;'));
});

test('automatic reading check (prototype): saved for school staff only, sanitized, hidden from parents', async () => {
  const staff = await login('boss@school.org');
  const assessment = { engine: 'webspeech', text_words: 80, corrections: 2, transcript: 'SHOULD NOT BE STORED',
    auto: { words: 50, errors: 1, seconds: 60 }, final: { words: 50, errors: 3, seconds: 60 } };
  const r = (await call('POST', `/api/students/${kidA}/readings`, { cookie: staff, body: reading({
    listener_type: 'homeroom', timed_words: 50, timed_seconds: 60, errors: 3, auto_assessment: JSON.stringify(assessment),
  }) })).data.reading;
  const saved = JSON.parse(r.auto_assessment);
  assert.equal(saved.corrections, 2);
  assert.equal(saved.auto.errors, 1);
  assert.equal(saved.final.errors, 3);
  assert.equal(saved.transcript, undefined);
  const fam = (await call('POST', `/api/students/${kidA}/readings`, { cookie: staff, body: reading({ listener_type: 'parent', auto_assessment: assessment }) })).data.reading;
  assert.equal(fam.auto_assessment, null);
  const seen = (await call('GET', `/api/family/${tokenA}`)).data.readings.find((x) => x.id === r.id);
  assert.equal(seen.auto_assessment, undefined);
});
