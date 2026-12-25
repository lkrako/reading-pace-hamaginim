import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tokenizeText, wordCount, letterClusters, summarizeMarks,
  normalizeMarkWord, countPriorWordErrors, computeWordErrorCounts,
} from '../public/text-tools.js';

const TEXT = 'יוֹם אֶחָד דִּבֵּר הַיֶּלֶד עִם כָּל־הַחֲבֵרִים שֶׁלּוֹ בַּגַּן,\nוְכֻלָּם צָחֲקוּ – מְאֹד!';

test('words are counted and indexed; punctuation, dashes and line breaks are not words', () => {
  const tokens = tokenizeText(TEXT);
  const words = tokens.filter((t) => t.word);
  assert.equal(words.length, 12);
  assert.deepEqual(words.map((w) => w.index), [...Array(12).keys()]);
  assert.equal(words[5].text, 'כָּל־');
  assert.ok(tokens.some((t) => t.newline));
  assert.ok(!tokens.find((t) => t.text === '–').word);
  assert.equal(wordCount(TEXT), 12);
  assert.equal(tokens.map((t) => t.text).join(''), TEXT); // nothing lost
});

test('letter clusters keep each letter with its nikud', () => {
  assert.deepEqual(letterClusters('דִּבֵּר'), ['דִּ', 'בֵּ', 'ר']);
  assert.deepEqual(letterClusters('שָׁלוֹם,'), ['שָׁ', 'ל', 'וֹ', 'ם', ',']);
});

test('errors: a word with several marks counts once; phrase counts each word; words after the end are ignored', () => {
  const s = summarizeMarks(12, { end: 8, marks: [
    { t: 'w', i: 1 }, { t: 'v', i: 1, c: 0 },   // same word twice
    { t: 'p', i: 4, j: 6 },                      // 3 words
    { t: 'v', i: 2, c: 1 },
    { t: 'w', i: 10 },                           // after the end – not counted
  ] });
  assert.equal(s.words, 9);
  assert.equal(s.errors, 5);
  assert.equal(s.correct, 4);
  assert.deepEqual(s.counts, { word: 2, phrase: 1, vowel: 2 });
});

test('no end marked = the whole text was read', () => {
  assert.equal(summarizeMarks(12, { end: null, marks: [] }).words, 12);
});

test('repeat word error counts track repeated errors within the same reading and across prior readings of the same text', () => {
  const story = 'הַיֶּלֶד רָץ בַּגַּן, הַיֶּלֶד קָפַץ בַּגַּן. הַיֶּלֶד צָחַק!';
  // Indices: 0:הַיֶּלֶד  1:רָץ  2:בַּגַּן,  3:הַיֶּלֶד  4:קָפַץ  5:בַּגַּן.  6:הַיֶּלֶד  7:צָחַק!
  assert.equal(normalizeMarkWord('בַּגַּן,'), 'בגן');
  assert.equal(normalizeMarkWord('בַּגַּן.'), 'בגן');

  // Same reading only (no prior readings): 1st occurrence = 1, 2nd = 2, 3rd = 3; punctuation-insensitive.
  const firstRun = computeWordErrorCounts(story, {
    end: null,
    marks: [
      { t: 'w', i: 0 },
      { t: 'v', i: 0, c: 1 }, // same index twice -> still counts once!
      { t: 'w', i: 2 },       // בַּגַּן,
      { t: 'v', i: 3, c: 2 }, // 2nd הַיֶּלֶד
      { t: 'p', i: 5, j: 6 }, // 2nd בַּגַּן. + 3rd הַיֶּלֶד
    ],
  });
  assert.equal(firstRun.get(0), 1);
  assert.equal(firstRun.get(2), 1);
  assert.equal(firstRun.get(3), 2);
  assert.equal(firstRun.get(5), 2);
  assert.equal(firstRun.get(6), 3);

  // Across prior readings of the same text: prior errors add onto current reading counts!
  const prior = countPriorWordErrors(story, [
    JSON.stringify({ end: 5, marks: [{ t: 'w', i: 0 }, { t: 'w', i: 6 }] }), // index 6 is after end=5 -> ignored; הַיֶּלֶד = 1
    { end: null, marks: [{ t: 'w', i: 3 }, { t: 'w', i: 5 }] },             // הַיֶּלֶד +1 (=2), בַּגַּן +1 (=1)
  ]);
  assert.equal(prior.get('הילד'), 2);
  assert.equal(prior.get('בגן'), 1);

  const secondRun = computeWordErrorCounts(story, {
    end: null,
    marks: [{ t: 'w', i: 0 }, { t: 'w', i: 2 }, { t: 'w', i: 6 }],
  }, prior);
  assert.equal(secondRun.get(0), 3); // 2 prior + 1st in current reading
  assert.equal(secondRun.get(2), 2); // 1 prior + 1st in current reading
  assert.equal(secondRun.get(6), 4); // 2 prior + 2nd in current reading
});
