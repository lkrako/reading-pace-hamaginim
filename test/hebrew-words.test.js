import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanHebrewWord, extractMarkedWords, extractSentenceForWord, extractSentences,
  splitSentenceWords, pickCentralSentence, buildTextPyramid, segmentSyllables, detectAffixes, analyzeWord,
  rankForPoints, buildWordPuzzles, buildPatternQuestions, generateLookalikes,
  buildFluencyGrid, generateDistractorSyllables, buildMissingClusterPuzzles, vowelSoundFamily,
  buildImpostorPuzzles, buildMemoryDeck, buildWordHunterBoard,
  buildUnvocalizedMatching, buildRealSentenceExercises,
  PREFIX_RULES, SUFFIX_RULES, PHONICS_RULES, stripNikud,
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
  assert.equal(detectAffixes('לִקְרוֹא').prefix.id, 'pre_le_inf');
  assert.equal(detectAffixes('לַגַּן').prefix.id, 'pre_le_dir');
  assert.equal(detectAffixes('מְסַפֵּר').prefix.id, 'pre_me');
  assert.equal(detectAffixes('מֵהַגַּן').prefix.id, 'pre_mi');
  assert.equal(detectAffixes('שֻׁלְחָנוֹת').suffix.id, 'suf_ot');
  assert.equal(detectAffixes('חֲבֵרוּת').suffix.id, 'suf_ut');
  assert.equal(detectAffixes('עֵינַיִם').suffix.id, 'suf_ayim');
  assert.equal(detectAffixes('קָרָאתִי').suffix.id, 'suf_ti');
  assert.equal(detectAffixes('צָחֲקוּ').suffix.id, 'suf_u');

  // Common root words must NOT be misclassified as having prefixes!
  assert.equal(detectAffixes('בַּיִת').prefix, null);
  assert.equal(detectAffixes('שֶׁמֶשׁ').prefix, null);
  assert.equal(detectAffixes('מִשְׁפָּחָה').prefix, null);
  assert.equal(detectAffixes('כַּדּוּר').prefix, null);

  // Pure sound rules never mix וֹ with וּ or attach unrelated words to plain root words.
  const shalom = analyzeWord('שָׁלוֹם');
  assert.equal(shalom.primaryRule.id, 'ph_holam_male');
  assert.ok(shalom.relatedWords.every((w) => w.includes('וֹ')));

  const sipur = analyzeWord('סִפּוּר');
  assert.equal(sipur.primaryRule.id, 'ph_shuruq');
  assert.ok(sipur.relatedWords.every((w) => w.includes('וּ')));

  // Words without an affix or special sound get NO fake "similar words".
  assert.deepEqual(analyzeWord('דִּבֵּר').relatedWords, []);
  assert.deepEqual(analyzeWord('בַּיִת').relatedWords, []);
});

test('every rule example genuinely matches its rule, and cards with the same affix never repeat similar words', () => {
  for (const r of PREFIX_RULES) {
    for (const ex of r.examples) {
      assert.equal(detectAffixes(ex).prefix?.id, r.id, `prefix example ${ex} should match ${r.id}`);
    }
  }
  for (const r of SUFFIX_RULES) {
    for (const ex of r.examples) {
      assert.equal(detectAffixes(ex).suffix?.id, r.id, `suffix example ${ex} should match ${r.id}`);
    }
  }
  for (const r of PHONICS_RULES) {
    for (const ex of r.examples) {
      const a = analyzeWord(ex);
      assert.ok(a.rules.some((x) => x.id === r.id), `phonics example ${ex} should satisfy ${r.id}`);
    }
  }

  // Two words sharing -im must receive completely distinct similar words on their flashcards.
  const seen = new Set();
  const a1 = analyzeWord('חֲבֵרִים', { excludeRelated: seen });
  const a2 = analyzeWord('יְלָדִים', { excludeRelated: seen });
  assert.equal(a1.relatedWords.length, 3);
  assert.equal(a2.relatedWords.length, 3);
  const overlap = a1.relatedWords.filter((w) => a2.relatedWords.map(stripNikud).includes(stripNikud(w)));
  assert.deepEqual(overlap, []);

  // Pattern questions for multiple -im words must not repeat the same analogy answer.
  const qs = buildPatternQuestions([
    { id: 1, word: 'חֲבֵרִים' },
    { id: 2, word: 'יְלָדִים' },
    { id: 3, word: 'סְפָרִים' },
  ], { difficulty: 'challenge', rng: () => 0.3 });
  assert.equal(new Set(qs.map((q) => q.answer)).size, 3);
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
  assert.ok(questions.some((q) => q.kind === 'analogy' && q.analogy.exFrom && q.analogy.exTo && q.analogy.targetFrom));
  for (const q of questions) {
    assert.ok(q.options.includes(q.answer));
    assert.equal(new Set(q.options).size, q.options.length);
    // Keep prompts short & readable for struggling readers (no long grammar lectures).
    assert.ok(q.prompt.length <= 45);
  }

  const lookalikes = generateLookalikes('הַחֲבֵרִים', words.map((w) => w.word), { difficulty: 'challenge', rng });
  assert.equal(lookalikes.length, 4);
  assert.ok(lookalikes.includes('הַחֲבֵרִים'));
  assert.equal(new Set(lookalikes).size, 4);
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

test('missing vowel, impostor, memory, word hunter, unvocalized, and real-text sentence games work accurately', () => {
  const rng = () => 0.35;
  const sentence = extractSentenceForWord(TEXT, 6);
  const words = [
    { id: 1, word: 'הַחֲבֵרִים', focus_cluster: 2, context_sentence: sentence },
    { id: 2, word: 'מִשְׁפָּחָה', context_sentence: 'מִשְׁפָּחָה שְׂמֵחָה גָּרָה בַּכְּפָר.' },
    { id: 3, word: 'שֻׁלְחָנוֹת' },
  ];

  // Missing Vowel prioritizes focus_cluster and reconstructs exact word
  const mv = buildMissingClusterPuzzles(words, { difficulty: 'challenge', rng });
  assert.equal(mv[0].fromTeacherMark, true);
  assert.equal(mv[0].before + mv[0].answer + mv[0].after, 'הַחֲבֵרִים');
  assert.equal(mv[0].options.length, 4);
  assert.equal(new Set(mv[0].options).size, 4);
  assert.ok(mv[0].options.includes(mv[0].answer));

  // Impostor: 4 cards normal (1 impostor), 6 cards challenge (1 impostor)
  const impN = buildImpostorPuzzles(words, { difficulty: 'normal', rng });
  const impC = buildImpostorPuzzles(words, { difficulty: 'challenge', rng });
  assert.equal(impN[0].cards.length, 4);
  assert.equal(impN[0].cards.filter((c) => c.isImpostor).length, 1);
  assert.notEqual(impN[0].impostor, impN[0].word);
  assert.equal(impC[0].cards.length, 6);
  assert.equal(impC[0].cards.filter((c) => c.isImpostor).length, 1);

  // Memory: pairs of words (normal) and word <-> syllables (challenge)
  const memN = buildMemoryDeck(words, { difficulty: 'normal', rng });
  const memC = buildMemoryDeck(words, { difficulty: 'challenge', rng });
  assert.equal(memN.length, 6);
  assert.equal(memC.length, 6);
  assert.ok(memC.some((c) => c.kind === 'syllables' && c.display.includes('·')));

  // Word Hunter: 12 cells with exact targetCount copies
  const hunter = buildWordHunterBoard(words[0], words.map((w) => w.word), { difficulty: 'normal', rng });
  assert.equal(hunter.cells.length, 12);
  assert.equal(hunter.cells.filter((c) => c.isTarget).length, 4);
  assert.ok(hunter.cells.filter((c) => !c.isTarget).every((c) => c.text !== hunter.word));

  // Vocalized -> Unvocalized matching: 1 extra distractor in challenge mode
  const unvN = buildUnvocalizedMatching(words, { difficulty: 'normal', rng });
  const unvC = buildUnvocalizedMatching(words, { difficulty: 'challenge', rng });
  assert.equal(unvN.right.length, 3);
  assert.equal(unvN.left.length, 3);
  assert.equal(unvC.left.length, 4);
  assert.equal(unvC.left.filter((x) => x.distractor).length, 1);

  // Real-Text Sentences: NEVER invents sentences for word #3 (which has no context_sentence)
  const sents = buildRealSentenceExercises(words, { difficulty: 'normal', rng });
  assert.equal(sents.length, 2);
  assert.equal(sents[0].kind, 'cloze');
  assert.ok(sents[0].clozeSentence.includes('________'));
  assert.equal(sents[1].kind, 'scramble');
  assert.equal(sents[1].tokens.join(' '), 'מִשְׁפָּחָה שְׂמֵחָה גָּרָה בַּכְּפָר.');
});

test('extractSentences, pickCentralSentence, and buildTextPyramid build cumulative real-text pyramids', () => {
  const story = 'בֹּקֶר טוֹב.\nיוֹם אֶחָד הָלַךְ הַיֶּלֶד עִם הַחֲבֵרִים לַגַּן.\nכֻּלָּם שִׂחֲקוּ בַּכַּדּוּר הַכָּחוֹל וְצָחֲקוּ מְאֹד!\nבָּעֶרֶב חָזְרוּ הַבַּיְתָה.';
  const extracted = extractSentences(story);
  assert.equal(extracted.length, 3); // "בֹּקֶר טוֹב." has only 2 words so excluded from pyramid list
  assert.equal(extracted[0].sentence, 'יוֹם אֶחָד הָלַךְ הַיֶּלֶד עִם הַחֲבֵרִים לַגַּן.');
  assert.equal(extracted[0].wordCount, 7);

  const central = pickCentralSentence(story);
  assert.ok(extracted.some((e) => e.sentence === central), 'central sentence must come verbatim from the text');

  // Standalone dash attaches to previous word; maqaf stays intact as one reading unit.
  assert.deepEqual(splitSentenceWords('כָּל־הַיְּלָדִים צָחֲקוּ – מְאֹד!'), ['כָּל־הַיְּלָדִים', 'צָחֲקוּ –', 'מְאֹד!']);

  const pyr = buildTextPyramid('יוֹם אֶחָד הָלַךְ הַיֶּלֶד לַגַּן.', {
    title: 'בַּגַּן',
    practiceWords: [{ word: 'הַיֶּלֶד' }],
  });
  assert.equal(pyr.title, 'בַּגַּן');
  assert.equal(pyr.steps.length, 5);
  assert.deepEqual(pyr.steps.map((s) => s.text), [
    'יוֹם',
    'יוֹם אֶחָד',
    'יוֹם אֶחָד הָלַךְ',
    'יוֹם אֶחָד הָלַךְ הַיֶּלֶד',
    'יוֹם אֶחָד הָלַךְ הַיֶּלֶד לַגַּן.',
  ]);
  assert.equal(pyr.steps[3].newWord, 'הַיֶּלֶד');
  assert.equal(pyr.steps[3].words[3].isNew, true);
  assert.equal(pyr.steps[3].words[3].isPracticeWord, true);
  assert.equal(buildTextPyramid('שָׁלוֹם לָכֶם'), null); // fewer than 3 words -> null
});

test('missing vowel never pairs same-sound vowels (Segol/Tsere, Patah/Qamats, Holam Haser/Male, Qubuts/Shuruq, Hiriq Haser/Male)', () => {
  const cases = [
    { id: 1, word: 'הַחֲבֵרִים', focus_cluster: 2 }, // בֵ (tsere -> no segol)
    { id: 2, word: 'יֶלֶד', focus_cluster: 0 },      // יֶ (segol -> no tsere)
    { id: 3, word: 'שָׁלוֹם', focus_cluster: 2 },     // לוֹ (holam male -> grouped, no לֹ holam haser)
    { id: 4, word: 'בֹּקֶר', focus_cluster: 0 },      // בֹּ (holam haser -> no בּוֹ holam male)
    { id: 5, word: 'סִפּוּר', focus_cluster: 2 },     // פּוּ (shuruq -> grouped, no פֻּ qubuts)
    { id: 6, word: 'שֻׁלְחָנוֹת', focus_cluster: 0 }, // שֻׁ (qubuts -> no שׁוּ shuruq)
    { id: 7, word: 'תַּלְמִיד', focus_cluster: 2 },   // מִי (hiriq male -> grouped, no מִ hiriq haser)
    { id: 8, word: 'מִשְׁפָּחָה', focus_cluster: 2 }, // פָּ (qamats -> no patah)
  ];

  for (const difficulty of ['normal', 'challenge']) {
    const puzzles = buildMissingClusterPuzzles(cases, { difficulty, rng: () => 0.31 });
    for (const p of puzzles) {
      assert.equal(p.before + p.answer + p.after, p.word, `exact reconstruction for ${p.word}`);
      assert.equal(p.fromTeacherMark, true, `teacher mark preserved for ${p.word}`);
      assert.equal(p.options.length, 4, `4 options for ${p.word}`);
      assert.equal(new Set(p.options).size, 4, `unique options for ${p.word}`);
      assert.ok(p.options.includes(p.answer), `answer included for ${p.word}`);

      if (difficulty === 'normal') {
        // In normal mode, every option must have a strictly distinct Modern Hebrew vowel sound!
        const families = p.options.map(vowelSoundFamily);
        assert.equal(new Set(families).size, 4, `${p.word} options ${p.options.join(', ')} must have 4 distinct vowel sounds`);
      }

      // Never Segol + Tsere together on the same consonant
      const hasSegol = p.options.some((o) => /\u05B6/.test(o));
      const hasTsere = p.options.some((o) => /\u05B5/.test(o));
      assert.ok(!(hasSegol && hasTsere), `${p.word} must never mix segol and tsere: ${p.options.join(', ')}`);

      // Never Patah + Qamats together
      const hasPatah = p.options.some((o) => /\u05B7/.test(o));
      const hasQamats = p.options.some((o) => /\u05B8/.test(o));
      assert.ok(!(hasPatah && hasQamats), `${p.word} must never mix patah and qamats: ${p.options.join(', ')}`);

      // Never Holam Male + Holam Haser together
      const hasHolamMale = p.options.some((o) => /ו\u05B9/.test(o));
      const hasHolamHaser = p.options.some((o) => /[^ו]\u05B9/.test(o));
      assert.ok(!(hasHolamMale && hasHolamHaser), `${p.word} must never mix holam male and holam haser: ${p.options.join(', ')}`);

      // Never Shuruq + Qubuts together
      const hasShuruq = p.options.some((o) => /ו\u05BC/.test(o));
      const hasQubuts = p.options.some((o) => /\u05BB/.test(o));
      assert.ok(!(hasShuruq && hasQubuts), `${p.word} must never mix shuruq and qubuts: ${p.options.join(', ')}`);
    }
  }

  // Verify mater-lectionis grouping specifically:
  const pShalom = buildMissingClusterPuzzles([{ id: 3, word: 'שָׁלוֹם', focus_cluster: 2 }], { rng: () => 0.31 })[0];
  assert.equal(pShalom.answer, 'לוֹ');
  assert.equal(pShalom.before, 'שָׁ');
  assert.equal(pShalom.after, 'ם');

  const pTalmid = buildMissingClusterPuzzles([{ id: 7, word: 'תַּלְמִיד', focus_cluster: 2 }], { rng: () => 0.31 })[0];
  assert.equal(pTalmid.answer, 'מִי');
  assert.equal(pTalmid.before, 'תַּלְ');
  assert.equal(pTalmid.after, 'ד');
});
