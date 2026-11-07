// Compare what the child read (speech-recognition transcript) with the reference text.
// Pure functions – used by the browser prototype and by tests.

const NIKUD = /[֑-ֽֿ-ׇ]/g;         // cantillation + vowel points (maqaf U+05BE handled separately)
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

/** Lower-level form of a word: no nikud, no punctuation, final letters → regular letters. */
export function normalizeWord(w) {
  return String(w).replace(NIKUD, '').replace(/[^א-ת0-9a-zA-Z]/g, '').replace(/[ךםןףץ]/g, (c) => FINALS[c]);
}

/**
 * Vocalized texts are written without matres lectionis (כתיב חסר) while speech recognition returns full spelling
 * (כתיב מלא): "דִּבֵּר" vs "דיבר". Comparing without ו/י bridges that gap.
 */
const skeleton = (n) => n.replace(/[וי]/g, '');

function levenshtein(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

export function sameWord(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const sa = skeleton(a), sb = skeleton(b);
  if (sa && sa === sb) return true;
  return Math.min(a.length, b.length) >= 5 && levenshtein(a, b) <= 1;
}

/**
 * Splits text into display tokens. Words joined by maqaf (כָּל־הַיְּלָדִים) become separate words, as speech
 * recognition returns them separately. Returns [{ text, word: boolean }] – whitespace tokens keep the layout.
 */
export function tokenizeText(text) {
  return String(text).split(/(\s+|(?<=־))/).filter((t) => t !== '' && t !== undefined)
    .map((t) => ({ text: t, word: !!normalizeWord(t) }));
}

export const wordsOf = (text) => String(text).replace(/־/g, ' ').split(/\s+/).map(normalizeWord).filter(Boolean);

/**
 * Word-level alignment (edit distance) of the reference words against the heard words.
 * The child usually stops before the end of the text, so unread words at the end cost nothing.
 * Extra heard words (repetitions, self-corrections) are not counted as errors – as in a standard WCPM check.
 * @returns {{ status: ('ok'|'sub'|'skip'|'unread')[], heard: (string|null)[], extent: number }}
 */
export function alignReading(refWords, hypWords) {
  const n = refWords.length, m = hypWords.length;
  const D = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  const B = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 1 diag, 2 up (skip ref), 3 left (extra hyp)
  // Costs: match 0, substitution 3, skipped word 2, extra word 2 – a wrong word costs a bit more than a skip,
  // so a chain of substitutions never beats "skipped one word + said an extra one".
  const SUB = 3, GAP = 2;
  for (let i = 1; i <= n; i++) { D[i][0] = i * GAP; B[i][0] = 2; }
  for (let j = 1; j <= m; j++) { D[0][j] = j * GAP; B[0][j] = 3; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const diag = D[i - 1][j - 1] + (sameWord(refWords[i - 1], hypWords[j - 1]) ? 0 : SUB);
      const up = D[i - 1][j] + GAP;
      const left = D[i][j - 1] + GAP;
      if (diag <= up && diag <= left) { D[i][j] = diag; B[i][j] = 1; }
      else if (up <= left) { D[i][j] = up; B[i][j] = 2; }
      else { D[i][j] = left; B[i][j] = 3; }
    }
  }
  // Free end on the reference: pick how far the child got.
  let best = 0;
  for (let i = 0; i <= n; i++) if (D[i][m] <= D[best][m]) best = i;
  if (m === 0) best = 0;

  const status = new Array(n).fill('unread');
  const heard = new Array(n).fill(null);
  let i = best, j = m;
  while (i > 0 || j > 0) {
    const b = i > 0 && j > 0 ? B[i][j] : i > 0 ? 2 : 3;
    if (b === 1) {
      const ok = sameWord(refWords[i - 1], hypWords[j - 1]);
      status[i - 1] = ok ? 'ok' : 'sub';
      heard[i - 1] = hypWords[j - 1];
      i--; j--;
    } else if (b === 2) { status[i - 1] = 'skip'; i--; } else { j--; }
  }
  // Trailing skips at the very end of the read part are really "not read yet".
  let extent = best;
  while (extent > 0 && status[extent - 1] === 'skip') { status[extent - 1] = 'unread'; extent--; }
  return { status, heard, extent };
}

/** Summary numbers for a (possibly teacher-corrected) status list. */
export function scoreReading(status, seconds) {
  const extent = status.reduce((last, s, i) => (s !== 'unread' ? i + 1 : last), 0);
  const read = status.slice(0, extent);
  const errors = read.filter((s) => s !== 'ok').length;
  const correct = extent - errors;
  return {
    words: extent, correct, errors,
    accuracy: extent ? Math.round((correct / extent) * 100) : 0,
    wcpm: seconds > 0 ? Math.round((correct * 60) / seconds) : 0,
  };
}
