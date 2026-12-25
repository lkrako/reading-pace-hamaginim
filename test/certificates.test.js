import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import {
  DEFAULT_SIGNER_NAME,
  DEFAULT_SIGNER_TITLE,
  DEFAULT_SCHOOL_LINE,
  resolvePeriod,
  defaultAwardDate,
  formatAwardDateLine,
  formatRangeHebrew,
  evaluateStudentOpportunities,
  buildCertificateModel,
} from '../public/certificates.js';

// ---------- Pure computation tests ----------

test('resolvePeriod handles Israeli Sunday-to-Saturday weeks and date formatting', () => {
  // 2026-11-26 is Thursday
  const thisWeek = resolvePeriod('this_week', '2026-11-26');
  assert.equal(thisWeek.from, '2026-11-22'); // Sunday
  assert.equal(thisWeek.to, '2026-11-26');

  const lastWeek = resolvePeriod('last_week', '2026-11-26');
  assert.equal(lastWeek.from, '2026-11-15');
  assert.equal(lastWeek.to, '2026-11-21');

  assert.equal(defaultAwardDate('2026-11-26'), '2026-11-27'); // Friday
  assert.equal(defaultAwardDate('2026-11-27'), '2026-11-27'); // already Friday
  assert.equal(formatAwardDateLine('2026-11-27'), 'יום שישי | 27.11.2026');
  assert.equal(formatRangeHebrew('2026-11-22', '2026-11-26'), '22–26.11.2026');
});

test('evaluateStudentOpportunities discovers diverse achievement opportunities for an active reader', () => {
  const today = '2026-11-26';
  const period = resolvePeriod('this_week', today);
  const student = {
    id: 1,
    first_name: 'נועה',
    last_name: 'כהן',
    gender: 'f',
    class_name: 'ב2',
    weekly_minutes_goal: 50,
    wcpm_goal: 60,
  };
  const readings = [
    { id: 1, read_on: '2026-11-10', listener_type: 'homeroom', minutes: 10, timed_words: 50, timed_seconds: 60, errors: 5, wcpm: 45, fluency: 4, comprehension: 4, book_title: 'סיפור ראשון' },
    { id: 2, read_on: '2026-11-22', listener_type: 'parent', listener_name: 'אמא', minutes: 20, enjoyment: 5, book_title: 'הנסיך הקטן' },
    { id: 3, read_on: '2026-11-23', listener_type: 'grandparent', listener_name: 'סבתא', minutes: 15, enjoyment: 5, book_title: 'הנסיך הקטן' },
    { id: 4, read_on: '2026-11-24', listener_type: 'homeroom', minutes: 15, timed_words: 66, timed_seconds: 60, errors: 2, wcpm: 64, fluency: 5, comprehension: 5, book_title: 'דינוזאורים' },
    { id: 5, read_on: '2026-11-25', listener_type: 'parent', listener_name: 'אבא', minutes: 15, enjoyment: 4, book_title: 'אגדות יער' },
  ];
  const practiceSessions = [
    { id: 1, played_on: '2026-11-23', points: 40, game_type: 'builder' },
    { id: 2, played_on: '2026-11-24', points: 45, game_type: 'fluency_grid' },
  ];
  const res = evaluateStudentOpportunities({
    student,
    readings,
    stats: { wcpm_series: [{ date: '2026-11-10', wcpm: 45 }, { date: '2026-11-24', wcpm: 64 }] },
    practiceSessions,
    practiceWordsSummary: { active_count: 3, mastered_count: 2 },
    issuedCertificates: [],
    period,
    todayIso: today,
  });

  const keys = new Set(res.opportunities.map((o) => o.key));
  for (const expected of [
    'weekly_goal',
    'pace_growth',
    'consistency_streak',
    'accuracy_fluency',
    'reading_volume',
    'word_practice',
    'family_reading',
    'book_explorer',
    'stickers_milestone',
    'periodic_summary',
  ]) {
    assert.ok(keys.has(expected), `expected opportunity ${expected} to be detected`);
  }
  assert.equal(res.recommended.key, 'weekly_goal');
  assert.equal(res.eligibleRecommended, true);

  // Freshness rotation: if weekly_goal was issued 5 days ago, another opportunity rises to #1.
  const rotated = evaluateStudentOpportunities({
    student,
    readings,
    stats: { wcpm_series: [{ date: '2026-11-10', wcpm: 45 }, { date: '2026-11-24', wcpm: 64 }] },
    practiceSessions,
    practiceWordsSummary: { active_count: 3, mastered_count: 2 },
    issuedCertificates: [{ opportunity_key: 'weekly_goal', award_date: '2026-11-21' }],
    period,
    todayIso: today,
  });
  assert.notEqual(rotated.recommended.key, 'weekly_goal');
  assert.equal(rotated.opportunities.find((o) => o.key === 'weekly_goal').recentlyIssued, true);
});

test('evaluateStudentOpportunities provides respectful encouragement and gendered Hebrew phrasing', () => {
  const today = '2026-11-26';
  const period = resolvePeriod('this_week', today);

  const girlNoReports = evaluateStudentOpportunities({
    student: { id: 2, first_name: 'מאיה', last_name: 'לוי', gender: 'f', weekly_minutes_goal: 60 },
    readings: [],
    period,
    todayIso: today,
  });
  assert.equal(girlNoReports.recommended.key, 'encouragement');
  assert.equal(girlNoReports.hasRealActivity, false);
  assert.ok(girlNoReports.recommended.emptyState.sub.includes('אינו מעיד'));
  assert.ok(girlNoReports.recommended.encouragement.includes('תקראי'));

  const boyShortReading = evaluateStudentOpportunities({
    student: { id: 3, first_name: 'עומר', last_name: 'דוד', gender: 'm', weekly_minutes_goal: 60 },
    readings: [{ id: 1, read_on: '2026-11-24', listener_type: 'parent', minutes: 10 }],
    period,
    todayIso: today,
  });
  assert.equal(boyShortReading.recommended.key, 'periodic_summary');
  assert.ok(boyShortReading.recommended.encouragement.includes('תקרא יותר'));
});

test('buildCertificateModel produces complete Hamaginim template payload and respects overrides', () => {
  const today = '2026-11-26';
  const period = resolvePeriod('this_week', today);
  const student = { id: 4, first_name: 'איתי', last_name: 'בר', gender: 'm', class_name: 'ג1', weekly_minutes_goal: 40 };
  const ev = evaluateStudentOpportunities({
    student,
    readings: [
      { id: 1, read_on: '2026-11-22', listener_type: 'parent', minutes: 20 },
      { id: 2, read_on: '2026-11-24', listener_type: 'parent', minutes: 25 },
    ],
    period,
    todayIso: today,
  });
  const model = buildCertificateModel({
    student,
    opportunity: ev.recommended,
    period,
    todayIso: today,
    overrides: { subtitle: 'לסיום השבוע השני בתכנית ״בקצב הקריאה״' },
  });
  assert.equal(model.schoolLine, DEFAULT_SCHOOL_LINE);
  assert.equal(model.signerName, DEFAULT_SIGNER_NAME);
  assert.equal(model.signerTitle, DEFAULT_SIGNER_TITLE);
  assert.equal(model.studentName, 'איתי בר');
  assert.equal(model.awardDateLine, 'יום שישי | 27.11.2026');
  assert.equal(model.subtitle, 'לסיום השבוע השני בתכנית ״בקצב הקריאה״');
  assert.equal(model.stats.length, 3);
  assert.equal(model.stats[1].major, true);
  assert.ok(model.footnote.includes('22–26.11.2026'));
});

// ---------- API integration tests ----------

let server, base, db, teacher, kidA, kidB, tokenA;

before(async () => {
  db = await createDb(undefined);
  await db.query(`INSERT INTO users (email, display_name, role) VALUES ('teach@school.org', 'מורה', 'teacher')`);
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

test('certificates endpoints require staff authentication', async () => {
  const loginRes = await call('POST', '/api/auth/dev', { body: { email: 'teach@school.org' } });
  teacher = loginRes.headers.get('set-cookie').split(';')[0];

  kidA = (await call('POST', '/api/students', {
    cookie: teacher,
    body: { first_name: 'דנה', last_name: 'לוי', gender: 'f', class_name: 'ב1', weekly_minutes_goal: 50, notes: 'private note' },
  })).data.id;
  kidB = (await call('POST', '/api/students', {
    cookie: teacher,
    body: { first_name: 'תומר', last_name: 'כהן', gender: 'm', class_name: 'ב1', active: false },
  })).data.id;
  await call('PUT', `/api/students/${kidB}`, {
    cookie: teacher,
    body: { first_name: 'תומר', last_name: 'כהן', gender: 'm', class_name: 'ב1', active: false },
  });
  tokenA = (await call('GET', `/api/students/${kidA}/parent-link`, { cookie: teacher })).data.token;

  assert.equal((await call('GET', '/api/certificates/data')).status, 401);
  assert.equal((await call('GET', `/api/students/${kidA}/certificates`)).status, 401);
  assert.equal((await call('POST', '/api/certificates/issued', { body: {} })).status, 401);
  assert.equal((await call('DELETE', '/api/certificates/issued/1')).status, 401);
  assert.equal((await call('GET', '/api/certificates/data', { cookie: `rc_session=${tokenA}` })).status, 401);
});

test('staff can fetch certificate candidates, record issued certificates in batch, and delete entries', async () => {
  await call('POST', `/api/students/${kidA}/readings`, {
    cookie: teacher,
    body: { read_on: '2026-11-24', listener_type: 'parent', minutes: 35, book_title: 'ספר נהדר' },
  });

  const beforeData = await call('GET', '/api/certificates/data', { cookie: teacher });
  assert.equal(beforeData.status, 200);
  // Only active students returned, never tokens or private staff notes.
  assert.equal(beforeData.data.students.length, 1);
  assert.equal(beforeData.data.students[0].id, kidA);
  assert.equal(beforeData.data.students[0].access_token, undefined);
  assert.equal(beforeData.data.students[0].notes, undefined);
  assert.equal(beforeData.data.students[0].readings.length, 1);

  // Validation checks
  const badDate = await call('POST', '/api/certificates/issued', {
    cookie: teacher,
    body: { student_id: kidA, opportunity_key: 'weekly_goal', title: 'תעודת הוקרה', subtitle: 'שבוע', award_date: 'not-a-date' },
  });
  assert.equal(badDate.status, 400);

  // Record a batch issuance
  const createRes = await call('POST', '/api/certificates/issued', {
    cookie: teacher,
    body: {
      items: [{
        student_id: kidA,
        opportunity_key: 'periodic_summary',
        title: 'תעודת הוקרה',
        subtitle: 'לסיכום השבוע בתכנית ״בקצב הקריאה״',
        period_from: '2026-11-22',
        period_to: '2026-11-26',
        award_date: '2026-11-27',
        summary: '35 דק׳ · 1 מפגש',
      }],
    },
  });
  assert.equal(createRes.status, 200);
  assert.equal(createRes.data.items.length, 1);
  const certId = createRes.data.items[0].id;

  const studentCerts = await call('GET', `/api/students/${kidA}/certificates`, { cookie: teacher });
  assert.equal(studentCerts.status, 200);
  assert.equal(studentCerts.data.items.length, 1);
  assert.equal(studentCerts.data.items[0].opportunity_key, 'periodic_summary');

  // Parent payload still never leaks staff notes or internal certificate logs
  const fam = await call('GET', `/api/family/${tokenA}`);
  assert.equal(fam.status, 200);
  assert.ok(!JSON.stringify(fam.data).includes('private note'));

  // Delete entry
  const delRes = await call('DELETE', `/api/certificates/issued/${certId}`, { cookie: teacher });
  assert.equal(delRes.status, 200);
  const afterDel = await call('GET', `/api/students/${kidA}/certificates`, { cookie: teacher });
  assert.equal(afterDel.data.items.length, 0);
});
