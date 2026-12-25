// Text helpers for reading a library text and marking errors – pure functions (browser + tests).

const MARKS = /[֑-ׇֽֿׁׂׅׄ]/; // cantillation & nikud that attach to a letter

/** A token is a "word" if it contains a letter or digit (punctuation and spaces are layout only). */
const isWord = (t) => /[א-ת0-9A-Za-z]/.test(t);

/**
 * Splits a text into display tokens, keeping whitespace and line breaks.
 * Words joined by maqaf (כָּל־הַיְּלָדִים) are separate words.
 * @returns {{ text: string, word: boolean, index?: number, newline?: boolean }[]}
 */
export function tokenizeText(text) {
  let index = 0;
  return String(text).split(/(\n|[^\S\n]+|(?<=־))/).filter((t) => t)
    .map((t) => (t === '\n' ? { text: t, word: false, newline: true }
      : isWord(t) ? { text: t, word: true, index: index++ } : { text: t, word: false }));
}

export const wordCount = (text) => tokenizeText(text).filter((t) => t.word).length;

/** Splits a word into letter clusters: each letter with its nikud/dagesh marks ("בְּ", "רֵ", "א", "שִׁ", "ית"). */
export function letterClusters(word) {
  const out = [];
  for (const ch of String(word)) {
    if (MARKS.test(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/**
 * Score a reading from the teacher's marks.
 * @param {number} total  number of words in the text
 * @param {{ end: number|null, marks: object[] }} m  end = index of the last word read (null = the whole text)
 */
export function summarizeMarks(total, m = { end: null, marks: [] }) {
  const last = m.end === null || m.end === undefined ? total - 1 : Math.min(m.end, total - 1);
  const errorWords = new Set();
  const counts = { word: 0, phrase: 0, vowel: 0 };
  for (const mark of m.marks || []) {
    if (mark.t === 'w') { counts.word++; errorWords.add(mark.i); }
    if (mark.t === 'p') { counts.phrase++; for (let i = mark.i; i <= mark.j; i++) errorWords.add(i); }
    if (mark.t === 'v') { counts.vowel++; errorWords.add(mark.i); }
  }
  const words = last + 1;
  const errors = [...errorWords].filter((i) => i <= last).length;
  return { words, errors, correct: words - errors, errorWords, counts };
}

/** Normalizes a tokenized word for repeat-error matching (strips nikud and surrounding punctuation/maqaf). */
export function normalizeMarkWord(raw) {
  const noMarks = String(raw || '').replace(/[\u0591-\u05C7]/g, '');
  return noMarks.replace(/^[^\u05D0-\u05EA0-9A-Za-z]+|[^\u05D0-\u05EA0-9A-Za-z]+$/g, '').toLowerCase();
}

function parseMarkState(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return typeof raw === 'object' ? raw : null;
}

/**
 * Counts how many times each normalized word was marked with an error across prior readings of the SAME text.
 * Returns Map<normalizedWord, count>.
 */
export function countPriorWordErrors(textContent, priorMarksList = []) {
  const tokens = tokenizeText(textContent || '');
  const keyByIndex = new Map();
  let totalWords = 0;
  for (const t of tokens) {
    if (t.word) {
      totalWords++;
      keyByIndex.set(t.index, normalizeMarkWord(t.text));
    }
  }
  const counts = new Map();
  for (const raw of priorMarksList || []) {
    const state = parseMarkState(raw);
    if (!state) continue;
    const last = state.end === null || state.end === undefined ? totalWords - 1 : Math.min(state.end, totalWords - 1);
    const { errorWords } = summarizeMarks(totalWords, state);
    for (const idx of errorWords) {
      if (idx > last) continue;
      const key = keyByIndex.get(idx);
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return counts;
}

/**
 * Computes for each currently marked word index `i` in `currentState` how many times the student has erred on
 * that word in this text (prior readings of the same text + occurrences up to and including `i` in this reading).
 * Returns Map<wordIndex, cumulativeErrorCount>.
 */
export function computeWordErrorCounts(textContent, currentState = { end: null, marks: [] }, priorCounts = new Map()) {
  const tokens = tokenizeText(textContent || '');
  const keyByIndex = new Map();
  let totalWords = 0;
  for (const t of tokens) {
    if (t.word) {
      totalWords++;
      keyByIndex.set(t.index, normalizeMarkWord(t.text));
    }
  }
  const last = currentState?.end === null || currentState?.end === undefined
    ? totalWords - 1
    : Math.min(currentState.end, totalWords - 1);
  const { errorWords } = summarizeMarks(totalWords, currentState);
  const sortedIndices = [...errorWords].filter((idx) => idx <= last).sort((a, b) => a - b);
  const seenCurrent = new Map();
  const result = new Map();
  for (const idx of sortedIndices) {
    const key = keyByIndex.get(idx);
    if (!key) continue;
    const n = (seenCurrent.get(key) || 0) + 1;
    seenCurrent.set(key, n);
    result.set(idx, (priorCounts?.get?.(key) || 0) + n);
  }
  return result;
}
