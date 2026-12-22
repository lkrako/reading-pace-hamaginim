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
 * Extracts deduplicated challenging words from a library text + teacher's reading_marks.
 * Returns [{ word, plain, reasons: ('word'|'phrase'|'vowel')[], focusCluster: number|null, count, firstIndex }]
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
    // Remap cluster index if leading punctuation was stripped.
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

export const PREFIX_RULES = [
  {
    id: 'pre_ve_ha',
    matchPlain: /^וה/,
    minBase: 2,
    clusters: 2,
    validate: (cls) => cls[0].letter === 'ו' && (cls[0].hasShva || !hasNikud(cls[0].text))
      && cls[1].letter === 'ה' && (/[\u05B7\u05B8\u05B6]/.test(cls[1].text) || !hasNikud(cls[1].text)),
    label: 'וְהַ־ (ו׳ החיבור + ה׳ הידיעה)',
    short: 'וְהַ־',
    meaning: 'מחברת את המילה וגם מציינת משהו מסוים ("וגם ה...")',
    rule: 'כשרואים "וְהַ" בתחילת מילה – אלה שתי תחיליות יחד: וְ (חיבור) + הַ (הידיעה). מורידים אותן ומגלים מיד את מילת הבסיס!',
    examples: ['וְהַיֶּלֶד', 'וְהַסֵּפֶר', 'וְהַכֶּלֶב', 'וְהַמּוֹרָה'],
  },
  {
    id: 'pre_hit',
    matchPlain: /^הת/,
    minBase: 3,
    clusters: 2,
    validate: (cls) => cls[0].letter === 'ה' && (/\u05B4/.test(cls[0].text) || !hasNikud(cls[0].text))
      && cls[1].letter === 'ת' && (cls[1].hasShva || !hasNikud(cls[1].text)),
    label: 'הִתְ־ (תבנית פועל)',
    short: 'הִתְ־',
    meaning: 'פותחת פעולות שאדם עושה לעצמו או יחד עם אחרים',
    rule: 'התחילית "הִתְ־" חוזרת בהרבה פעלים בעברית! כשמזהים "הִתְ" בהתחלה, קוראים אותה ביחידה אחת וממשיכים ישר לשורש.',
    examples: ['הִתְלַבֵּשׁ', 'הִתְחִיל', 'הִתְקַדֵּם', 'הִתְחַבֵּר'],
  },
  {
    id: 'pre_ha',
    matchPlain: /^ה/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'ה' && (/[\u05B7\u05B8\u05B6]/.test(cls[0].text) || !hasNikud(cls[0].text)),
    label: 'הַ־ (ה׳ הידיעה)',
    short: 'הַ־',
    meaning: 'מציינת דבר מסוים שאנחנו מכירים ("הספר הזה")',
    rule: 'ה׳ הידיעה (הַ / הָ / הֶ) יושבת בתחילת שם העצם. כשקוראים אותה כתחילית קצרה, שאר המילה מתגלה מיד!',
    examples: ['הַבַּיִת', 'הַסֵּפֶר', 'הַיֶּלֶד', 'הַשֶּׁמֶשׁ'],
  },
  {
    id: 'pre_ve',
    matchPlain: /^ו/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'ו' && (cls[0].hasShva || cls[0].isShuruq || /[\u05B7\u05B8\u05B4]/.test(cls[0].text) || !hasNikud(cls[0].text)),
    label: 'וְ־ / וּ־ (ו׳ החיבור)',
    short: 'וְ־',
    meaning: 'מחברת בין מילים או רעיונות ("וגם...")',
    rule: 'ו׳ החיבור בראש מילה נשמעת "וְ" (או "וּ" לפני בומ״ף ושווא). תמיד כדאי להפריד אותה בראש מהמילה שאחריה.',
    examples: ['וְיֶלֶד', 'וְסֵפֶר', 'וּבַיִת', 'וְכֻלָּם'],
  },
  {
    id: 'pre_be',
    matchPlain: /^ב/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'ב' && (cls[0].hasShva || /[\u05B7\u05B8\u05B4]/.test(cls[0].text)) && cls.length >= 3,
    label: 'בְּ־ / בַּ־ (בתוך / בזמן)',
    short: 'בְּ/בַּ־',
    meaning: 'מראה מקום או זמן ("בתוך...", ובַּ = בְּ + הַ)',
    rule: 'האות ב׳ בתחילת מילה (בְּ/בַּ/בִּ) מציינת "בתוך". שימו לב: בַּ עם פתח היא קיצור של "בְּ + הַ" (בַּגַּן = בְּהַגַּן)!',
    examples: ['בַּגַּן', 'בַּבַּיִת', 'בְּסֵפֶר', 'בְּכִתָּה'],
  },
  {
    id: 'pre_le',
    matchPlain: /^ל/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'ל' && (cls[0].hasShva || /[\u05B7\u05B8\u05B4]/.test(cls[0].text)) && cls.length >= 3,
    label: 'לְ־ / לַ־ / לִ־ (אל / כדי)',
    short: 'לְ/לִ־',
    meaning: 'מציינת כיוון ("אל...") או פועל ("כדי לעשות...")',
    rule: 'התחילית ל׳ (לְ/לַ/לִ) מובילה לכיוון או לפעולה (כמו לִקְרוֹא, לַגַּן). לַ עם פתח היא קיצור של "לְ + הַ"!',
    examples: ['לִקְרוֹא', 'לַגַּן', 'לְבֵית', 'לִכְתֹּב'],
  },
  {
    id: 'pre_mi',
    matchPlain: /^מ/,
    minBase: 3,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'מ' && (/\u05B4|\u05B5|\u05B0/.test(cls[0].text)) && cls.length >= 4,
    label: 'מִ־ / מְ־ (מוצא או פועל בהווה)',
    short: 'מִ/מְ־',
    meaning: 'מִ/מֵ מציינת "מִן..." ומְ פותחת פעלים בהווה',
    rule: 'האות מ׳ בתחילת מילה עוזרת לזהות מיד מוצא (מִבַּיִת = מִן הַבַּיִת) או פועל בהווה (מְסַפֵּר, מְשַׂחֵק).',
    examples: ['מְסַפֵּר', 'מְשַׂחֵק', 'מִבַּיִת', 'מֵהַגַּן'],
  },
  {
    id: 'pre_she',
    matchPlain: /^ש/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'ש' && /\u05B6/.test(cls[0].text) && SHIN_DOT.test(cls[0].text) && cls.length >= 3,
    label: 'שֶׁ־ (ש׳ הזיקה)',
    short: 'שֶׁ־',
    meaning: 'מקשרת בין משפטים ("אֲשֶׁר...")',
    rule: 'שֶׁ עם סגול בתחילת מילה פירושה "אשר". היא מתחברת למילה שאחריה, ולכן קוראים "שֶׁ" ואז את המילה המלאה.',
    examples: ['שֶׁלּוֹ', 'שֶׁהָיָה', 'שֶׁקָּרָא', 'שֶׁלָּנוּ'],
  },
  {
    id: 'pre_ke',
    matchPlain: /^כ/,
    minBase: 2,
    clusters: 1,
    validate: (cls) => cls[0].letter === 'כ' && (cls[0].hasShva || /[\u05B7\u05B8]/.test(cls[0].text)) && cls.length >= 3,
    label: 'כְּ־ / כַּ־ (כמו / כאשר)',
    short: 'כְּ/כַּ־',
    meaning: 'מראה דמיון ("כמו...") או זמן ("כאשר...")',
    rule: 'התחילית כְּ/כַּ פירושה "כמו" או "כאשר". כַּ עם פתח היא קיצור של "כְּ + הַ" (כַּשֶּׁמֶשׁ = כְּמוֹ הַשֶּׁמֶשׁ).',
    examples: ['כַּשֶּׁמֶשׁ', 'כְּמוֹ', 'כְּשֶׁבָּא', 'כְּגִבּוֹר'],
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
    meaning: 'מציינת זוג (שניים מאותו דבר)',
    rule: 'הסיומת "־ַיִם" (צליל אַיִם) מופיעה במילים של זוגות: עֵינַיִם, יָדַיִם, אוֹפַנַּיִם!',
    examples: ['עֵינַיִם', 'יָדַיִם', 'נַעֲלַיִם', 'שְׁעָתַיִם'],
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
    meaning: 'מציינת יותר מאחד (רבים)',
    rule: 'הסיומת "־ִים" בסוף מילה הופכת יחיד לרבים (יֶלֶד → יְלָדִים). כשמזהים "־ִים" בסוף, הקריאה זורמת מהר יותר!',
    examples: ['יְלָדִים', 'חֲבֵרִים', 'סְפָרִים', 'כּוֹכָבִים'],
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
    meaning: 'מציינת יותר מאחת (רבות)',
    rule: 'הסיומת "־וֹת" (ו׳ חולם + ת׳) מציינת רבות. זוכרים: נקודה מעל ו׳ = אוֹ, ולכן קוראים "וֹת" ברצף אחד!',
    examples: ['שֻׁלְחָנוֹת', 'מַחְבָּרוֹת', 'תְּמוּנוֹת', 'כִּתּוֹת'],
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
    meaning: 'הופכת תכונה או מצב לשם עצם (כמו חָבֵר → חֲבֵרוּת)',
    rule: 'הסיומת "־וּת" (ו׳ שורוק + ת׳) נשמעת "אוּת". נקודה באמצע הו׳ = אוּ! כך מבדילים בין חֲבֵרוּת לבין חֲבֵרוֹת.',
    examples: ['חֲבֵרוּת', 'יַלְדוּת', 'זְהִירוּת', 'מְהִירוּת'],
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
    label: '־ִית (סיומת נקבה / הקטנה / שפה)',
    short: '־ִית',
    meaning: 'מסמנת נקבה, שפה או חפץ קטן (כמו כַּף → כַּפִּית)',
    rule: 'הסיומת "־ִית" (חיריק + י + ת) מופיעה בהמון מילים מוכרות. כשקוראים אותה ביחידה אחת – המילה נהיית קלה!',
    examples: ['מְכוֹנִית', 'כַּפִּית', 'עִבְרִית', 'תּוֹכְנִית'],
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
    label: '־וֹן (סיומת הקטנה / אוסף)',
    short: '־וֹן',
    meaning: 'לעיתים מציינת קטן (יַלְדוֹן) או אוסף (מִלּוֹן, עִתּוֹן)',
    rule: 'הסיומת "־וֹן" (ו׳ חולם + ן׳ סופית) נקראת בצליל "אוֹן" אחד חלק בסוף המילה.',
    examples: ['יַלְדוֹן', 'מִלּוֹן', 'עִתּוֹן', 'סִפְרוֹן'],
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
    meaning: 'מראה ש"אני" עשיתי את הפעולה בעבר',
    rule: 'הסיומת "־תִּי" בסוף פועל תמיד אומרת "אני בעבר" (קָרָאתִי, הָלַכְתִּי, שִׂחַקְתִּי).',
    examples: ['קָרָאתִי', 'הָלַכְתִּי', 'כָּתַבְתִּי', 'לָמַדְתִּי'],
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
    meaning: 'מראה "אנחנו" בעבר (קָרָאנוּ) או "שלנו" (בֵּיתֵנוּ)',
    rule: 'הסיומת "־נוּ" בסוף מילה תמיד קשורה ל"אנחנו" או "שלנו", ונקראת בצליל "נוּ" ברור.',
    examples: ['קָרָאנוּ', 'שִׂחַקְנוּ', 'לָמַדְנוּ', 'בֵּיתֵנוּ'],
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
    meaning: 'לרוב מסמנת נקבה או שם פעולה (יַלְדָּה, כְּתִיבָה)',
    rule: 'קמץ ואחריו ה׳ בסוף מילה נשמעים "אַה" רכה (ה׳ שקטה). כך מזהים מהר סיומת נקבה ושמות פעולה!',
    examples: ['מִשְׁפָּחָה', 'יַלְדָּה', 'כְּתִיבָה', 'תְּמוּנָה'],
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
    meaning: 'מראה ש"הם" עשו את הפעולה (צָחֲקוּ, הָלְכוּ)',
    rule: 'שורוק (וּ) בסוף פועל אומרת "הם עשו"! נקודה באמצע הו׳ = צליל אוּ.',
    examples: ['צָחֲקוּ', 'הָלְכוּ', 'קָרְאוּ', 'שָׂמְחוּ'],
  },
];

// Fallback/companion phonics & spelling pattern rules when no prefix/suffix is matched (or as extra insight).
export const PHONICS_RULES = [
  {
    id: 'ph_vav_o_u',
    test: (cls) => cls.some((c, idx) => idx > 0 && (c.isHolamMale || c.isShuruq)),
    label: 'ו׳ החולם (וֹ) מול ו׳ השורוק (וּ)',
    short: 'וֹ / וּ',
    meaning: 'מיקום הנקודה משנה את הצליל: למעלה = אוֹ, באמצע = אוּ',
    rule: 'טריק לזכירה: נקודה מעל הו׳ (וֹ) – עולה למעלה כמו "אוֹר"! נקודה באמצע הו׳ (וּ) – בבטן כמו "סִפּוּר"!',
    examples: ['שָׁלוֹם', 'סִפּוּר', 'תַּפּוּחַ', 'חַלּוֹן'],
  },
  {
    id: 'ph_shin_sin',
    test: (cls) => cls.some((c) => c.letter === 'ש' && (SHIN_DOT.test(c.text) || SIN_DOT.test(c.text))),
    label: 'שׁ ימנית מול שׂ שמאלית',
    short: 'שׁ / שׂ',
    meaning: 'נקודה בצד ימין = שׁ (שֶׁמֶשׁ), נקודה בצד שמאל = שׂ (שִׂמְחָה)',
    rule: 'בודקים תמיד באיזה צד הנקודה של האות ש׳: ימין = שׁ (שָׁלוֹם), שמאל = שׂ (שִׂמְחָה, מְשַׂחֵק)!',
    examples: ['שֶׁמֶשׁ', 'שִׂמְחָה', 'מְשַׂחֵק', 'שָׁלוֹם'],
  },
  {
    id: 'ph_begedkefet',
    test: (cls) => cls.some((c) => (c.letter === 'ב' || c.letter === 'כ' || c.letter === 'פ') && (c.hasDagesh || hasNikud(c.text))),
    label: 'אותיות בכ״פ – עם דגש ובלי דגש',
    short: 'בּ/ב · כּ/כ · פּ/פ',
    meaning: 'הדגש הופך את הצליל לחזק: בּ (בּוּ), כּ (כּוּ), פּ (פּוּ)',
    rule: 'באותיות ב, כ, פ בודקים אם יש נקודה בפנים (דגש): עם דגש – צליל חזק (בַּיִת, כַּדּוּר, פֶּרַח); בלי דגש – צליל רך (חָבֵר, סֵפֶר)!',
    examples: ['בַּיִת', 'חָבֵר', 'סֵפֶר', 'פֶּרַח'],
  },
  {
    id: 'ph_syllables',
    test: () => true,
    label: 'פירוק להברות וחיבור לשטף',
    short: 'הברות',
    meaning: 'קוראים הברה-הברה בקול ואז מחברים למילה אחת שוטפת',
    rule: 'כשפוגשים מילה ארוכה או מאתגרת, מפרקים אותה ל"קפיצות" של הברות, קוראים כל חלק בבירור – ואז מחברים ברצף!',
    examples: ['מִשְׁפָּחָה', 'סִפְרִיָּה', 'תַּלְמִיד', 'חֲבֵרִים'],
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
    if (rule.validate(cls)) {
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
    if (rule.validate(remaining)) {
      suffix = { ...rule, text: cls.slice(end - rule.clusters, end).map((c) => c.text).join('') };
      end = end - rule.clusters;
      break;
    }
  }

  const base = cls.slice(start, end).map((c) => c.text).join('');
  const rules = [prefix, suffix].filter(Boolean);
  return { prefix, base, suffix, rules };
}

/**
 * Full pedagogical analysis of a practice word:
 * syllables, morphological parts (prefix/base/suffix), primary & companion rules, and sister example words.
 */
export function analyzeWord(word, { customSyllables = null, focusCluster = null, teacherTip = null } = {}) {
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
  const relatedWords = (primaryRule.examples || []).filter((ex) => stripNikud(ex) !== plainSelf).slice(0, 3);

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
 * Teaches careful reading of affixes & vowels rather than guessing from word shape!
 */
export function generateLookalikes(word, pool = [], rng = Math.random) {
  const info = analyzeWord(word);
  const seen = new Set([info.word]);
  const candidates = [];
  const push = (w) => {
    const c = cleanHebrewWord(w);
    if (c && !seen.has(c) && HEBREW_LETTER.test(c)) { seen.add(c); candidates.push(c); }
  };

  // 1. Morphological near-neighbors (swap prefix or suffix!).
  if (info.prefix) push(info.base + (info.suffix?.text || ''));
  if (info.suffix) push((info.prefix?.text || '') + info.base);
  if (info.suffix?.id === 'suf_im') push((info.prefix?.text || '') + info.base + 'וֹת');
  else if (info.suffix?.id === 'suf_ot') push((info.prefix?.text || '') + info.base + 'ִים');
  else if (info.suffix?.id === 'suf_ut') push((info.prefix?.text || '') + info.base + 'וֹת');
  else if (!info.prefix) push('הַ' + info.word);
  if (!info.prefix || info.prefix.id !== 'pre_ve') push('וְ' + (info.prefix ? info.base + (info.suffix?.text || '') : info.word));

  // 2. Vowel/nikud minimal pair (swap holam/shuruq, shin/sin, or patah/hiriq).
  if (info.word.includes('וֹ')) push(info.word.replace('וֹ', 'וּ'));
  if (info.word.includes('וּ')) push(info.word.replace('וּ', 'וֹ'));
  if (info.word.includes('\u05C1')) push(info.word.replace('\u05C1', '\u05C2'));
  if (info.word.includes('\u05C2')) push(info.word.replace('\u05C2', '\u05C1'));
  if (info.word.includes('\u05B7')) push(info.word.replace('\u05B7', '\u05B4'));
  else if (info.word.includes('\u05B4')) push(info.word.replace('\u05B4', '\u05B7'));

  // 3. Other words from the student's practice pool or related words.
  for (const w of [...pool, ...info.relatedWords, 'מִשְׁפָּחָה', 'חֲבֵרִים', 'סְפָרִים', 'תַּלְמִיד']) push(w);

  return shuffle([info.word, ...candidates.slice(0, 3)], rng);
}

const DISTRACTOR_WORDS_BY_RULE = {
  pre_ha: ['יֶלֶד', 'שֶׁמֶשׁ', 'סֵפֶר', 'בְּגַן'],
  pre_ve: ['הַבַּיִת', 'בַּגַּן', 'לִקְרוֹא', 'סֵפֶר'],
  pre_be: ['לַגַּן', 'הַבַּיִת', 'מִשְׁפָּחָה', 'שֶׁלּוֹ'],
  pre_le: ['בַּגַּן', 'הַסֵּפֶר', 'וְיֶלֶד', 'שָׁלוֹם'],
  pre_mi: ['לַגַּן', 'בַּבַּיִת', 'הַכֶּלֶב', 'יָדַיִם'],
  pre_she: ['הַיֶּלֶד', 'בַּכִּתָּה', 'לִכְתֹּב', 'סְפָרִים'],
  pre_ke: ['בַּגַּן', 'לַבַּיִת', 'שֶׁהָיָה', 'תְּמוּנָה'],
  pre_hit: ['סִפֵּר', 'קָרָא', 'הַגַּן', 'שֻׁלְחָן'],
  pre_ve_ha: ['יֶלֶד', 'בַּבַּיִת', 'לִקְרוֹא', 'סְפָרִים'],
  suf_im: ['מַחְבֶּרֶת', 'תְּמוּנוֹת', 'יַלְדָּה', 'שָׁלוֹם'],
  suf_ot: ['יְלָדִים', 'סְפָרִים', 'יַלְדָּה', 'חָבֵר'],
  suf_ut: ['חֲבֵרִים', 'תְּמוּנוֹת', 'בַּיִת', 'יֶלֶד'],
  suf_ayim: ['יְלָדִים', 'תְּמוּנוֹת', 'סֵפֶר', 'חָבֵר'],
  suf_it: ['סְפָרִים', 'בַּיִת', 'יֶלֶד', 'חֲבֵרוֹת'],
  suf_on: ['יְלָדִים', 'תְּמוּנָה', 'בַּיִת', 'סֵפֶר'],
  suf_ti: ['הָלְכוּ', 'קָרָאנוּ', 'סֵפֶר', 'יֶלֶד'],
  suf_nu: ['קָרָאתִי', 'צָחֲקוּ', 'תְּמוּנָה', 'בַּיִת'],
  suf_ah: ['סְפָרִים', 'שֻׁלְחָנוֹת', 'יֶלֶד', 'שָׁלוֹם'],
  suf_u: ['קָרָאתִי', 'הָלַךְ', 'סֵפֶר', 'תְּמוּנָה'],
  ph_vav_o_u: ['יֶלֶד', 'דֶּלֶת', 'שֶׁמֶשׁ', 'כֶּלֶב'],
  ph_shin_sin: ['בַּיִת', 'סֵפֶר', 'גִּנָּה', 'תַּפּוּחַ'],
  ph_begedkefet: ['גִּנָּה', 'שֶׁמֶשׁ', 'יֶלֶד', 'דֶּלֶת'],
};

/**
 * Generates Pattern & Affix Detective questions for a list of practice words.
 * Focuses on rule mastery AND transfer to new words with the same affix/pattern.
 */
export function buildPatternQuestions(words, rng = Math.random) {
  return words.map((entry, idx) => {
    const info = analyzeWord(entry.word, {
      customSyllables: entry.syllables,
      focusCluster: entry.focus_cluster,
      teacherTip: entry.teacher_tip,
    });
    const rule = info.primaryRule;

    // Alternate between "transfer to a new word with the same rule" and "identify the affix/syllable structure".
    const canTransfer = rule.id !== 'ph_syllables' && info.relatedWords.length > 0;
    if (canTransfer && idx % 2 === 0) {
      const answer = info.relatedWords[0];
      const distractors = (DISTRACTOR_WORDS_BY_RULE[rule.id] || ['בַּיִת', 'שֶׁמֶשׁ', 'גִּנָּה'])
        .filter((w) => stripNikud(w) !== info.plain && stripNikud(w) !== stripNikud(answer))
        .slice(0, 3);
      return {
        wordId: entry.id,
        word: info.word,
        kind: 'transfer',
        prompt: `במילה "${info.word}" מופיע הכלל: ${rule.label}. איזו מילה חדשה עובדת לפי אותו כלל בדיוק?`,
        hint: rule.rule,
        answer,
        options: shuffle([answer, ...distractors], rng),
        explain: `נכון! גם ב"${answer}" פועל הכלל ${rule.label} – ${rule.meaning}.`,
      };
    }

    // Affix meaning question when the word has a prefix or suffix.
    if (info.prefix || info.suffix) {
      const target = info.suffix || info.prefix;
      const allRules = [...PREFIX_RULES, ...SUFFIX_RULES].filter((r) => r.id !== target.id);
      const wrongMeanings = shuffle(allRules, rng).slice(0, 3).map((r) => r.meaning);
      return {
        wordId: entry.id,
        word: info.word,
        kind: 'meaning',
        highlight: target.short,
        prompt: `במילה "${info.word}" יש מוספית "${target.short}". מה המוספית הזו מוסיפה למילה?`,
        hint: target.rule,
        answer: target.meaning,
        options: shuffle([target.meaning, ...wrongMeanings], rng),
        explain: `מצוין! המוספית "${target.short}" – ${target.meaning} (כמו: ${target.examples.slice(0, 2).join(', ')}).`,
      };
    }

    // Syllable count / chunking question for multi-syllable words without affixes.
    const count = info.syllables.length;
    const nums = [...new Set([count, Math.max(1, count - 1), count + 1, count + 2])].slice(0, 4);
    const label = (n) => (n === 1 ? 'הברה אחת' : `${n} הברות`);
    return {
      wordId: entry.id,
      word: info.word,
      kind: 'syllables',
      prompt: `לכמה הברות ("קפיצות קריאה") מפרקים את המילה "${info.word}"?`,
      hint: `קראו לאט לפי הקצב: ${info.syllables.join(' · ')}`,
      answer: label(count),
      options: shuffle(nums.map(label), rng),
      explain: `בדיוק! ${info.word} = ${info.syllables.join(' · ')} (${label(count)}).`,
    };
  });
}

/**
 * Generates Word Builder puzzles: syllables/morphemes to assemble in RTL order.
 * If a word has only 1 syllable, splits it into letter clusters so the puzzle is still playable.
 */
export function buildWordPuzzles(words, rng = Math.random) {
  return words.map((entry) => {
    const info = analyzeWord(entry.word, {
      customSyllables: entry.syllables,
      focusCluster: entry.focus_cluster,
      teacherTip: entry.teacher_tip,
    });
    const pieces = info.syllables.length >= 2
      ? info.syllables
      : info.clusters.map((c) => c.text);
    const tiles = pieces.map((text, idx) => ({ id: idx, text }));
    // Ensure scrambled order differs from target order when possible.
    let scrambled = shuffle(tiles, rng);
    if (tiles.length > 1 && scrambled.every((t, i) => t.id === i)) {
      scrambled = [...tiles.slice(1), tiles[0]];
    }
    return {
      wordId: entry.id,
      word: info.word,
      pieces,
      scrambled,
      rule: info.primaryRule,
      parts: info.parts,
      teacherTip: info.teacherTip,
    };
  });
}
