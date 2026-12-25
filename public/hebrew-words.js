// Hebrew word analysis, syllabification, morphology (affixes & rules), and game generators.
// Pure functions – shared by the browser and Node unit tests.

import { tokenizeText, letterClusters } from './text-tools.js';

const HEBREW_LETTER = /[\u05D0-\u05EA]/;
const NIKUD_MARK = /[\u0591-\u05C7]/;
const NIKUD_GLOBAL = /[\u0591-\u05C7]/g;
const FULL_VOWEL = /[\u05B1-\u05B9\u05BA\u05BB\u05C7]/; // hatafim, hiriq..holam, qubuts, qamats qatan
const SHORT_VOWEL = /[\u05B4\u05B6\u05B7\u05BB\u05C7]/; // hiriq, segol, patah, qubuts, qamats qatan
const SHVA = /\u05B0/;
const DAGESH = /\u05BC/;
const HOLAM = /[\u05B9\u05BA]/;
const SHIN_DOT = /\u05C1/;
const SIN_DOT = /\u05C2/;

const VOWEL_FAMILIES = [
  { key: 'a', label: 'תנועת אַ (פתח/קמץ)', re: /[\u05B2\u05B7\u05B8]/ },
  { key: 'e', label: 'תנועת אֶ (סגול/צירה)', re: /[\u05B1\u05B5\u05B6]/ },
  { key: 'i', label: 'תנועת אִ (חיריק)', re: /\u05B4/ },
  { key: 'o', label: 'תנועת אוֹ (חולם)', re: /[\u05B3\u05B9\u05BA\u05C7]/ },
  { key: 'u', label: 'תנועת אוּ (שורוק/קובוץ)', re: /\u05BB/ },
];

export const stripNikud = (word) => String(word || '').replace(NIKUD_GLOBAL, '');
export const hasNikud = (word) => NIKUD_MARK.test(String(word || ''));

/** Cleans surrounding punctuation/maqaf from a tokenized Hebrew word while keeping internal letters, nikud, geresh/gershayim. */
export function cleanHebrewWord(raw) {
  const s = String(raw || '').trim();
  const isKeepEnd = (ch) => HEBREW_LETTER.test(ch) || NIKUD_MARK.test(ch) || ch === '״' || ch === '׳' || ch === '"' || ch === '\'';
  let start = 0;
  while (start < s.length && !HEBREW_LETTER.test(s[start])) start++;
  let end = s.length;
  while (end > start && !isKeepEnd(s[end - 1])) end--;
  return s.slice(start, end).replace(/־+$/g, '').trim();
}

/**
 * Extracts the exact containing sentence from a library text around wordIndex (trimmed to 4-8 words if very long).
 * Never invents sentences; returns '' if not found.
 */
export function extractSentenceForWord(textContent, wordIndex) {
  const tokens = tokenizeText(textContent || '');
  const pos = tokens.findIndex((t) => t.word && t.index === wordIndex);
  if (pos === -1) return '';

  const isBoundary = (t) => t.newline || /[.!?؟…]\s*$/.test(t.text);
  let start = pos;
  while (start > 0 && !isBoundary(tokens[start - 1])) start--;
  let end = pos;
  while (end < tokens.length - 1 && !isBoundary(tokens[end])) end++;

  const wordPositions = [];
  for (let i = start; i <= end; i++) {
    if (tokens[i].word) wordPositions.push(i);
  }
  const targetRank = wordPositions.indexOf(pos);
  if (wordPositions.length > 8 && targetRank !== -1) {
    const winStartRank = Math.max(0, Math.min(targetRank - 2, wordPositions.length - 7));
    const winEndRank = Math.min(wordPositions.length - 1, winStartRank + 6);
    start = wordPositions[winStartRank];
    end = wordPositions[winEndRank];
  }
  return tokens.slice(start, end + 1).map((t) => t.text).join('').replace(/\s+/g, ' ').trim();
}

/**
 * Splits a Hebrew text into real sentences (preserving nikud and punctuation).
 * Never invents text; returns [{ sentence, words, wordCount }].
 */
export function extractSentences(textContent) {
  const raw = String(textContent || '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return [];
  const chunks = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.match(/[^.!?؟…]+[.!?؟…]*["״׳']*/g) || [trimmed];
    for (const p of parts) {
      const cleaned = p.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;
      const words = splitSentenceWords(cleaned);
      if (words.length >= 3) chunks.push({ sentence: cleaned, words, wordCount: words.length });
    }
  }
  return chunks;
}

/**
 * Splits a single real sentence into readable display words for a pyramid,
 * keeping nikud, maqaf-joined expressions, and attached punctuation intact,
 * and attaching standalone punctuation/dashes to the preceding word.
 */
export function splitSentenceWords(sentence) {
  const rawParts = String(sentence || '').trim().split(/\s+/).filter(Boolean);
  const words = [];
  for (const part of rawParts) {
    if (HEBREW_LETTER.test(part) || /[0-9A-Za-z]/.test(part)) {
      words.push(part);
    } else if (words.length) {
      words[words.length - 1] += ` ${part}`;
    }
  }
  return words;
}

/**
 * Picks ONE central real sentence from a library text for pyramid fluency reading.
 * Prefers a 5–9 word sentence near the middle of the text; falls back cleanly to 3–12 words
 * or the opening 8 words if the text has no punctuation boundaries. Never invents text.
 */
export function pickCentralSentence(textContent) {
  const sentences = extractSentences(textContent);
  if (!sentences.length) {
    const words = splitSentenceWords(String(textContent || '').replace(/\s+/g, ' '));
    return words.length >= 3 ? words.slice(0, Math.min(8, words.length)).join(' ') : '';
  }
  const ideal = sentences.filter((s) => s.wordCount >= 5 && s.wordCount <= 9);
  const pool = ideal.length ? ideal : sentences.filter((s) => s.wordCount >= 3 && s.wordCount <= 12);
  if (pool.length) {
    const mid = Math.floor((pool.length - 1) / 2);
    return pool[mid].sentence;
  }
  return sentences[0].words.slice(0, 8).join(' ');
}

/**
 * Builds a cumulative word-by-word pyramid from ONE real central sentence of a text:
 * Step 1: [w1]
 * Step 2: [w1, w2]
 * ...
 * Step N: [w1, ..., wN]
 */
export function buildTextPyramid(sentence, { title = '', practiceWords = [] } = {}) {
  const raw = String(sentence || '').replace(/\s+/g, ' ').trim();
  const words = splitSentenceWords(raw).slice(0, 14);
  if (words.length < 3) return null;
  const practicePlains = new Set(
    (practiceWords || []).map((w) => stripNikud(cleanHebrewWord(typeof w === 'string' ? w : w?.word))).filter(Boolean),
  );
  const steps = words.map((_, i) => {
    const slice = words.slice(0, i + 1);
    return {
      stepIndex: i,
      words: slice.map((w, wi) => ({
        text: w,
        isNew: wi === i,
        isPracticeWord: practicePlains.has(stripNikud(cleanHebrewWord(w))),
      })),
      newWord: words[i],
      text: slice.join(' '),
    };
  });
  return {
    sentence: words.join(' '),
    title: String(title || '').trim(),
    words,
    steps,
  };
}

/**
 * Extracts deduplicated challenging words from a library text + teacher's reading_marks.
 * Returns [{ word, plain, reasons: ('word'|'phrase'|'vowel')[], focusCluster: number|null, count, firstIndex, contextSentence }]
 */
export function extractMarkedWords(textContent, readingMarks) {
  let state = { end: null, marks: [] };
  if (typeof readingMarks === 'string') {
    try { state = JSON.parse(readingMarks) || state; } catch { return []; }
  } else if (readingMarks && typeof readingMarks === 'object') {
    state = readingMarks;
  }
  const tokens = tokenizeText(textContent || '');
  const byIndex = new Map();
  for (const t of tokens) {
    if (t.word) byIndex.set(t.index, t.text);
  }
  const last = state.end === null || state.end === undefined ? Infinity : state.end;
  const collected = new Map(); // plain -> entry

  const record = (wordIndex, reason, clusterIdx = null) => {
    if (wordIndex > last) return;
    const raw = byIndex.get(wordIndex);
    if (!raw) return;
    const word = cleanHebrewWord(raw);
    if (!word || !HEBREW_LETTER.test(word)) return;
    const plain = stripNikud(word);
    let adjustedCluster = null;
    if (clusterIdx !== null && clusterIdx !== undefined) {
      const rawClusters = letterClusters(raw);
      const leadingNonHeb = rawClusters.findIndex((cl) => HEBREW_LETTER.test(cl));
      const offset = leadingNonHeb > 0 ? leadingNonHeb : 0;
      const mapped = clusterIdx - offset;
      const cleanLen = letterClusters(word).length;
      if (mapped >= 0 && mapped < cleanLen) adjustedCluster = mapped;
    }
    const existing = collected.get(plain);
    if (existing) {
      existing.count++;
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
      if (existing.focusCluster === null && adjustedCluster !== null) existing.focusCluster = adjustedCluster;
      if (!hasNikud(existing.word) && hasNikud(word)) existing.word = word;
    } else {
      collected.set(plain, {
        word, plain, reasons: [reason], focusCluster: adjustedCluster, count: 1, firstIndex: wordIndex,
        contextSentence: extractSentenceForWord(textContent, wordIndex),
      });
    }
  };

  for (const m of state.marks || []) {
    if (m?.t === 'w') record(m.i, 'word');
    else if (m?.t === 'v') record(m.i, 'vowel', m.c);
    else if (m?.t === 'p') {
      for (let i = m.i; i <= m.j; i++) record(i, 'phrase');
    }
  }

  return [...collected.values()].sort((a, b) => a.firstIndex - b.firstIndex);
}

/** Identifies the base letter and vowel properties of each cluster in a word. */
export function analyzeClusters(word) {
  const clusters = letterClusters(cleanHebrewWord(word));
  return clusters.map((cl, index) => {
    const letter = cl[0] || '';
    const isShuruq = letter === 'ו' && DAGESH.test(cl) && !FULL_VOWEL.test(cl) && !SHVA.test(cl);
    const isHolamMale = letter === 'ו' && HOLAM.test(cl) && !SHVA.test(cl) && !DAGESH.test(cl);
    const hasVowel = FULL_VOWEL.test(cl) || isShuruq;
    const hasShva = SHVA.test(cl);
    const hasDagesh = DAGESH.test(cl) && !isShuruq;
    let vowel = null;
    if (isShuruq) vowel = { key: 'u', label: 'תנועת אוּ (שורוק)' };
    else if (isHolamMale) vowel = { key: 'o', label: 'תנועת אוֹ (חולם מלא)' };
    else {
      const hit = VOWEL_FAMILIES.find((v) => v.re.test(cl));
      if (hit) vowel = { key: hit.key, label: hit.label };
      else if (hasShva) vowel = { key: 'shva', label: 'שווא' };
    }
    return {
      index, text: cl, letter, isHebrew: HEBREW_LETTER.test(letter),
      isShuruq, isHolamMale, hasVowel, hasShva, hasDagesh, vowel,
    };
  });
}

/**
 * Splits a Hebrew word into child-friendly reading syllables (הברות / צירופי קריאה).
 * Works best on vocalized words; falls back cleanly for unvocalized words.
 */
export function segmentSyllables(word) {
  const clean = cleanHebrewWord(word);
  if (!clean) return [];
  const info = analyzeClusters(clean);
  if (info.length <= 1) return [clean];

  // Unvocalized fallback: split by detected affixes or gentle 2-letter chunks.
  if (!hasNikud(clean)) {
    const morph = detectAffixes(clean);
    const parts = [morph.prefix?.text, morph.base, morph.suffix?.text].filter(Boolean);
    if (parts.length > 1) return parts;
    if (clean.length <= 3) return [clean];
    const chunks = [];
    for (let i = 0; i < clean.length; i += 2) {
      if (clean.length - i === 3) { chunks.push(clean.slice(i)); break; }
      chunks.push(clean.slice(i, i + 2));
    }
    return chunks;
  }

  // Build syllable units from letter clusters.
  const units = [];
  let i = 0;
  while (i < info.length) {
    const cur = info[i];
    const next = info[i + 1];

    // Word-initial shuruq ("וּבַגַּן"): stands on its own.
    if (i === 0 && cur.isShuruq) {
      units.push(cur.text);
      i++;
      continue;
    }

    // Consonant + following shuruq / holam male ("פּוּ", "לוֹ", "רוֹ"): form one vowel nucleus.
    if (!cur.hasVowel && !cur.hasShva && next && (next.isShuruq || next.isHolamMale)) {
      let chunk = cur.text + next.text;
      i += 2;
      // Attach silent final/medial mater lectionis or closing consonants.
      const attached = consumeCoda(info, i, false);
      chunk += attached.text;
      i = attached.nextIndex;
      units.push(chunk);
      continue;
    }

    // Word-initial shva (shva na): own light reading step unless the word only has 2 clusters.
    if (i === 0 && cur.hasShva) {
      if (info.length <= 2) {
        units.push(info.map((x) => x.text).join(''));
        break;
      }
      units.push(cur.text);
      i++;
      continue;
    }

    // Medial shva na (e.g., after a dagesh hazak like "יְּ" in "הַיְּלָדִים" or after another shva).
    if (cur.hasShva) {
      if (i === info.length - 1 && units.length) {
        units[units.length - 1] += cur.text;
      } else {
        units.push(cur.text);
      }
      i++;
      continue;
    }

    // Regular vowelized consonant.
    if (cur.hasVowel) {
      let chunk = cur.text;
      const isShort = SHORT_VOWEL.test(cur.text);
      const isHiriqOrTsere = /[\u05B4\u05B5\u05B6]/.test(cur.text);
      i++;
      // Silent yod mater lectionis after hiriq / tsere / segol (e.g., "רִים", "עֵי", "בֵּית").
      if (i < info.length && info[i].letter === 'י' && !info[i].hasVowel && !info[i].hasShva && !info[i].hasDagesh && isHiriqOrTsere) {
        chunk += info[i].text;
        i++;
      }
      // Silent א / ה after a vowel (e.g., "חָה", "רֵא", "קָרָא").
      if (i < info.length && (info[i].letter === 'א' || info[i].letter === 'ה')
        && !info[i].hasVowel && !info[i].hasShva && !info[i].hasDagesh) {
        chunk += info[i].text;
        i++;
      }
      const attached = consumeCoda(info, i, isShort);
      chunk += attached.text;
      i = attached.nextIndex;
      units.push(chunk);
      continue;
    }

    // Bare consonant without vowel (e.g., trailing consonant or missing nikud).
    if (units.length) units[units.length - 1] += cur.text;
    else units.push(cur.text);
    i++;
  }
  return units.filter(Boolean);
}

/** Consumes a closing shva nah or trailing vowel-less consonants at the end of a syllable. */
function consumeCoda(info, idx, prevWasShortVowel) {
  let text = '';
  let i = idx;
  if (i >= info.length) return { text, nextIndex: i };

  // Silent א / ה right after holam/shuruq ("רוֹא", "בּוֹא").
  if ((info[i].letter === 'א' || info[i].letter === 'ה') && !info[i].hasVowel && !info[i].hasShva && !info[i].hasDagesh) {
    text += info[i].text;
    i++;
  }

  if (i >= info.length) return { text, nextIndex: i };

  const cur = info[i];
  const after = info[i + 1];

  // Closing shva nah: after a short vowel, without dagesh, when followed by another letter (not at start).
  if (cur.hasShva && !cur.hasDagesh && (prevWasShortVowel || i === info.length - 1)) {
    // Keep "וְ" or "בְּ" after a prefix? Usually shva after short vowel without dagesh is nah ("מִשְׁפָּחָה", "מַחְשֶׁבֶת", "לִקְרוֹא", "שֻׁלְחָנוֹת").
    // Exception: if this is a prefix boundary? Actually in reading fluency, "מִשְׁ" + "פָּ" + "חָה" is exact!
    text += cur.text;
    i++;
    // At word end, a second final shva (e.g., "כָּתַבְתְּ") also closes the syllable.
    if (i === info.length - 1 && info[i].hasShva) {
      text += info[i].text;
      i++;
    }
    return { text, nextIndex: i };
  }

  // Trailing vowel-less consonant at the very end of the word (or before a silent end letter), NOT followed by shuruq/holam.
  if (!cur.hasVowel && !cur.hasShva && !(after && (after.isShuruq || after.isHolamMale))) {
    if (i === info.length - 1 || (i === info.length - 2 && !after.hasVowel && !after.hasShva)) {
      while (i < info.length && !info[i].hasVowel && !(info[i + 1] && (info[i + 1].isShuruq || info[i + 1].isHolamMale))) {
        text += info[i].text;
        i++;
      }
    }
  }
  return { text, nextIndex: i };
}

// ---------- Hebrew Morphology: Prefixes, Suffixes, and Generalizable Language Rules ----------

// Common Hebrew elementary root words that begin with מ/ש/ה/ב/ל/כ/ו as part of the root or noun pattern (not a prefix).
const ROOT_STARTERS = new Set([
  'בית', 'בוקר', 'בקר', 'בגד', 'בטן', 'ברכה', 'בלון', 'בובה', 'בדיחה', 'בחינה',
  'כדור', 'כלב', 'כסף', 'כוס', 'כיתה', 'כתה', 'כיסא', 'כסא', 'כובע', 'כוכב', 'כף', 'כפית',
  'לילה', 'לחם', 'לב', 'לשון', 'לימון', 'לוח',
  'מים', 'מלך', 'משפחה', 'משחק', 'מכתב', 'מחברת', 'מכונית', 'מורה', 'מילון', 'מלון', 'מחשב', 'מחשבה', 'מסיבה', 'מדבקה', 'מילה', 'מלה', 'מתנה', 'מקום',
  'שמש', 'שלג', 'שקט', 'שמן', 'שבע', 'שעה', 'שיר', 'שולחן', 'שלחן', 'שלום', 'שמחה', 'שדה', 'שפה', 'שבוע',
  'הר', 'הרבה', 'המון', 'הצלחה', 'הפתעה', 'התחלה', 'הפסקה', 'הזדמנות',
  'ורד', 'וילון', 'וילונות',
]);

const GUTTURAL = /^[אהחער]/;

export const PREFIX_RULES = [
  {
    id: 'pre_ve_ha',
    matchPlain: /^וה/,
    minBase: 2,
    clusters: 2,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain)
      && cls[0].letter === 'ו' && (cls[0].hasShva || !hasNikud(cls[0].text))
      && cls[1].letter === 'ה' && (/[\u05B7\u05B8\u05B6]/.test(cls[1].text) || !hasNikud(cls[1].text)),
    label: 'וְהַ־ (ו׳ החיבור + ה׳ הידיעה)',
    short: 'וְהַ־',
    relatedLabel: 'עוד מילים שמתחילות ב־וְהַ:',
    meaning: 'מחברת את המילה וגם מציינת משהו מסוים ("וגם ה...")',
    examples: ['וְהַיֶּלֶד', 'וְהַסֵּפֶר', 'וְהַכֶּלֶב', 'וְהַמּוֹרָה', 'וְהַגַּן', 'וְהַבַּיִת', 'וְהַשֶּׁמֶשׁ', 'וְהַחֲבֵרִים'],
  },
  {
    id: 'pre_hit',
    matchPlain: /^הת/,
    minBase: 3,
    clusters: 2,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain)
      && cls[0].letter === 'ה' && (/\u05B4/.test(cls[0].text) || !hasNikud(cls[0].text))
      && cls[1].letter === 'ת' && (cls[1].hasShva || !hasNikud(cls[1].text)),
    label: 'הִתְ־ (תבנית פועל)',
    short: 'הִתְ־',
    relatedLabel: 'עוד מילים שמתחילות ב־הִתְ:',
    meaning: 'פותחת פעולות שאדם עושה לעצמו או יחד עם אחרים',
    examples: ['הִתְלַבֵּשׁ', 'הִתְחִיל', 'הִתְקַדֵּם', 'הִתְחַבֵּר', 'הִתְרַגֵּשׁ', 'הִתְעוֹרֵר', 'הִתְיַשֵּׁב', 'הִתְאַמֵּן'],
  },
  {
    id: 'pre_ha',
    matchPlain: /^ה/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain)
      && cls[0].letter === 'ה' && (/[\u05B7\u05B8\u05B6]/.test(cls[0].text) || !hasNikud(cls[0].text))
      && (!hasNikud(cls[0].text) || cls[1]?.hasDagesh || GUTTURAL.test(cls[1]?.letter || '') || cls[1]?.letter === 'י'),
    label: 'הַ־ (ה׳ הידיעה)',
    short: 'הַ־',
    relatedLabel: 'עוד מילים שמתחילות ב־הַ:',
    meaning: 'מציינת דבר מסוים שאנחנו מכירים ("הספר הזה")',
    examples: ['הַבַּיִת', 'הַסֵּפֶר', 'הַיֶּלֶד', 'הַשֶּׁמֶשׁ', 'הַכִּתָּה', 'הַגַּן', 'הַכֶּלֶב', 'הַמּוֹרָה', 'הַחַלּוֹן'],
  },
  {
    id: 'pre_ve',
    matchPlain: /^ו/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain)
      && cls[0].letter === 'ו' && (cls[0].hasShva || cls[0].isShuruq || /[\u05B7\u05B8\u05B4]/.test(cls[0].text) || !hasNikud(cls[0].text)),
    label: 'וְ־ / וּ־ (ו׳ החיבור)',
    short: 'וְ־',
    relatedLabel: 'עוד מילים שמתחילות ב־וְ / וּ:',
    meaning: 'מחברת בין מילים או רעיונות ("וגם...")',
    examples: ['וְיֶלֶד', 'וְסֵפֶר', 'וּבַיִת', 'וְכֻלָּם', 'וְשֶׁמֶשׁ', 'וְחָבֵר', 'וּמַיִם', 'וְגַן'],
  },
  {
    id: 'pre_be',
    matchPlain: /^ב/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain) && cls.length >= 3
      && cls[0].letter === 'ב'
      && (cls[0].hasShva || /\u05B4/.test(cls[0].text) || (/[\u05B7\u05B8]/.test(cls[0].text) && (cls[1]?.hasDagesh || GUTTURAL.test(cls[1]?.letter || '')))),
    label: 'בְּ־ / בַּ־ (בתוך / בזמן)',
    short: 'בְּ/בַּ־',
    relatedLabel: 'עוד מילים שמתחילות ב־בְּ / בַּ:',
    meaning: 'מראה מקום או זמן ("בתוך...", ובַּ = בְּ + הַ)',
    examples: ['בַּגַּן', 'בַּבַּיִת', 'בַּכִּתָּה', 'בַּחָצֵר', 'בְּסֵפֶר', 'בְּשִׂמְחָה', 'בַּבֹּקֶר', 'בָּעֶרֶב'],
  },
  {
    id: 'pre_le_dir',
    matchPlain: /^ל/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain) && cls.length >= 3
      && cls[0].letter === 'ל'
      && /[\u05B7\u05B8]/.test(cls[0].text) && (cls[1]?.hasDagesh || GUTTURAL.test(cls[1]?.letter || '')),
    label: 'לַ־ (אל ה...)',
    short: 'לַ־',
    relatedLabel: 'עוד מילים שמתחילות ב־לַ:',
    meaning: 'מציינת כיוון ("אל ה...")',
    examples: ['לַגַּן', 'לַבַּיִת', 'לַכִּתָּה', 'לַחָצֵר', 'לַסִּפְרִיָּה', 'לַיָּם', 'לָעִיר', 'לַשֻּׁלְחָן'],
  },
  {
    id: 'pre_le_inf',
    matchPlain: /^ל/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain) && cls.length >= 3
      && cls[0].letter === 'ל'
      && (cls[0].hasShva || /\u05B4/.test(cls[0].text)),
    label: 'לִ־ / לְ־ (פעולה)',
    short: 'לִ/לְ־',
    relatedLabel: 'עוד מילים שמתחילות ב־לִ / לְ:',
    meaning: 'פותחת שם פועל ("כדי לעשות...")',
    examples: ['לִקְרוֹא', 'לִכְתֹּב', 'לִשְׁמֹעַ', 'לִלְמֹד', 'לִשְׂמֹחַ', 'לְסַפֵּר', 'לְשַׂחֵק', 'לִצְחֹק'],
  },
  {
    id: 'pre_me',
    matchPlain: /^מ/,
    minBase: 3,
    clusters: 1,
    validate: (cls) => cls.length >= 4 && cls[0].letter === 'מ' && cls[0].hasShva,
    label: 'מְ־ (פועל בהווה)',
    short: 'מְ־',
    relatedLabel: 'עוד מילים שמתחילות ב־מְ:',
    meaning: 'פותחת פעלים בהווה',
    examples: ['מְסַפֵּר', 'מְשַׂחֵק', 'מְחַיֵּךְ', 'מְלַמֵּד', 'מְצַיֵּר', 'מְטַיֵּל', 'מְדַבֵּר', 'מְנַגֵּן'],
  },
  {
    id: 'pre_mi',
    matchPlain: /^מ/,
    minBase: 3,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain) && cls.length >= 4
      && cls[0].letter === 'מ' && (/\u05B5/.test(cls[0].text) || (/\u05B4/.test(cls[0].text) && cls[1]?.hasDagesh)),
    label: 'מִ־ / מֵ־ (מִן...)',
    short: 'מִ/מֵ־',
    relatedLabel: 'עוד מילים שמתחילות ב־מִ / מֵ:',
    meaning: 'מציינת "מִן..."',
    examples: ['מֵהַגַּן', 'מֵהַבַּיִת', 'מֵהַכִּתָּה', 'מֵהַחָצֵר', 'מִבַּיִת', 'מִכִּתָּה', 'מֵהַסֵּפֶר', 'מֵהַיָּם'],
  },
  {
    id: 'pre_she',
    matchPlain: /^ש/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain) && cls.length >= 3
      && cls[0].letter === 'ש' && /\u05B6/.test(cls[0].text) && SHIN_DOT.test(cls[0].text),
    label: 'שֶׁ־ (ש׳ הזיקה)',
    short: 'שֶׁ־',
    relatedLabel: 'עוד מילים שמתחילות ב־שֶׁ:',
    meaning: 'מקשרת בין משפטים ("אֲשֶׁר...")',
    examples: ['שֶׁלּוֹ', 'שֶׁהָיָה', 'שֶׁקָּרָא', 'שֶׁלָּנוּ', 'שֶׁלִּי', 'שֶׁבָּא', 'שֶׁרָאָה', 'שֶׁלָּהֶם'],
  },
  {
    id: 'pre_ke',
    matchPlain: /^כ/,
    minBase: 2,
    clusters: 1,
    validate: (cls, plain) => !ROOT_STARTERS.has(plain) && cls.length >= 3
      && cls[0].letter === 'כ'
      && (cls[0].hasShva || (/[\u05B7\u05B8]/.test(cls[0].text) && (cls[1]?.hasDagesh || GUTTURAL.test(cls[1]?.letter || '')))),
    label: 'כְּ־ / כַּ־ (כמו / כאשר)',
    short: 'כְּ/כַּ־',
    relatedLabel: 'עוד מילים שמתחילות ב־כְּ / כַּ:',
    meaning: 'מראה דמיון ("כמו...") או זמן ("כאשר...")',
    examples: ['כַּשֶּׁמֶשׁ', 'כְּמוֹ', 'כְּשֶׁבָּא', 'כְּגִבּוֹר', 'כַּיָּם', 'כַּכּוֹכָב', 'כְּחָבֵר'],
  },
];

export const SUFFIX_RULES = [
  {
    id: 'suf_ayim',
    matchPlain: /יים$|ים$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const a = cls.at(-3), b = cls.at(-2), c = cls.at(-1);
      return c.letter === 'ם' && b.letter === 'י' && /\u05B4/.test(b.text) && /\u05B7/.test(a.text);
    },
    label: '־ַיִם (סיומת זוגי)',
    short: '־ַיִם',
    relatedLabel: 'עוד מילים שנגמרות ב־ַיִם:',
    meaning: 'מציינת זוג (שניים מאותו דבר)',
    examples: ['עֵינַיִם', 'יָדַיִם', 'נַעֲלַיִם', 'שְׁעָתַיִם', 'רַגְלַיִם', 'אָזְנַיִם', 'גַּרְבַּיִם', 'מִשְׁקָפַיִם'],
  },
  {
    id: 'suf_im',
    matchPlain: /ים$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1), prev = cls.at(-3);
      return c.letter === 'ם' && b.letter === 'י' && !b.hasVowel && (/\u05B4/.test(prev.text) || !hasNikud(prev.text));
    },
    label: '־ִים (סיומת רבים – זכר)',
    short: '־ִים',
    relatedLabel: 'עוד מילים שנגמרות ב־ִים:',
    meaning: 'מציינת יותר מאחד (רבים)',
    examples: ['יְלָדִים', 'חֲבֵרִים', 'סְפָרִים', 'כּוֹכָבִים', 'שִׁירִים', 'פְּרָחִים', 'עֵצִים', 'כַּדּוּרִים', 'תַּלְמִידִים'],
  },
  {
    id: 'suf_ot',
    matchPlain: /ות$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1);
      return c.letter === 'ת' && b.letter === 'ו' && (b.isHolamMale || !hasNikud(b.text));
    },
    label: '־וֹת (סיומת רבות – נקבה)',
    short: '־וֹת',
    relatedLabel: 'עוד מילים שנגמרות ב־וֹת:',
    meaning: 'מציינת יותר מאחת (רבות)',
    examples: ['שֻׁלְחָנוֹת', 'מַחְבָּרוֹת', 'תְּמוּנוֹת', 'כִּתּוֹת', 'חַלּוֹנוֹת', 'עֻגּוֹת', 'מַתָּנוֹת', 'יְלָדוֹת', 'בֻּבּוֹת', 'גִּנּוֹת'],
  },
  {
    id: 'suf_ut',
    matchPlain: /ות$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1);
      return c.letter === 'ת' && b.letter === 'ו' && b.isShuruq;
    },
    label: '־וּת (שם עצם מופשט)',
    short: '־וּת',
    relatedLabel: 'עוד מילים שנגמרות ב־וּת:',
    meaning: 'הופכת תכונה או מצב לשם עצם',
    examples: ['חֲבֵרוּת', 'יַלְדוּת', 'זְהִירוּת', 'מְהִירוּת', 'סַבְלָנוּת', 'נְדִיבוּת', 'שְׁלֵמוּת', 'קַלּוּת'],
  },
  {
    id: 'suf_it',
    matchPlain: /ית$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1), prev = cls.at(-3);
      return c.letter === 'ת' && b.letter === 'י' && !b.hasVowel && (/\u05B4/.test(prev.text) || !hasNikud(prev.text));
    },
    label: '־ִית (סיומת ־ִית)',
    short: '־ִית',
    relatedLabel: 'עוד מילים שנגמרות ב־ִית:',
    meaning: 'מסמנת נקבה, שפה או חפץ קטן',
    examples: ['מְכוֹנִית', 'כַּפִּית', 'עִבְרִית', 'תּוֹכְנִית', 'שַׂקִּית', 'כּוֹסִית', 'מַשָּׂאִית', 'מוֹנִית'],
  },
  {
    id: 'suf_on',
    matchPlain: /ון$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1);
      return c.letter === 'ן' && b.letter === 'ו' && (b.isHolamMale || !hasNikud(b.text));
    },
    label: '־וֹן (סיומת ־וֹן)',
    short: '־וֹן',
    relatedLabel: 'עוד מילים שנגמרות ב־וֹן:',
    meaning: 'מציינת הקטנה או אוסף',
    examples: ['יַלְדוֹן', 'מִלּוֹן', 'עִתּוֹן', 'סִפְרוֹן', 'דֻּבּוֹן', 'כַּלְבּוֹן', 'גּוּרוֹן', 'שִׁירוֹן'],
  },
  {
    id: 'suf_ti',
    matchPlain: /תי$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1);
      return c.letter === 'י' && !c.hasVowel && b.letter === 'ת' && (/\u05B4/.test(b.text) || !hasNikud(b.text));
    },
    label: '־תִּי (אני בעבר)',
    short: '־תִּי',
    relatedLabel: 'עוד מילים שנגמרות ב־תִּי:',
    meaning: 'מראה ש"אני" עשיתי את הפעולה בעבר',
    examples: ['קָרָאתִי', 'הָלַכְתִּי', 'כָּתַבְתִּי', 'לָמַדְתִּי', 'שִׂחַקְתִּי', 'שָׁמַעְתִּי', 'רָאִיתִי', 'אָהַבְתִּי'],
  },
  {
    id: 'suf_nu',
    matchPlain: /נו$/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const b = cls.at(-2), c = cls.at(-1);
      return c.letter === 'ו' && (c.isShuruq || !hasNikud(c.text)) && b.letter === 'נ';
    },
    label: '־נוּ (אנחנו / שלנו)',
    short: '־נוּ',
    relatedLabel: 'עוד מילים שנגמרות ב־נוּ:',
    meaning: 'מראה "אנחנו" בעבר או "שלנו"',
    examples: ['קָרָאנוּ', 'שִׂחַקְנוּ', 'לָמַדְנוּ', 'בֵּיתֵנוּ', 'שָׁמַעְנוּ', 'רָאִינוּ', 'הָלַכְנוּ', 'כָּתַבְנוּ'],
  },
  {
    id: 'suf_ah',
    matchPlain: /ה$/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => {
      if (cls.length < 3) return false;
      const last = cls.at(-1), prev = cls.at(-2);
      return last.letter === 'ה' && !last.hasVowel && !last.hasDagesh && /\u05B8/.test(prev.text);
    },
    label: '־ָה (סיומת קמץ + ה׳)',
    short: '־ָה',
    relatedLabel: 'עוד מילים שנגמרות ב־ָה:',
    meaning: 'לרוב מסמנת נקבה או שם פעולה',
    examples: ['מִשְׁפָּחָה', 'יַלְדָּה', 'כְּתִיבָה', 'תְּמוּנָה', 'כִּתָּה', 'גִּנָּה', 'מַתָּנָה', 'שִׂמְחָה', 'בְּרָכָה'],
  },
  {
    id: 'suf_u',
    matchPlain: /ו$/,
    minBase: 3,
    clusters: 1,
    validate: (cls) => {
      if (cls.length < 4) return false;
      const last = cls.at(-1);
      return last.letter === 'ו' && last.isShuruq;
    },
    label: '־וּ (רבים בעבר)',
    short: '־וּ',
    relatedLabel: 'עוד מילים שנגמרות ב־וּ:',
    meaning: 'מראה ש"הם" עשו את הפעולה',
    examples: ['צָחֲקוּ', 'הָלְכוּ', 'קָרְאוּ', 'שָׂמְחוּ', 'כָּתְבוּ', 'לָמְדוּ', 'שָׁמְעוּ', 'אָכְלוּ'],
  },
];

// Pure, exact sound-pattern rules (NEVER mixing וֹ with וּ or שׁ with שׂ, and NEVER attaching unrelated fallback words!).
export const PHONICS_RULES = [
  {
    id: 'ph_holam_male',
    test: (cls) => cls.some((c, idx) => idx > 0 && c.isHolamMale),
    label: 'ו׳ החולם (וֹ)',
    short: 'וֹ (אוֹ)',
    relatedLabel: 'עוד מילים עם וֹ (אוֹ):',
    meaning: 'צליל אוֹ – נקודה מעל הו׳',
    examples: ['שָׁלוֹם', 'חַלּוֹן', 'אוֹר', 'סוֹד', 'גָּדוֹל', 'יָרוֹק', 'כָּחוֹל', 'קוֹל', 'שָׁעוֹן'],
  },
  {
    id: 'ph_shuruq',
    test: (cls) => cls.some((c, idx) => idx > 0 && c.isShuruq),
    label: 'ו׳ השורוק (וּ)',
    short: 'וּ (אוּ)',
    relatedLabel: 'עוד מילים עם וּ (אוּ):',
    meaning: 'צליל אוּ – נקודה באמצע הו׳',
    examples: ['סִפּוּר', 'תַּפּוּחַ', 'כַּדּוּר', 'חִבּוּק', 'רִקּוּד', 'צִיּוּר', 'טִיּוּל', 'שִׁעוּר', 'שׁוּעָל'],
  },
  {
    id: 'ph_sin',
    test: (cls) => cls.some((c) => c.letter === 'ש' && SIN_DOT.test(c.text)),
    label: 'שׂ שמאלית',
    short: 'שׂ',
    relatedLabel: 'עוד מילים עם שׂ:',
    meaning: 'צליל ס׳ – נקודה בצד שמאל של הש׳',
    examples: ['שִׂמְחָה', 'מְשַׂחֵק', 'שָׂדֶה', 'שָׂפָה', 'עֶשֶׂר', 'מִשְׂחָק', 'שָׂמֵחַ', 'שִׂיחָה'],
  },
  {
    id: 'ph_syllables',
    test: () => true,
    label: 'פירוק להברות',
    short: 'הברות',
    relatedLabel: '',
    meaning: 'קוראים חלק-חלק ומחברים',
    examples: [],
  },
];

/** Detects prefix + base + suffix for a Hebrew word. */
export function detectAffixes(word) {
  const clean = cleanHebrewWord(word);
  const cls = analyzeClusters(clean);
  const plain = stripNikud(clean);
  if (cls.length < 3) return { prefix: null, base: clean, suffix: null, rules: [] };

  let start = 0;
  let end = cls.length;
  let prefix = null;
  let suffix = null;

  for (const rule of PREFIX_RULES) {
    if (!rule.matchPlain.test(plain)) continue;
    if (cls.length - rule.clusters < rule.minBase) continue;
    if (rule.validate(cls, plain)) {
      prefix = { ...rule, text: cls.slice(0, rule.clusters).map((c) => c.text).join('') };
      start = rule.clusters;
      break;
    }
  }

  const remaining = cls.slice(start);
  const remPlain = stripNikud(remaining.map((c) => c.text).join(''));
  for (const rule of SUFFIX_RULES) {
    if (!rule.matchPlain.test(remPlain)) continue;
    if (remaining.length - rule.clusters < rule.minBase) continue;
    if (rule.validate(remaining, remPlain)) {
      suffix = { ...rule, text: cls.slice(end - rule.clusters, end).map((c) => c.text).join('') };
      end = end - rule.clusters;
      break;
    }
  }

  const base = cls.slice(start, end).map((c) => c.text).join('');
  const rules = [prefix, suffix].filter(Boolean);
  return { prefix, base, suffix, rules };
}

/** Deterministic small hash for picking varied non-repeating examples per word. */
function hashWord(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * Full pedagogical analysis of a practice word:
 * syllables, morphological parts (prefix/base/suffix), primary rule, and genuinely matching similar words.
 */
export function analyzeWord(word, { customSyllables = null, focusCluster = null, teacherTip = null, excludeRelated = null } = {}) {
  const clean = cleanHebrewWord(word);
  const clusters = analyzeClusters(clean);
  const syllables = Array.isArray(customSyllables) && customSyllables.length
    ? customSyllables
    : segmentSyllables(clean);
  const morph = detectAffixes(clean);
  const phonics = PHONICS_RULES.find((r) => r.test(clusters)) || PHONICS_RULES.at(-1);

  const parts = [];
  if (morph.prefix) parts.push({ role: 'prefix', text: morph.prefix.text, rule: morph.prefix });
  if (morph.base) parts.push({ role: 'base', text: morph.base, rule: null });
  if (morph.suffix) parts.push({ role: 'suffix', text: morph.suffix.text, rule: morph.suffix });

  const primaryRule = morph.suffix || morph.prefix || phonics;
  const allRules = [...morph.rules];
  if (!allRules.length || (phonics.id !== 'ph_syllables' && allRules.length < 2)) allRules.push(phonics);

  const plainSelf = stripNikud(clean);
  const pool = (primaryRule.examples || []).filter((ex) => stripNikud(ex) !== plainSelf);
  // Rotate starting offset by word hash so different words don't always show the first 3 examples.
  const offset = pool.length ? hashWord(plainSelf) % pool.length : 0;
  const rotated = pool.length ? [...pool.slice(offset), ...pool.slice(0, offset)] : [];
  const preferred = excludeRelated ? rotated.filter((ex) => !excludeRelated.has(stripNikud(ex))) : rotated;
  const relatedWords = (preferred.length >= 3 ? preferred : [...preferred, ...rotated.filter((ex) => !preferred.includes(ex))]).slice(0, 3);
  if (excludeRelated) {
    for (const rw of relatedWords) excludeRelated.add(stripNikud(rw));
  }

  let focusInfo = null;
  if (Number.isInteger(focusCluster) && clusters[focusCluster]) {
    const fc = clusters[focusCluster];
    focusInfo = {
      index: focusCluster,
      text: fc.text,
      hint: fc.vowel ? `שימו לב לצירוף "${fc.text}" – ${fc.vowel.label}` : `שימו לב לאות "${fc.text}" במילה`,
    };
  }

  return {
    word: clean,
    plain: plainSelf,
    clusters,
    syllables,
    prefix: morph.prefix,
    base: morph.base,
    suffix: morph.suffix,
    parts,
    primaryRule,
    rules: allRules,
    relatedWords,
    relatedLabel: primaryRule.relatedLabel || '',
    focusInfo,
    teacherTip: teacherTip ? String(teacherTip).trim() : null,
  };
}

// ---------- Practice Motivation: Ranks & Points ----------

export const PRACTICE_RANKS = [
  { min: 0, icon: '🌱', title: 'חוקר/ת מילים', m: 'חוקר מילים', f: 'חוקרת מילים' },
  { min: 50, icon: '🔍', title: 'בלש/ית צלילים', m: 'בלש צלילים', f: 'בלשית צלילים' },
  { min: 150, icon: '🧩', title: 'בנאי/ת מילים', m: 'בנאי מילים', f: 'בנאית מילים' },
  { min: 300, icon: '🚀', title: 'קורא/ת זריז/ה', m: 'קורא זריז', f: 'קוראת זריזה' },
  { min: 600, icon: '👑', title: 'אלוף/ת המילים', m: 'אלוף המילים', f: 'אלופת המילים' },
];

export function rankForPoints(points = 0, gender = null) {
  const p = Math.max(0, Number(points) || 0);
  let idx = 0;
  for (let i = 0; i < PRACTICE_RANKS.length; i++) {
    if (p >= PRACTICE_RANKS[i].min) idx = i;
  }
  const cur = PRACTICE_RANKS[idx];
  const next = PRACTICE_RANKS[idx + 1] || null;
  const labelOf = (r) => (gender === 'm' ? r.m : gender === 'f' ? r.f : r.title);
  return {
    level: idx + 1,
    icon: cur.icon,
    title: labelOf(cur),
    points: p,
    next: next ? {
      icon: next.icon,
      title: labelOf(next),
      remaining: next.min - p,
      progress: Math.max(0, Math.min(1, (p - cur.min) / (next.min - cur.min))),
    } : null,
  };
}

// ---------- Game Generators (Pure, Deterministic-Testable) ----------

/** Shuffles a copy of an array (optional rng for deterministic tests). */
export function shuffle(list, rng = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Generates visually/morphologically close look-alike vocalized distractors for Rapid Flash Recognition.
 * In 'challenge' mode, prioritizes razor-thin nikud / dagesh / shin-sin minimal pairs!
 */
export function generateLookalikes(word, pool = [], optsOrRng = Math.random) {
  const opts = typeof optsOrRng === 'function' ? { rng: optsOrRng } : (optsOrRng || {});
  const rng = opts.rng || Math.random;
  const challenge = opts.difficulty === 'challenge';
  const info = analyzeWord(word);
  const seen = new Set([info.word]);
  const candidates = [];
  const push = (w) => {
    const c = cleanHebrewWord(w);
    if (c && !seen.has(c) && HEBREW_LETTER.test(c)) { seen.add(c); candidates.push(c); }
  };

  const addMinimalNikud = () => {
    if (info.word.includes('וֹ')) push(info.word.replace('וֹ', 'וּ'));
    if (info.word.includes('וּ')) push(info.word.replace('וּ', 'וֹ'));
    if (info.word.includes('\u05C1')) push(info.word.replace('\u05C1', '\u05C2'));
    if (info.word.includes('\u05C2')) push(info.word.replace('\u05C2', '\u05C1'));
    if (info.word.includes('\u05BC')) push(info.word.replace('\u05BC', ''));
    if (info.word.includes('\u05B7')) push(info.word.replace('\u05B7', '\u05B4'));
    else if (info.word.includes('\u05B4')) push(info.word.replace('\u05B4', '\u05B7'));
    if (info.word.includes('\u05B8')) push(info.word.replace('\u05B8', '\u05B5'));
    else if (info.word.includes('\u05B5')) push(info.word.replace('\u05B5', '\u05B8'));
    if (info.word.includes('\u05B6')) push(info.word.replace('\u05B6', '\u05B8'));
  };

  const addMorphNeighbors = () => {
    if (info.suffix?.id === 'suf_im') push((info.prefix?.text || '') + info.base + 'וֹת');
    else if (info.suffix?.id === 'suf_ot') {
      push((info.prefix?.text || '') + info.base + 'וּת');
      push((info.prefix?.text || '') + info.base + 'ִים');
    } else if (info.suffix?.id === 'suf_ut') push((info.prefix?.text || '') + info.base + 'וֹת');
    if (info.prefix) push(info.base + (info.suffix?.text || ''));
    if (info.suffix) push((info.prefix?.text || '') + info.base);
    if (!info.prefix) push('הַ' + info.word);
    if (!info.prefix || info.prefix.id !== 'pre_ve') push('וְ' + (info.prefix ? info.base + (info.suffix?.text || '') : info.word));
  };

  if (challenge) { addMinimalNikud(); addMorphNeighbors(); }
  else { addMorphNeighbors(); addMinimalNikud(); }

  for (const w of [...pool, ...info.relatedWords, 'מִשְׁפָּחָה', 'חֲבֵרִים', 'סְפָרִים', 'תַּלְמִיד']) push(w);

  return shuffle([info.word, ...candidates.slice(0, 3)], rng);
}

/**
 * Multiple distinct visual analogy pairs per affix so questions never repeat across a round,
 * and every example strictly matches the exact affix detected on the student's word!
 */
const VISUAL_ANALOGIES = {
  pre_ha: [
    { affix: 'הַ־', role: 'prefix', exFrom: 'בַּיִת', exTo: 'הַבַּיִת', targetFrom: 'סֵפֶר', answer: 'הַסֵּפֶר', distractors: ['וְסֵפֶר', 'בְּסֵפֶר', 'סְפָרִים'] },
    { affix: 'הַ־', role: 'prefix', exFrom: 'יֶלֶד', exTo: 'הַיֶּלֶד', targetFrom: 'כֶּלֶב', answer: 'הַכֶּלֶב', distractors: ['וְכֶלֶב', 'לְכֶלֶב', 'כְּלָבִים'] },
    { affix: 'הַ־', role: 'prefix', exFrom: 'גַּן', exTo: 'הַגַּן', targetFrom: 'שֶׁמֶשׁ', answer: 'הַשֶּׁמֶשׁ', distractors: ['וְשֶׁמֶשׁ', 'בַּשֶּׁמֶשׁ', 'לַשֶּׁמֶשׁ'] },
  ],
  pre_ve_ha: [
    { affix: 'וְהַ־', role: 'prefix', exFrom: 'סֵפֶר', exTo: 'וְהַסֵּפֶר', targetFrom: 'כֶּלֶב', answer: 'וְהַכֶּלֶב', distractors: ['הַכֶּלֶב', 'וְכֶלֶב', 'בַּכֶּלֶב'] },
    { affix: 'וְהַ־', role: 'prefix', exFrom: 'גַּן', exTo: 'וְהַגַּן', targetFrom: 'בַּיִת', answer: 'וְהַבַּיִת', distractors: ['הַבַּיִת', 'וּבַיִת', 'לַבַּיִת'] },
  ],
  pre_ve: [
    { affix: 'וְ־', role: 'prefix', exFrom: 'סֵפֶר', exTo: 'וְסֵפֶר', targetFrom: 'יֶלֶד', answer: 'וְיֶלֶד', distractors: ['הַיֶּלֶד', 'לְיֶלֶד', 'בְּיֶלֶד'] },
    { affix: 'וְ־', role: 'prefix', exFrom: 'גַּן', exTo: 'וְגַן', targetFrom: 'שֶׁמֶשׁ', answer: 'וְשֶׁמֶשׁ', distractors: ['הַשֶּׁמֶשׁ', 'בַּשֶּׁמֶשׁ', 'לַשֶּׁמֶשׁ'] },
  ],
  pre_be: [
    { affix: 'בַּ־', role: 'prefix', exFrom: 'גַּן', exTo: 'בַּגַּן', targetFrom: 'כִּתָּה', answer: 'בַּכִּתָּה', distractors: ['לַכִּתָּה', 'מֵהַכִּתָּה', 'הַכִּתָּה'] },
    { affix: 'בַּ־', role: 'prefix', exFrom: 'בַּיִת', exTo: 'בַּבַּיִת', targetFrom: 'חָצֵר', answer: 'בַּחָצֵר', distractors: ['לַחָצֵר', 'מֵהַחָצֵר', 'הֶחָצֵר'] },
  ],
  pre_le_dir: [
    { affix: 'לַ־', role: 'prefix', exFrom: 'בַּיִת', exTo: 'לַבַּיִת', targetFrom: 'גַּן', answer: 'לַגַּן', distractors: ['בַּגַּן', 'מֵהַגַּן', 'הַגַּן'] },
    { affix: 'לַ־', role: 'prefix', exFrom: 'חָצֵר', exTo: 'לַחָצֵר', targetFrom: 'כִּתָּה', answer: 'לַכִּתָּה', distractors: ['בַּכִּתָּה', 'מֵהַכִּתָּה', 'הַכִּתָּה'] },
  ],
  pre_le_inf: [
    { affix: 'לִ־', role: 'prefix', exFrom: 'כָּתַב', exTo: 'לִכְתֹּב', targetFrom: 'לָמַד', answer: 'לִלְמֹד', distractors: ['לָמַדְתִּי', 'לוֹמֵד', 'לָמְדוּ'] },
    { affix: 'לִ־', role: 'prefix', exFrom: 'שָׁמַע', exTo: 'לִשְׁמֹעַ', targetFrom: 'קָרָא', answer: 'לִקְרוֹא', distractors: ['קָרָאתִי', 'קוֹרֵא', 'קָרְאוּ'] },
  ],
  pre_me: [
    { affix: 'מְ־', role: 'prefix', exFrom: 'סִפֵּר', exTo: 'מְסַפֵּר', targetFrom: 'שִׂחֵק', answer: 'מְשַׂחֵק', distractors: ['שִׂחַקְתִּי', 'לְשַׂחֵק', 'שִׂחֲקוּ'] },
    { affix: 'מְ־', role: 'prefix', exFrom: 'לִמֵּד', exTo: 'מְלַמֵּד', targetFrom: 'צִיֵּר', answer: 'מְצַיֵּר', distractors: ['צִיַּרְתִּי', 'לְצַיֵּר', 'צִיְּרוּ'] },
  ],
  pre_mi: [
    { affix: 'מֵהַ־', role: 'prefix', exFrom: 'גַּן', exTo: 'מֵהַגַּן', targetFrom: 'בַּיִת', answer: 'מֵהַבַּיִת', distractors: ['בַּבַּיִת', 'לַבַּיִת', 'הַבַּיִת'] },
    { affix: 'מֵהַ־', role: 'prefix', exFrom: 'כִּתָּה', exTo: 'מֵהַכִּתָּה', targetFrom: 'חָצֵר', answer: 'מֵהַחָצֵר', distractors: ['בַּחָצֵר', 'לַחָצֵר', 'הֶחָצֵר'] },
  ],
  pre_she: [
    { affix: 'שֶׁ־', role: 'prefix', exFrom: 'הָיָה', exTo: 'שֶׁהָיָה', targetFrom: 'קָרָא', answer: 'שֶׁקָּרָא', distractors: ['וְקָרָא', 'לִקְרוֹא', 'קָרְאוּ'] },
    { affix: 'שֶׁ־', role: 'prefix', exFrom: 'בָּא', exTo: 'שֶׁבָּא', targetFrom: 'רָאָה', answer: 'שֶׁרָאָה', distractors: ['וְרָאָה', 'רָאוּ', 'לִרְאוֹת'] },
  ],
  pre_ke: [
    { affix: 'כַּ־', role: 'prefix', exFrom: 'יָם', exTo: 'כַּיָּם', targetFrom: 'שֶׁמֶשׁ', answer: 'כַּשֶּׁמֶשׁ', distractors: ['בַּשֶּׁמֶשׁ', 'לַשֶּׁמֶשׁ', 'הַשֶּׁמֶשׁ'] },
  ],
  pre_hit: [
    { affix: 'הִתְ־', role: 'prefix', exFrom: 'רָחַץ', exTo: 'הִתְרַחֵץ', targetFrom: 'לָבַשׁ', answer: 'הִתְלַבֵּשׁ', distractors: ['לְבוּשׁ', 'לוֹבֵשׁ', 'לָבְשׁוּ'] },
    { affix: 'הִתְ־', role: 'prefix', exFrom: 'חִבֵּר', exTo: 'הִתְחַבֵּר', targetFrom: 'קִדֵּם', answer: 'הִתְקַדֵּם', distractors: ['מְקַדֵּם', 'קִדְּמוּ', 'לְקַדֵּם'] },
  ],
  suf_im: [
    { affix: '־ִים', role: 'suffix', exFrom: 'יֶלֶד', exTo: 'יְלָדִים', targetFrom: 'כּוֹכָב', answer: 'כּוֹכָבִים', distractors: ['כּוֹכָבוֹת', 'כּוֹכָבוּת', 'הַכּוֹכָב'] },
    { affix: '־ִים', role: 'suffix', exFrom: 'סֵפֶר', exTo: 'סְפָרִים', targetFrom: 'חָבֵר', answer: 'חֲבֵרִים', distractors: ['חֲבֵרוֹת', 'חֲבֵרוּת', 'הֶחָבֵר'] },
    { affix: '־ִים', role: 'suffix', exFrom: 'פֶּרַח', exTo: 'פְּרָחִים', targetFrom: 'שִׁיר', answer: 'שִׁירִים', distractors: ['שִׁירוֹת', 'שִׁירוֹן', 'הַשִּׁיר'] },
  ],
  suf_ot: [
    { affix: '־וֹת', role: 'suffix', exFrom: 'כִּתָּה', exTo: 'כִּתּוֹת', targetFrom: 'תְּמוּנָה', answer: 'תְּמוּנוֹת', distractors: ['תְּמוּנִים', 'תְּמוּנוּת', 'הַתְּמוּנָה'] },
    { affix: '־וֹת', role: 'suffix', exFrom: 'מַתָּנָה', exTo: 'מַתָּנוֹת', targetFrom: 'גִּנָּה', answer: 'גִּנּוֹת', distractors: ['גִּנִּים', 'בַּגִּנָּה', 'הַגִּנָּה'] },
    { affix: '־וֹת', role: 'suffix', exFrom: 'יַלְדָּה', exTo: 'יְלָדוֹת', targetFrom: 'עֻגָּה', answer: 'עֻגּוֹת', distractors: ['עֻגִּים', 'בָּעֻגָּה', 'הָעֻגָּה'] },
  ],
  suf_ut: [
    { affix: '־וּת', role: 'suffix', exFrom: 'חָבֵר', exTo: 'חֲבֵרוּת', targetFrom: 'זָהִיר', answer: 'זְהִירוּת', distractors: ['זְהִירוֹת', 'זְהִירִים', 'הַזָּהִיר'] },
    { affix: '־וּת', role: 'suffix', exFrom: 'יֶלֶד', exTo: 'יַלְדוּת', targetFrom: 'מָהִיר', answer: 'מְהִירוּת', distractors: ['מְהִירוֹת', 'מְהִירִים', 'הַמָּהִיר'] },
  ],
  suf_ayim: [
    { affix: '־ַיִם', role: 'suffix', exFrom: 'יָד', exTo: 'יָדַיִם', targetFrom: 'עַיִן', answer: 'עֵינַיִם', distractors: ['עֵינוֹת', 'הָעַיִן', 'בָּעַיִן'] },
    { affix: '־ַיִם', role: 'suffix', exFrom: 'נַעַל', exTo: 'נַעֲלַיִם', targetFrom: 'רֶגֶל', answer: 'רַגְלַיִם', distractors: ['רְגָלוֹת', 'הָרֶגֶל', 'בָּרֶגֶל'] },
  ],
  suf_it: [
    { affix: '־ִית', role: 'suffix', exFrom: 'כּוֹס', exTo: 'כּוֹסִית', targetFrom: 'כַּף', answer: 'כַּפִּית', distractors: ['כַּפּוֹת', 'כַּפּוֹן', 'הַכַּף'] },
    { affix: '־ִית', role: 'suffix', exFrom: 'שַׂק', exTo: 'שַׂקִּית', targetFrom: 'מְכוֹנָה', answer: 'מְכוֹנִית', distractors: ['מְכוֹנוֹת', 'הַמְּכוֹנָה', 'בַּמְּכוֹנָה'] },
  ],
  suf_on: [
    { affix: '־וֹן', role: 'suffix', exFrom: 'יֶלֶד', exTo: 'יַלְדוֹן', targetFrom: 'סֵפֶר', answer: 'סִפְרוֹן', distractors: ['סְפָרִים', 'סִפְרִיָּה', 'הַסֵּפֶר'] },
    { affix: '־וֹן', role: 'suffix', exFrom: 'דֹּב', exTo: 'דֻּבּוֹן', targetFrom: 'כֶּלֶב', answer: 'כַּלְבּוֹן', distractors: ['כְּלָבִים', 'כַּלְבָּה', 'הַכֶּלֶב'] },
  ],
  suf_ti: [
    { affix: '־תִּי', role: 'suffix', exFrom: 'קָרָא', exTo: 'קָרָאתִי', targetFrom: 'לָמַד', answer: 'לָמַדְתִּי', distractors: ['לָמַדְנוּ', 'לָמְדוּ', 'לוֹמֵד'] },
    { affix: '־תִּי', role: 'suffix', exFrom: 'כָּתַב', exTo: 'כָּתַבְתִּי', targetFrom: 'שָׁמַע', answer: 'שָׁמַעְתִּי', distractors: ['שָׁמַעְנוּ', 'שָׁמְעוּ', 'שׁוֹמֵעַ'] },
  ],
  suf_nu: [
    { affix: '־נוּ', role: 'suffix', exFrom: 'לָמַד', exTo: 'לָמַדְנוּ', targetFrom: 'קָרָא', answer: 'קָרָאנוּ', distractors: ['קָרָאתִי', 'קָרְאוּ', 'קוֹרֵא'] },
    { affix: '־נוּ', role: 'suffix', exFrom: 'שָׁמַע', exTo: 'שָׁמַעְנוּ', targetFrom: 'כָּתַב', answer: 'כָּתַבְנוּ', distractors: ['כָּתַבְתִּי', 'כָּתְבוּ', 'כּוֹתֵב'] },
  ],
  suf_ah: [
    { affix: '־ָה', role: 'suffix', exFrom: 'תַּלְמִיד', exTo: 'תַּלְמִידָה', targetFrom: 'יֶלֶד', answer: 'יַלְדָּה', distractors: ['יְלָדִים', 'יַלְדוֹן', 'הַיֶּלֶד'] },
    { affix: '־ָה', role: 'suffix', exFrom: 'חָבֵר', exTo: 'חֲבֵרָה', targetFrom: 'שָׁכֵן', answer: 'שְׁכֵנָה', distractors: ['שְׁכֵנִים', 'הַשָּׁכֵן', 'שְׁכֵנוּת'] },
  ],
  suf_u: [
    { affix: '־וּ', role: 'suffix', exFrom: 'צָחַק', exTo: 'צָחֲקוּ', targetFrom: 'הָלַךְ', answer: 'הָלְכוּ', distractors: ['הָלַכְתִּי', 'הָלַכְנוּ', 'הוֹלֵךְ'] },
    { affix: '־וּ', role: 'suffix', exFrom: 'לָמַד', exTo: 'לָמְדוּ', targetFrom: 'כָּתַב', answer: 'כָּתְבוּ', distractors: ['כָּתַבְתִּי', 'כָּתַבְנוּ', 'כּוֹתֵב'] },
  ],
};

// Carefully verified distractors: NEVER share the target prefix, suffix, or target vowel sound!
const DISTRACTOR_WORDS_BY_RULE = {
  pre_ha: ['יֶלֶד', 'שֶׁמֶשׁ', 'סֵפֶר', 'בַּגַּן'],
  pre_ve: ['הַבַּיִת', 'בַּגַּן', 'לִקְרוֹא', 'סֵפֶר'],
  pre_ve_ha: ['יֶלֶד', 'בַּבַּיִת', 'לִקְרוֹא', 'סְפָרִים'],
  pre_be: ['לַגַּן', 'הַסֵּפֶר', 'יֶלֶד', 'שֶׁמֶשׁ'],
  pre_le_dir: ['בַּגַּן', 'הַסֵּפֶר', 'שֶׁמֶשׁ', 'יֶלֶד'],
  pre_le_inf: ['בַּגַּן', 'הַסֵּפֶר', 'שָׁלוֹם', 'יֶלֶד'],
  pre_me: ['הַיֶּלֶד', 'בַּגַּן', 'לִקְרוֹא', 'סֵפֶר'],
  pre_mi: ['לַגַּן', 'בַּבַּיִת', 'הַכֶּלֶב', 'יָדַיִם'],
  pre_she: ['הַיֶּלֶד', 'בַּכִּתָּה', 'לִכְתֹּב', 'סְפָרִים'],
  pre_ke: ['בַּגַּן', 'לַבַּיִת', 'שֶׁהָיָה', 'תְּמוּנָה'],
  pre_hit: ['סִפֵּר', 'קָרָא', 'בַּגַּן', 'שֻׁלְחָן'],
  suf_im: ['מַחְבֶּרֶת', 'תְּמוּנוֹת', 'יַלְדָּה', 'שָׁלוֹם'],
  suf_ot: ['יְלָדִים', 'סְפָרִים', 'יַלְדָּה', 'חָבֵר'],
  suf_ut: ['חֲבֵרִים', 'יֶלֶד', 'בַּיִת', 'סֵפֶר'],
  suf_ayim: ['תְּמוּנוֹת', 'מַחְבֶּרֶת', 'סֵפֶר', 'חָבֵר'],
  suf_it: ['סְפָרִים', 'בַּיִת', 'יֶלֶד', 'שָׁלוֹם'],
  suf_on: ['יְלָדִים', 'תְּמוּנָה', 'בַּיִת', 'סֵפֶר'],
  suf_ti: ['הָלְכוּ', 'קָרָאנוּ', 'סֵפֶר', 'יֶלֶד'],
  suf_nu: ['קָרָאתִי', 'צָחֲקוּ', 'תְּמוּנָה', 'בַּיִת'],
  suf_ah: ['סְפָרִים', 'שֻׁלְחָנוֹת', 'יֶלֶד', 'שָׁלוֹם'],
  suf_u: ['קָרָאתִי', 'הָלַךְ', 'סֵפֶר', 'תְּמוּנָה'],
  ph_holam_male: ['סִפּוּר', 'יֶלֶד', 'בַּיִת', 'כַּדּוּר'],
  ph_shuruq: ['שָׁלוֹם', 'חַלּוֹן', 'יֶלֶד', 'בַּיִת'],
  ph_sin: ['שֶׁמֶשׁ', 'שָׁלוֹם', 'בַּיִת', 'סֵפֶר'],
};

/**
 * Generates visual, minimal-text Affix & Pattern challenges designed for struggling readers:
 * - 'analogy': visual pair (יֶלֶד ← יְלָדִים  |  כּוֹכָב ← ?) – zero grammar jargon, non-repeating!
 * - 'match': visual start/end/sound match – strictly verified non-overlapping distractors!
 * - 'syllables': simple part-counting fallback when no affix/sound pattern applies.
 */
export function buildPatternQuestions(words, optsOrRng = Math.random) {
  const opts = typeof optsOrRng === 'function' ? { rng: optsOrRng } : (optsOrRng || {});
  const rng = opts.rng || Math.random;
  const challenge = opts.difficulty === 'challenge';
  const usedAnalogies = new Set();
  const usedMatchAnswers = new Set();

  return words.map((entry, idx) => {
    const info = analyzeWord(entry.word, {
      customSyllables: entry.syllables,
      focusCluster: entry.focus_cluster,
      teacherTip: entry.teacher_tip,
      excludeRelated: usedMatchAnswers,
    });
    const rule = info.primaryRule;
    const analogyPool = (VISUAL_ANALOGIES[rule.id] || []).filter(
      (a) => stripNikud(a.answer) !== info.plain && stripNikud(a.exTo) !== info.plain && !usedAnalogies.has(a.answer),
    );
    const analogy = analogyPool[0] || (VISUAL_ANALOGIES[rule.id] || []).find((a) => !usedAnalogies.has(a.answer));

    // Visual analogy pair: zero grammar rules to read – learn directly from a 2-word example!
    if (analogy && (challenge || idx % 2 === 0)) {
      usedAnalogies.add(analogy.answer);
      return {
        wordId: entry.id,
        word: info.word,
        kind: 'analogy',
        affix: analogy.affix,
        affixRole: analogy.role,
        analogy: { exFrom: analogy.exFrom, exTo: analogy.exTo, targetFrom: analogy.targetFrom },
        prompt: 'השלימו לפי הדוגמה:',
        hint: analogy.role === 'prefix' ? `הוסיפו בהתחלה: ${analogy.affix}` : `הוסיפו בסוף: ${analogy.affix}`,
        answer: analogy.answer,
        options: shuffle([analogy.answer, ...analogy.distractors], rng),
        explain: `${analogy.targetFrom} ← ${analogy.answer}!`,
      };
    }

    // Visual start / end / sound match (short 4-word prompt, strictly verified distractors!).
    const canMatch = rule.id !== 'ph_syllables' && info.relatedWords.length > 0;
    if (canMatch) {
      const answer = info.relatedWords[0];
      const isSuffix = !!info.suffix && rule.id === info.suffix.id;
      const isPrefix = !!info.prefix && rule.id === info.prefix.id;
      const rawDistractors = (DISTRACTOR_WORDS_BY_RULE[rule.id] || ['בַּיִת', 'שֶׁמֶשׁ', 'יֶלֶד'])
        .filter((w) => {
          const p = stripNikud(w);
          if (p === info.plain || p === stripNikud(answer)) return false;
          // Guarantee no distractor accidentally shares the exact affix/sound being tested!
          const dInfo = analyzeWord(w);
          if (dInfo.primaryRule.id === rule.id) return false;
          if (isPrefix && p[0] === info.plain[0]) return false;
          if (isSuffix && p.at(-1) === info.plain.at(-1)) return false;
          return true;
        })
        .slice(0, 3);
      return {
        wordId: entry.id,
        word: info.word,
        kind: 'match',
        affix: rule.short,
        affixRole: isSuffix ? 'suffix' : isPrefix ? 'prefix' : 'sound',
        prompt: isSuffix ? 'איזו מילה נגמרת אותו דבר?'
          : isPrefix ? 'איזו מילה מתחילה אותו דבר?'
            : 'לאיזו מילה יש אותו צליל?',
        hint: isSuffix ? `הביטו בסוף המילה: ${rule.short}`
          : isPrefix ? `הביטו בתחילת המילה: ${rule.short}`
            : `שימו לב לצליל: ${rule.short}`,
        answer,
        options: shuffle([answer, ...rawDistractors], rng),
        explain: `${info.word} ← ${answer}!`,
      };
    }

    // Syllable count fallback (short & concrete).
    const count = info.syllables.length;
    const nums = [...new Set([count, Math.max(1, count - 1), count + 1, count + 2])].slice(0, 4);
    const label = (n) => (n === 1 ? 'חלק אחד' : `${n} חלקים`);
    return {
      wordId: entry.id,
      word: info.word,
      kind: 'syllables',
      prompt: 'לכמה חלקים מפרקים את המילה?',
      hint: info.syllables.join(' · '),
      answer: label(count),
      options: shuffle(nums.map(label), rng),
      explain: `${info.syllables.join(' · ')} (${label(count)})`,
    };
  });
}

/**
 * Generates phonologically similar distractor syllables for Word Builder so kids cannot solve by elimination.
 */
export function generateDistractorSyllables(pieces, count = 1, rng = Math.random) {
  const real = new Set(pieces);
  const candidates = [];
  const push = (t) => {
    const c = String(t || '').trim();
    if (c && !real.has(c) && !candidates.includes(c)) candidates.push(c);
  };

  for (const p of pieces) {
    if (p.includes('וֹ')) push(p.replace('וֹ', 'וּ'));
    if (p.includes('וּ')) push(p.replace('וּ', 'וֹ'));
    if (p.endsWith('ִים')) push(p.slice(0, -3) + 'וֹת');
    if (p.endsWith('וֹת')) { push(p.slice(0, -2) + 'וּת'); push(p.slice(0, -2) + 'ִים'); }
    if (p.includes('\u05C1')) push(p.replace('\u05C1', '\u05C2'));
    if (p.includes('\u05C2')) push(p.replace('\u05C2', '\u05C1'));
    if (p.includes('\u05B7')) push(p.replace('\u05B7', '\u05B4'));
    else if (p.includes('\u05B4')) push(p.replace('\u05B4', '\u05B7'));
    if (p.includes('\u05B8')) push(p.replace('\u05B8', '\u05B5'));
    else if (p.includes('\u05B5')) push(p.replace('\u05B5', '\u05B8'));
    if (p.startsWith('הַ')) push('לַ' + p.slice(2));
    if (p.startsWith('בַּ')) push('לַ' + p.slice(3));
    if (p.startsWith('לִ')) push('מִ' + p.slice(2));
  }
  for (const fb of ['וֹת', 'ִים', 'הַ', 'בְּ', 'לָ', 'נוּ', 'תִּי']) push(fb);
  return shuffle(candidates, rng).slice(0, count);
}

/**
 * Generates Word Builder puzzles with distractor syllables (1 in normal, 2 in challenge).
 */
export function buildWordPuzzles(words, optsOrRng = Math.random) {
  const opts = typeof optsOrRng === 'function' ? { rng: optsOrRng } : (optsOrRng || {});
  const rng = opts.rng || Math.random;
  const distractorCount = opts.difficulty === 'challenge' ? 2 : 1;

  return words.map((entry) => {
    const info = analyzeWord(entry.word, {
      customSyllables: entry.syllables,
      focusCluster: entry.focus_cluster,
      teacherTip: entry.teacher_tip,
    });
    const pieces = info.syllables.length >= 2
      ? info.syllables
      : info.clusters.map((c) => c.text);
    const distractors = generateDistractorSyllables(pieces, distractorCount, rng);
    const tiles = [
      ...pieces.map((text, idx) => ({ id: idx, text, distractor: false })),
      ...distractors.map((text, idx) => ({ id: pieces.length + idx, text, distractor: true })),
    ];
    let scrambled = shuffle(tiles, rng);
    if (tiles.length > 1 && scrambled.slice(0, pieces.length).every((t, i) => t.id === i)) {
      scrambled = [...scrambled.slice(1), scrambled[0]];
    }
    return {
      wordId: entry.id,
      word: info.word,
      pieces,
      distractors,
      scrambled,
      parts: info.parts,
      teacherTip: info.teacherTip,
    };
  });
}

// ---------- Rapid Fluency Grid (לוח קריאה חוזרת מהירה / שיום מהיר) ----------

/**
 * Builds a 12-cell (normal) or 15-cell (challenge) rapid-reading word grid.
 * Repeats active practice words without placing identical words consecutively;
 * in 'challenge' mode mixes in sister pattern words so speed generalizes to new words!
 */
export function buildFluencyGrid(words, { difficulty = 'normal', rng = Math.random } = {}) {
  const challenge = difficulty === 'challenge';
  const totalCells = challenge ? 15 : 12;
  const baseItems = words.map((w) => ({ wordId: w.id, word: cleanHebrewWord(w.word), isTransfer: false }));

  const transferItems = [];
  if (challenge) {
    const existingPlains = new Set(baseItems.map((b) => stripNikud(b.word)));
    for (const w of words) {
      const info = analyzeWord(w.word);
      for (const ex of info.relatedWords) {
        const p = stripNikud(ex);
        if (!existingPlains.has(p) && transferItems.length < 3) {
          existingPlains.add(p);
          transferItems.push({ wordId: w.id, word: ex, isTransfer: true });
        }
      }
    }
  }

  const bag = [];
  const source = [...baseItems, ...transferItems];
  while (bag.length < totalCells) {
    for (const item of shuffle(source, rng)) {
      if (bag.length >= totalCells) break;
      bag.push({ ...item });
    }
  }

  // Avoid adjacent identical words so the child must actually switch decoding each cell.
  const grid = shuffle(bag, rng);
  for (let i = 1; i < grid.length; i++) {
    if (grid[i].word === grid[i - 1].word) {
      const swapIdx = grid.findIndex((x, j) => j > i && x.word !== grid[i - 1].word);
      if (swapIdx !== -1) [grid[i], grid[swapIdx]] = [grid[swapIdx], grid[i]];
    }
  }
  return grid.map((item, idx) => ({ ...item, cellIndex: idx }));
}

// ---------- Game 4: Missing Vowel / Letter Cluster (השלימו את התנועה/האות החסרה) ----------

// Exactly ONE canonical nikud mark per distinct Modern Hebrew vowel sound (A, E, I, O, U)
// so two same-sounding marks (Segol/Tsere, Patah/Qamats, Holam Haser/Male, Qubuts/Shuruq) NEVER compete!
const CANONICAL_VOWELS = [
  { family: 'a', mark: '\u05B7' }, // פתח (A)
  { family: 'e', mark: '\u05B6' }, // סגול (E)
  { family: 'i', mark: '\u05B4' }, // חיריק (I)
  { family: 'o', mark: '\u05B9' }, // חולם חסר (O)
  { family: 'u', mark: '\u05BB' }, // קובוץ (U)
];
const LOOKALIKE_LETTERS = {
  ב: 'כ', כ: 'ב', ח: 'ה', ה: 'ח', ד: 'ר', ר: 'ד', ו: 'ז', ז: 'ו', מ: 'ס', ס: 'מ',
  ט: 'ת', ת: 'ט', פ: 'כ', ע: 'צ', ש: 'ע', א: 'ע', ל: 'כ', נ: 'ג', ג: 'נ', ק: 'ר',
};

/** Returns the Modern Hebrew vowel sound family ('a'|'e'|'i'|'o'|'u'|'shva'|null) for a vocalized cluster/unit. */
export function vowelSoundFamily(text) {
  const s = String(text || '');
  if (/ו\u05BC(?![\u05B0-\u05BB\u05C7])/.test(s) || /\u05BB/.test(s)) return 'u';
  if (/[\u05B3\u05B9\u05BA\u05C7]/.test(s)) return 'o';
  if (/[\u05B2\u05B7\u05B8]/.test(s)) return 'a';
  if (/[\u05B1\u05B5\u05B6]/.test(s)) return 'e';
  if (/\u05B4/.test(s)) return 'i';
  if (/\u05B0/.test(s)) return 'shva';
  return null;
}

/**
 * Builds "Missing Vowel / Letter" puzzles.
 * Prioritizes the exact cluster the teacher marked as a vowel error (focus_cluster)!
 * Guarantees phonetically distinct options:
 * - Never mixes Segol & Tsere, Patah & Qamats, Holam Haser & Holam Male, Qubuts & Shuruq, or Hiriq Haser & Hiriq Male.
 * - Groups consonant + mater lectionis (וֹ, וּ, silent י) into one natural reading unit so full/defective spelling never collides.
 */
export function buildMissingClusterPuzzles(words, { difficulty = 'normal', rng = Math.random } = {}) {
  const challenge = difficulty === 'challenge';
  return words.map((entry) => {
    const info = analyzeWord(entry.word, { focusCluster: entry.focus_cluster });
    const cls = info.clusters;
    let targetIdx;

    if (Number.isInteger(entry.focus_cluster) && cls[entry.focus_cluster]?.isHebrew) {
      targetIdx = entry.focus_cluster;
    } else {
      // Prefer a vocalized medial/initial Hebrew consonant (or vav with holam/shuruq).
      const vocalized = cls.filter((c) => c.isHebrew && (c.hasVowel || c.hasShva));
      const picked = vocalized.find((c) => c.index > 0 && c.index < cls.length - 1) || vocalized[0] || cls[0];
      targetIdx = picked ? picked.index : 0;
    }

    // Group consonant + following mater lectionis (וֹ / וּ / silent י) into a single clean reading unit.
    let spanStart = targetIdx;
    let spanEnd = targetIdx;
    const isSilentYod = (c) => c && c.letter === 'י' && !c.hasVowel && !c.hasShva && !c.hasDagesh;
    const isMaterVav = (c) => c && (c.isHolamMale || c.isShuruq);
    const isBareConsonant = (c) => c && c.isHebrew && !c.hasVowel && !c.hasShva;

    const cur = cls[targetIdx];
    const prev = cls[targetIdx - 1];
    const next = cls[targetIdx + 1];

    if (cur && isMaterVav(cur) && isBareConsonant(prev)) {
      spanStart = targetIdx - 1;
    } else if (cur && isBareConsonant(cur) && isMaterVav(next)) {
      spanEnd = targetIdx + 1;
    } else if (cur && /[\u05B4\u05B5\u05B6]/.test(cur.text) && isSilentYod(next)) {
      spanEnd = targetIdx + 1;
    } else if (cur && isSilentYod(cur) && prev && /[\u05B4\u05B5\u05B6]/.test(prev.text)) {
      spanStart = targetIdx - 1;
    }

    const answer = cls.slice(spanStart, spanEnd + 1).map((c) => c.text).join('') || info.word[0] || '';
    const base = cls[spanStart] || { text: answer[0] || '', letter: answer[0] || '' };
    const mater = spanEnd > spanStart ? cls[spanEnd] : null;
    const answerFamily = vowelSoundFamily(answer);

    const seen = new Set([answer]);
    const usedFamilies = new Set();
    if (answerFamily) usedFamilies.add(answerFamily);
    // Shva na sounds like E in Modern Hebrew, so don't compete Shva against Segol/Tsere.
    if (answerFamily === 'shva') usedFamilies.add('e');

    const distractors = [];
    const push = (t, { allowSameFamily = false } = {}) => {
      if (!t || seen.has(t)) return;
      const fam = vowelSoundFamily(t);
      if (!allowSameFamily && fam && usedFamilies.has(fam)) return;
      seen.add(t);
      if (!allowSameFamily && fam) usedFamilies.add(fam);
      distractors.push(t);
    };

    // Keep base letter + shin/sin dot + dagesh when generating vowel variants.
    const dot = SHIN_DOT.test(base.text) ? '\u05C1' : SIN_DOT.test(base.text) ? '\u05C2' : '';
    const dag = base.hasDagesh ? '\u05BC' : '';
    const stem = base.letter + dot + dag;

    if (mater && isMaterVav(mater)) {
      // Full-spelling vav unit (e.g. לוֹ or פּוּ): contrast O <-> U using full vav, plus A/E/I — NEVER Holam Haser or Qubuts!
      if (mater.isHolamMale) push(`${stem}וּ`);
      else if (mater.isShuruq) push(`${stem}וֹ`);
      for (const cv of shuffle(CANONICAL_VOWELS, rng)) {
        if (distractors.length >= 3) break;
        if (cv.family === 'o' || cv.family === 'u') continue; // never mix defective O/U with full-spelling vav
        push(stem + cv.mark);
      }
    } else if (mater && isSilentYod(mater)) {
      // Full-spelling yod unit (e.g. מִי or בֵּי): contrast with other distinct vowel sounds — NEVER defective Hiriq/Segol/Tsere!
      const altForms = shuffle([
        { family: 'a', text: `${stem}\u05B7` },
        { family: 'e', text: `${stem}\u05B6` },
        { family: 'i', text: `${stem}\u05B4י` },
        { family: 'o', text: `${stem}וֹ` },
        { family: 'u', text: `${stem}וּ` },
      ], rng);
      for (const alt of altForms) {
        if (distractors.length >= 3) break;
        push(alt.text);
      }
    } else if (!mater && isMaterVav(base)) {
      // Standalone word-initial vav (e.g. וּבַגַּן): contrast distinct vowel sounds on vav.
      if (base.isHolamMale) push('וּ');
      else if (base.isShuruq) push('וֹ');
      for (const opt of shuffle(['וַ', 'וִ', 'וְ'], rng)) {
        if (distractors.length >= 3) break;
        push(opt);
      }
    } else if (hasNikud(answer)) {
      // Single vocalized cluster: audible consonant contrast in challenge mode + strictly distinct vowel families!
      if (challenge && base.letter === 'ש' && (SHIN_DOT.test(answer) || SIN_DOT.test(answer))) {
        const flippedDot = SHIN_DOT.test(answer) ? '\u05C2' : '\u05C1';
        push(answer.replace(/[\u05C1\u05C2]/, flippedDot), { allowSameFamily: true });
      }
      if (challenge && base.hasDagesh && ['ב', 'כ', 'פ'].includes(base.letter)) {
        push(answer.replace(/\u05BC/, ''), { allowSameFamily: true });
      }
      for (const cv of shuffle(CANONICAL_VOWELS, rng)) {
        if (distractors.length >= 3) break;
        push(stem + cv.mark);
      }
    } else {
      // Unvocalized letter fallback: offer visually similar letters.
      const alt = LOOKALIKE_LETTERS[base.letter];
      if (alt) push(alt, { allowSameFamily: true });
      for (const l of shuffle(['ב', 'כ', 'ד', 'ר', 'ה', 'ח', 'ת', 'מ', 'ל', 'ש'], rng)) {
        if (distractors.length >= 3) break;
        push(l, { allowSameFamily: true });
      }
    }

    return {
      wordId: entry.id,
      word: info.word,
      before: cls.slice(0, spanStart).map((c) => c.text).join(''),
      after: cls.slice(spanEnd + 1).map((c) => c.text).join(''),
      answer,
      fromTeacherMark: Number.isInteger(entry.focus_cluster) && entry.focus_cluster >= spanStart && entry.focus_cluster <= spanEnd,
      options: shuffle([answer, ...distractors.slice(0, 3)], rng),
    };
  });
}

// ---------- Game 5: Spot the Impostor! (מצאו את המתחזה – הבדל אחד בניקוד/אות) ----------

/** Creates a single guaranteed subtle impostor differing by ONE nikud dot or one visually similar letter. */
export function generateSingleImpostor(word) {
  const clean = cleanHebrewWord(word);
  if (clean.includes('וֹ')) return clean.replace('וֹ', 'וּ');
  if (clean.includes('וּ')) return clean.replace('וּ', 'וֹ');
  if (clean.includes('\u05C1')) return clean.replace('\u05C1', '\u05C2');
  if (clean.includes('\u05C2')) return clean.replace('\u05C2', '\u05C1');
  if (clean.includes('\u05B7')) return clean.replace('\u05B7', '\u05B4');
  if (clean.includes('\u05B4')) return clean.replace('\u05B4', '\u05B7');
  if (clean.includes('\u05B8')) return clean.replace('\u05B8', '\u05B5');
  if (clean.includes('\u05B5')) return clean.replace('\u05B5', '\u05B8');
  if (clean.includes('\u05B6')) return clean.replace('\u05B6', '\u05B8');
  if (clean.includes('\u05BC')) return clean.replace('\u05BC', '');
  // Unvocalized fallback: swap one visually similar letter.
  const cls = letterClusters(clean);
  for (let i = 0; i < cls.length; i++) {
    const alt = LOOKALIKE_LETTERS[cls[i][0]];
    if (alt) {
      const copy = [...cls];
      copy[i] = alt + cls[i].slice(1);
      return copy.join('');
    }
  }
  return 'הַ' + clean;
}

/**
 * Builds "Spot the Impostor" rounds:
 * - normal: 4 cards (3 real + 1 impostor)
 * - challenge: 6 cards (5 real + 1 razor-thin impostor)
 */
export function buildImpostorPuzzles(words, { difficulty = 'normal', rng = Math.random } = {}) {
  const totalCards = difficulty === 'challenge' ? 6 : 4;
  return words.map((entry) => {
    const clean = cleanHebrewWord(entry.word);
    const impostor = generateSingleImpostor(clean);
    const cards = [
      { text: impostor, isImpostor: true },
      ...Array.from({ length: totalCards - 1 }, () => ({ text: clean, isImpostor: false })),
    ];
    return {
      wordId: entry.id,
      word: clean,
      impostor,
      cards: shuffle(cards, rng).map((c, idx) => ({ ...c, id: idx })),
    };
  });
}

// ---------- Game 6: Vocalized Memory Match (משחק הזיכרון המנוקד) ----------

/**
 * Builds a Memory Match deck (3-5 pairs = 6-10 cards):
 * - normal: word <-> identical word
 * - challenge: vocalized word <-> syllable breakdown ("מִשְׁ · פָּ · חָה")
 */
export function buildMemoryDeck(words, { difficulty = 'normal', rng = Math.random } = {}) {
  const challenge = difficulty === 'challenge';
  const chosen = words.slice(0, 5);
  const cards = [];
  for (const entry of chosen) {
    const info = analyzeWord(entry.word, { customSyllables: entry.syllables });
    const sylText = info.syllables.length >= 2 ? info.syllables.join(' · ') : info.word;
    cards.push({ id: `${entry.id}:a`, pairId: entry.id, word: info.word, display: info.word, kind: 'word' });
    cards.push({
      id: `${entry.id}:b`, pairId: entry.id, word: info.word,
      display: challenge ? sylText : info.word,
      kind: challenge && info.syllables.length >= 2 ? 'syllables' : 'word',
    });
  }
  return shuffle(cards, rng);
}

// ---------- Game 7: Word Hunter (צייד המילים – איתור כל המופעים בלוח) ----------

/**
 * Builds a 12-cell Word Hunter board for a target word:
 * - normal: 4 copies of target + 8 look-alikes/distractors
 * - challenge: 3 copies of target + 9 close minimal-pair look-alikes
 */
export function buildWordHunterBoard(entry, pool = [], { difficulty = 'normal', rng = Math.random } = {}) {
  const challenge = difficulty === 'challenge';
  const clean = cleanHebrewWord(entry.word);
  const targetCount = challenge ? 3 : 4;
  const lookalikes = generateLookalikes(clean, pool, { difficulty: 'challenge', rng }).filter((w) => w !== clean);
  const extraDistractors = [
    generateSingleImpostor(clean),
    ...lookalikes,
    ...pool.map(cleanHebrewWord).filter((w) => w && w !== clean),
  ].filter(Boolean);

  const cells = [];
  for (let i = 0; i < targetCount; i++) cells.push({ text: clean, isTarget: true });
  let idx = 0;
  while (cells.length < 12) {
    const pick = extraDistractors[idx % Math.max(1, extraDistractors.length)] || ('הַ' + clean);
    cells.push({ text: pick === clean ? generateSingleImpostor(clean) : pick, isTarget: false });
    idx++;
  }
  return {
    wordId: entry.id,
    word: clean,
    targetCount,
    cells: shuffle(cells, rng).map((c, i) => ({ ...c, id: i })),
  };
}

// ---------- Game 8: Vocalized -> Unvocalized Bridge (ממנוקד לבלי ניקוד) ----------

/**
 * Builds a matching board pairing each vocalized practice word with its unvocalized form.
 * In challenge mode, adds 1 extra unvocalized distractor so the final match is never free!
 */
export function buildUnvocalizedMatching(words, { difficulty = 'normal', rng = Math.random } = {}) {
  const challenge = difficulty === 'challenge';
  const chosen = words.slice(0, 5);
  const right = chosen.map((w) => ({ wordId: w.id, word: cleanHebrewWord(w.word), plain: stripNikud(cleanHebrewWord(w.word)) }));
  const left = right.map((r) => ({ id: String(r.wordId), wordId: r.wordId, plain: r.plain, distractor: false }));

  if (challenge && right.length) {
    const existingPlains = new Set(right.map((r) => r.plain));
    const base = right[0];
    const candidates = [
      stripNikud(generateSingleImpostor(base.word)),
      ...generateLookalikes(base.word, [], { difficulty: 'challenge', rng }).map(stripNikud),
      'ה' + base.plain,
      'ו' + base.plain,
    ].filter((p) => p && !existingPlains.has(p));
    if (candidates[0]) left.push({ id: 'distractor', wordId: null, plain: candidates[0], distractor: true });
  }

  return {
    right: shuffle(right, rng),
    left: shuffle(left, rng),
  };
}

// ---------- Game 9: Real-Text Sentence Practice (משפטים אמיתיים מתוך הסיפור – ללא משפטים מומצאים!) ----------

/**
 * Builds authentic sentence-level exercises STRICTLY from real context_sentence values
 * extracted from the reading text (or written by the teacher). Never invents fake sentences!
 * Alternates between:
 *  - 'cloze': real story sentence with blank for the target word + 4 look-alike choices
 *  - 'scramble': real 4-7 word story sentence scrambled into vocalized word tiles to reorder
 */
export function buildRealSentenceExercises(words, { difficulty = 'normal', rng = Math.random } = {}) {
  const pool = words.map((w) => w.word);
  const out = [];
  for (const entry of words) {
    const raw = String(entry.context_sentence || '').trim();
    if (!raw) continue;
    const cleanWord = cleanHebrewWord(entry.word);
    const plainWord = stripNikud(cleanWord);
    const wordTokens = tokenizeText(raw).filter((t) => t.word).map((t) => t.text);
    const targetIdx = wordTokens.findIndex((t) => stripNikud(cleanHebrewWord(t)) === plainWord);
    if (wordTokens.length < 3 || targetIdx === -1) continue;

    const canScramble = wordTokens.length >= 4 && wordTokens.length <= 7;
    const kind = canScramble && out.length % 2 === 1 ? 'scramble' : 'cloze';
    if (kind === 'scramble') {
      const tiles = wordTokens.map((text, idx) => ({ id: idx, text, isTarget: idx === targetIdx }));
      let scrambled = shuffle(tiles, rng);
      if (scrambled.every((t, i) => t.id === i)) scrambled = [...scrambled.slice(1), scrambled[0]];
      out.push({
        wordId: entry.id,
        word: cleanWord,
        kind: 'scramble',
        sentence: wordTokens.join(' '),
        tokens: wordTokens,
        targetIdx,
        scrambled,
      });
    } else {
      const targetDisplay = wordTokens[targetIdx];
      const clozeSentence = wordTokens.map((t, i) => (i === targetIdx ? '________' : t)).join(' ');
      const options = generateLookalikes(cleanWord, pool, { difficulty, rng });
      out.push({
        wordId: entry.id,
        word: cleanWord,
        kind: 'cloze',
        sentence: wordTokens.join(' '),
        clozeSentence,
        answer: cleanWord,
        targetDisplay,
        options,
      });
    }
  }
  return out;
}
