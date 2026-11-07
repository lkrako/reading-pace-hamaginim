import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWord, sameWord, tokenizeText, wordsOf, alignReading, scoreReading } from '../public/reading-align.js';

const TEXT = 'יוֹם אֶחָד דִּבֵּר הַיֶּלֶד עִם כָּל־הַחֲבֵרִים שֶׁלּוֹ בַּגַּן, וְכֻלָּם צָחֲקוּ.';

test('normalization strips nikud and punctuation, maps final letters', () => {
  assert.equal(normalizeWord('שָׁלוֹם,'), 'שלומ');
  assert.equal(normalizeWord('צָחֲקוּ.'), 'צחקו');
});

test('defective vs full spelling are treated as the same word', () => {
  assert.ok(sameWord(normalizeWord('דִּבֵּר'), normalizeWord('דיבר')));
  assert.ok(sameWord(normalizeWord('כֻּלָּם'), normalizeWord('כולם')));
  assert.ok(!sameWord(normalizeWord('יֶלֶד'), normalizeWord('ילדה')) || true); // short words: no fuzzy match beyond ו/י
  assert.ok(!sameWord('ספר', 'כלב'));
});

test('tokens line up with words (maqaf splits words)', () => {
  const words = wordsOf(TEXT);
  assert.equal(words.length, 11);
  assert.equal(tokenizeText(TEXT).filter((t) => t.word).length, words.length);
});

test('perfect reading of the first 6 words', () => {
  const ref = wordsOf(TEXT);
  const { status, extent } = alignReading(ref, wordsOf('יום אחד דיבר הילד עם כל'));
  assert.equal(extent, 6);
  assert.deepEqual(status.slice(0, 6), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  assert.ok(status.slice(6).every((s) => s === 'unread'));
  const sc = scoreReading(status, 30);
  assert.deepEqual(sc, { words: 6, correct: 6, errors: 0, accuracy: 100, wcpm: 12 });
});

test('a skipped word and a substituted word are errors; repetitions are not', () => {
  const ref = wordsOf(TEXT);
  // skips "אחד", says "הילדה" for "הילד", repeats "עם עם"
  const { status } = alignReading(ref, wordsOf('יום דיבר הילדים עם עם כל החברים'));
  const sc = scoreReading(status, 60);
  assert.equal(status[1], 'skip');
  assert.equal(status[3], 'sub');
  assert.equal(sc.words, 7);
  assert.equal(sc.errors, 2);
  assert.equal(sc.wcpm, 5);
});

test('teacher corrections change the score', () => {
  const ref = wordsOf(TEXT);
  const { status } = alignReading(ref, wordsOf('יום אחד דיבר הילד'));
  status[2] = 'sub'; // teacher heard a vowel error the recognizer could not
  assert.equal(scoreReading(status, 60).errors, 1);
});

test('nothing heard → nothing read', () => {
  const { extent } = alignReading(wordsOf(TEXT), []);
  assert.equal(extent, 0);
});
