import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeText, wordCount, letterClusters, summarizeMarks } from '../public/text-tools.js';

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
