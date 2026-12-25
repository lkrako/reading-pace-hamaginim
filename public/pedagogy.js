// Pedagogical analytics shared by server, browser, and unit tests.
// Pure functions: error-pattern profiling, 4D reading profile, grade norms,
// comprehension question rubric, instructional groups, intervention impact, and parent-report summaries.

import { tokenizeText, letterClusters } from './text-tools.js';
import { cleanHebrewWord, stripNikud, analyzeWord, hasNikud } from './hebrew-words.js';
import { FLUENCY, COMPREHENSION, isStaffListener } from './scales.js';

// ---------- Grade-level oral reading fluency norms (staff reference only) ----------

export const GRADE_NORMS = {
  א: { grade: 'א', label: 'שכבה א׳', min: 25, max: 45, target: 35 },
  ב: { grade: 'ב', label: 'שכבה ב׳', min: 45, max: 75, target: 60 },
  ג: { grade: 'ג', label: 'שכבה ג׳', min: 70, max: 100, target: 85 },
  ד: { grade: 'ד', label: 'שכבה ד׳', min: 85, max: 115, target: 100 },
  ה: { grade: 'ה', label: 'שכבה ה׳', min: 100, max: 130, target: 115 },
  ו: { grade: 'ו', label: 'שכבה ו׳', min: 110, max: 145, target: 125 },
};

export const GRADE_ORDER = ['א', 'ב', 'ג', 'ד', 'ה', 'ו'];

/** Extracts Hebrew elementary grade letter (א–ו) from student.grade or student.class_name. */
export function extractGradeLetter(student) {
  for (const raw of [student?.grade, student?.class_name]) {
    if (!raw) continue;
    const cleaned = String(raw)
      .replace(/שכבה|שכבת|כיתה|כיתת/g, '')
      .replace(/[׳'"״\-\s\d]/g, '')
      .trim();
    const match = cleaned.match(/[אבגדהו]/);
    if (match) return match[0];
  }
  return null;
}

export function gradeNormFor(student) {
  const letter = extractGradeLetter(student);
  return letter ? GRADE_NORMS[letter] || null : null;
}

export function classifyAgainstNorm(wcpm, norm) {
  if (wcpm == null || !norm) return { status: 'unknown', label: 'ללא טווח שכבה' };
  if (wcpm >= norm.max) return { status: 'above', label: `מעל טווח ${norm.label}` };
  if (wcpm >= norm.min) return { status: 'in_range', label: `בטווח ${norm.label}` };
  return { status: 'below', label: `מתחת לטווח ${norm.label}` };
}

// ---------- Reading comprehension question bank ----------

export const COMPREHENSION_QUESTION_TYPES = {
  literal: { key: 'literal', label: 'איתור מידע גלוי', short: 'גלוי', weight: 1 },
  inferential: { key: 'inferential', label: 'הסקה והבנה משתמעת', short: 'משתמע', weight: 1.25 },
  evaluative: { key: 'evaluative', label: 'הערכה ודעה אישית', short: 'הערכה', weight: 1.25 },
};

/**
 * Suggests a 1-6 comprehension rating from checked answers on a text's question bank.
 * answers: array of 'full' | 'partial' | 'miss' | null parallel to questions.
 */
export function suggestComprehensionLevel(questions = [], answers = []) {
  let answered = 0;
  let earned = 0;
  let possible = 0;
  let higherTotal = 0;
  let higherEarned = 0;

  for (let i = 0; i < questions.length; i++) {
    const ans = answers[i];
    if (!ans) continue;
    const q = questions[i];
    const typeInfo = COMPREHENSION_QUESTION_TYPES[q?.type] || COMPREHENSION_QUESTION_TYPES.literal;
    const w = typeInfo.weight;
    answered++;
    possible += w;
    const score = ans === 'full' ? 1 : ans === 'partial' ? 0.5 : 0;
    earned += score * w;
    if (typeInfo.key !== 'literal') {
      higherTotal++;
      higherEarned += score;
    }
  }
  if (!answered || !possible) return null;
  const ratio = earned / possible;
  let level;
  if (ratio < 0.15) level = 1;
  else if (ratio < 0.35) level = 2;
  else if (ratio < 0.55) level = 3;
  else if (ratio < 0.72) level = 4;
  else if (ratio < 0.90) level = 5;
  else level = 6;

  // Deep comprehension (6) requires strong performance on higher-order questions when asked.
  if (level === 6 && higherTotal > 0 && (higherEarned / higherTotal) < 0.75) level = 5;
  return {
    level,
    answered,
    total: questions.length,
    pct: Math.round(ratio * 100),
    label: COMPREHENSION[level]?.short || '',
  };
}

// ---------- Automatic Hebrew reading comprehension question generator ----------

const PLACE_PATTERNS = [
  /ב(?:בית ה?[א-ת"״׳']+|בית־[א-ת]+)/,
  /ב(?:גן|יער|כיתה|חצר|שוק|ים|עיר|כפר|שדה|ספרייה|ספריה|מסעדה|חדר|פארק|רחוב|חנות|מרפאה|מוזיאון|רכבת|אוטובוס|טבע|מושב|קיבוץ)(?=[\s.,!?־]|$)/,
];

const TIME_PATTERNS = [
  /בשעת [א-ת]+\s+[א-ת]+/,
  /(?:בבוקר|בערב|בצהריים|בצהרים|בלילה|יום אחד|למחרת|בחורף|בקיץ|באביב|בסתיו|בשבת|בחופש|בסוף השבוע)(?=[\s.,!?־]|$)/,
];

const ACTION_VERBS_RE = /(?:^|[\s,"״(])(אמר|אמרה|ענה|ענתה|שאל|שאלה|ביקש|ביקשה|הזמין|הזמינה|חשב|חשבה|נכנס|נכנסה|יצא|יצאה|הלך|הלכה|פנה|פנתה|לקח|לקחה|ראה|ראתה|דיבר|דיברה|הגיש|הגישה|החליט|החליטה)\s+(?:לו\s+|לה\s+|להם\s+)?(בעל\s+בית\s+ה[א-ת]+|בעל\s+ה[א-ת]+|ה?[א-ת]{2,14})/g;

const NON_CHARACTER_WORDS = new Set([
  'את', 'אל', 'על', 'עם', 'מן', 'אחר', 'אחרי', 'לפני', 'כאשר', 'אבל', 'אך', 'כי', 'אם', 'לא', 'כן',
  'עוד', 'שוב', 'גם', 'רק', 'כל', 'זה', 'זו', 'זאת', 'הוא', 'היא', 'הם', 'הן', 'שלו', 'שלה', 'לה', 'לו',
  'לעצמו', 'לעצמה', 'בקול', 'בכעס', 'בשמחה', 'ברצון', 'באדיבות', 'מייד', 'מיד', 'פתאום', 'לפתע',
  'אחד', 'אחת', 'שני', 'שתי', 'עכשיו', 'קודם', 'כבר', 'מאוד', 'מאד', 'יחד', 'אצלי', 'כאן', 'שם',
  'אליו', 'אליה', 'עליו', 'עליה', 'אותו', 'אותה', 'אותם', 'שלום', 'תודה', 'בבקשה',
  'בערב', 'בבוקר', 'בלילה', 'בצהריים', 'בצהרים', 'לבית', 'מבית', 'בבית', 'לגן', 'בגן', 'הגן', 'הבית',
  'הביתה', 'השולחן', 'השלחן', 'הסולם', 'הסלם', 'הצלחת', 'הכיתה', 'הכתה', 'היער', 'החצר', 'האכל', 'האוכל',
  'לעזור', 'לאכול', 'לשחק', 'ללכת', 'לקרוא', 'לשמוע', 'לראות', 'לדעת', 'כדורי', 'מיץ', 'מרק',
]);

const FEM_VERBS = new Set(['אמרה', 'ענתה', 'שאלה', 'ביקשה', 'הזמינה', 'חשבה', 'נכנסה', 'יצאה', 'הלכה', 'פנתה', 'לקחה', 'ראתה', 'דיברה', 'הגישה', 'החליטה']);
const PROBLEM_CUE_RE = /(?:לא יכל|לא יכול|אין לי|אבל|אך |לפתע|פתאום|בעיה|התקש|נבהל|פחד|כעס|דאג|רעב|עצוב|שכח|איבד|נשבר|איננה|איננו)/;
const DIALOGUE_CUE_RE = /["״']|(?:אמר|אמרה|ענה|ענתה|שאל|שאלה|ביקש|ביקשה|דיבר|דיברה)/;

function splitNarrativeSentences(title, content) {
  const plainTitle = stripNikud(String(title || '')).replace(/[^\u05D0-\u05EA0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  const rawParagraphs = String(content || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const paragraphs = [];
  for (let pi = 0; pi < rawParagraphs.length; pi++) {
    const lines = rawParagraphs[pi].split('\n').map((l) => l.trim()).filter(Boolean);
    if (pi === 0 && lines.length > 1) {
      const firstPlain = stripNikud(lines[0]).replace(/[^\u05D0-\u05EA0-9\s]/g, '').replace(/\s+/g, ' ').trim();
      if (firstPlain && (firstPlain === plainTitle || (firstPlain.split(/\s+/).length <= 3 && !/[.!?]$/.test(lines[0])))) {
        lines.shift();
      }
    }
    // Re-join soft-wrapped lines that broke mid-sentence (no terminal punctuation).
    const merged = [];
    for (const line of lines) {
      if (merged.length && !/[.!?؟…"״':]$/.test(merged.at(-1))) {
        merged[merged.length - 1] += ` ${line}`;
      } else {
        merged.push(line);
      }
    }
    paragraphs.push(...merged);
  }
  const out = [];
  for (const para of paragraphs) {
    const parts = para.match(/[^.!?؟…]+[.!?؟…]*["״׳']*/g) || [para];
    for (const p of parts) {
      const cleaned = p.replace(/\s+/g, ' ').trim();
      if (cleaned && stripNikud(cleaned).split(/\s+/).filter((w) => /[\u05D0-\u05EA]/.test(w)).length >= 2) {
        out.push(cleaned);
      }
    }
  }
  return out;
}

const trimQuote = (s, max = 115) => {
  const clean = stripNikud(String(s || '')).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/**
 * Generates 4 tailored Hebrew reading-comprehension questions directly from a library text:
 * 2 literal (איתור מידע גלוי), 1 inferential (הסקה והבנה משתמעת), 1 evaluative (הערכה ודעה אישית),
 * each with a concise teacher answer key pulled from the text.
 */
export function generateComprehensionQuestions(title = '', content = '') {
  const sentences = splitNarrativeSentences(title, content);
  if (!sentences.length) return [];

  const cleanTitle = stripNikud(String(title || '')).replace(/\s+/g, ' ').trim();
  const plainFull = stripNikud(sentences.join(' '));
  const plainTitleAndStart = `${cleanTitle} ${stripNikud(sentences.slice(0, 2).join(' '))}`;

  // 1. Detect setting (place / time)
  let place = null;
  for (const re of PLACE_PATTERNS) {
    const m = plainTitleAndStart.match(re);
    if (m) { place = m[0].trim(); break; }
  }
  let time = null;
  for (const re of TIME_PATTERNS) {
    const m = plainTitleAndStart.match(re);
    if (m) { time = m[0].trim(); break; }
  }

  // 2. Detect characters & verb actions
  const charCounts = new Map();
  const charGender = new Map();
  let firstAsk = null;
  let firstRequest = null;

  // Check title pairs like "השועל והחסידה"
  const titlePair = cleanTitle.match(/^(ה[א-ת]{2,12})\s+ו(ה[א-ת]{2,12})$/);
  if (titlePair) {
    if (!NON_CHARACTER_WORDS.has(titlePair[1])) charCounts.set(titlePair[1], 3);
    if (!NON_CHARACTER_WORDS.has(titlePair[2])) charCounts.set(titlePair[2], 3);
  }

  for (const sent of sentences) {
    const pSent = stripNikud(sent);
    ACTION_VERBS_RE.lastIndex = 0;
    let m;
    while ((m = ACTION_VERBS_RE.exec(pSent)) !== null) {
      const verb = m[1];
      const rawCand = m[2].replace(/^[^\u05D0-\u05EA]+|[^\u05D0-\u05EA]+$/g, '');
      if (!rawCand || NON_CHARACTER_WORDS.has(rawCand) || rawCand.length < 2) continue;
      charCounts.set(rawCand, (charCounts.get(rawCand) || 0) + 1);
      if (!charGender.has(rawCand)) charGender.set(rawCand, FEM_VERBS.has(verb) ? 'f' : 'm');
      if (!firstAsk && (verb === 'שאל' || verb === 'שאלה')) {
        firstAsk = { verb, actor: rawCand, sentence: sent };
      }
      if (!firstRequest && (verb === 'ביקש' || verb === 'ביקשה' || verb === 'הזמין' || verb === 'הזמינה')) {
        firstRequest = { verb, actor: rawCand, sentence: sent };
      }
    }
  }
  const characters = [...charCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name)
    .filter((name, idx, arr) => !arr.some((other, oi) => oi < idx && (other === `ה${name}` || `ה${other}` === name)))
    .slice(0, 3);

  const isNarrative = characters.length > 0 || DIALOGUE_CUE_RE.test(plainFull);
  const opening = sentences[0];
  const middle = sentences[Math.floor(sentences.length / 2)] || opening;
  const ending = sentences.at(-1) || opening;
  const problemSent = sentences.find((sent, idx) => idx > 0 && PROBLEM_CUE_RE.test(stripNikud(sent)))
    || sentences.find((sent) => PROBLEM_CUE_RE.test(stripNikud(sent)))
    || null;
  const titleLabel = cleanTitle ? ` "${cleanTitle}"` : '';

  const questions = [];

  // Q1 (Literal): Setting / characters / opening event
  if (place && characters.length) {
    questions.push({
      type: 'literal',
      question: `היכן מתרחש הקטע${titleLabel}, ומי הדמויות שפועלות בו?`,
      answer: `מקום: ${place} · דמויות: ${characters.join(', ')}`,
    });
  } else if (time && characters.length) {
    questions.push({
      type: 'literal',
      question: `מתי מתרחש הקטע${titleLabel}, ומי הדמויות שפועלות בו?`,
      answer: `זמן: ${time} · דמויות: ${characters.join(', ')}`,
    });
  } else if (characters.length >= 2) {
    questions.push({
      type: 'literal',
      question: `מי הדמויות המרכזיות בקטע${titleLabel}, ומה קורה ביניהן בהתחלה?`,
      answer: `${characters.join(', ')} — "${trimQuote(opening)}"`,
    });
  } else {
    questions.push({
      type: 'literal',
      question: `מה מתואר בתחילת הקטע${titleLabel}?`,
      answer: trimQuote(opening),
    });
  }

  // Q2 (Literal): Specific dialogue / request / concrete detail from the text
  const quoteMatch = sentences.slice(0, 4).join(' ').match(/["״]([^"״]{4,90})["״]/);
  if (firstAsk) {
    const replyIdx = sentences.indexOf(firstAsk.sentence) + 1;
    const replySent = sentences[replyIdx];
    questions.push({
      type: 'literal',
      question: `מה ${firstAsk.verb} ${firstAsk.actor} בקטע, ומה הייתה התגובה?`,
      answer: trimQuote(replySent ? `${firstAsk.sentence} ← ${replySent}` : firstAsk.sentence, 145),
    });
  } else if (firstRequest) {
    const nextIdx = sentences.indexOf(firstRequest.sentence) + 1;
    const nextSent = sentences[nextIdx];
    questions.push({
      type: 'literal',
      question: `מה ${firstRequest.verb} ${firstRequest.actor} בקטע, ומה קרה מיד לאחר מכן?`,
      answer: trimQuote(nextSent ? `${firstRequest.sentence} ← ${nextSent}` : firstRequest.sentence, 145),
    });
  } else if (quoteMatch) {
    questions.push({
      type: 'literal',
      question: `איזה פרט או אמירה מרכזית מופיעים בקטע, ומי אמר/ה אותם?`,
      answer: trimQuote(middle),
    });
  } else if (sentences.length >= 2) {
    questions.push({
      type: 'literal',
      question: `אילו פרטים או פעולות נוספות מתוארים בהמשך הקטע?`,
      answer: trimQuote(middle !== opening ? middle : ending),
    });
  } else {
    questions.push({
      type: 'literal',
      question: `ציינו פרט אחד חשוב שמופיע בקטע.`,
      answer: trimQuote(opening),
    });
  }

  // Q3 (Inferential): Cause/effect, problem/twist, or character feelings
  if (problemSent) {
    questions.push({
      type: 'inferential',
      question: isNarrative
        ? 'איזו בעיה, קושי או הפתעה עולים בקטע, ומה אפשר להבין מהם על הדמויות?'
        : 'איזו תופעה או בעיה עולה בקטע, ומה אפשר להסיק ממנה?',
      answer: `מתוך הקטע: "${trimQuote(problemSent)}"`,
    });
  } else if (isNarrative && sentences.length >= 2) {
    questions.push({
      type: 'inferential',
      question: 'מה לדעתך הרגישו הדמויות בסיום הקטע, ואיך אפשר לדעת זאת מתוך הכתוב?',
      answer: `סיום הקטע: "${trimQuote(ending)}"`,
    });
  } else {
    questions.push({
      type: 'inferential',
      question: `מהו הרעיון המרכזי של הקטע${titleLabel}, ומה אפשר להבין מעבר לכתוב במפורש?`,
      answer: trimQuote(ending),
    });
  }

  // Q4 (Evaluative): Personal judgment, advice, or takeaway
  if (isNarrative) {
    questions.push({
      type: 'evaluative',
      question: `אילו היית במקום אחת הדמויות בקטע${titleLabel}, כיצד היית פועל/ת ומדוע?`,
      answer: 'עמדה אישית מנומקת המתחברת למתרחש בקטע',
    });
  } else {
    questions.push({
      type: 'evaluative',
      question: `איזה פרט או רעיון מהקטע${titleLabel} היה הכי מעניין או חשוב בעיניך, ומדוע?`,
      answer: 'נימוק אישי המתבסס על תוכן הקטע',
    });
  }

  return questions;
}

// ---------- Automatic error-pattern analysis from teacher text marks ----------

const FINAL_TO_BASE = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
const normalizeBaseLetter = (ch) => FINAL_TO_BASE[ch] || ch;

const CONFUSABLE_LETTER_GROUPS = [
  { key: 'bet_kaf', letters: ['ב', 'כ'], label: 'ב / כ', kind: 'דמיון צורני' },
  { key: 'dalet_resh', letters: ['ד', 'ר'], label: 'ד / ר', kind: 'דמיון צורני' },
  { key: 'he_het_tav', letters: ['ה', 'ח', 'ת'], label: 'ה / ח / ת', kind: 'דמיון צורני' },
  { key: 'vav_zayin', letters: ['ו', 'ז'], label: 'ו / ז', kind: 'דמיון צורני' },
  { key: 'gimel_nun', letters: ['ג', 'נ'], label: 'ג / נ', kind: 'דמיון צורני' },
  { key: 'tet_mem', letters: ['ט', 'מ'], label: 'ט / מ', kind: 'דמיון צורני' },
  { key: 'ayin_tsadi', letters: ['ע', 'צ'], label: 'ע / צ', kind: 'דמיון צורני' },
  { key: 'bet_vav', letters: ['ב', 'ו'], label: 'ב / ו', kind: 'דמיון צלילי' },
  { key: 'het_kaf', letters: ['ח', 'כ'], label: 'ח / כ', kind: 'דמיון צלילי' },
  { key: 'tet_tav', letters: ['ט', 'ת'], label: 'ט / ת', kind: 'דמיון צלילי' },
  { key: 'kaf_qof', letters: ['כ', 'ק'], label: 'כ / ק', kind: 'דמיון צלילי' },
  { key: 'samekh_sin', letters: ['ס', 'ש'], label: 'ס / שׂ', kind: 'דמיון צלילי' },
  { key: 'gutturals', letters: ['א', 'ע', 'ה'], label: 'א / ע / ה', kind: 'אותיות גרוניות' },
];

const VOWEL_PATTERNS = [
  { key: 'tsere_segol', label: 'צירה / סגול (אֵ / אֶ)', re: /[\u05B5\u05B6]/, specific: [[/\u05B5/, 'צירה'], [/\u05B6/, 'סגול']] },
  { key: 'shva', label: 'שווא (אְ)', re: /\u05B0/, specific: [[/\u05B0/, 'שווא']] },
  { key: 'qubuts_shuruq', label: 'קובוץ / שורוק (אוּ)', re: /\u05BB/, specific: [[/\u05BB/, 'קובוץ']] },
  { key: 'holam', label: 'חולם (אוֹ)', re: /[\u05B9\u05BA\u05C7]/, specific: [[/[\u05B9\u05BA]/, 'חולם'], [/\u05C7/, 'קמץ קטן']] },
  { key: 'patah_qamats', label: 'פתח / קמץ (אַ / אָ)', re: /[\u05B7\u05B8]/, specific: [[/\u05B7/, 'פתח'], [/\u05B8/, 'קמץ']] },
  { key: 'hiriq', label: 'חיריק (אִ)', re: /\u05B4/, specific: [[/\u05B4/, 'חיריק']] },
  { key: 'hataf', label: 'חטפים (אֲ / אֱ / אֳ)', re: /[\u05B1-\u05B3]/, specific: [[/\u05B2/, 'חטף פתח'], [/\u05B1/, 'חטף סגול'], [/\u05B3/, 'חטף קמץ']] },
];

function parseMarksSafe(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return Array.isArray(raw.marks) ? raw : null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.marks) ? parsed : null;
  } catch { return null; }
}

function detectClusterVowelFeatures(clusters, idx) {
  const cl = clusters[idx];
  if (!cl) return [];
  const next = clusters[idx + 1] || '';
  const letter = cl[0] || '';
  const found = [];

  const isShuruqSelf = letter === 'ו' && /\u05BC/.test(cl) && !/[\u05B0-\u05BB\u05C7]/.test(cl);
  const isHolamMaleSelf = letter === 'ו' && /[\u05B9\u05BA]/.test(cl) && !/\u05B0/.test(cl) && !/\u05BC/.test(cl);
  const nextIsShuruq = next[0] === 'ו' && /\u05BC/.test(next) && !/[\u05B0-\u05BB\u05C7]/.test(next);
  const nextIsHolamMale = next[0] === 'ו' && /[\u05B9\u05BA]/.test(next) && !/\u05B0/.test(next) && !/\u05BC/.test(next);

  if (isShuruqSelf || (!/[\u05B0-\u05BB\u05C7]/.test(cl) && nextIsShuruq)) {
    found.push({ key: 'qubuts_shuruq', label: 'קובוץ / שורוק (אוּ)', specific: 'שורוק' });
  } else if (isHolamMaleSelf || (!/[\u05B0-\u05BB\u05C7]/.test(cl) && nextIsHolamMale)) {
    found.push({ key: 'holam', label: 'חולם (אוֹ)', specific: 'חולם מלא' });
  } else {
    for (const vp of VOWEL_PATTERNS) {
      if (vp.re.test(cl)) {
        const spec = vp.specific.find(([re]) => re.test(cl))?.[1] || vp.label;
        found.push({ key: vp.key, label: vp.label, specific: spec });
        break;
      }
    }
  }

  if (letter === 'ש' && /[\u05C1\u05C2]/.test(cl)) {
    found.push({
      key: 'shin_sin',
      label: 'שׁ / שׂ (ימנית ושמאלית)',
      specific: /\u05C2/.test(cl) ? 'שׂ שמאלית' : 'שׁ ימנית',
    });
  }
  if (['ב', 'כ', 'פ'].includes(letter) && hasNikud(cl)) {
    found.push({
      key: 'begadkefat',
      label: 'דגש באותיות בגדכפ״ת (ב/כ/פ)',
      specific: /\u05BC/.test(cl) ? `${letter} דגושה` : `${letter} רפה`,
    });
  }
  return found;
}

/**
 * Analyzes error patterns across all marked readings of a student (or a class).
 * Each item: { id, read_on, text_id, text_title, text_level, content, reading_marks }
 */
export function analyzeErrorProfile(markedReadings = []) {
  const counts = { word: 0, phrase: 0, vowel: 0, total: 0, error_words: 0, marked_readings: 0 };
  const vowelMap = new Map();
  const letterMap = new Map();
  const wordMap = new Map();
  const patternMap = new Map();

  const bumpMap = (map, key, create, update) => {
    let entry = map.get(key);
    if (!entry) { entry = create(); map.set(key, entry); }
    update(entry);
  };

  for (const r of markedReadings || []) {
    const state = parseMarksSafe(r.reading_marks);
    if (!state || !r.content) continue;
    const tokens = tokenizeText(r.content);
    const byIndex = new Map();
    let totalWords = 0;
    for (const t of tokens) {
      if (t.word) { totalWords++; byIndex.set(t.index, t.text); }
    }
    if (!totalWords) continue;

    const last = state.end === null || state.end === undefined ? totalWords - 1 : Math.min(state.end, totalWords - 1);
    const validMarks = state.marks.filter((m) => {
      if (m.t === 'p') return m.i <= last;
      return m.i != null && m.i <= last;
    });
    counts.marked_readings++;

    const readingErrorIndices = new Set();
    const readingWordPlains = new Set();

    const recordWordError = (wordIdx, type, focusCluster = null) => {
      if (wordIdx > last) return;
      const raw = byIndex.get(wordIdx);
      if (!raw) return;
      const cleaned = cleanHebrewWord(raw);
      if (!cleaned || !/[\u05D0-\u05EA]/.test(cleaned)) return;
      const plain = stripNikud(cleaned);
      readingErrorIndices.add(wordIdx);

      let mappedCluster = null;
      if (focusCluster != null) {
        const rawClusters = letterClusters(raw);
        const leadingNonHeb = rawClusters.findIndex((cl) => /[\u05D0-\u05EA]/.test(cl));
        const offset = leadingNonHeb > 0 ? leadingNonHeb : 0;
        const mIdx = focusCluster - offset;
        const cleanLen = letterClusters(cleaned).length;
        if (mIdx >= 0 && mIdx < cleanLen) mappedCluster = mIdx;
      }

      bumpMap(wordMap, plain, () => ({
        word: cleaned,
        plain,
        count: 0,
        readingIds: new Set(),
        types: new Set(),
        focus_cluster: mappedCluster,
        last_seen: r.read_on || '',
        text_title: r.text_title || '',
      }), (e) => {
        e.count++;
        if (r.id != null) e.readingIds.add(r.id);
        e.types.add(type);
        if (e.focus_cluster === null && mappedCluster !== null) e.focus_cluster = mappedCluster;
        if (!hasNikud(e.word) && hasNikud(cleaned)) e.word = cleaned;
        if ((r.read_on || '') >= e.last_seen) {
          e.last_seen = r.read_on || e.last_seen;
          if (r.text_title) e.text_title = r.text_title;
        }
      });

      if (!readingWordPlains.has(plain)) {
        readingWordPlains.add(plain);
        const analysis = analyzeWord(cleaned);
        for (const rule of analysis.rules || []) {
          if (rule.id === 'ph_syllables') continue;
          bumpMap(patternMap, rule.id, () => ({
            key: rule.id, label: rule.label, count: 0, examples: new Set(),
          }), (p) => { p.count++; if (p.examples.size < 5) p.examples.add(cleaned); });
        }
        if ((analysis.syllables?.length || 0) >= 3) {
          bumpMap(patternMap, 'multisyllable', () => ({
            key: 'multisyllable', label: 'מילים ארוכות (3+ הברות)', count: 0, examples: new Set(),
          }), (p) => { p.count++; if (p.examples.size < 5) p.examples.add(cleaned); });
        }
      }
    };

    for (const m of validMarks) {
      if (m.t === 'w') {
        counts.word++;
        counts.total++;
        recordWordError(m.i, 'word');
      } else if (m.t === 'p') {
        counts.phrase++;
        counts.total++;
        const hi = Math.min(m.j, last);
        for (let i = m.i; i <= hi; i++) recordWordError(i, 'phrase');
      } else if (m.t === 'v') {
        counts.vowel++;
        counts.total++;
        recordWordError(m.i, 'vowel', m.c);

        const raw = byIndex.get(m.i);
        if (!raw) continue;
        const clusters = letterClusters(raw);
        const cl = clusters[m.c];
        if (!cl) continue;
        const cleanedWord = cleanHebrewWord(raw);

        // Specific vowel / niqqud features on the marked cluster
        const features = detectClusterVowelFeatures(clusters, m.c);
        for (const f of features) {
          bumpMap(vowelMap, f.key, () => ({
            key: f.key,
            label: f.label,
            count: 0,
            specific: new Map(),
            examples: new Set(),
          }), (v) => {
            v.count++;
            v.specific.set(f.specific, (v.specific.get(f.specific) || 0) + 1);
            if (cleanedWord && v.examples.size < 5) v.examples.add(cleanedWord);
          });
        }

        // Base letter tracking (for recurring & confusable letters)
        const ch = cl[0];
        if (/[\u05D0-\u05EA]/.test(ch)) {
          const base = normalizeBaseLetter(ch);
          bumpMap(letterMap, base, () => ({
            letter: base,
            count: 0,
            examples: new Set(),
          }), (l) => {
            l.count++;
            if (cleanedWord && l.examples.size < 5) l.examples.add(cleanedWord);
          });
        }
      }
    }

    counts.error_words += readingErrorIndices.size;
  }

  const pct = (n) => (counts.total ? Math.round((n / counts.total) * 100) : 0);

  const recurring_vowels = [...vowelMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((v) => ({
      key: v.key,
      label: v.label,
      count: v.count,
      specific_marks: [...v.specific.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, c]) => ({ name, count: c })),
      examples: [...v.examples],
    }));

  const recurring_letters = [...letterMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((l) => ({ letter: l.letter, count: l.count, examples: [...l.examples] }));

  // Detect confusable letter pairs/groups touched by the student's letter/vowel errors.
  const confusable_pairs = CONFUSABLE_LETTER_GROUPS
    .map((grp) => {
      const matched = grp.letters
        .map((ch) => letterMap.get(ch))
        .filter(Boolean);
      const total = matched.reduce((sum, x) => sum + x.count, 0);
      const distinctLetters = matched.length;
      if (total < 2) return null;
      const examples = [];
      for (const m of matched) {
        for (const ex of m.examples) {
          if (!examples.includes(ex) && examples.length < 5) examples.push(ex);
        }
      }
      return {
        key: grp.key,
        label: grp.label,
        kind: grp.kind,
        count: total,
        both_present: distinctLetters >= 2,
        breakdown: matched.map((m) => ({ letter: m.letter, count: m.count })),
        examples,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.both_present - a.both_present) || (b.count - a.count))
    .slice(0, 5);

  const challenging_words = [...wordMap.values()]
    .sort((a, b) => b.count - a.count || b.readingIds.size - a.readingIds.size || b.last_seen.localeCompare(a.last_seen))
    .slice(0, 12)
    .map((w) => ({
      word: w.word,
      plain: w.plain,
      count: w.count,
      readings_count: w.readingIds.size || 1,
      types: [...w.types],
      focus_cluster: w.focus_cluster,
      last_seen: w.last_seen,
      text_title: w.text_title,
    }));

  const challenging_patterns = [...patternMap.values()]
    .filter((p) => p.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((p) => ({ key: p.key, label: p.label, count: p.count, examples: [...p.examples] }));

  // Focused teaching recommendations distilled from the error profile.
  const focus_tips = [];
  if (counts.total > 0) {
    if (pct(counts.vowel) >= 40 && recurring_vowels[0]) {
      focus_tips.push(`מוקד ניקוד: לחזק ${recurring_vowels[0].label} (${recurring_vowels[0].count} שגיאות מסומנות).`);
    }
    if (confusable_pairs[0]?.both_present) {
      focus_tips.push(`הבחנה בין אותיות דומות: תרגול ממוקד על ${confusable_pairs[0].label} (${confusable_pairs[0].kind}).`);
    }
    if (pct(counts.phrase) >= 35) {
      focus_tips.push('שגיאות רבות ברמת צירוף: מומלץ לתרגל קריאת משפטים בפירמידה וחלוקה ליחידות משמעות.');
    }
    if (challenging_patterns[0]) {
      focus_tips.push(`תבנית חוזרת: ${challenging_patterns[0].label} (${challenging_patterns[0].count} מילים).`);
    }
  }

  return {
    counts,
    breakdown: {
      word_pct: pct(counts.word),
      phrase_pct: pct(counts.phrase),
      vowel_pct: pct(counts.vowel),
    },
    recurring_vowels,
    recurring_letters,
    confusable_pairs,
    challenging_words,
    challenging_patterns,
    focus_tips,
  };
}

// ---------- 4-Dimensional Reading Profile & Repeated-Text Comparison ----------

export function accuracyOf(r) {
  if (!r?.timed_words || r.timed_words <= 0) return null;
  return Math.max(0, Math.min(100, Math.round(((r.timed_words - (r.errors || 0)) / r.timed_words) * 100)));
}

/**
 * Builds the staff-only 4D reading profile (pace × accuracy × fluency × comprehension)
 * plus fair text/level metadata, grade norm comparison, and repeated-text comparisons.
 */
export function buildFourDimProfile(readings = [], student = {}) {
  const asc = [...readings].sort((a, b) => String(a.read_on).localeCompare(String(b.read_on)) || a.id - b.id);
  const staffAssessments = asc.filter((r) => (r.source === 'staff' || isStaffListener(r.listener_type))
    && (r.wcpm != null || r.fluency != null || r.comprehension != null));

  const series = staffAssessments.map((r) => ({
    id: r.id,
    date: r.read_on,
    wcpm: r.wcpm ?? null,
    accuracy: accuracyOf(r),
    fluency: r.fluency ?? null,
    comprehension: r.comprehension ?? null,
    timed_words: r.timed_words ?? null,
    errors: r.errors ?? null,
    text_id: r.text_id ?? null,
    text_title: r.text_title || r.book_title || null,
    text_level: r.text_level || null,
  }));

  const timedSeries = series.filter((p) => p.wcpm != null);
  const lastTimed = timedSeries.at(-1) || null;
  const prevTimed = timedSeries.length >= 2 ? timedSeries.at(-2) : null;
  const lastFluency = [...series].reverse().find((p) => p.fluency != null) || null;
  const lastComp = [...series].reverse().find((p) => p.comprehension != null) || null;

  const avg = (arr) => (arr.length ? Math.round((arr.reduce((s, x) => s + x, 0) / arr.length) * 10) / 10 : null);
  const latest = {
    date: series.at(-1)?.date || null,
    wcpm: lastTimed?.wcpm ?? null,
    accuracy: lastTimed?.accuracy ?? null,
    fluency: lastFluency?.fluency ?? null,
    comprehension: lastComp?.comprehension ?? null,
    text_title: lastTimed?.text_title || null,
    text_level: lastTimed?.text_level || null,
    wcpm_prev: prevTimed?.wcpm ?? null,
    accuracy_prev: prevTimed?.accuracy ?? null,
  };

  const norm = gradeNormFor(student);
  const norm_status = classifyAgainstNorm(latest.wcpm, norm);

  // Repeated measurements on the same library text (for fair before/after comparison).
  const byText = new Map();
  for (const p of timedSeries) {
    if (!p.text_id) continue;
    if (!byText.has(p.text_id)) byText.set(p.text_id, []);
    byText.get(p.text_id).push(p);
  }
  const repeated_texts = [...byText.entries()]
    .filter(([, arr]) => arr.length >= 2)
    .map(([textId, attempts]) => {
      const first = attempts[0];
      const last = attempts.at(-1);
      return {
        text_id: textId,
        text_title: last.text_title || first.text_title || `טקסט #${textId}`,
        text_level: last.text_level || first.text_level || null,
        attempts,
        first,
        latest: last,
        wcpm_delta: last.wcpm - first.wcpm,
        accuracy_delta: last.accuracy != null && first.accuracy != null ? last.accuracy - first.accuracy : null,
        fluency_delta: last.fluency != null && first.fluency != null ? last.fluency - first.fluency : null,
        comprehension_delta: last.comprehension != null && first.comprehension != null ? last.comprehension - first.comprehension : null,
      };
    })
    .sort((a, b) => b.latest.date.localeCompare(a.latest.date));

  // Diagnostic balance insight across the 4 dimensions.
  let balance_insight = null;
  if (latest.wcpm != null || latest.fluency != null || latest.comprehension != null) {
    const highOrRisingPace = latest.wcpm != null && (
      (prevTimed && latest.wcpm > prevTimed.wcpm)
      || (student.wcpm_goal && latest.wcpm >= student.wcpm_goal)
      || (norm && latest.wcpm >= norm.target)
    );
    if (latest.accuracy != null && latest.accuracy < 90 && highOrRisingPace) {
      balance_insight = {
        tone: 'warn',
        title: 'פער מהירות–דיוק',
        detail: `הקצב (${latest.wcpm} מ״ד) גבוה או עולה, אך הדיוק (${latest.accuracy}%) מתחת ל־90%. מומלץ לעודד האטה מבוקרת ודיוק בפענוח.`,
      };
    } else if (latest.accuracy != null && latest.accuracy < 90) {
      balance_insight = {
        tone: 'warn',
        title: 'דיוק פענוח דורש חיזוק',
        detail: `אחוז הדיוק האחרון הוא ${latest.accuracy}% (מומלץ לשאוף ל־95%+). כדאי להתמקד בדיוק לפני העלאת מהירות.`,
      };
    } else if (latest.comprehension != null && latest.comprehension <= 3 && (latest.wcpm != null && (!norm || latest.wcpm >= norm.min))) {
      balance_insight = {
        tone: 'blue',
        title: 'קצב תקין אך הבנה חלקית',
        detail: `הקצב והדיוק טובים, אך ההבנה (${latest.comprehension}/6 · ${COMPREHENSION[latest.comprehension]?.short}) דורשת תיווך ושיח על המשמעות.`,
      };
    } else if (latest.accuracy != null && latest.accuracy >= 94 && (latest.comprehension == null || latest.comprehension >= 4)
      && latest.wcpm != null && norm && latest.wcpm < norm.min) {
      balance_insight = {
        tone: 'info',
        title: 'דיוק והבנה טובים — בשלים להאצת שטף',
        detail: `הקריאה מדויקת (${latest.accuracy}%) וההבנה טובה; אפשר להתמקד במעבר לקריאה בצירופים, פירמידות ולוחות שטף.`,
      };
    } else if (latest.accuracy != null && latest.accuracy >= 95
      && (latest.fluency == null || latest.fluency >= 5)
      && (latest.comprehension == null || latest.comprehension >= 5)) {
      balance_insight = {
        tone: 'good',
        title: 'פרופיל מאוזן וחזק בכל ארבעת הממדים',
        detail: 'שילוב מיטבי של דיוק גבוה, שטף קריאה והבנת הנקרא מעמיקה.',
      };
    } else {
      balance_insight = {
        tone: 'info',
        title: 'מעקב מאוזן',
        detail: 'מומלץ להמשיך לעקוב במקביל אחר קצב, דיוק, שטף והבנה כדי לדייק את היעדים האישיים.',
      };
    }
  }

  return {
    series,
    timed_series: timedSeries,
    latest,
    averages: {
      accuracy: avg(timedSeries.map((p) => p.accuracy).filter((v) => v != null)),
      fluency: avg(series.map((p) => p.fluency).filter((v) => v != null)),
      comprehension: avg(series.map((p) => p.comprehension).filter((v) => v != null)),
    },
    norm,
    norm_status,
    repeated_texts,
    balance_insight,
  };
}

// ---------- Instructional group placement (for class/grade mapping) ----------

export const INSTRUCTIONAL_GROUPS = {
  decoding: {
    key: 'decoding',
    label: 'חיזוק פענוח וניקוד',
    short: 'פענוח וניקוד',
    tone: 'bad',
    focus: 'דיוק פענוח, תנועות וניקוד, הבחנה בין אותיות דומות והקניה מפורשת',
  },
  fluency: {
    key: 'fluency',
    label: 'מעבר לצירופים ושטף',
    short: 'צירופים ושטף',
    tone: 'warn',
    focus: 'קריאה בצירופים, פירמידות משפט, לוחות שטף והטעמה',
  },
  comprehension: {
    key: 'comprehension',
    label: 'העמקת הבנה',
    short: 'העמקת הבנה',
    tone: 'blue',
    focus: 'שיח על הטקסט, שאלות הסקה, העשרת אוצר מילים והבנת משמעות',
  },
  advanced: {
    key: 'advanced',
    label: 'מתקדמים',
    short: 'מתקדמים',
    tone: 'good',
    focus: 'טקסטים מאתגרים, העמקה ביקורתית, הובלת קריאה ועצמאות',
  },
  needs_assessment: {
    key: 'needs_assessment',
    label: 'ממתינים לבדיקת מיפוי',
    short: 'ללא מיפוי',
    tone: 'muted',
    focus: 'נדרשת בדיקת קריאה מתוזמנת עם הערכת שטף והבנה',
  },
};

export function classifyInstructionalGroup(student, profile4d, errorProfile = null) {
  const latest = profile4d?.latest || {};
  const norm = profile4d?.norm || null;

  if (latest.wcpm == null && latest.fluency == null && latest.comprehension == null) {
    return { key: 'needs_assessment', ...INSTRUCTIONAL_GROUPS.needs_assessment, reason: 'טרם תועדה בדיקת קריאה של הצוות' };
  }

  // 1. Decoding & Niqqud reinforcement takes priority when accuracy is below 90% or reading is letter/syllable-by-syllable.
  if ((latest.accuracy != null && latest.accuracy < 90) || (latest.fluency != null && latest.fluency <= 2)) {
    const reasons = [];
    if (latest.accuracy != null && latest.accuracy < 90) reasons.push(`דיוק ${latest.accuracy}%`);
    if (latest.fluency != null && latest.fluency <= 2) reasons.push(`שטף ${latest.fluency}/6 (${FLUENCY[latest.fluency]?.short})`);
    if (errorProfile?.recurring_vowels?.[0]) reasons.push(`דפוס חוזר: ${errorProfile.recurring_vowels[0].label}`);
    return { key: 'decoding', ...INSTRUCTIONAL_GROUPS.decoding, reason: reasons.join(' · ') };
  }

  // 2. Comprehension deepening when decoding/accuracy is okay but comprehension is low (1-3).
  if (latest.comprehension != null && latest.comprehension <= 3) {
    return {
      key: 'comprehension',
      ...INSTRUCTIONAL_GROUPS.comprehension,
      reason: `הבנה ${latest.comprehension}/6 (${COMPREHENSION[latest.comprehension]?.short})${latest.accuracy != null ? ` · דיוק ${latest.accuracy}%` : ''}`,
    };
  }

  // 3. Fluency & phrasing transition when reading word-by-word/short phrases (3-4) or pace below target/norm.
  const paceTarget = student?.wcpm_goal || norm?.target || null;
  const belowPaceTarget = latest.wcpm != null && ((norm && latest.wcpm < norm.target) || (paceTarget && latest.wcpm < paceTarget));
  if ((latest.fluency != null && latest.fluency <= 4) || belowPaceTarget) {
    const reasons = [];
    if (latest.fluency != null && latest.fluency <= 4) reasons.push(`שטף ${latest.fluency}/6 (${FLUENCY[latest.fluency]?.short})`);
    if (latest.wcpm != null && paceTarget && latest.wcpm < paceTarget) reasons.push(`קצב ${latest.wcpm} (יעד ${paceTarget})`);
    if (latest.accuracy != null) reasons.push(`דיוק ${latest.accuracy}%`);
    return { key: 'fluency', ...INSTRUCTIONAL_GROUPS.fluency, reason: reasons.join(' · ') };
  }

  // 4. Advanced: solid pace + high accuracy + strong fluency & comprehension.
  const reasons = [];
  if (latest.wcpm != null) reasons.push(`קצב ${latest.wcpm} מ״ד`);
  if (latest.accuracy != null) reasons.push(`דיוק ${latest.accuracy}%`);
  if (latest.fluency != null) reasons.push(`שטף ${latest.fluency}/6`);
  if (latest.comprehension != null) reasons.push(`הבנה ${latest.comprehension}/6`);
  return { key: 'advanced', ...INSTRUCTIONAL_GROUPS.advanced, reason: reasons.join(' · ') || 'עומד/ת בכל היעדים' };
}

// ---------- Before / After effectiveness metric for resolved attention items ----------

function toIsraelIso(ts) {
  if (!ts) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(ts))) return String(ts);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(ts));
  } catch { return null; }
}

function addDaysIso(iso, deltaDays) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Computes "before vs after" metrics for a resolved attention item.
 */
export function computeAttentionImpact(item, readings = []) {
  const openedOn = toIsraelIso(item?.created_at);
  const closedOn = toIsraelIso(item?.updated_at) || openedOn;
  if (!openedOn) return null;

  const asc = [...readings].sort((a, b) => String(a.read_on).localeCompare(String(b.read_on)) || a.id - b.id);
  const staffChecks = asc.filter((r) => (r.source === 'staff' || isStaffListener(r.listener_type))
    && (r.wcpm != null || r.fluency != null || r.comprehension != null));

  const beforeChecks = staffChecks.filter((r) => r.read_on <= openedOn);
  const afterChecks = staffChecks.filter((r) => r.read_on > openedOn);

  const lastTimedBefore = [...beforeChecks].reverse().find((r) => r.wcpm != null) || null;
  const lastTimedAfter = [...afterChecks].reverse().find((r) => r.wcpm != null) || null;
  const lastFluBefore = [...beforeChecks].reverse().find((r) => r.fluency != null) || null;
  const lastFluAfter = [...afterChecks].reverse().find((r) => r.fluency != null) || null;
  const lastCompBefore = [...beforeChecks].reverse().find((r) => r.comprehension != null) || null;
  const lastCompAfter = [...afterChecks].reverse().find((r) => r.comprehension != null) || null;

  // Weekly minutes average in the 14 days leading up to opening vs 14 days after opening (or closing).
  const winBeforeStart = addDaysIso(openedOn, -13);
  const winAfterStart = addDaysIso(openedOn, 1);
  const winAfterEnd = addDaysIso(closedOn > openedOn ? closedOn : openedOn, 14);
  const minsBefore = asc.filter((r) => r.read_on >= winBeforeStart && r.read_on <= openedOn)
    .reduce((s, r) => s + (r.minutes || 0), 0);
  const minsAfter = asc.filter((r) => r.read_on >= winAfterStart && r.read_on <= winAfterEnd)
    .reduce((s, r) => s + (r.minutes || 0), 0);
  const afterDays = Math.max(14, Math.round((Date.parse(winAfterEnd) - Date.parse(winAfterStart)) / 86400000) + 1);
  const weeklyBefore = Math.round(minsBefore / 2);
  const weeklyAfter = Math.round((minsAfter / afterDays) * 7);

  const before = {
    wcpm: lastTimedBefore?.wcpm ?? null,
    accuracy: accuracyOf(lastTimedBefore),
    fluency: lastFluBefore?.fluency ?? null,
    comprehension: lastCompBefore?.comprehension ?? null,
    weekly_minutes: weeklyBefore,
    date: lastTimedBefore?.read_on || lastCompBefore?.read_on || null,
  };
  const after = {
    wcpm: lastTimedAfter?.wcpm ?? null,
    accuracy: accuracyOf(lastTimedAfter),
    fluency: lastFluAfter?.fluency ?? null,
    comprehension: lastCompAfter?.comprehension ?? null,
    weekly_minutes: weeklyAfter,
    date: lastTimedAfter?.read_on || lastCompAfter?.read_on || null,
  };

  const diff = (a, b) => (a != null && b != null ? a - b : null);
  const deltas = {
    wcpm: diff(after.wcpm, before.wcpm),
    accuracy: diff(after.accuracy, before.accuracy),
    fluency: diff(after.fluency, before.fluency),
    comprehension: diff(after.comprehension, before.comprehension),
    weekly_minutes: weeklyAfter - weeklyBefore,
  };

  let positiveSignals = 0;
  let negativeSignals = 0;
  let hasComparable = false;

  if (deltas.wcpm != null) { hasComparable = true; if (deltas.wcpm >= 3) positiveSignals++; else if (deltas.wcpm <= -4) negativeSignals++; }
  if (deltas.accuracy != null) { hasComparable = true; if (deltas.accuracy >= 2) positiveSignals++; else if (deltas.accuracy <= -3) negativeSignals++; }
  if (deltas.fluency != null) { hasComparable = true; if (deltas.fluency >= 1) positiveSignals++; else if (deltas.fluency <= -1) negativeSignals++; }
  if (deltas.comprehension != null) { hasComparable = true; if (deltas.comprehension >= 1) positiveSignals++; else if (deltas.comprehension <= -1) negativeSignals++; }
  if (weeklyBefore > 0 || weeklyAfter > 0) {
    hasComparable = true;
    if (deltas.weekly_minutes >= 10) positiveSignals++;
    else if (deltas.weekly_minutes <= -15) negativeSignals++;
  }

  let trend = 'insufficient_data';
  let label = 'אין מספיק מדידות להשוואה';
  if (hasComparable) {
    if (positiveSignals > 0 && negativeSignals === 0) { trend = 'improved'; label = 'נראה שיפור במדדים'; }
    else if (positiveSignals > negativeSignals) { trend = 'improved'; label = 'שיפור חלקי במדדים'; }
    else if (negativeSignals > positiveSignals) { trend = 'needs_followup'; label = 'כדאי להמשיך מעקב'; }
    else { trend = 'stable'; label = 'יציבות במדדים'; }
  }

  return { opened_on: openedOn, closed_on: closedOn, before, after, deltas, trend, label };
}

// ---------- Parent-conference positive report builder (strictly NO internal notes!) ----------

export function buildParentReportSummary(student, stats, profile4d, practice) {
  const f = student?.gender === 'f';
  const m = student?.gender === 'm';
  const g = (masc, fem, both = `${masc}/${fem}`) => (f ? fem : m ? masc : both);
  const name = student?.first_name || 'התלמיד/ה';

  const strengths = [];
  if (stats?.total_sessions > 0) {
    strengths.push(`${name} ${g('צבר', 'צברה')} ${stats.total_minutes} דקות קריאה ב־${stats.total_sessions} מפגשי קריאה.`);
  }
  if (stats?.wcpm_change > 0 && (stats?.wcpm_series?.length || 0) > 1) {
    strengths.push(`נראית התקדמות יפה בקצב הקריאה: עלייה של ${stats.wcpm_change} מילים בדקה מאז הבדיקה הראשונה.`);
  }
  if (profile4d?.latest?.accuracy != null && profile4d.latest.accuracy >= 93) {
    strengths.push(`דיוק קריאה גבוה (${profile4d.latest.accuracy}%) המעיד על פענוח מבוסס וזהיר.`);
  }
  if (profile4d?.latest?.fluency != null && profile4d.latest.fluency >= 4) {
    strengths.push(`שטף הקריאה: ${FLUENCY[profile4d.latest.fluency]?.text}.`);
  }
  if (profile4d?.latest?.comprehension != null && profile4d.latest.comprehension >= 4) {
    strengths.push(`הבנת הנקרא: ${COMPREHENSION[profile4d.latest.comprehension]?.text}.`);
  }
  if ((practice?.stats?.sessions || 0) > 0) {
    strengths.push(`${g('התמיד', 'התמידה')} גם בתרגול המילים המשחקי (${practice.stats.sessions} סבבים, ${practice.stats.points} נקודות).`);
  }
  if (!strengths.length) {
    strengths.push(`${name} ${g('יצא', 'יצאה')} לדרך חדשה בחיזוק הרגלי הקריאה בבית ובבית הספר.`);
  }

  const recommendations = [];
  const latest = profile4d?.latest || {};
  if (latest.accuracy != null && latest.accuracy < 92) {
    recommendations.push('להתמקד בקריאה רגועה ומדויקת בקול (10 דקות ביום) – דיוק חשוב יותר ממהירות.');
  }
  if (latest.fluency != null && latest.fluency <= 3) {
    recommendations.push('להיעזר בקריאה משותפת (קריאה לסירוגין או "קריאת הד") ובתרגול פירמידת המשפט שבכרטיס.');
  }
  if (latest.comprehension != null && latest.comprehension <= 3) {
    recommendations.push('בסיום כל קטע קצר לעצור לשיחה קצרה: "מה קרה כאן?", "למה הדמות בחרה כך?" ו"מה לדעתך יקרה בהמשך?".');
  }
  const activeWords = (practice?.words || []).filter((w) => w.status === 'active');
  if (activeWords.length) {
    recommendations.push(`לתרגל 2–3 פעמים בשבוע את ${activeWords.length} המילים המותאמות בסטודיו המשחקים שבכרטיס האישי.`);
  }
  if (stats?.weekly_goal && (stats.week_minutes || 0) < stats.weekly_goal) {
    recommendations.push(`לקבוע שגרה קצרה ונעימה של 10–15 דקות קריאה ביום כדי להגיע בקלות ליעד השבועי (${stats.weekly_goal} דקות).`);
  }
  recommendations.push('לחזק כל מאמץ והתמדה במילה טובה – חוויית קריאה נעימה היא המפתח להתקדמות לאורך זמן.');

  return {
    strengths: strengths.slice(0, 5),
    recommendations: recommendations.slice(0, 4),
  };
}
