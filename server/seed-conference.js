// Deterministic synthetic dataset for the conference version (bekezev-hakriya-v2).
// Creates 14 new students named strictly by initials, with realistic readings from 2026-11-01
// through 2026-12-30 (12 showing realistic improvement, 2 without real improvement yet),
// while preserving the school's real staff accounts/roles and library texts.
//
// Safety: refuses to run without CONFERENCE_SEED=1, and refuses to run against neondb.
// Usage: CONFERENCE_SEED=1 DATABASE_URL=... node server/seed-conference.js [--reset]

import crypto from 'node:crypto';
import { createDb } from './db.js';
import { generateAccessToken } from './auth.js';
import { tokenizeText, letterClusters, summarizeMarks } from '../public/text-tools.js';
import { cleanHebrewWord, extractSentenceForWord, stripNikud } from '../public/hebrew-words.js';

export const CONFERENCE_START = '2026-11-01';
export const CONFERENCE_END = '2026-12-30';

// Deterministic PRNG (Mulberry32) so the conference dataset is completely reproducible.
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, '0');
function addDays(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
function dayOfWeek(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const FAMILY_BOOKS = [
  'הזחל הרעב', 'דירה להשכיר', 'מיץ פטל', 'דוד אריה', 'כראמל',
  'שמוליקיפוד', 'הבית של יעל', 'העץ הנדיב', 'דנידין הרואה ואינו נראה',
  'סיפורי איתמר', 'הדודה מיכל', 'יומנו של חנון', 'מנהרת הזמן', 'פצפונת ואנטון',
];

const FALLBACK_TEXTS = [
  {
    title: 'תולעים בצלחית',
    level: 'כיתה ב׳–ג׳',
    content: 'בְּיוֹם חֹרֶף קַר הֵכִינָה סַבְתָּא מָרָק חַם וְרֵיחָנִי עִם אִטְרִיּוֹת דַּקּוֹת וְאֲרֻכּוֹת. יוֹאָב הֵצִיץ אֶל הַצַּלַּחַת וְצָחַק בְּקוֹל רָם: "סַבְתָּא, הָאִטְרִיּוֹת נִרְאוֹת כְּמוֹ תּוֹלָעִים קְטַנּוֹת שֶׁמִּסְתּוֹבְבוֹת בַּיָּם!" סַבְתָּא חִיְּכָה בְּחֹם וְעָנְתָה: "אֵלֶּה תּוֹלָעִים טְעִימוֹת בִּמְיֻחָד שֶׁמְּחַמְּמוֹת אֶת הַבֶּטֶן בַּגֶּשֶׁם." יוֹאָב לָקַח כַּף גְּדוֹלָה, טָעַם בִּזְהִירוּת וּבִקֵּשׁ מִיָּד תּוֹסֶפֶת שְׁנִיָּה.',
    pyramid_sentence: 'סַבְתָּא הֵכִינָה מָרָק חַם וְרֵיחָנִי עִם אִטְרִיּוֹת דַּקּוֹת.',
  },
  {
    title: 'דמעות תנין',
    level: 'כיתה ג׳',
    content: 'כַּאֲשֶׁר הַתַּנִּין אוֹכֵל אֶת הָאֲרוּחָה שֶׁלּוֹ, יוֹרְדוֹת מֵעֵינָיו דְּמָעוֹת גְּדוֹלוֹת וּשְׁקוּפוֹת. אֲנָשִׁים רַבִּים חָשְׁבוּ בֶּעָבָר שֶׁהַתַּנִּין מַרְגִּישׁ עָצוּב, אֲבָל הַמַּדְּעָנִים גִּלּוּ אֶת הַסִּבָּה הָאֲמִתִּית. בִּזְמַן הַלְּעִיסָה הַלְּסָתוֹת הַחֲזָקוֹת שֶׁל הַתַּנִּין לוֹחֲצוֹת עַל בַּלּוּטוֹת הַדְּמָעוֹת שֶׁלּוֹ. מִכָּאן נוֹלַד הַבִּטּוּי "דִּמְעוֹת תַּנִּין", שֶׁמְּתָאֵר בְּכִי שֶׁאֵינוֹ אֲמִתִּי.',
    pyramid_sentence: 'בִּזְמַן הַלְּעִיסָה הַלְּסָתוֹת לוֹחֲצוֹת עַל בַּלּוּטוֹת הַדְּמָעוֹת.',
  },
  {
    title: 'השועל והחסידה',
    level: 'כיתה ג׳',
    content: 'יוֹם אֶחָד הִזְמִין הַשּׁוּעָל אֶת הַחֲסִידָה לַאֲרוּחַת עֶרֶב חֲגִיגִית בְּבֵיתוֹ שֶׁבַּיַּעַר. הַשּׁוּעָל רָצָה לְהִתְלוֹצֵץ עַל חֶשְׁבּוֹנָהּ, וְלָכֵן הִגִּישׁ אֶת הַמָּרָק בְּצַלַּחַת שְׁטוּחָה וּרְחָבָה. הַחֲסִידָה נִסְּתָה לִשְׁתּוֹת בְּמַקּוֹרָהּ הָאָרֹךְ, אַךְ לֹא הִצְלִיחָה לֶאֱסֹף אֲפִלּוּ טִפָּה אַחַת. לְמָחֳרָת הִזְמִינָה הַחֲסִידָה אֶת הַשּׁוּעָל לְבֵיתָהּ וְהִגִּישָׁה תַּבְשִׁיל רֵיחָנִי בְּכַד גָּבוֹהַּ וְצַר. הַפַּעַם נִשְׁאַר הַשּׁוּעָל רָעֵב וְהֵבִין שֶׁלֹּא נָעִים כְּשֶׁעוֹשִׂים לְךָ מָה שֶׁעָשִׂיתָ לַאֲחֵרִים.',
    pyramid_sentence: 'הַשּׁוּעָל הִזְמִין אֶת הַחֲסִידָה לַאֲרוּחַת עֶרֶב חֲגִיגִית.',
  },
];

// 14 synthetic students named strictly in initials:
// - 12 showing pedagogically realistic improvement from 2026-11-01 to 2026-12-30 (+5 to +14 WCPM)
// - 2 (ר. ש. and ד. א.) showing NO real improvement yet (net +1 and 0 WCPM)
export const CONFERENCE_STUDENTS = [
  // --- Strong consistent improvers (4) ---
  {
    key: 'nk', first: 'נ.', last: 'כ.', gender: 'f', grade: 'ג', cls: 'ג1',
    wcpmGoal: 80, weeklyGoal: 75,
    notes: 'מתמידה מאוד בקריאה בבית עם אמא וסבתא. קפיצה יפה בשטף ובדיוק מאז תחילת נובמבר.',
    // 5 timed checks across 8.5 weeks (start 1.11.2026 -> 29.12.2026): +14 WCPM
    checks: [
      { dayOffset: 0, wcpm: 62, errors: 6, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 0, note: 'בדיקת פתיחה. קוראת מילה־מילה עם היסוס במילים ארוכות.' },
      { dayOffset: 15, wcpm: 65, errors: 5, fluency: 4, comp: 4, joy: 4, staff: 'homeroom_g1', textSlot: 1, note: 'התחילה לקרוא בצירופים קצרים, קצב עולה בהדרגה.' },
      { dayOffset: 29, wcpm: 69, errors: 3, fluency: 4, comp: 5, joy: 5, staff: 'language', textSlot: 2, note: 'שיפור מורגש בדיוק ובהטעמה לפי סימני פיסוק.' },
      { dayOffset: 43, wcpm: 72, errors: 3, fluency: 5, comp: 5, joy: 5, staff: 'principal', textSlot: 0, note: 'קריאה חוזרת בטקסט המוכר: עלייה של 10 מ״ד וירידה חדה בשגיאות!' },
      { dayOffset: 57, wcpm: 76, errors: 2, fluency: 5, comp: 6, joy: 5, staff: 'nora', textSlot: 3, note: 'קריאה שוטפת ומדויקת (97%), הבנה מעמיקה של הטקסט.' },
    ],
    markStyle: 'balanced',
    homeDaysPerWeek: [5, 5, 6, 5, 5, 6, 5, 6, 3],
    homeMinBase: 14,
    homeJoy: [4, 4, 5, 5, 5],
    listeners: [['parent', 'אמא'], ['grandparent', 'סבתא'], ['parent', 'אבא'], ['parent', 'אמא']],
    parentNotes: { 5: 'נהנתה מאוד וביקשה להמשיך עוד פרק', 26: 'קראה בקול ברור גם לסבתא בטלפון', 51: 'יושבת לקרוא ביוזמתה כל ערב' },
    visitDaysAgo: 1,
    practiceSessions: 7,
  },
  {
    key: 'al', first: 'א.', last: 'ל.', gender: 'm', grade: 'ג', cls: 'ג2',
    wcpmGoal: 85, weeklyGoal: 75,
    notes: 'סקרן ואוהב ספרי מדע והרפתקאות. התקדם יפה לקבוצת המתקדמים.',
    checks: [
      { dayOffset: 1, wcpm: 68, errors: 5, fluency: 4, comp: 5, joy: 4, staff: 'homeroom_g2', textSlot: 1, note: 'בדיקת פתיחה טובה. לעיתים ממהר בסופי שורות.' },
      { dayOffset: 16, wcpm: 71, errors: 4, fluency: 4, comp: 5, joy: 5, staff: 'nora', textSlot: 2, note: 'שליטה טובה במילים חדשות, הבנה מלאה.' },
      { dayOffset: 30, wcpm: 74, errors: 3, fluency: 5, comp: 5, joy: 5, staff: 'vice', textSlot: 3, note: 'קריאה שוטפת ובטוחה, שומר על קצב אחיד.' },
      { dayOffset: 44, wcpm: 78, errors: 2, fluency: 5, comp: 6, joy: 5, staff: 'principal', textSlot: 1, note: 'קריאה חוזרת מרשימה מאוד, דיוק גבוה.' },
      { dayOffset: 58, wcpm: 82, errors: 2, fluency: 6, comp: 6, joy: 5, staff: 'language', textSlot: 4, note: 'קריאה מוטעמת ומלאת הבעה — כמעט ביעד!' },
    ],
    markStyle: 'balanced',
    homeDaysPerWeek: [5, 6, 5, 5, 6, 5, 6, 5, 3],
    homeMinBase: 16,
    homeJoy: [4, 5, 5, 5, 5],
    listeners: [['parent', 'אבא'], ['parent', 'אמא'], ['uncle', 'דוד'], ['grandparent', 'סבא']],
    parentNotes: { 8: 'סיפר בהתלהבות על הדינוזאורים שקרא', 34: 'קרא עשרים דקות רצוף בלי הפסקה', 54: 'קרא בשבת בבוקר לאחותו הקטנה' },
    visitDaysAgo: 1,
    practiceSessions: 6,
  },
  {
    key: 'tr', first: 'ת.', last: 'ר.', gender: 'f', grade: 'ב', cls: 'ב2',
    wcpmGoal: 60, weeklyGoal: 60,
    notes: 'בתחילת נובמבר הייתה מהססת; לאחר שיחת תיאום עם ההורים נבנתה שגרת ערב מוצלחת.',
    checks: [
      { dayOffset: 0, wcpm: 44, errors: 5, fluency: 2, comp: 4, joy: 3, staff: 'homeroom_g1', textSlot: 0, note: 'בדיקת פתיחה. קוראת בהברות אך מבינה היטב את הנקרא.' },
      { dayOffset: 14, wcpm: 47, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 2, note: 'לאחר שיחה עם ההורים — ביטחון גבוה יותר בקריאה בקול.' },
      { dayOffset: 28, wcpm: 50, errors: 3, fluency: 4, comp: 5, joy: 4, staff: 'pedagogy', textSlot: 0, note: 'קריאה חוזרת: שיפור ברור ברצף ובדיוק!' },
      { dayOffset: 42, wcpm: 54, errors: 2, fluency: 4, comp: 5, joy: 5, staff: 'principal', textSlot: 3, note: 'כבר קוראת בצירופים יפים, גאה בעצמה.' },
      { dayOffset: 56, wcpm: 58, errors: 2, fluency: 5, comp: 5, joy: 5, staff: 'nora', textSlot: 1, note: 'קפיצה של +14 מ״ד מתחילת נובמבר! קריאה שוטפת.' },
    ],
    markStyle: 'vowel',
    homeDaysPerWeek: [2, 3, 5, 5, 5, 5, 6, 5, 3],
    homeMinBase: 12,
    homeJoy: [3, 3, 4, 5, 5],
    listeners: [['parent', 'אמא'], ['parent', 'אבא'], ['grandparent', 'סבתא']],
    parentNotes: { 12: 'התחלנו שגרת 10 דקות לפני השינה', 33: 'ביקשה היום לקרוא עוד עמוד לבד!', 52: 'קראה בשטף ובהנאה רבה' },
    visitDaysAgo: 2,
    practiceSessions: 8,
  },
  {
    key: 'ym', first: 'י.', last: 'מ.', gender: 'm', grade: 'ג', cls: 'ג1',
    wcpmGoal: 75, weeklyGoal: 60,
    notes: 'אוהב מאוד את משחקי אימון המילים ולוחות השטף — רואים את התרומה ישירות בקריאה.',
    checks: [
      { dayOffset: 2, wcpm: 54, errors: 6, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 2, note: 'בדיקת פתיחה. מתבלבל לעיתים בתנועות קמץ/חולם.' },
      { dayOffset: 16, wcpm: 56, errors: 5, fluency: 3, comp: 4, joy: 4, staff: 'language', textSlot: 0, note: 'מדייק יותר לאחר תרגול מילים מאתגרות.' },
      { dayOffset: 31, wcpm: 60, errors: 4, fluency: 4, comp: 5, joy: 5, staff: 'homeroom_g1', textSlot: 3, note: 'קורא בצירופים קצרים ומתקן את עצמו.' },
      { dayOffset: 45, wcpm: 63, errors: 3, fluency: 4, comp: 5, joy: 5, staff: 'vice', textSlot: 2, note: 'קריאה חוזרת: +9 מ״ד ושיפור משמעותי בדיוק.' },
      { dayOffset: 57, wcpm: 66, errors: 3, fluency: 5, comp: 5, joy: 5, staff: 'nora', textSlot: 4, note: 'עלייה עקבית ויפה (+12 מ״ד), שטף מתבסס.' },
    ],
    markStyle: 'vowel',
    homeDaysPerWeek: [4, 4, 5, 4, 5, 5, 4, 5, 3],
    homeMinBase: 13,
    homeJoy: [4, 4, 4, 5, 5],
    listeners: [['parent', 'אבא'], ['parent', 'אמא'], ['uncle', 'דודה']],
    parentNotes: { 10: 'אהב מאוד את משחק הפירמידה', 38: 'שבר את השיא שלו בלוח השטף!' },
    visitDaysAgo: 2,
    practiceSessions: 9,
  },

  // --- Steady moderate improvers (5) ---
  {
    key: 'md', first: 'מ.', last: 'ד.', gender: 'f', grade: 'ג', cls: 'ג2',
    wcpmGoal: 75, weeklyGoal: 60,
    notes: 'מתקדמת באופן יציב. הייתה ירידה קלה בסוף נובמבר בגלל היעדרות קצרה, וחזרה למסלול.',
    checks: [
      { dayOffset: 1, wcpm: 58, errors: 5, fluency: 3, comp: 4, joy: 4, staff: 'homeroom_g2', textSlot: 0, note: 'בדיקת פתיחה טובה, קוראת בסבלנות.' },
      { dayOffset: 15, wcpm: 60, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 3, note: 'שיפור קל בקצב ובדיוק.' },
      { dayOffset: 29, wcpm: 59, errors: 4, fluency: 3, comp: 4, joy: 3, staff: 'pedagogy', textSlot: 1, note: 'לאחר שבוע מחלה — מעט עייפות, דיוק נשמר.' },
      { dayOffset: 44, wcpm: 64, errors: 3, fluency: 4, comp: 5, joy: 4, staff: 'nora', textSlot: 0, note: 'חזרה חזקה בקריאה חוזרת (+6 מ״ד).' },
      { dayOffset: 58, wcpm: 67, errors: 3, fluency: 4, comp: 5, joy: 5, staff: 'principal', textSlot: 4, note: 'שיפור יציב (+9 מ״ד), קוראת בביטחון.' },
    ],
    markStyle: 'balanced',
    homeDaysPerWeek: [4, 4, 3, 2, 4, 5, 4, 5, 2],
    homeMinBase: 12,
    homeJoy: [4, 4, 3, 4, 5],
    listeners: [['parent', 'אמא'], ['grandparent', 'סבתא'], ['parent', 'אבא']],
    parentNotes: { 22: 'הייתה קצת חולה השבוע, קראנו קצר', 47: 'חזרה לקרוא בהתלהבות!' },
    visitDaysAgo: 3,
    practiceSessions: 5,
  },
  {
    key: 'ab', first: 'ע.', last: 'ב.', gender: 'm', grade: 'ג', cls: 'ג1',
    wcpmGoal: 75, weeklyGoal: 60,
    notes: 'לאחר תיאום שגרת ערב בנובמבר עלתה משמעותית כמות דקות הקריאה השבועיות.',
    checks: [
      { dayOffset: 2, wcpm: 52, errors: 6, fluency: 3, comp: 4, joy: 3, staff: 'homeroom_g1', textSlot: 3, note: 'בדיקת פתיחה. זקוק לתרגול קבוע בבית.' },
      { dayOffset: 17, wcpm: 54, errors: 5, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 0, note: 'התחיל לתרגל בבית — פחות עצירות.' },
      { dayOffset: 30, wcpm: 57, errors: 4, fluency: 4, comp: 4, joy: 4, staff: 'language', textSlot: 2, note: 'קורא צירופים קצרים בצורה מדויקת יותר.' },
      { dayOffset: 45, wcpm: 58, errors: 4, fluency: 4, comp: 5, joy: 4, staff: 'vice', textSlot: 3, note: 'קריאה חוזרת: שיפור בדיוק ובהבנת פרטים.' },
      { dayOffset: 57, wcpm: 61, errors: 3, fluency: 4, comp: 5, joy: 5, staff: 'nora', textSlot: 1, note: 'התקדמות יפה (+9 מ״ד), משקיע בכל מפגש.' },
    ],
    markStyle: 'phrase',
    homeDaysPerWeek: [2, 2, 4, 5, 4, 5, 4, 5, 2],
    homeMinBase: 11,
    homeJoy: [3, 3, 4, 4, 5],
    listeners: [['parent', 'אבא'], ['parent', 'אמא'], ['grandparent', 'סבא']],
    parentNotes: { 15: 'קבענו תזכורת משפחתית ל־19:00', 44: 'מתמיד יפה ומחכה למדבקה הבאה' },
    visitDaysAgo: 2,
    practiceSessions: 5,
  },
  {
    key: 'sh', first: 'ש.', last: 'ה.', gender: 'f', grade: 'ב', cls: 'ב2',
    wcpmGoal: 60, weeklyGoal: 60,
    notes: 'עובדת בעקביות על מעבר מקריאת הברות לקריאה רציפה.',
    checks: [
      { dayOffset: 3, wcpm: 39, errors: 5, fluency: 2, comp: 4, joy: 3, staff: 'nora', textSlot: 0, note: 'בדיקת פתיחה. מפענחת לאט אך בזהירות.' },
      { dayOffset: 17, wcpm: 41, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'homeroom_g1', textSlot: 2, note: 'מזהה יותר מילים שלמות ללא פירוק.' },
      { dayOffset: 31, wcpm: 43, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'pedagogy', textSlot: 3, note: 'עלייה הדרגתית וטובה.' },
      { dayOffset: 45, wcpm: 45, errors: 3, fluency: 4, comp: 5, joy: 4, staff: 'nora', textSlot: 0, note: 'קריאה חוזרת: הרבה יותר קולחת!' },
      { dayOffset: 58, wcpm: 48, errors: 3, fluency: 4, comp: 5, joy: 5, staff: 'principal', textSlot: 2, note: 'הגיעה לטווח השכבה (+9 מ״ד), כל הכבוד!' },
    ],
    markStyle: 'vowel',
    homeDaysPerWeek: [3, 4, 4, 4, 4, 5, 4, 4, 2],
    homeMinBase: 11,
    homeJoy: [3, 4, 4, 4, 5],
    listeners: [['parent', 'אמא'], ['uncle', 'דודה'], ['parent', 'אבא']],
    parentNotes: { 18: 'מתקדמת לאט ובטוח, שמחה להקריא' },
    visitDaysAgo: 3,
    practiceSessions: 6,
  },
  {
    key: 'gp', first: 'ג.', last: 'פ.', gender: 'm', grade: 'ג', cls: 'ג2',
    wcpmGoal: 80, weeklyGoal: 75,
    notes: 'קורא ממוקד ואחראי, דיוק גבוה לאורך כל התקופה.',
    checks: [
      { dayOffset: 1, wcpm: 64, errors: 4, fluency: 4, comp: 4, joy: 4, staff: 'homeroom_g2', textSlot: 1, note: 'בדיקת פתיחה: דיוק טוב מאוד (94%).' },
      { dayOffset: 16, wcpm: 65, errors: 4, fluency: 4, comp: 5, joy: 4, staff: 'vice', textSlot: 3, note: 'שומר על דיוק גבוה ומתחיל להגביר קצב.' },
      { dayOffset: 31, wcpm: 68, errors: 3, fluency: 4, comp: 5, joy: 4, staff: 'nora', textSlot: 4, note: 'שטף נעים, הבנה טובה של שאלות הסקה.' },
      { dayOffset: 44, wcpm: 70, errors: 3, fluency: 5, comp: 5, joy: 5, staff: 'language', textSlot: 1, note: 'קריאה חוזרת: שיפור יפה ברצף.' },
      { dayOffset: 57, wcpm: 72, errors: 3, fluency: 5, comp: 5, joy: 5, staff: 'homeroom_g2', textSlot: 2, note: 'עבר את רף 70 מ״ד (+8 מ״ד) עם 96% דיוק.' },
    ],
    markStyle: 'balanced',
    homeDaysPerWeek: [4, 5, 4, 5, 4, 4, 5, 4, 2],
    homeMinBase: 14,
    homeJoy: [4, 4, 4, 5, 5],
    listeners: [['parent', 'אבא'], ['parent', 'אמא'], ['grandparent', 'סבתא']],
    parentNotes: { 29: 'בחר ספר חדש מהספרייה העירונית' },
    visitDaysAgo: 4,
    practiceSessions: 4,
  },
  {
    key: 'ls', first: 'ל.', last: 'ס.', gender: 'f', grade: 'ג', cls: 'ג2',
    wcpmGoal: 75, weeklyGoal: 60,
    notes: 'קוראת ברגישות ובדיוק, ממשיכה לצבור ביטחון בקריאה בקול.',
    checks: [
      { dayOffset: 3, wcpm: 56, errors: 5, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 2, note: 'בדיקת פתיחה. קוראת בשקט אך מדויק.' },
      { dayOffset: 18, wcpm: 58, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'homeroom_g2', textSlot: 0, note: 'קול ברור יותר, קצב יציב.' },
      { dayOffset: 32, wcpm: 60, errors: 4, fluency: 4, comp: 5, joy: 4, staff: 'pedagogy', textSlot: 3, note: 'עוברת יפה לקריאה בצירופים.' },
      { dayOffset: 46, wcpm: 61, errors: 3, fluency: 4, comp: 5, joy: 4, staff: 'nora', textSlot: 2, note: 'קריאה חוזרת: פחות עצירות במילים ארוכות.' },
      { dayOffset: 58, wcpm: 63, errors: 3, fluency: 4, comp: 5, joy: 5, staff: 'vice', textSlot: 1, note: 'שיפור יציב של +7 מ״ד לאורך התקופה.' },
    ],
    markStyle: 'phrase',
    homeDaysPerWeek: [3, 4, 4, 3, 4, 4, 4, 4, 2],
    homeMinBase: 12,
    homeJoy: [4, 4, 4, 4, 5],
    listeners: [['parent', 'אמא'], ['grandparent', 'סבתא'], ['uncle', 'דודה']],
    parentNotes: { 40: 'נהנית מאוד להקריא לסבתא בכל יום שלישי' },
    visitDaysAgo: 3,
    practiceSessions: 4,
  },

  // --- Mild improvers with distinct pedagogical focuses (3) ---
  {
    key: 'hz', first: 'ה.', last: 'ז.', gender: 'm', grade: 'ג', cls: 'ג1',
    wcpmGoal: 75, weeklyGoal: 60,
    notes: 'קורא מהר ומנחש סופי מילים — עובדים איתו על האטה מבוקרת ודיוק פענוח.',
    // Rising pace (+6 WCPM) WITH accuracy below 90% -> triggers speed_accuracy_gap pedagogical insight!
    checks: [
      { dayOffset: 1, wcpm: 65, errors: 10, fluency: 4, comp: 4, joy: 4, staff: 'language', textSlot: 4, note: 'בדיקת פתיחה: קצב מהיר אך דיוק 87% עקב ניחוש סופיות.' },
      { dayOffset: 15, wcpm: 66, errors: 10, fluency: 4, comp: 4, joy: 4, staff: 'nora', textSlot: 1, note: 'ממשיך למהר; תרגלנו האטה ומעקב באצבע.' },
      { dayOffset: 30, wcpm: 69, errors: 10, fluency: 4, comp: 4, joy: 4, staff: 'homeroom_g1', textSlot: 3, note: 'הקצב עולה אך יש עדיין שגיאות ניקוד והשמטות.' },
      { dayOffset: 44, wcpm: 70, errors: 9, fluency: 4, comp: 4, joy: 4, staff: 'language', textSlot: 4, note: 'שיפור קטן בדיוק כשמזכירים להאט.' },
      { dayOffset: 57, wcpm: 71, errors: 9, fluency: 4, comp: 4, joy: 4, staff: 'nora', textSlot: 2, note: 'קצב עלה (+6 מ״ד), דיוק 88% — ממשיכים למקד בדיוק לפני מהירות.' },
    ],
    markStyle: 'vowel',
    homeDaysPerWeek: [3, 4, 3, 4, 3, 4, 3, 4, 2],
    homeMinBase: 11,
    homeJoy: [4, 4, 4, 4, 4],
    listeners: [['parent', 'אבא'], ['parent', 'אמא']],
    parentNotes: { 24: 'מנסים להזכיר לו לקרוא לאט ובברור' },
    visitDaysAgo: 4,
    practiceSessions: 5,
  },
  {
    key: 'qn', first: 'ק.', last: 'נ.', gender: 'f', grade: 'ג', cls: 'ג2',
    wcpmGoal: 75, weeklyGoal: 60,
    notes: 'פיענוח מדויק ומהיר יחסית, אך זקוקה לתיווך ושאלות שיח להעמקת הבנת הנקרא.',
    // Good accuracy & pace (+6 WCPM), low comprehension (3) -> places in "העמקת הבנה" instructional group!
    checks: [
      { dayOffset: 2, wcpm: 60, errors: 3, fluency: 4, comp: 2, joy: 4, staff: 'pedagogy', textSlot: 1, note: 'בדיקת פתיחה: קריאה מדויקת (95%), אך קושי בשחזור הרעיון המרכזי.' },
      { dayOffset: 16, wcpm: 62, errors: 3, fluency: 4, comp: 3, joy: 4, staff: 'homeroom_g2', textSlot: 4, note: 'מאתרת פרטים גלויים, מתקשה בשאלות הסקה.' },
      { dayOffset: 30, wcpm: 63, errors: 3, fluency: 4, comp: 3, joy: 4, staff: 'nora', textSlot: 3, note: 'עובדות על עצירה בסוף פסקה וניסוח במילים שלה.' },
      { dayOffset: 44, wcpm: 65, errors: 3, fluency: 4, comp: 3, joy: 4, staff: 'pedagogy', textSlot: 1, note: 'קריאה חוזרת מדויקת, התחלה של שיפור בהסקה.' },
      { dayOffset: 58, wcpm: 66, errors: 3, fluency: 4, comp: 3, joy: 4, staff: 'language', textSlot: 2, note: 'קצב ודיוק טובים (+6 מ״ד, 96%); ממשיכים בחיזוק הבנה משתמעת.' },
    ],
    markStyle: 'phrase',
    homeDaysPerWeek: [3, 3, 4, 3, 4, 4, 3, 4, 2],
    homeMinBase: 12,
    homeJoy: [4, 4, 4, 4, 4],
    listeners: [['parent', 'אמא'], ['parent', 'אבא']],
    parentNotes: { 31: 'מדברות בסוף כל עמוד על מה שקרה בסיפור' },
    visitDaysAgo: 3,
    practiceSessions: 3,
  },
  {
    key: 'ba', first: 'ב.', last: 'ע.', gender: 'm', grade: 'ג', cls: 'ג2',
    wcpmGoal: 70, weeklyGoal: 60,
    notes: 'מתקדם בהדרגה בקריאה בבית הספר; כדאי לחזק את הקשר והשימוש בכרטיס המשפחתי בבית.',
    // +5 WCPM, low recent family card engagement (last visit 19 days ago) -> triggers low_family_engagement signal
    checks: [
      { dayOffset: 2, wcpm: 48, errors: 5, fluency: 3, comp: 4, joy: 3, staff: 'homeroom_g2', textSlot: 0, note: 'בדיקת פתיחה. מתאמץ יפה בכיתה.' },
      { dayOffset: 17, wcpm: 49, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'nora', textSlot: 2, note: 'דיוק משתפר, מעט דיווחים מהבית.' },
      { dayOffset: 31, wcpm: 51, errors: 4, fluency: 3, comp: 4, joy: 4, staff: 'vice', textSlot: 3, note: 'קורא מילים מוכרות בביטחון.' },
      { dayOffset: 45, wcpm: 52, errors: 3, fluency: 4, comp: 4, joy: 4, staff: 'nora', textSlot: 0, note: 'קריאה חוזרת טובה (+4 מ״ד), זקוק לרצף בבית.' },
      { dayOffset: 56, wcpm: 53, errors: 3, fluency: 4, comp: 4, joy: 4, staff: 'homeroom_g2', textSlot: 1, note: 'שיפור מתון (+5 מ״ד); כדאי להזכיר למשפחה את הקישור.' },
    ],
    markStyle: 'balanced',
    homeDaysPerWeek: [3, 3, 2, 2, 2, 1, 2, 1, 1],
    homeMinBase: 10,
    homeJoy: [3, 4, 4, 4, 4],
    listeners: [['parent', 'אבא'], ['parent', 'אמא']],
    parentNotes: { 11: 'קראנו יחד אחרי ארוחת ערב' },
    visitDaysAgo: 19,
    practiceSessions: 3,
  },

  // --- TWO students with NO real improvement yet (explicit user requirement!) ---
  {
    key: 'rs', first: 'ר.', last: 'ש.', gender: 'm', grade: 'ג', cls: 'ג1',
    wcpmGoal: 60, weeklyGoal: 60,
    notes: 'עדיין ללא שיפור ממשי בקצב הקריאה מתחילת נובמבר. קושי מתמשך בפענוח ניקוד ובהבחנה בין אותיות דומות; במעקב צמוד של הצוות.',
    // Flat around 36-37 WCPM (net +1 WCPM over 8.5 weeks!), accuracy ~85-86%, last reading 6 days ago
    checks: [
      { dayOffset: 0, wcpm: 36, errors: 6, fluency: 2, comp: 3, joy: 2, staff: 'nora', textSlot: 0, note: 'בדיקת פתיחה. מפענח בהברות עם שגיאות תנועה חוזרות (צירה/סגול, חולם).' },
      { dayOffset: 15, wcpm: 37, errors: 6, fluency: 2, comp: 3, joy: 2, staff: 'language', textSlot: 2, note: 'טרם ניכר שינוי בקצב. עדיין מתעייף מהר בקריאה בקול.' },
      { dayOffset: 29, wcpm: 35, errors: 6, fluency: 2, comp: 3, joy: 2, staff: 'homeroom_g1', textSlot: 0, note: 'קריאה חוזרת באותו טקסט: עדיין קושי באותן מילים, ללא עלייה בקצב.' },
      { dayOffset: 43, wcpm: 38, errors: 6, fluency: 2, comp: 3, joy: 3, staff: 'nora', textSlot: 3, note: 'תנודה קלה בלבד (+2 מ״ד), אחוז הדיוק עדיין 86%.' },
      { dayOffset: 52, wcpm: 37, errors: 6, fluency: 2, comp: 3, joy: 2, staff: 'language', textSlot: 0, note: 'נכון לסוף דצמבר עדיין אין שיפור ממשי (+1 מ״ד מההתחלה). נקבעה הקניית פענוח פרטנית.' },
    ],
    markStyle: 'vowel',
    homeDaysPerWeek: [2, 1, 2, 1, 2, 1, 1, 1, 0], // no reading in last 6+ days -> triggers no_record signal
    homeMinBase: 8,
    homeJoy: [2, 2, 3, 2, 2],
    listeners: [['parent', 'אמא'], ['parent', 'אבא']],
    parentNotes: { 16: 'מתקשה להתחיל לקרוא בערב, עשינו 7 דקות', 40: 'התעייף באמצע הקטע, נעזרנו בקריאה משותפת' },
    visitDaysAgo: 10,
    practiceSessions: 2,
    noRecentHomeDays: 6,
  },
  {
    key: 'da', first: 'ד.', last: 'א.', gender: 'f', grade: 'ב', cls: 'ב2',
    wcpmGoal: 50, weeklyGoal: 45,
    notes: 'טרם נצפה שיפור ממשי בקצב הקריאה מאז נובמבר. חווה תסכול בקריאה בבית; מתמקדים בחוויית הצלחה ובטקסטים קצרים ומנוקדים.',
    // Flat around 28 WCPM (net 0 WCPM over 8.5 weeks!), last 3 home readings marked hard -> triggers home_frustration signal
    checks: [
      { dayOffset: 1, wcpm: 28, errors: 5, fluency: 2, comp: 3, joy: 2, staff: 'homeroom_g1', textSlot: 0, note: 'בדיקת פתיחה. קריאה בהברות, נדרש עידוד רב.' },
      { dayOffset: 16, wcpm: 29, errors: 5, fluency: 2, comp: 3, joy: 2, staff: 'nora', textSlot: 0, note: 'ללא שינוי משמעותי בקצב; עדיין מהססת בפענוח תנועות.' },
      { dayOffset: 30, wcpm: 27, errors: 5, fluency: 2, comp: 3, joy: 2, staff: 'pedagogy', textSlot: 2, note: 'עדיין מתקשה לחבר הברות למילה שלמה.' },
      { dayOffset: 44, wcpm: 28, errors: 5, fluency: 2, comp: 3, joy: 2, staff: 'nora', textSlot: 0, note: 'יציבה על 28 מ״ד; דרושה התאמת טקסט קצר יותר ותיווך רגשי.' },
      { dayOffset: 56, wcpm: 28, errors: 5, fluency: 2, comp: 3, joy: 2, staff: 'pedagogy', textSlot: 2, note: 'עדיין לא רואים שיפור ממשי (0 מ״ד מההתחלה). ממשיכים בליווי רגשי־פדגוגי.' },
    ],
    markStyle: 'vowel',
    homeDaysPerWeek: [2, 2, 1, 2, 1, 2, 1, 2, 1],
    homeMinBase: 7,
    homeJoy: [2, 2, 2, 1, 2],
    listeners: [['parent', 'אמא'], ['grandparent', 'סבתא']],
    parentNotes: { 14: 'היה לה קשה היום, עצרנו אחרי עמוד אחד', 48: 'הרגישה תסכול כשנתקעה במילים ארוכות', 57: 'קראנו משפט אני ומשפט היא כדי להקל' },
    visitDaysAgo: 5,
    practiceSessions: 2,
    forceLastThreeHomeHard: true,
  },
];

function buildMarksForText(textContent, timedWords, errorsCount, style, rng) {
  const tokens = tokenizeText(textContent);
  const words = tokens.filter((t) => t.word);
  if (!words.length) return { end: null, marks: [] };

  const lastIdx = timedWords >= words.length ? words.length - 1 : Math.max(0, timedWords - 1);
  const end = timedWords >= words.length ? null : lastIdx;
  const targetErrors = Math.min(errorsCount, lastIdx + 1);
  if (targetErrors <= 0) return { end, marks: [] };

  const candidates = words
    .filter((w) => w.index <= lastIdx)
    .map((w) => {
      const clusters = letterClusters(w.text);
      const hebIndices = [];
      const nikudIndices = [];
      for (let ci = 0; ci < clusters.length; ci++) {
        if (/[\u05D0-\u05EA]/.test(clusters[ci])) {
          hebIndices.push(ci);
          if (/[\u05B0-\u05BC\u05C1\u05C2\u05C7]/.test(clusters[ci])) nikudIndices.push(ci);
        }
      }
      return { index: w.index, text: w.text, hebIndices, nikudIndices, len: hebIndices.length };
    })
    .filter((c) => c.len >= 2);

  // Sort deterministically with rng bias toward longer / nikud-bearing words
  const shuffled = [...candidates].sort((a, b) => {
    const scoreA = (a.nikudIndices.length ? 2 : 0) + (a.len >= 4 ? 1 : 0) + rng();
    const scoreB = (b.nikudIndices.length ? 2 : 0) + (b.len >= 4 ? 1 : 0) + rng();
    return scoreB - scoreA;
  });

  const marks = [];
  const used = new Set();

  // Optional 2-word phrase error for phrase/balanced styles when errors >= 3
  if ((style === 'phrase' || (style === 'balanced' && rng() < 0.45)) && targetErrors >= 3) {
    const startCand = shuffled.find((c) => c.index + 1 <= lastIdx && !used.has(c.index) && !used.has(c.index + 1));
    if (startCand) {
      marks.push({ t: 'p', i: startCand.index, j: startCand.index + 1 });
      used.add(startCand.index);
      used.add(startCand.index + 1);
    }
  }

  for (const cand of shuffled) {
    if (used.size >= targetErrors) break;
    if (used.has(cand.index)) continue;
    used.add(cand.index);
    const vowelChance = style === 'vowel' ? 0.78 : style === 'balanced' ? 0.5 : 0.35;
    if (rng() < vowelChance && cand.hebIndices.length) {
      const pool = cand.nikudIndices.length ? cand.nikudIndices : cand.hebIndices;
      const clusterIdx = pool[Math.floor(rng() * pool.length)];
      marks.push({ t: 'v', i: cand.index, c: clusterIdx });
    } else {
      marks.push({ t: 'w', i: cand.index });
    }
  }

  return { end, marks };
}

function resolveStaffMap(users) {
  const byRole = (role) => users.find((u) => u.role === role);
  const byName = (part) => users.find((u) => (u.display_name || '').includes(part));
  const owner = byRole('owner') || users[0] || null;

  return {
    principal: { userId: owner?.id ?? null, listener_type: 'principal', listener_name: 'לילך' },
    vice: { userId: byName('טלי')?.id ?? owner?.id ?? null, listener_type: 'vice_principal', listener_name: 'טלי' },
    language: { userId: byName('יסמין')?.id ?? owner?.id ?? null, listener_type: 'language_coord', listener_name: 'יסמין' },
    pedagogy: { userId: byName('נועה')?.id ?? owner?.id ?? null, listener_type: 'pedagogy_coord', listener_name: 'נועה' },
    nora: { userId: byName('נורה')?.id ?? owner?.id ?? null, listener_type: 'nora_teacher', listener_name: null },
    homeroom_g1: { userId: byName('מעין')?.id ?? owner?.id ?? null, listener_type: 'homeroom', listener_name: 'מעין' },
    homeroom_g2: { userId: byName('נאוה')?.id ?? owner?.id ?? null, listener_type: 'homeroom', listener_name: 'נאוה' },
  };
}

function pickPracticeWordsFromTexts(texts, count, rng) {
  const seen = new Set();
  const out = [];
  for (const t of texts) {
    if (t.practice_words) {
      try {
        const parsed = JSON.parse(t.practice_words);
        for (const item of parsed) {
          const w = cleanHebrewWord(typeof item === 'string' ? item : item?.word);
          const plain = stripNikud(w);
          if (!w || plain.length < 3 || seen.has(plain)) continue;
          seen.add(plain);
          out.push({ word: w, context_sentence: (typeof item === 'object' ? item?.context_sentence : null) || extractSentenceForWord(t.content, w) });
        }
      } catch { /* ignore */ }
    }
    const tokens = tokenizeText(t.content).filter((tk) => tk.word);
    for (const tk of tokens) {
      const w = cleanHebrewWord(tk.text);
      const plain = stripNikud(w);
      if (plain.length < 5 || seen.has(plain)) continue;
      seen.add(plain);
      out.push({ word: w, context_sentence: extractSentenceForWord(t.content, w) });
    }
  }
  const shuffled = [...out].sort(() => rng() - 0.5);
  return shuffled.slice(0, count);
}

/**
 * Seeds the conference database with 14 anonymized (initials-only) students and realistic data
 * from 2026-11-01 through endDate (default 2026-12-30).
 */
export async function seedConferenceData(db, { reset = false, endDate = CONFERENCE_END } = {}) {
  const existing = await db.one('SELECT count(*)::int AS n FROM students');
  if (existing.n > 0 && !reset) {
    return { skipped: true, students: existing.n };
  }
  if (reset) {
    await db.query('DELETE FROM issued_certificates');
    await db.query('DELETE FROM attention_history');
    await db.query('DELETE FROM attention_items');
    await db.query('DELETE FROM practice_sessions');
    await db.query('DELETE FROM practice_words');
    await db.query('DELETE FROM family_visits');
    await db.query('DELETE FROM share_images');
    await db.query('DELETE FROM push_subscriptions');
    await db.query('DELETE FROM readings');
    await db.query('DELETE FROM students');
  }

  const users = await db.query('SELECT id, email, display_name, role FROM users ORDER BY id');
  const staffMap = resolveStaffMap(users);

  let texts = await db.query('SELECT id, title, level, content, word_count, practice_words, pyramid_sentence FROM texts WHERE active = true ORDER BY id');
  if (!texts.length) {
    for (const ft of FALLBACK_TEXTS) {
      const wc = tokenizeText(ft.content).filter((t) => t.word).length;
      await db.query(
        `INSERT INTO texts (title, level, content, word_count, pyramid_sentence, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ft.title, ft.level, ft.content, wc, ft.pyramid_sentence, staffMap.principal.userId],
      );
    }
    texts = await db.query('SELECT id, title, level, content, word_count, practice_words, pyramid_sentence FROM texts WHERE active = true ORDER BY id');
  }

  // Order texts cleanly by word_count ascending so textSlot maps cleanly from shorter to longer texts
  const orderedTexts = [...texts].sort((a, b) => a.word_count - b.word_count || a.id - b.id);
  const pickText = (slot) => orderedTexts[slot % orderedTexts.length];

  const rng = makeRng(20261101);
  const studentIds = new Map();
  let totalReadings = 0;

  for (let si = 0; si < CONFERENCE_STUDENTS.length; si++) {
    const st = CONFERENCE_STUDENTS[si];
    const token = generateAccessToken();
    const { id: studentId } = await db.one(
      `INSERT INTO students (first_name, last_name, grade, class_name, wcpm_goal, weekly_minutes_goal, notes, gender, access_token, active, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10) RETURNING id`,
      [st.first, st.last, st.grade, st.cls, st.wcpmGoal, st.weeklyGoal, st.notes, st.gender, token, `${CONFERENCE_START}T08:00:00Z`],
    );
    studentIds.set(st.key, studentId);

    // 1. Staff timed checks (with library text + authentic error marks)
    const staffCheckDates = new Set();
    let firstCheckReadingId = null;
    for (const chk of st.checks) {
      const readOn = addDays(CONFERENCE_START, chk.dayOffset);
      if (readOn > endDate) continue;
      staffCheckDates.add(readOn);

      const text = pickText(chk.textSlot);
      const staff = staffMap[chk.staff] || staffMap.nora;
      const textWords = tokenizeText(text.content).filter((t) => t.word).length;

      let timedWords;
      let timedSeconds;
      let errors = chk.errors;
      if (chk.wcpm + errors <= textWords) {
        timedWords = chk.wcpm + errors;
        timedSeconds = 60;
      } else {
        // Student finished the whole text in under 60 seconds; scale errors & seconds to match target WCPM & accuracy
        timedWords = textWords;
        const targetAcc = Math.max(0.75, Math.min(0.99, chk.wcpm / (chk.wcpm + errors)));
        errors = Math.max(1, Math.min(textWords - 10, Math.round(textWords * (1 - targetAcc))));
        const correct = Math.max(1, timedWords - errors);
        timedSeconds = Math.max(20, Math.round((correct * 60) / chk.wcpm));
      }

      const markObj = buildMarksForText(text.content, timedWords, errors, st.markStyle, rng);
      const summary = summarizeMarks(textWords, markObj);
      const finalErrors = summary.errors;
      // Keep exact WCPM when 60s check
      if (timedSeconds === 60 && timedWords - finalErrors !== chk.wcpm && chk.wcpm + finalErrors <= textWords) {
        timedWords = chk.wcpm + finalErrors;
      }

      const rRow = await db.one(
        `INSERT INTO readings (student_id, read_on, listener_type, listener_name, minutes, book_title, pages,
            timed_words, timed_seconds, errors, fluency, comprehension, enjoyment, notes, source, created_by, text_id, reading_marks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'staff',$15,$16,$17) RETURNING id`,
        [
          studentId, readOn, staff.listener_type, staff.listener_name, 6, text.title, 1,
          timedWords, timedSeconds, finalErrors, chk.fluency, chk.comp, chk.joy, chk.note,
          staff.userId, text.id, JSON.stringify(markObj),
        ],
      );
      if (!firstCheckReadingId) firstCheckReadingId = rRow.id;
      totalReadings++;
    }

    // 2. Family / home readings across weeks 0..8 (from 2026-11-01 to 2026-12-30)
    const homeReadingsInserted = [];
    for (let w = 0; w < st.homeDaysPerWeek.length; w++) {
      const targetDays = st.homeDaysPerWeek[w];
      if (targetDays <= 0) continue;
      // Available offsets in week w (Sunday..Saturday)
      const candidates = [];
      for (let d = 0; d < 7; d++) {
        const offset = w * 7 + d;
        const iso = addDays(CONFERENCE_START, offset);
        if (iso > endDate) continue;
        if (st.noRecentHomeDays && iso > addDays(endDate, -st.noRecentHomeDays)) continue;
        if (staffCheckDates.has(iso)) continue;
        candidates.push({ offset, iso, dow: dayOfWeek(iso) });
      }
      // Pick targetDays evenly across the week (prefer including a weekend day for active readers)
      const picked = [];
      const pool = [...candidates];
      while (picked.length < targetDays && pool.length) {
        const idx = Math.floor(rng() * pool.length);
        picked.push(pool.splice(idx, 1)[0]);
      }
      picked.sort((a, b) => a.offset - b.offset);

      for (const day of picked) {
        const [lType, lName] = st.listeners[(homeReadingsInserted.length + w) % st.listeners.length];
        const book = FAMILY_BOOKS[(si * 3 + Math.floor(w / 2)) % FAMILY_BOOKS.length];
        const mins = Math.max(5, st.homeMinBase + Math.floor(rng() * 7) - 2 + Math.floor(w / 3));
        const pages = Math.max(2, Math.round(mins / 2.5));
        const joyIdx = Math.min(st.homeJoy.length - 1, Math.floor((w / 8) * st.homeJoy.length));
        const joy = st.homeJoy[joyIdx];
        const note = st.parentNotes[day.offset] || null;
        homeReadingsInserted.push({ readOn: day.iso, lType, lName, mins, book, pages, joy, note });
      }
    }

    // Ensure the last 3 home readings are marked hard (1-2) for students flagged with home frustration
    if (st.forceLastThreeHomeHard && homeReadingsInserted.length >= 3) {
      for (let i = homeReadingsInserted.length - 3; i < homeReadingsInserted.length; i++) {
        homeReadingsInserted[i].joy = i === homeReadingsInserted.length - 2 ? 1 : 2;
      }
    }

    for (const hr of homeReadingsInserted) {
      await db.query(
        `INSERT INTO readings (student_id, read_on, listener_type, listener_name, minutes, book_title, pages,
            enjoyment, notes, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'parent')`,
        [studentId, hr.readOn, hr.lType, hr.lName, hr.mins, hr.book, hr.pages, hr.joy, hr.note],
      );
      totalReadings++;
    }

    // 3. Personalized practice words & game sessions
    const pwList = pickPracticeWordsFromTexts(orderedTexts, 5, rng);
    const wordIds = [];
    for (let wi = 0; wi < pwList.length; wi++) {
      const mastered = wi < (st.practiceSessions >= 6 ? 2 : 1);
      const pwRow = await db.one(
        `INSERT INTO practice_words (student_id, reading_id, word, context_sentence, status, mastery, practice_count, last_practiced_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          studentId, firstCheckReadingId, pwList[wi].word, pwList[wi].context_sentence,
          mastered ? 'mastered' : 'active',
          mastered ? 3 : Math.min(2, Math.floor(rng() * 3)),
          mastered ? 4 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 3),
          `${addDays(endDate, -Math.floor(rng() * 7) - 1)}T16:30:00Z`,
          staffMap.language.userId,
        ],
      );
      wordIds.push(pwRow.id);
    }

    const gameTypes = ['cards', 'builder', 'flash', 'pyramid', 'fluency_grid', 'missing_vowel', 'sentences'];
    for (let ps = 0; ps < st.practiceSessions; ps++) {
      const gameType = gameTypes[ps % gameTypes.length];
      const playedOn = addDays(CONFERENCE_START, Math.min(58, 5 + ps * 7 + (si % 3)));
      if (playedOn > endDate) continue;
      const dur = gameType === 'fluency_grid' ? 38000 - ps * 1800 : gameType === 'pyramid' ? 29000 - ps * 1200 : null;
      await db.query(
        `INSERT INTO practice_sessions (student_id, game_type, difficulty, duration_ms, points, correct_count, total_count, word_ids, played_on)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          studentId, gameType, ps >= 4 ? 'challenge' : 'normal', dur,
          gameType === 'cards' ? 25 : 45 + (ps % 3) * 15,
          4, 5, JSON.stringify(wordIds.slice(0, 4)), playedOn,
        ],
      );
    }

    // 4. Family card visits (no Google Docs sync in v2)
    const numVisits = st.visitDaysAgo > 14 ? 2 : 5;
    for (let vi = 0; vi < numVisits; vi++) {
      const vDate = addDays(endDate, -(st.visitDaysAgo + vi * 7));
      if (vDate < CONFERENCE_START) continue;
      await db.query(
        `INSERT INTO family_visits (student_id, visit_id, visited_at)
         VALUES ($1, $2, $3)`,
        [studentId, crypto.randomUUID(), `${vDate}T17:15:00Z`],
      );
    }
  }

  // 5. Internal staff attention items (open/following for the 2 non-improving students + 2 more, and 2 resolved with positive impact)
  const attentionSeeds = [
    {
      studentKey: 'rs', category: 'reading', priority: 'high', status: 'following',
      reason: 'קצב הקריאה עדיין יציב סביב 36–37 מ״ד מתחילת נובמבר ללא שיפור ממשי, עם שגיאות ניקוד חוזרות.',
      action: 'הקניית פענוח פרטנית פעמיים בשבוע עם המורה נורה ותיאום תרגול קצר וקבוע עם ההורים.',
      assignee: 'יסמין לוי / נורה', reviewOn: '2027-01-04', outcome: '',
      createdBy: staffMap.language.userId, createdAt: '2026-12-08T09:00:00Z', updatedAt: '2026-12-23T10:30:00Z',
    },
    {
      studentKey: 'da', category: 'emotional', priority: 'high', status: 'open',
      reason: 'טרם נראה שיפור בקצב הקריאה מאז 1.11 ותועד תסכול חוזר בדיווחי הבית.',
      action: 'שיחת עידוד עם המשפחה, מעבר לטקסטים קצרים ומנוקדים וקריאת הד משותפת לחיזוק תחושת מסוגלות.',
      assignee: 'נועה יחיא / מעין אמינוב', reviewOn: '2027-01-03', outcome: '',
      createdBy: staffMap.pedagogy.userId, createdAt: '2026-12-17T08:45:00Z', updatedAt: '2026-12-27T11:00:00Z',
    },
    {
      studentKey: 'hz', category: 'reading', priority: 'normal', status: 'following',
      reason: 'פער מהירות–דיוק: הקצב עולה אך הדיוק נשאר מתחת ל־90% בגלל ניחוש סופי מילים.',
      action: 'תרגול האטה מבוקרת, מעקב חזותי וסימון מילים מאתגרות באימון.',
      assignee: 'יסמין לוי', reviewOn: '2027-01-05', outcome: '',
      createdBy: staffMap.language.userId, createdAt: '2026-12-14T10:00:00Z', updatedAt: '2026-12-24T09:15:00Z',
    },
    {
      studentKey: 'ba', category: 'family', priority: 'normal', status: 'open',
      reason: 'ירידה בדיווחים מהבית וחוסר כניסה לכרטיס המשפחתי מעל שבועיים.',
      action: 'שיחה קצרה עם ההורים לוודא שהקישור זמין ולעודד שגרה של 10 דקות בערב.',
      assignee: 'נאוה צוקרמן', reviewOn: '2027-01-03', outcome: '',
      createdBy: staffMap.homeroom_g2.userId, createdAt: '2026-12-24T11:00:00Z', updatedAt: '2026-12-24T11:00:00Z',
    },
    // Resolved interventions from November with measurable before/after impact
    {
      studentKey: 'tr', category: 'reading', priority: 'normal', status: 'resolved',
      reason: 'היסוס בקריאה בקול ומעט מפגשי קריאה בבית בתחילת התכנית.',
      action: 'שיחת תיאום עם ההורים לקביעת 10 דקות קריאה קבועות לפני השינה + משוב מעודד.',
      assignee: 'מעין אמינוב / נורה', reviewOn: '2026-12-10',
      outcome: 'נוצרה שגרת ערב קבועה של 5 ימים בשבוע; נרשמה עלייה מובהקת בקצב, בדיוק ובביטחון העצמי.',
      createdBy: staffMap.homeroom_g1.userId, createdAt: '2026-11-10T09:00:00Z', updatedAt: '2026-12-10T10:30:00Z',
    },
    {
      studentKey: 'ab', category: 'family', priority: 'normal', status: 'resolved',
      reason: 'מיעוט דיווחי קריאה ביתיים בשבועיים הראשונים של נובמבר.',
      action: 'הדרכה קצרה להורים על הכרטיס האישי ושילוב סבא בהקשבה לקריאה.',
      assignee: 'טלי ויסמן', reviewOn: '2026-12-14',
      outcome: 'המשפחה נכנסה לשגרה עקבית של 4–5 מפגשים בשבוע והתקדמות הקצב ניכרת בבדיקות.',
      createdBy: staffMap.vice.userId, createdAt: '2026-11-12T09:30:00Z', updatedAt: '2026-12-14T10:00:00Z',
    },
  ];

  for (const a of attentionSeeds) {
    const sid = studentIds.get(a.studentKey);
    const row = await db.one(
      `INSERT INTO attention_items (student_id, category, reason, priority, action, assignee, review_on, status, outcome, version, created_by, updated_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13) RETURNING *`,
      [sid, a.category, a.reason, a.priority, a.action, a.assignee, a.reviewOn, a.status, a.outcome,
        a.status === 'open' ? 1 : 2, a.createdBy, a.createdAt, a.updatedAt],
    );
    await db.query(
      `INSERT INTO attention_history (item_id, snapshot, changed_by, changed_at) VALUES ($1, $2::jsonb, $3, $4)`,
      [row.id, JSON.stringify(row), a.createdBy, a.updatedAt],
    );
  }

  // 6. Issued periodic achievement certificates (late Nov & mid Dec, leaving late Dec ready to issue live)
  const certSeeds = [
    { key: 'nk', opp: 'weekly_goal', title: 'תעודת הוקרה', subtitle: 'על עמידה ביעד הקריאה השבועי בתכנית ״בקצב הקריאה״', from: '2026-11-22', to: '2026-11-27', award: '2026-11-27', summary: 'עמידה ביעד השבועי בהתמדה' },
    { key: 'al', opp: 'consistency_streak', title: 'תעודת הוקרה', subtitle: 'על התמדה ורצף קריאה מרשים בתכנית ״בקצב הקריאה״', from: '2026-11-22', to: '2026-11-27', award: '2026-11-27', summary: 'רצף 6 ימי קריאה' },
    { key: 'tr', opp: 'pace_growth', title: 'תעודת הצטיינות', subtitle: 'על קפיצת מדרגה בקצב הקריאה בתכנית ״בקצב הקריאה״', from: '2026-11-01', to: '2026-12-18', award: '2026-12-18', summary: '+10 מ״ד מתחילת נובמבר' },
    { key: 'ym', opp: 'word_practice', title: 'תעודת הוקרה', subtitle: 'על הצטיינות והשקעה באימון המילים בתכנית ״בקצב הקריאה״', from: '2026-12-06', to: '2026-12-18', award: '2026-12-18', summary: 'השקעה מרשימה במשחקי המילים' },
    { key: 'gp', opp: 'accuracy_fluency', title: 'תעודת הצטיינות', subtitle: 'על קריאה מדויקת, קולחת ומרשימה בתכנית ״בקצב הקריאה״', from: '2026-12-01', to: '2026-12-18', award: '2026-12-18', summary: '96% דיוק בקריאה' },
    { key: 'sh', opp: 'family_reading', title: 'תעודת הוקרה', subtitle: 'על קריאה משפחתית מהנה בבית בתכנית ״בקצב הקריאה״', from: '2026-12-06', to: '2026-12-18', award: '2026-12-18', summary: 'קריאה משותפת בבית' },
  ];
  for (const c of certSeeds) {
    await db.query(
      `INSERT INTO issued_certificates (student_id, opportunity_key, title, subtitle, period_from, period_to, award_date, summary, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [studentIds.get(c.key), c.opp, c.title, c.subtitle, c.from, c.to, c.award, c.summary, staffMap.principal.userId],
    );
  }

  return {
    skipped: false,
    students: CONFERENCE_STUDENTS.length,
    readings: totalReadings,
    attentionItems: attentionSeeds.length,
    certificates: certSeeds.length,
  };
}

// CLI execution guard
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env.CONFERENCE_SEED !== '1') {
    console.error('Refusing to run: set CONFERENCE_SEED=1 explicitly.');
    process.exit(1);
  }
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl) {
    const dbName = new URL(dbUrl).pathname.replace(/^\//, '');
    if (dbName !== 'bekezev_v2') {
      console.error(`Refusing to seed database "${dbName}": only "bekezev_v2" is allowed for remote conference seeding.`);
      process.exit(1);
    }
  }
  const reset = process.argv.includes('--reset');
  const db = await createDb(dbUrl);
  const res = await seedConferenceData(db, { reset });
  console.log('Conference seed result:', JSON.stringify(res));
  await db.close();
}
