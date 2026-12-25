import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let server, base, db, teacher, kidA, kidB, tokenA, tokenB, readingId;

before(async () => {
  db = await createDb(undefined);
  await db.query(`INSERT INTO users (email, display_name, role) VALUES ('teach@school.org', 'המורה דנה', 'teacher')`);
  server = http.createServer(createApp(db, { devLogin: true })).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  const loginRes = await call('POST', '/api/auth/dev', { body: { email: 'teach@school.org' } });
  teacher = loginRes.headers.get('set-cookie').split(';')[0];

  kidA = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'מאיה', last_name: 'לוי', gender: 'f' } })).data.id;
  kidB = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'דניאל', last_name: 'כהן', gender: 'm' } })).data.id;
  tokenA = (await call('GET', `/api/students/${kidA}/parent-link`, { cookie: teacher })).data.token;
  tokenB = (await call('GET', `/api/students/${kidB}/parent-link`, { cookie: teacher })).data.token;

  const textId = (await call('POST', '/api/texts', {
    cookie: teacher,
    body: { title: 'בַּגַּן', content: 'יוֹם אֶחָד דִּבֵּר הַיֶּלֶד עִם הַחֲבֵרִים שֶׁלּוֹ בַּגַּן.' },
  })).data.id;

  readingId = (await call('POST', `/api/students/${kidA}/readings`, {
    cookie: teacher,
    body: {
      read_on: '2026-11-10', listener_type: 'homeroom', minutes: 5, text_id: textId,
      timed_words: 8, timed_seconds: 60, errors: 3,
      reading_marks: { end: null, marks: [{ t: 'w', i: 2 }, { t: 'v', i: 5, c: 2 }, { t: 'w', i: 7 }] },
    },
  })).data.reading.id;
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

let wordIds = [];

test('anonymous users cannot manage practice words', async () => {
  assert.equal((await call('POST', `/api/students/${kidA}/practice-words`, { body: { words: [{ word: 'חֲבֵרִים' }] } })).status, 401);
  assert.equal((await call('POST', `/api/students/${kidA}/practice`, { body: { game_type: 'cards', results: [{ word_id: 1, correct: true }] } })).status, 401);
});

test('teacher sends 3-5 challenging words from a reading check; duplicates are skipped and validation enforces Hebrew', async () => {
  const bad = await call('POST', `/api/students/${kidA}/practice-words`, {
    cookie: teacher, body: { words: [{ word: 'hello' }] },
  });
  assert.equal(bad.status, 400);

  const res = await call('POST', `/api/students/${kidA}/practice-words`, {
    cookie: teacher,
    body: {
      reading_id: readingId,
      words: [
        { word: 'הַחֲבֵרִים', focus_cluster: 2, teacher_tip: 'לשים לב לסיומת ־ִים' },
        { word: 'דִּבֵּר' },
        { word: 'בַּגַּן' },
        { word: 'בַּגַּן' }, // duplicate in same request
      ],
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.added_count, 3);
  assert.equal(res.data.practice.words.length, 3);
  wordIds = res.data.practice.words.map((w) => w.id);
});

test('parent card receives curated practice words without leaking reading_id, staff creator, or reading_marks', async () => {
  const fam = await call('GET', `/api/family/${tokenA}`);
  assert.equal(fam.status, 200);
  assert.equal(fam.data.practice.words.length, 3);
  assert.equal(fam.data.practice.stats.points, 0);
  for (const w of fam.data.practice.words) {
    assert.equal(w.reading_id, undefined);
    assert.equal(w.created_by_name, undefined);
  }
  assert.equal(fam.data.readings[0].reading_marks, undefined);
});

test('student earns points and mastery stars across flashcards and games; cross-student submission is blocked', async () => {
  // Kid B cannot submit practice for Kid A's word IDs.
  const cross = await call('POST', `/api/family/${tokenB}/practice`, {
    body: { game_type: 'cards', results: [{ word_id: wordIds[0], correct: true }] },
  });
  assert.equal(cross.status, 404);

  // Cards: 3 words * 5 pts = 15 pts; mastery becomes 1.
  const cards = await call('POST', `/api/family/${tokenA}/practice`, {
    body: {
      game_type: 'cards',
      results: [
        ...wordIds.map((id) => ({ word_id: id, correct: true })),
        { word_id: wordIds[0], correct: true }, // duplicate in same submission does not farm points
      ],
    },
  });
  assert.equal(cards.status, 200);
  assert.equal(cards.data.points_earned, 15);
  assert.equal(cards.data.practice.stats.points, 15);
  assert.ok(cards.data.practice.words.every((w) => w.mastery === 1 && w.practice_count === 1));

  // Word Builder: 3 words * (15 + 5 first_try) + 15 perfect bonus = 75 pts; mastery -> 2.
  const builder = await call('POST', `/api/family/${tokenA}/practice`, {
    body: {
      game_type: 'builder',
      results: wordIds.map((id) => ({ word_id: id, correct: true, first_try: true })),
    },
  });
  assert.equal(builder.status, 200);
  assert.equal(builder.data.points_earned, 75);
  assert.equal(builder.data.bonus, 15);
  assert.equal(builder.data.practice.stats.points, 90);
  assert.ok(builder.data.practice.words.every((w) => w.mastery === 2));

  // Staff can also run a practice session directly with the student (e.g. right after reading).
  const patterns = await call('POST', `/api/students/${kidA}/practice`, {
    cookie: teacher,
    body: {
      game_type: 'patterns',
      results: wordIds.map((id) => ({ word_id: id, correct: true })),
    },
  });
  assert.equal(patterns.status, 200);
  assert.equal(patterns.data.points_earned, 75); // 3 * 20 + 15 bonus
  assert.equal(patterns.data.practice.stats.points, 165);
  assert.ok(patterns.data.practice.words.every((w) => w.mastery === 3));
  assert.equal(patterns.data.practice.stats.mastered_count, 3);
});

test('teacher can mark mastered, replace active deck, and delete words; archived words stay hidden from parents', async () => {
  const upd = await call('PUT', `/api/practice-words/${wordIds[0]}`, {
    cookie: teacher, body: { status: 'mastered', teacher_tip: 'אלופה!' },
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.word.status, 'mastered');

  // Replace active words with a fresh set.
  const replaced = await call('POST', `/api/students/${kidA}/practice-words`, {
    cookie: teacher,
    body: {
      replace_active: true,
      words: [{ word: 'מִשְׁפָּחָה' }, { word: 'שֻׁלְחָנוֹת' }, { word: 'לִקְרוֹא' }],
    },
  });
  assert.equal(replaced.status, 200);
  const activeWords = replaced.data.practice.words.filter((w) => w.status === 'active');
  assert.equal(activeWords.length, 3);
  assert.deepEqual(activeWords.map((w) => w.word).sort(), ['לִקְרוֹא', 'מִשְׁפָּחָה', 'שֻׁלְחָנוֹת'].sort());

  // Parent only sees active + mastered (archived words from the previous active set are hidden).
  const fam = await call('GET', `/api/family/${tokenA}`);
  assert.ok(fam.data.practice.words.every((w) => w.status === 'active' || w.status === 'mastered'));
  assert.equal(fam.data.practice.words.filter((w) => w.status === 'active').length, 3);

  const del = await call('DELETE', `/api/practice-words/${activeWords[0].id}`, { cookie: teacher });
  assert.equal(del.status, 200);
});

test('challenge mode x2 multiplier and fluency grid personal-best records work end-to-end', async () => {
  const sent = await call('POST', `/api/students/${kidB}/practice-words`, {
    cookie: teacher,
    body: {
      words: [{ word: 'הַחֲבֵרִים' }, { word: 'שֻׁלְחָנוֹת' }, { word: 'לִקְרוֹא' }],
    },
  });
  assert.equal(sent.status, 200);
  const ids = sent.data.practice.words.map((w) => w.id);

  // Flash in Challenge mode: (3 * 20 + 15 perfect bonus) * 2 = 150 points!
  const flash = await call('POST', `/api/family/${tokenB}/practice`, {
    body: {
      game_type: 'flash',
      difficulty: 'challenge',
      results: ids.map((id) => ({ word_id: id, correct: true })),
    },
  });
  assert.equal(flash.status, 200);
  assert.equal(flash.data.points_earned, 150);
  assert.equal(flash.data.multiplier, 2);

  // Fluency Grid round 1: 19s baseline -> 30 pts.
  const grid1 = await call('POST', `/api/family/${tokenB}/practice`, {
    body: {
      game_type: 'fluency_grid',
      difficulty: 'normal',
      duration_ms: 19000,
      results: ids.map((id) => ({ word_id: id, correct: true })),
    },
  });
  assert.equal(grid1.status, 200);
  assert.equal(grid1.data.points_earned, 30);
  assert.equal(grid1.data.beat_record, false);
  assert.equal(grid1.data.practice.stats.best_grid_ms, 19000);

  // Fluency Grid round 2 faster (15s) in challenge mode: (30 + 15 record bonus) * 2 = 90 pts!
  const grid2 = await call('POST', `/api/family/${tokenB}/practice`, {
    body: {
      game_type: 'fluency_grid',
      difficulty: 'challenge',
      duration_ms: 15000,
      results: ids.map((id) => ({ word_id: id, correct: true })),
    },
  });
  assert.equal(grid2.status, 200);
  assert.equal(grid2.data.beat_record, true);
  assert.equal(grid2.data.points_earned, 90);
  assert.equal(grid2.data.practice.stats.best_grid_ms, 15000);

  // All new game types persist and score accurately on the server.
  for (const gt of ['missing_vowel', 'impostor', 'memory', 'word_hunter', 'unvocalized', 'sentences']) {
    const r = await call('POST', `/api/family/${tokenB}/practice`, {
      body: { game_type: gt, difficulty: 'normal', results: ids.map((id) => ({ word_id: id, correct: true, first_try: true })) },
    });
    assert.equal(r.status, 200, `${gt} should succeed`);
    assert.ok(r.data.points_earned > 0, `${gt} should award points`);
  }
});

test('standard practice words on a library text auto-assign on reading and sync to existing readers on edit', async () => {
  const kidC = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'יעל', last_name: 'שמש', gender: 'f' } })).data.id;
  const tokenC = (await call('GET', `/api/students/${kidC}/parent-link`, { cookie: teacher })).data.token;

  const content = 'מִשְׁפָּחָה שְׂמֵחָה טִיְּלָה בַּגַּן הַגָּדוֹל וּפָגְשָׁה חֲבֵרִים.';
  const created = await call('POST', '/api/texts', {
    cookie: teacher,
    body: {
      title: 'טיול בגן',
      level: 'ב',
      content,
      practice_words: [
        { word: 'מִשְׁפָּחָה', context_sentence: content },
        { word: 'חֲבֵרִים', context_sentence: content },
      ],
    },
  });
  assert.equal(created.status, 200);
  const stdTextId = created.data.id;

  const fetched = await call('GET', `/api/texts/${stdTextId}`, { cookie: teacher });
  assert.equal(fetched.data.text.practice_words.length, 2);

  // Logging a reading of this text automatically populates the text's standard words onto the student's personal card!
  const readRes = await call('POST', `/api/students/${kidC}/readings`, {
    cookie: teacher,
    body: { read_on: '2026-11-12', listener_type: 'homeroom', minutes: 5, text_id: stdTextId, timed_words: 7, timed_seconds: 60, errors: 0 },
  });
  assert.equal(readRes.status, 200);
  assert.equal(readRes.data.reading.auto_practice_added, 2);

  const famC1 = await call('GET', `/api/family/${tokenC}`);
  assert.deepEqual(famC1.data.practice.words.map((w) => w.word).sort(), ['חֲבֵרִים', 'מִשְׁפָּחָה'].sort());
  assert.equal(famC1.data.practice.words[0].context_sentence, content);

  // Editing an already-read text can add more standard practice words (keeping content unchanged) and sync to readers!
  const updText = await call('PUT', `/api/texts/${stdTextId}`, {
    cookie: teacher,
    body: {
      title: 'טיול בגן',
      level: 'ב',
      content,
      practice_words: [
        { word: 'מִשְׁפָּחָה', context_sentence: content },
        { word: 'חֲבֵרִים', context_sentence: content },
        { word: 'טִיְּלָה', context_sentence: content },
      ],
      sync_to_readers: true,
    },
  });
  assert.equal(updText.status, 200);
  assert.equal(updText.data.synced_students, 1);

  const famC2 = await call('GET', `/api/family/${tokenC}`);
  assert.deepEqual(famC2.data.practice.words.map((w) => w.word).sort(), ['חֲבֵרִים', 'טִיְּלָה', 'מִשְׁפָּחָה'].sort());
});

test('real-text central pyramid sentences flow from text library and student override to parent card and score without word deck', async () => {
  const kidD = (await call('POST', '/api/students', { cookie: teacher, body: { first_name: 'אורי', last_name: 'רון', gender: 'm' } })).data.id;
  const tokenD = (await call('GET', `/api/students/${kidD}/parent-link`, { cookie: teacher })).data.token;

  const central = 'הַכֶּלֶב הַקָּטָן רָץ מַהֵר אֶל הַגַּן הַיָּרוֹק.';
  const story = `בֹּקֶר שִׁמְשִׁי יָפֶה.\n${central}\nשָׁם הוּא מָצָא כַּדּוּר אָדֹם.`;

  // Reject pyramid sentence shorter than 3 words.
  assert.equal((await call('POST', '/api/texts', {
    cookie: teacher, body: { title: 'בדיקה', content: story, pyramid_sentence: 'שָׁלוֹם לָךְ' },
  })).status, 400);

  const pyrTextId = (await call('POST', '/api/texts', {
    cookie: teacher,
    body: { title: 'הַכֶּלֶב בַּגַּן', level: 'ב', content: story, pyramid_sentence: central },
  })).data.id;

  // Student reads the text (no practice words assigned yet!).
  const readRes = await call('POST', `/api/students/${kidD}/readings`, {
    cookie: teacher,
    body: { read_on: '2026-11-14', listener_type: 'homeroom', minutes: 5, text_id: pyrTextId, timed_words: 15, timed_seconds: 60, errors: 0 },
  });
  assert.equal(readRes.status, 200);

  // Parent card automatically gets the text's central pyramid sentence with zero staff/internal fields leaked.
  const fam1 = await call('GET', `/api/family/${tokenD}`);
  assert.equal(fam1.status, 200);
  assert.equal(fam1.data.practice.words.length, 0);
  assert.deepEqual(fam1.data.practice.pyramid_sentences, [{ sentence: central, title: 'הַכֶּלֶב בַּגַּן' }]);
  assert.equal(fam1.data.student.pyramid_sentence, undefined);
  assert.equal(fam1.data.practice.student_pyramid_sentence, undefined);

  // Student completes pyramid practice even with an empty word deck!
  const p1 = await call('POST', `/api/family/${tokenD}/practice`, {
    body: { game_type: 'pyramid', difficulty: 'normal', duration_ms: 18000, pyramid_steps: 7, results: [] },
  });
  assert.equal(p1.status, 200);
  assert.equal(p1.data.points_earned, 30);
  assert.equal(p1.data.beat_record, false);
  assert.equal(p1.data.practice.stats.best_pyramid_ms, 18000);

  // Second run faster in challenge mode beats personal best: (30 + 15) * 2 = 90 pts!
  const p2 = await call('POST', `/api/family/${tokenD}/practice`, {
    body: { game_type: 'pyramid', difficulty: 'challenge', duration_ms: 14000, pyramid_steps: 7, improved_round: true, results: [] },
  });
  assert.equal(p2.status, 200);
  assert.equal(p2.data.beat_record, true);
  assert.equal(p2.data.points_earned, 90);
  assert.equal(p2.data.practice.stats.best_pyramid_ms, 14000);

  // Teacher can also pick/override a student-specific central pyramid sentence, and edit pyramid_sentence on an already-read text.
  const custom = 'שָׁם הוּא מָצָא כַּדּוּר אָדֹם.';
  const setCustom = await call('PUT', `/api/students/${kidD}/pyramid-sentence`, {
    cookie: teacher, body: { pyramid_sentence: custom },
  });
  assert.equal(setCustom.status, 200);
  assert.equal(setCustom.data.practice.pyramid_sentences[0].sentence, custom);

  const editText = await call('PUT', `/api/texts/${pyrTextId}`, {
    cookie: teacher, body: { title: 'הַכֶּלֶב בַּגַּן', level: 'ב', content: story, pyramid_sentence: custom },
  });
  assert.equal(editText.status, 200);
});
