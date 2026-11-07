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
