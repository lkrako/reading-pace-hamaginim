import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { attentionSignals } from '../server/attention.js';
import {
  extractGradeLetter,
  gradeNormFor,
  classifyAgainstNorm,
  suggestComprehensionLevel,
  generateComprehensionQuestions,
  analyzeErrorProfile,
  buildFourDimProfile,
  classifyInstructionalGroup,
  computeAttentionImpact,
  buildParentReportSummary,
} from '../public/pedagogy.js';

// ---------- Pure unit tests ----------

test('gradeNormFor parses Hebrew grades א-ו from grade or class_name and classifies WCPM', () => {
  assert.equal(extractGradeLetter({ grade: 'ב׳' }), 'ב');
  assert.equal(extractGradeLetter({ class_name: 'כיתה ד2' }), 'ד');
  assert.equal(extractGradeLetter({ grade: null, class_name: 'א1' }), 'א');
  assert.equal(extractGradeLetter({ grade: '', class_name: '' }), null);

  const normB = gradeNormFor({ class_name: 'ב2' });
  assert.equal(normB.min, 45);
  assert.equal(normB.max, 75);
  assert.equal(classifyAgainstNorm(35, normB).status, 'below');
  assert.equal(classifyAgainstNorm(60, normB).status, 'in_range');
  assert.equal(classifyAgainstNorm(82, normB).status, 'above');
});

test('analyzeErrorProfile extracts breakdown, recurring vowels, confusable letters, and challenging words', () => {
  // Indices: 0:בֵּית  1:כֶּלֶב  2:דְּבַשׁ  3:רֶגֶל  4:סִפּוּר  5:מְשַׂחֲקִים  6:בֵּית  7:כֻּלָּם
  const content = 'בֵּית כֶּלֶב דְּבַשׁ רֶגֶל סִפּוּר מְשַׂחֲקִים בֵּית כֻּלָּם';
  const profile = analyzeErrorProfile([
    {
      id: 1,
      read_on: '2026-10-01',
      text_id: 10,
      text_title: 'סיפור בגן',
      content,
      reading_marks: JSON.stringify({
        end: 6, // index 7 is unread and must be ignored
        marks: [
          { t: 'v', i: 0, c: 0 }, // בֵּ (tsere + ב)
          { t: 'v', i: 1, c: 0 }, // כֶּ (segol + כ) -> ב/כ pair!
          { t: 'v', i: 2, c: 0 }, // דְּ (shva + ד)
          { t: 'v', i: 3, c: 0 }, // רֶ (segol + ר) -> ד/ר pair!
          { t: 'w', i: 6 },       // בֵּית repeated!
          { t: 'p', i: 4, j: 5 }, // phrase error
          { t: 'v', i: 7, c: 0 }, // past end -> ignored
        ],
      }),
    },
    {
      id: 2,
      read_on: '2026-11-01',
      text_id: 10,
      text_title: 'סיפור בגן',
      content,
      reading_marks: JSON.stringify({
        end: null,
        marks: [
          { t: 'v', i: 4, c: 2 }, // וּ (shuruq in סִפּוּר)
          { t: 'v', i: 7, c: 0 }, // כֻּ (qubuts in כֻּלָּם)
          { t: 'w', i: 0 },       // בֵּית 3rd time!
        ],
      }),
    },
  ]);

  assert.equal(profile.counts.marked_readings, 2);
  assert.equal(profile.counts.word, 2);
  assert.equal(profile.counts.phrase, 1);
  assert.equal(profile.counts.vowel, 6);
  assert.equal(profile.counts.total, 9);

  // Tsere/Segol is top vowel family (3 occurrences: בֵּ, כֶּ, רֶ)
  const tsereSegol = profile.recurring_vowels.find((v) => v.key === 'tsere_segol');
  assert.ok(tsereSegol);
  assert.equal(tsereSegol.count, 3);
  const qubutsShuruq = profile.recurring_vowels.find((v) => v.key === 'qubuts_shuruq');
  assert.ok(qubutsShuruq);
  assert.equal(qubutsShuruq.count, 2);

  // Confusable pairs ב/כ and ד/ר both detected with both_present=true
  const betKaf = profile.confusable_pairs.find((p) => p.key === 'bet_kaf');
  assert.ok(betKaf && betKaf.both_present);
  const daletResh = profile.confusable_pairs.find((p) => p.key === 'dalet_resh');
  assert.ok(daletResh && daletResh.both_present);

  // בֵּית is the top recurring word (3 times across 2 readings)
  assert.equal(profile.challenging_words[0].plain, 'בית');
  assert.equal(profile.challenging_words[0].count, 3);
  assert.equal(profile.challenging_words[0].readings_count, 2);
});

test('suggestComprehensionLevel calibrates 1-6 scores fairly across literal and higher-order questions', () => {
  const qs = [
    { type: 'literal', question: 'מי הדמות?' },
    { type: 'inferential', question: 'מדוע היא שמחה?' },
    { type: 'evaluative', question: 'מה דעתך על ההחלטה?' },
  ];
  assert.equal(suggestComprehensionLevel(qs, [null, null, null]), null);
  assert.equal(suggestComprehensionLevel(qs, ['miss', 'miss', 'miss']).level, 1);
  assert.equal(suggestComprehensionLevel(qs, ['full', 'miss', 'miss']).level, 2);
  assert.equal(suggestComprehensionLevel(qs, ['full', 'partial', 'partial']).level, 4);
  assert.equal(suggestComprehensionLevel(qs, ['full', 'full', 'partial']).level, 5);
  assert.equal(suggestComprehensionLevel(qs, ['full', 'full', 'full']).level, 6);
});

test('generateComprehensionQuestions builds 4 tailored Hebrew questions across all 3 levels', () => {
  const story = 'בְּבֵית הַקָּפֶה\nשָׁפָן אֶחָד נִכְנַס בָּעֶרֶב אֶל בֵּית הַקָּפֶה וְשָׁאַל אֶת בַּעַל בֵּית הַקָּפֶה: "יֵשׁ לְךָ מִיץ גֶּזֶר?"\nעָנָה בַּעַל בֵּית הַקָּפֶה: "לֹא, אֵין לִי מִיץ גֶּזֶר".';
  const generated = generateComprehensionQuestions('בבית הקפה', story);
  assert.equal(generated.length, 4);
  assert.deepEqual(generated.map((q) => q.type), ['literal', 'literal', 'inferential', 'evaluative']);
  assert.ok(generated[0].question.includes('בבית הקפה'));
  assert.ok(generated[0].answer.includes('בבית הקפה'));
  assert.ok(generated.every((q) => q.question.length >= 10 && q.answer));
});

test('buildFourDimProfile builds 4D timeline, detects speed-accuracy gap, and compares repeated texts', () => {
  const student = { grade: 'ב', class_name: 'ב1', wcpm_goal: 70 };
  const readings = [
    {
      id: 1, read_on: '2026-09-15', source: 'staff', listener_type: 'homeroom',
      timed_words: 50, timed_seconds: 60, errors: 2, wcpm: 48, fluency: 3, comprehension: 4,
      text_id: 5, text_title: 'העץ הנדיב', text_level: 'כיתה ב׳',
    },
    {
      id: 2, read_on: '2026-11-20', source: 'staff', listener_type: 'homeroom',
      timed_words: 85, timed_seconds: 60, errors: 12, wcpm: 73, fluency: 4, comprehension: 4,
      text_id: 5, text_title: 'העץ הנדיב', text_level: 'כיתה ב׳',
    },
  ];
  const p = buildFourDimProfile(readings, student);
  assert.equal(p.latest.wcpm, 73);
  assert.equal(p.latest.accuracy, 86);
  assert.equal(p.norm.grade, 'ב');
  assert.equal(p.balance_insight.title, 'פער מהירות–דיוק');
  assert.equal(p.repeated_texts.length, 1);
  assert.equal(p.repeated_texts[0].wcpm_delta, 25);
  assert.equal(p.repeated_texts[0].accuracy_delta, -10);
});

test('expanded attentionSignals detects home_frustration, speed_accuracy_gap, and low_family_engagement', () => {
  const st = { active: true, grade: 'ב', wcpm_goal: 65, created_at: '2026-09-01T10:00:00Z' };
  const readings = [
    // Last 3 home readings marked hard / slightly hard
    { id: 1, read_on: '2026-11-05', source: 'parent', listener_type: 'parent', minutes: 10, enjoyment: 2 },
    { id: 2, read_on: '2026-11-07', source: 'parent', listener_type: 'grandparent', minutes: 10, enjoyment: 1 },
    { id: 3, read_on: '2026-11-09', source: 'parent', listener_type: 'parent', minutes: 10, enjoyment: 2 },
    // Staff pace checks: pace jumped from 55 -> 72, but accuracy dropped to 85% (<90%)
    { id: 4, read_on: '2026-10-28', source: 'staff', listener_type: 'homeroom', minutes: 5, timed_words: 60, timed_seconds: 60, errors: 5 },
    { id: 5, read_on: '2026-11-08', source: 'staff', listener_type: 'homeroom', minutes: 5, timed_words: 85, timed_seconds: 60, errors: 13 },
  ];

  const sigs = attentionSignals(st, readings, '2026-11-09', { lastVisitOn: '2026-10-20' });
  const keys = sigs.map((x) => x.key);
  assert.ok(keys.includes('home_frustration'));
  assert.ok(keys.includes('speed_accuracy_gap'));
  assert.ok(keys.includes('low_family_engagement'));

  // Recent family visit clears low_family_engagement; positive recent home reading clears home_frustration
  const calmer = [...readings, { id: 6, read_on: '2026-11-09', source: 'parent', listener_type: 'parent', minutes: 10, enjoyment: 5 }];
  const sigs2 = attentionSignals(st, calmer, '2026-11-09', { lastVisitOn: '2026-11-08' });
  assert.ok(!sigs2.some((x) => x.key === 'home_frustration'));
  assert.ok(!sigs2.some((x) => x.key === 'low_family_engagement'));
  assert.ok(sigs2.some((x) => x.key === 'speed_accuracy_gap'));
});

test('classifyInstructionalGroup places students accurately and computeAttentionImpact measures before/after', () => {
  assert.equal(classifyInstructionalGroup({ grade: 'ב' }, { latest: { accuracy: 86, wcpm: 50, fluency: 3, comprehension: 4 } }).key, 'decoding');
  assert.equal(classifyInstructionalGroup({ grade: 'ב' }, { latest: { accuracy: 96, wcpm: 62, fluency: 5, comprehension: 2 } }).key, 'comprehension');
  assert.equal(classifyInstructionalGroup({ grade: 'ב' }, { latest: { accuracy: 96, wcpm: 50, fluency: 3, comprehension: 5 }, norm: { target: 60 } }).key, 'fluency');
  assert.equal(classifyInstructionalGroup({ grade: 'ב' }, { latest: { accuracy: 98, wcpm: 80, fluency: 6, comprehension: 6 }, norm: { target: 60 } }).key, 'advanced');
  assert.equal(classifyInstructionalGroup({ grade: 'ב' }, { latest: {} }).key, 'needs_assessment');

  const item = { created_at: '2026-10-15T09:00:00Z', updated_at: '2026-11-05T09:00:00Z', status: 'resolved' };
  const readings = [
    { id: 1, read_on: '2026-10-10', source: 'staff', listener_type: 'homeroom', minutes: 10, timed_words: 50, timed_seconds: 60, errors: 7, wcpm: 43, fluency: 2, comprehension: 3 },
    { id: 2, read_on: '2026-11-03', source: 'staff', listener_type: 'homeroom', minutes: 15, timed_words: 62, timed_seconds: 60, errors: 2, wcpm: 60, fluency: 4, comprehension: 5 },
    { id: 3, read_on: '2026-11-04', source: 'parent', listener_type: 'parent', minutes: 20 },
  ];
  const impact = computeAttentionImpact(item, readings);
  assert.equal(impact.trend, 'improved');
  assert.equal(impact.deltas.wcpm, 17);
  assert.equal(impact.deltas.accuracy, 11);
  assert.equal(impact.deltas.fluency, 2);
  assert.equal(impact.deltas.comprehension, 2);

  // Parent report summary never references staff internal notes
  const report = buildParentReportSummary(
    { first_name: 'תמר', gender: 'f', notes: 'הערה פנימית סודית מאוד' },
    { total_sessions: 12, total_minutes: 140, week_minutes: 40, weekly_goal: 60, wcpm_change: 14, wcpm_series: [{ wcpm: 45 }, { wcpm: 59 }] },
    { latest: { accuracy: 95, fluency: 5, comprehension: 5 } },
    { stats: { sessions: 4, points: 120 }, words: [{ status: 'active' }] },
  );
  assert.ok(report.strengths.length >= 2);
  assert.ok(report.recommendations.length >= 2);
  assert.ok(!JSON.stringify(report).includes('סודית'));
});

// ---------- End-to-end API & privacy integration tests ----------

let db, server, base, cookie, studentId, parentToken, textId;

async function call(method, path, body, auth = cookie) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(auth ? { Cookie: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}

before(async () => {
  db = await createDb(undefined);
  await db.query(`INSERT INTO users (email, display_name, role) VALUES ('coord@school.org', 'רכזת שפה', 'admin')`);
  server = http.createServer(createApp(db, { devLogin: true })).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await call('POST', '/api/auth/dev', { email: 'coord@school.org' }, null);
  cookie = login.headers.get('set-cookie').split(';')[0];

  studentId = (await call('POST', '/api/students', {
    first_name: 'יעל', last_name: 'שרון', gender: 'f', grade: 'ב', class_name: 'ב2',
    wcpm_goal: 65, weekly_minutes_goal: 60, notes: 'הערת צוות חסויה',
  })).data.id;
  // Backdate enrollment so 14-day family visit signal can be exercised cleanly
  await db.query(`UPDATE students SET created_at = now() - interval '30 days' WHERE id = $1`, [studentId]);
  parentToken = (await call('GET', `/api/students/${studentId}/parent-link`)).data.token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
});

test('text library stores comprehension questions and lets staff update them even after reading', async () => {
  const content = 'בֵּית הַסֵּפֶר פָּתַח אֶת הַשַּׁעַר וְכָל הַיְּלָדִים נִכְנְסוּ בְּשִׂמְחָה';
  const questions = [
    { type: 'literal', question: 'מה נפתח בתחילת הקטע?', answer: 'שער בית הספר' },
    { type: 'inferential', question: 'איך הרגישו הילדים?', answer: 'שמחים' },
    { type: 'evaluative', question: 'מה גורם לך לשמוח כשמגיעים לבית הספר?' },
  ];
  const created = await call('POST', '/api/texts', { title: 'בוקר בבית הספר', level: 'כיתה ב׳', content, comprehension_questions: questions });
  assert.equal(created.status, 200);
  textId = created.data.id;

  const fetched = await call('GET', `/api/texts/${textId}`);
  assert.equal(fetched.data.text.comprehension_questions.length, 3);
  assert.equal(fetched.data.text.comprehension_questions[1].type, 'inferential');

  // Record a reading with teacher marks on this text
  const r1 = await call('POST', `/api/students/${studentId}/readings`, {
    read_on: '2026-10-01', listener_type: 'homeroom', minutes: 8, book_title: 'בוקר בבית הספר',
    text_id: textId, timed_words: 50, timed_seconds: 60, errors: 3, fluency: 3, comprehension: 4,
    reading_marks: JSON.stringify({ end: null, marks: [{ t: 'v', i: 0, c: 0 }, { t: 'v', i: 5, c: 1 }, { t: 'w', i: 7 }] }),
  });
  assert.equal(r1.status, 200);

  // Content is locked after reading, but updating comprehension_questions succeeds!
  const updatedQs = [...questions, { type: 'literal', question: 'מי נכנס לשער?' }];
  const upd = await call('PUT', `/api/texts/${textId}`, {
    title: 'בוקר בבית הספר', level: 'כיתה ב׳', content, comprehension_questions: updatedQs,
  });
  assert.equal(upd.status, 200);
  assert.equal((await call('GET', `/api/texts/${textId}`)).data.text.comprehension_questions.length, 4);

  // Validation rejects more than 8 questions
  const tooMany = Array.from({ length: 9 }, (_, i) => ({ type: 'literal', question: `שאלה ${i + 1}` }));
  assert.equal((await call('PUT', `/api/texts/${textId}`, {
    title: 'בוקר בבית הספר', content, comprehension_questions: tooMany,
  })).status, 400);

  // Creating a text WITHOUT manual questions automatically generates & saves 4 tailored questions!
  const autoText = await call('POST', '/api/texts', {
    title: 'השועל והחסידה',
    level: 'כיתה ג׳',
    content: 'שועל אחד פנה באדיבות לחסידה והזמין אותה לארוחה. ניקרה החסידה בצלחת, ולא יכלה לאכול.',
  });
  assert.equal(autoText.status, 200);
  const autoFetched = await call('GET', `/api/texts/${autoText.data.id}`);
  assert.equal(autoFetched.data.text.comprehension_questions.length, 4);
  assert.equal(autoFetched.data.text.questions_auto, false);

  // Legacy texts with NULL comprehension_questions also get automatic questions on GET!
  await db.query('UPDATE texts SET comprehension_questions = NULL WHERE id = $1', [autoText.data.id]);
  const legacyFetched = await call('GET', `/api/texts/${autoText.data.id}`);
  assert.equal(legacyFetched.data.text.comprehension_questions.length, 4);
  assert.equal(legacyFetched.data.text.questions_auto, true);
});

test('staff student card includes 4D profile & error analysis; parent link strictly excludes them', async () => {
  // Second reading on the same text (rising pace, lower accuracy -> speed-accuracy gap!)
  await call('POST', `/api/students/${studentId}/readings`, {
    read_on: '2026-11-15', listener_type: 'language_coord', minutes: 8, book_title: 'בוקר בבית הספר',
    text_id: textId, timed_words: 80, timed_seconds: 60, errors: 10, fluency: 4, comprehension: 5,
    reading_marks: JSON.stringify({ end: null, marks: [{ t: 'v', i: 0, c: 0 }, { t: 'w', i: 0 }] }),
  });

  const staffCard = await call('GET', `/api/students/${studentId}`);
  assert.equal(staffCard.status, 200);
  assert.ok(staffCard.data.error_profile.counts.total >= 5);
  assert.equal(staffCard.data.error_profile.challenging_words[0].plain, 'בית');
  assert.equal(staffCard.data.profile_4d.repeated_texts.length, 1);
  assert.equal(staffCard.data.profile_4d.norm.grade, 'ב');
  assert.equal(staffCard.data.instructional_group.key, 'decoding'); // accuracy 88% < 90%

  // Strict privacy check on parent link!
  const familyCard = await call('GET', `/api/family/${parentToken}`, null, null);
  assert.equal(familyCard.status, 200);
  assert.equal(familyCard.data.error_profile, undefined);
  assert.equal(familyCard.data.profile_4d, undefined);
  assert.equal(familyCard.data.instructional_group, undefined);
  assert.equal(familyCard.data.family_last_visit_on, undefined);
  assert.ok(!JSON.stringify(familyCard.data).includes('הערת צוות חסויה'));
  for (const r of familyCard.data.readings) {
    assert.equal(r.text_title, undefined);
    assert.equal(r.text_level, undefined);
    assert.equal(r.reading_marks, undefined);
    assert.equal(r.fluency, undefined);
    assert.equal(r.comprehension, undefined);
  }
});

test('attention board emits new signals and mapping endpoint provides groups, errors, and resolved impact', async () => {
  // Add 3 home readings marked hard
  for (const d of ['2026-11-12', '2026-11-13', '2026-11-14']) {
    await call('POST', `/api/family/${parentToken}/readings`, {
      read_on: d, listener_type: 'parent', minutes: 10, enjoyment: 1,
    }, null);
  }

  // Create and resolve an attention item backdated to 2026-10-15 so before/after impact compares Oct 1 vs Nov 15
  const created = await call('POST', `/api/students/${studentId}/attention`, {
    category: 'reading', reason: 'חיזוק פענוח', priority: 'normal',
    action: 'אימון ניקוד 3 פעמים בשבוע', assignee: 'רכזת שפה', review_on: '2026-11-10', status: 'open', outcome: '',
  });
  await db.query(`UPDATE attention_items SET created_at = '2026-10-15T09:00:00Z' WHERE id = $1`, [created.data.item.id]);
  const closed = await call('PUT', `/api/attention/${created.data.item.id}`, {
    category: 'reading', reason: 'חיזוק פענוח', priority: 'normal',
    action: 'אימון ניקוד 3 פעמים בשבוע', assignee: 'רכזת שפה', review_on: '2026-11-10',
    status: 'resolved', outcome: 'נראתה התקדמות משמעותית בשטף ובהבנה', version: 1,
  });
  assert.equal(closed.status, 200);

  // Attention board shows new signals (home_frustration, speed_accuracy_gap, low_family_engagement) + impact on resolved item
  const board = await call('GET', '/api/attention');
  assert.equal(board.status, 200);
  const stRow = board.data.students.find((s) => s.id === studentId);
  const sigKeys = stRow.signals.map((x) => x.key);
  assert.ok(sigKeys.includes('home_frustration'), `Expected home_frustration in ${sigKeys}`);
  assert.ok(sigKeys.includes('speed_accuracy_gap'), `Expected speed_accuracy_gap in ${sigKeys}`);
  assert.ok(sigKeys.includes('low_family_engagement'), `Expected low_family_engagement in ${sigKeys}`);
  const resolvedOnBoard = board.data.items.find((i) => i.id === created.data.item.id);
  assert.ok(resolvedOnBoard.impact);
  assert.equal(resolvedOnBoard.impact.deltas.fluency, 1);

  // Mapping endpoint is staff-only (rejects anonymous & parent token)
  assert.equal((await call('GET', '/api/mapping', null, null)).status, 401);
  assert.equal((await call('GET', '/api/mapping', null, `rc_session=${parentToken}`)).status, 401);

  const mapping = await call('GET', '/api/mapping');
  assert.equal(mapping.status, 200);
  assert.equal(mapping.data.students.length, 1);
  assert.equal(mapping.data.students[0].instructional_group.key, 'decoding');
  assert.ok(mapping.data.school_error_profile.counts.total >= 5);
  assert.equal(mapping.data.resolved_impacts.length, 1);
  assert.equal(mapping.data.resolved_impacts[0].student_name, 'יעל שרון');
  assert.ok(mapping.data.resolved_impacts[0].impact);
});
