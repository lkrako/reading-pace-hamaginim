import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanHebrewWord, extractMarkedWords, extractSentenceForWord, segmentSyllables, detectAffixes, analyzeWord,
  rankForPoints, buildWordPuzzles, buildPatternQuestions, generateLookalikes,
  buildPyramidExercise, buildFluencyGrid, generateDistractorSyllables,
} from '../public/hebrew-words.js';

const TEXT = 'יוֹם אֶחָד דִּבֵּר הַיֶּלֶד עִם כָּל־הַחֲבֵרִים שֶׁלּוֹ בַּגַּן,\nוְכֻלָּם צָחֲקוּ – מְאֹד!';

test('cleanHebrewWord strips punctuation and maqaf while keeping nikud', () => {
  assert.equal(cleanHebrewWord('כָּל־'), 'כָּל');
  assert.equal(cleanHebrewWord('בַּגַּן,'), 'בַּגַּן');
  assert.equal(cleanHebrewWord('מְאֹד!'), 'מְאֹד');
});

test('extractMarkedWords extracts deduplicated words with reasons, focus cluster, and respects end cutoff', () => {
  const marks = {
    end: 8,
    marks: [
      { t: 'w', i: 2 },                  // דִּבֵּר
      { t: 'v', i: 6, c: 2 },            // הַחֲבֵרִים (cluster 2 = בֵ)
      { t: 'p', i: 6, j: 8 },            // הַחֲבֵרִים, שֶׁלּוֹ, בַּגַּן
      { t: 'w', i: 10 },                 // צָחֲקוּ – after end=8, ignored
    ],
  };
  const extracted = extractMarkedWords(TEXT, marks);
  assert.deepEqual(extracted.map((x) => x.word), ['דִּבֵּר', 'הַחֲבֵרִים', 'שֶׁלּוֹ', 'בַּגַּן']);
  const friends = extracted.find((x) => x.word === 'הַחֲבֵרִים');
  assert.deepEqual(friends.reasons, ['vowel', 'phrase']);
  assert.equal(friends.focusCluster, 2);
});

test('segmentSyllables splits vocalized Hebrew words into natural reading syllables', () => {
  assert.deepEqual(segmentSyllables('מִשְׁפָּחָה'), ['מִשְׁ', 'פָּ', 'חָה']);
  assert.deepEqual(segmentSyllables('חֲבֵרִים'), ['חֲ', 'בֵ', 'רִים']);
  assert.deepEqual(segmentSyllables('בַּגַּן'), ['בַּ', 'גַּן']);
  assert.deepEqual(segmentSyllables('לִקְרוֹא'), ['לִקְ', 'רוֹא']);
  assert.deepEqual(segmentSyllables('שֻׁלְחָנוֹת'), ['שֻׁלְ', 'חָ', 'נוֹת']);
  assert.deepEqual(segmentSyllables('סִפּוּר'), ['סִ', 'פּוּר']);
  assert.deepEqual(segmentSyllables('עֵינַיִם'), ['עֵי', 'נַ', 'יִם']);
  assert.deepEqual(segmentSyllables('צָחֲקוּ'), ['צָ', 'חֲ', 'קוּ']);
  assert.deepEqual(segmentSyllables('בְּתוֹךְ'), ['בְּ', 'תוֹךְ']);
  assert.deepEqual(segmentSyllables('הַיְּלָדִים'), ['הַ', 'יְּ', 'לָ', 'דִים']);
  // Unvocalized fallback stays playable and reconstructs the whole word.
  const plainSyl = segmentSyllables('החברים');
  assert.equal(plainSyl.join(''), 'החברים');
  assert.ok(plainSyl.length >= 2);
});

test('detectAffixes and analyzeWord identify prefixes, suffixes, combined affixes, and phonics rules', () => {
  const friends = analyzeWord('הַחֲבֵרִים', { focusCluster: 2, teacherTip: 'לשים לב לסיומת רבים' });
  assert.equal(friends.prefix.id, 'pre_ha');
  assert.equal(friends.suffix.id, 'suf_im');
  assert.equal(friends.parts.map((p) => p.text).join(''), 'הַחֲבֵרִים');
  assert.ok(friends.relatedWords.length >= 2);
  assert.ok(friends.focusInfo.hint.includes('בֵ'));
  assert.equal(friends.teacherTip, 'לשים לב לסיומת רבים');

  assert.equal(detectAffixes('וְהַיֶּלֶד').prefix.id, 'pre_ve_ha');
  assert.equal(detectAffixes('הִתְלַבֵּשׁ').prefix.id, 'pre_hit');
  assert.equal(detectAffixes('בַּגַּן').prefix.id, 'pre_be');
  assert.equal(detectAffixes('לִקְרוֹא').prefix.id, 'pre_le');
  assert.equal(detectAffixes('שֻׁלְחָנוֹת').suffix.id, 'suf_ot');
  assert.equal(detectAffixes('חֲבֵרוּת').suffix.id, 'suf_ut');
  assert.equal(detectAffixes('עֵינַיִם').suffix.id, 'suf_ayim');
  assert.equal(detectAffixes('קָרָאתִי').suffix.id, 'suf_ti');
  assert.equal(detectAffixes('צָחֲקוּ').suffix.id, 'suf_u');

  // Phonics fallback when no affix is present
  const shalom = analyzeWord('שָׁלוֹם');
  assert.equal(shalom.primaryRule.id, 'ph_vav_o_u');
});

test('rankForPoints advances smoothly across ranks and respects student gender', () => {
  const r0 = rankForPoints(0, 'f');
  assert.equal(r0.level, 1);
  assert.equal(r0.title, 'חוקרת מילים');
  assert.equal(r0.next.remaining, 50);

  const r3 = rankForPoints(175, 'm');
  assert.equal(r3.level, 3);
  assert.equal(r3.title, 'בנאי מילים');

  const rTop = rankForPoints(800, 'f');
  assert.equal(rTop.level, 5);
  assert.equal(rTop.title, 'אלופת המילים');
  assert.equal(rTop.next, null);
});

test('game generators produce hardened puzzles with distractors, active affix tasks, and 4 distinct lookalikes', () => {
  const rng = () => 0.37;
  const words = [
    { id: 1, word: 'הַחֲבֵרִים' },
    { id: 2, word: 'שֻׁלְחָנוֹת' },
    { id: 3, word: 'לִקְרוֹא' },
  ];

  const normalPuzzles = buildWordPuzzles(words, { difficulty: 'normal', rng });
  const hardPuzzles = buildWordPuzzles(words, { difficulty: 'challenge', rng });
  assert.equal(normalPuzzles.length, 3);
  for (const p of normalPuzzles) {
    assert.equal(p.pieces.join(''), p.word);
    assert.equal(p.distractors.length, 1);
    assert.equal(p.scrambled.length, p.pieces.length + 1);
    assert.ok(p.distractors.every((d) => !p.pieces.includes(d)));
  }
  for (const p of hardPuzzles) {
    assert.equal(p.distractors.length, 2);
    assert.equal(p.scrambled.length, p.pieces.length + 2);
  }
  assert.equal(generateDistractorSyllables(['חֲ', 'בֵ', 'רִים'], 2, rng).length, 2);

  const questions = buildPatternQuestions(words, { difficulty: 'challenge', rng });
  assert.equal(questions.length, 3);
  assert.ok(questions.some((q) => q.kind === 'apply'));
  for (const q of questions) {
    assert.ok(q.options.includes(q.answer));
    assert.equal(new Set(q.options).size, q.options.length);
  }

  const lookalikes = generateLookalikes('הַחֲבֵרִים', words.map((w) => w.word), { difficulty: 'challenge', rng });
  assert.equal(lookalikes.length, 4);
  assert.ok(lookalikes.includes('הַחֲבֵרִים'));
  assert.equal(new Set(lookalikes).size, 4);
});

test('pyramid sentences always start with the target word, add strictly 1 word per line, and vary sentences', () => {
  const sentence = extractSentenceForWord(TEXT, 6);
  assert.ok(sentence.includes('הַחֲבֵרִים'));
  assert.ok(sentence.includes('בַּגַּן'));

  const used = new Set();
  const ex1 = buildPyramidExercise({ id: 1, word: 'הַחֲבֵרִים', context_sentence: sentence }, { rng: () => 0.2, excludeSentences: used });
  const ex2 = buildPyramidExercise({ id: 1, word: 'הַחֲבֵרִים', context_sentence: sentence }, { rng: () => 0.2, excludeSentences: used, forceFresh: true });
  const ex3 = buildPyramidExercise({ id: 1, word: 'הַחֲבֵרִים' }, { rng: () => 0.2, excludeSentences: used });

  // Every generated sentence must be distinct when excludeSentences is tracked.
  assert.notEqual(ex1.sentence, ex2.sentence);
  assert.notEqual(ex2.sentence, ex3.sentence);

  for (const ex of [ex1, ex2, ex3]) {
    assert.ok(ex.lines.length >= 4 && ex.lines.length <= 6);
    ex.lines.forEach((line, i) => {
      assert.equal(line.tokens.length, i + 1);
      assert.equal(line.tokens[0].isTarget, true);
      if (i > 0) assert.ok(line.text.startsWith(ex.lines[i - 1].text + ' '));
    });
    assert.ok(ex.cloze.sentence.startsWith('________ '));
    assert.ok(ex.cloze.options.includes('הַחֲבֵרִים'));
    assert.equal(new Set(ex.cloze.options).size, 4);
  }
});

test('fluency grid builds 12 normal / 15 challenge cells with transfer words and no consecutive duplicates', () => {
  const words = [
    { id: 1, word: 'הַחֲבֵרִים' },
    { id: 2, word: 'שֻׁלְחָנוֹת' },
    { id: 3, word: 'לִקְרוֹא' },
  ];
  const normal = buildFluencyGrid(words, { difficulty: 'normal', rng: () => 0.25 });
  assert.equal(normal.length, 12);
  assert.ok(normal.every((c) => !c.isTransfer));

  const challenge = buildFluencyGrid(words, { difficulty: 'challenge', rng: () => 0.25 });
  assert.equal(challenge.length, 15);
  assert.ok(challenge.some((c) => c.isTransfer));
  for (let i = 1; i < challenge.length; i++) {
    assert.notEqual(challenge[i].word, challenge[i - 1].word);
  }
});
