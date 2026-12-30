import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { computeStats, wcpmOf } from '../server/stats.js';
import { attentionSignals } from '../server/attention.js';
import { seedConferenceData, CONFERENCE_START, CONFERENCE_END } from '../server/seed-conference.js';

const INITIAL_RE = /^[א-ת]\.$/;

async function callApi(app, method, path) {
  let status = 200;
  let body = '';
  const req = { method, url: path, headers: {}, socket: { remoteAddress: '127.0.0.1' } };
  const res = {
    headersSent: false,
    writeHead(code) { status = code; this.headersSent = true; },
    end(chunk) { body += chunk || ''; },
  };
  await app(req, res);
  return { status, json: body ? JSON.parse(body) : null };
}

test('openAccess allows direct entry to staff dashboard without login while default mode still requires auth', async () => {
  const db = await createDb();
  const protectedApp = createApp(db, { ownerEmail: 'lilach@hamaginim.school' });
  const rProtected = await callApi(protectedApp, 'GET', '/api/me');
  assert.equal(rProtected.status, 401);

  const openApp = createApp(db, { ownerEmail: 'lilach@hamaginim.school', openAccess: true });
  const rOpen = await callApi(openApp, 'GET', '/api/me');
  assert.equal(rOpen.status, 200);
  assert.equal(rOpen.json.user.role, 'owner');
  assert.equal(rOpen.json.user.open_access, true);

  const rStudents = await callApi(openApp, 'GET', '/api/students');
  assert.equal(rStudents.status, 200);
  assert.ok(Array.isArray(rStudents.json.students));
  await db.close();
});

test('conference seeder creates anonymized initials-only students from 2026-11-01 with realistic gains and 2 flat students', async () => {
  const db = await createDb(); // in-memory PGlite
  await db.query(`INSERT INTO users (email, display_name, role) VALUES
    ('lkrako@gmail.com', 'lilach krakovsky', 'owner'),
    ('tali@example.com', 'טלי ויסמן', 'teacher'),
    ('yasmin@example.com', 'יסמין לוי', 'teacher'),
    ('noa@example.com', 'נועה יחיא', 'teacher'),
    ('nora@example.com', 'נורה', 'teacher'),
    ('mayan@example.com', 'מעין אמינוב', 'teacher'),
    ('nava@example.com', 'נאוה צוקרמן', 'teacher')`);

  const summary = await seedConferenceData(db, { reset: true, endDate: CONFERENCE_END });
  assert.equal(summary.skipped, false);
  assert.equal(summary.students, 14);
  assert.ok(summary.readings > 200);

  const students = await db.query('SELECT * FROM students ORDER BY id');
  assert.equal(students.length, 14);

  let improvedCount = 0;
  let flatCount = 0;
  const endObj = new Date(2026, 11, 30);

  for (const s of students) {
    // Names strictly in Hebrew initials (e.g. "נ." "כ.")
    assert.match(s.first_name, INITIAL_RE, `first_name must be an initial: ${s.first_name}`);
    assert.match(s.last_name, INITIAL_RE, `last_name must be an initial: ${s.last_name}`);

    const rawReadings = await db.query('SELECT * FROM readings WHERE student_id = $1 ORDER BY read_on, id', [s.id]);
    assert.ok(rawReadings.length >= 10, `student ${s.first_name} ${s.last_name} should have rich history`);
    for (const r of rawReadings) {
      assert.ok(r.read_on >= CONFERENCE_START, `reading ${r.read_on} precedes 2026-11-01`);
      assert.ok(r.read_on <= CONFERENCE_END, `reading ${r.read_on} exceeds ${CONFERENCE_END}`);
    }

    const readings = rawReadings.map((r) => ({ ...r, wcpm: wcpmOf(r) }));
    const stats = computeStats(readings, s, endObj);
    assert.ok(stats.wcpm_series.length >= 5);
    assert.ok(stats.wcpm_change !== null);

    if (stats.wcpm_change >= 4 && stats.wcpm_change <= 16) {
      improvedCount++;
    } else if (stats.wcpm_change >= -1 && stats.wcpm_change <= 1) {
      flatCount++;
      const signals = attentionSignals(s, readings, CONFERENCE_END);
      assert.ok(signals.length >= 1, `flat student ${s.first_name} ${s.last_name} should trigger an attention signal`);
    } else {
      assert.fail(`Unexpected wcpm_change ${stats.wcpm_change} for ${s.first_name} ${s.last_name}`);
    }
  }

  assert.equal(improvedCount, 12, 'expected 12 students with realistic positive improvement');
  assert.equal(flatCount, 2, 'expected exactly 2 students with no real improvement yet');

  // Verify attention items, practice words/sessions, visits, and certificates all populated
  const counts = await db.one(`SELECT
    (SELECT count(*)::int FROM attention_items) AS attention,
    (SELECT count(*)::int FROM attention_items WHERE status = 'resolved') AS resolved,
    (SELECT count(*)::int FROM practice_words) AS pwords,
    (SELECT count(*)::int FROM practice_sessions) AS psessions,
    (SELECT count(*)::int FROM issued_certificates) AS certs,
    (SELECT count(*)::int FROM family_visits) AS visits`);
  assert.equal(counts.attention, 6);
  assert.equal(counts.resolved, 2);
  assert.ok(counts.pwords >= 50);
  assert.ok(counts.psessions >= 50);
  assert.equal(counts.certs, 6);
  assert.ok(counts.visits >= 40);

  // Re-running without reset is a safe no-op
  const again = await seedConferenceData(db, { reset: false, endDate: CONFERENCE_END });
  assert.equal(again.skipped, true);

  await db.close();
});
