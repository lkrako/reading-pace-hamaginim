// Periodic achievement certificates – pure computation (shared by browser and unit tests).
// Mirrors the official Hamaginim School landscape A4 certificate template and discovers
// diverse, truthful achievement opportunities for each student from real program data.

import { computeAchievements, earnedCount, maxStreak } from './achievements.js';
import { isFamilyListener } from './scales.js';

export const DEFAULT_SIGNER_NAME = 'לילך קרקובסקי';
export const DEFAULT_SIGNER_TITLE = 'מנהלת בית הספר';
export const DEFAULT_SCHOOL_LINE = 'בית ספר המגינים | חולון';
export const DEFAULT_QUOTE = '״כל עמוד הוא צעד קטן לעולם גדול של דמיון.״';

const HEBREW_WEEKDAYS = [
  'יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת',
];

const pad = (n) => String(n).padStart(2, '0');
export const parseIsoDate = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const toIsoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDaysIso = (iso, delta) => {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
};
export const diffDaysIso = (fromIso, toIso) =>
  Math.round((parseIsoDate(toIso) - parseIsoDate(fromIso)) / 86400000);

export function formatDotDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-');
  return `${pad(+d)}.${pad(+m)}.${y}`;
}

export function formatRangeHebrew(fromIso, toIso) {
  if (!fromIso && !toIso) return '';
  if (!fromIso) return formatDotDate(toIso);
  if (!toIso || fromIso === toIso) return formatDotDate(fromIso);
  const [fy, fm, fd] = fromIso.split('-');
  const [ty, tm, td] = toIso.split('-');
  if (fy === ty && fm === tm) return `${pad(+fd)}–${pad(+td)}.${pad(+tm)}.${ty}`;
  if (fy === ty) return `${pad(+fd)}.${pad(+fm)}–${pad(+td)}.${pad(+tm)}.${ty}`;
  return `${formatDotDate(fromIso)}–${formatDotDate(toIso)}`;
}

export function formatAwardDateLine(iso) {
  if (!iso) return '';
  const d = parseIsoDate(iso);
  return `${HEBREW_WEEKDAYS[d.getDay()]} | ${formatDotDate(iso)}`;
}

/** Suggests the upcoming Friday (or today if Friday) for weekly certificate ceremonies. */
export function defaultAwardDate(todayIso) {
  const d = parseIsoDate(todayIso);
  const dow = d.getDay(); // 0=Sun .. 5=Fri, 6=Sat
  if (dow === 5) return todayIso;
  if (dow === 6) return addDaysIso(todayIso, 6);
  return addDaysIso(todayIso, 5 - dow);
}

/** Israeli school periods (week starts Sunday). */
export const PERIOD_PRESETS = [
  { key: 'this_week', label: 'השבוע', shortLabel: 'השבוע' },
  { key: 'last_week', label: 'שבוע שעבר', shortLabel: 'השבוע שעבר' },
  { key: 'two_weeks', label: 'שבועיים אחרונים', shortLabel: 'השבועיים האחרונים' },
  { key: 'this_month', label: 'החודש', shortLabel: 'החודש' },
  { key: 'all_time', label: 'מתחילת התכנית', shortLabel: 'מתחילת התכנית' },
  { key: 'custom', label: 'טווח מותאם', shortLabel: 'התקופה' },
];

export function resolvePeriod(presetKey, todayIso, custom = {}) {
  const d = parseIsoDate(todayIso);
  const sundayOffset = d.getDay();
  const thisSunday = addDaysIso(todayIso, -sundayOffset);

  if (presetKey === 'this_week') {
    return {
      key: 'this_week',
      label: 'השבוע',
      from: thisSunday,
      to: todayIso,
      subtitlePeriod: 'לסיכום השבוע בתכנית ״בקצב הקריאה״',
      metricUnit: 'השבוע',
    };
  }
  if (presetKey === 'last_week') {
    const prevSun = addDaysIso(thisSunday, -7);
    const prevSat = addDaysIso(thisSunday, -1);
    return {
      key: 'last_week',
      label: 'שבוע שעבר',
      from: prevSun,
      to: prevSat,
      subtitlePeriod: 'לסיכום השבוע בתכנית ״בקצב הקריאה״',
      metricUnit: 'השבוע',
    };
  }
  if (presetKey === 'two_weeks') {
    const start = addDaysIso(thisSunday, -7);
    return {
      key: 'two_weeks',
      label: 'שבועיים אחרונים',
      from: start,
      to: todayIso,
      subtitlePeriod: 'לסיכום השבועיים האחרונים בתכנית ״בקצב הקריאה״',
      metricUnit: 'בתקופה',
    };
  }
  if (presetKey === 'this_month') {
    const monthStart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
    return {
      key: 'this_month',
      label: 'החודש',
      from: monthStart,
      to: todayIso,
      subtitlePeriod: 'לסיכום החודש בתכנית ״בקצב הקריאה״',
      metricUnit: 'החודש',
    };
  }
  if (presetKey === 'all_time') {
    return {
      key: 'all_time',
      label: 'מתחילת התכנית',
      from: null,
      to: todayIso,
      subtitlePeriod: 'על הישגים מצטברים בתכנית ״בקצב הקריאה״',
      metricUnit: 'בתכנית',
    };
  }
  const from = custom.from || thisSunday;
  const to = custom.to || todayIso;
  const orderedFrom = from <= to ? from : to;
  const orderedTo = from <= to ? to : from;
  const span = diffDaysIso(orderedFrom, orderedTo) + 1;
  return {
    key: 'custom',
    label: `${formatRangeHebrew(orderedFrom, orderedTo)}`,
    from: orderedFrom,
    to: orderedTo,
    subtitlePeriod: span <= 7
      ? 'לסיכום השבוע בתכנית ״בקצב הקריאה״'
      : 'לסיכום התקופה בתכנית ״בקצב הקריאה״',
    metricUnit: span <= 7 ? 'השבוע' : 'בתקופה',
  };
}

/** Gender helper: picks masculine, feminine, or gender-neutral Hebrew phrasing. */
const g = (st, m, f, both = `${m}/${f}`) => (st?.gender === 'f' ? f : st?.gender === 'm' ? m : both);

/** Catalog of all certificate opportunity types (metadata & default copy). */
export const OPPORTUNITY_TYPES = {
  weekly_goal: {
    key: 'weekly_goal',
    icon: '🎯',
    label: 'עמידה ביעד הקריאה',
    short: 'עמידה ביעד',
    defaultTitle: 'תעודת הוקרה',
    quote: '״התמדה קטנה בכל יום מביאה להישגים גדולים.״',
  },
  pace_growth: {
    key: 'pace_growth',
    icon: '🚀',
    label: 'קפיצת מדרגה בקצב הקריאה',
    short: 'שיפור בקצב',
    defaultTitle: 'תעודת הצטיינות',
    quote: '״ככל שקוראים יותר – המילים זורמות בקלות ובביטחון.״',
  },
  consistency_streak: {
    key: 'consistency_streak',
    icon: '🔥',
    label: 'התמדה ורצף קריאה',
    short: 'רצף והתמדה',
    defaultTitle: 'תעודת הוקרה',
    quote: '״הרגל טוב שנבנה יום אחר יום הוא מתנה לכל החיים.״',
  },
  accuracy_fluency: {
    key: 'accuracy_fluency',
    icon: '🌟',
    label: 'קריאה מדויקת ושטופה',
    short: 'דיוק ושטף',
    defaultTitle: 'תעודת הצטיינות',
    quote: '״קריאה מדויקת ושטופה פותחת דלת לכל סיפור וידע.״',
  },
  reading_volume: {
    key: 'reading_volume',
    icon: '⏱️',
    label: 'השקעה ושיא דקות קריאה',
    short: 'השקעה בקריאה',
    defaultTitle: 'תעודת הוקרה',
    quote: DEFAULT_QUOTE,
  },
  word_practice: {
    key: 'word_practice',
    icon: '✨',
    label: 'הצטיינות באימון מילים',
    short: 'אימון מילים',
    defaultTitle: 'תעודת הוקרה',
    quote: '״כל מילה חדשה שנכבשת מרחיבה את עולם הקריאה שלך.״',
  },
  family_reading: {
    key: 'family_reading',
    icon: '👨‍👩‍👧',
    label: 'קריאה משפחתית מהנה',
    short: 'קריאה בבית',
    defaultTitle: 'תעודת הוקרה',
    quote: '״סיפור שנקרא יחד בקול הופך לזיכרון חם ומשותף.״',
  },
  book_explorer: {
    key: 'book_explorer',
    icon: '📖',
    label: 'גילוי ספרים וקריאה מגוונת',
    short: 'תולעת ספרים',
    defaultTitle: 'תעודת הוקרה',
    quote: DEFAULT_QUOTE,
  },
  stickers_milestone: {
    key: 'stickers_milestone',
    icon: '🏅',
    label: 'הישגי מדבקות ואבני דרך',
    short: 'אבן דרך',
    defaultTitle: 'תעודת הוקרה',
    quote: '״כל מדבקה מספרת סיפור של מאמץ, סקרנות והצלחה.״',
  },
  periodic_summary: {
    key: 'periodic_summary',
    icon: '🌿',
    label: 'סיכום תקופתי והוקרה',
    short: 'סיכום תקופתי',
    defaultTitle: 'תעודת הוקרה',
    quote: DEFAULT_QUOTE,
  },
  encouragement: {
    key: 'encouragement',
    icon: '🌱',
    label: 'עידוד והצטרפות למסע',
    short: 'עידוד',
    defaultTitle: 'תעודת הוקרה',
    quote: DEFAULT_QUOTE,
  },
};

function filterByPeriod(items, dateField, period) {
  return (items || []).filter((item) => {
    const d = item?.[dateField];
    if (!d) return false;
    if (period.from && d < period.from) return false;
    if (period.to && d > period.to) return false;
    return true;
  });
}

function wcpmOfReading(r) {
  if (r.wcpm != null) return r.wcpm;
  if (!r.timed_words || !r.timed_seconds) return null;
  return Math.max(0, Math.round(((r.timed_words - (r.errors || 0)) * 60) / r.timed_seconds));
}

function accuracyOfReading(r) {
  if (!r.timed_words) return null;
  return Math.max(0, Math.min(100, Math.round(((r.timed_words - (r.errors || 0)) / r.timed_words) * 100)));
}

/**
 * Discovers all truthful, data-backed certificate opportunities for a single student
 * in the selected period. Returns sorted opportunities (strongest & freshest first)
 * plus a recommended default.
 */
export function evaluateStudentOpportunities({
  student,
  readings = [],
  stats = {},
  practiceSessions = [],
  practiceWordsSummary = {},
  issuedCertificates = [],
  period,
  todayIso,
}) {
  const periodReadings = filterByPeriod(readings, 'read_on', period);
  const periodPractice = filterByPeriod(practiceSessions, 'played_on', period);
  const allReadings = readings || [];

  const minutes = periodReadings.reduce((s, r) => s + (r.minutes || 0), 0);
  const sessions = periodReadings.length;
  const days = new Set(periodReadings.map((r) => r.read_on)).size;
  const periodBestStreak = maxStreak(periodReadings);
  const overallBestStreak = maxStreak(allReadings);
  const longestSession = periodReadings.reduce((m, r) => Math.max(m, r.minutes || 0), 0);
  const spanDays = period.from && period.to ? Math.max(1, diffDaysIso(period.from, period.to) + 1) : 30;
  const periodWeeks = Math.max(1, Math.round(spanDays / 7));

  const weeklyGoal = student.weekly_minutes_goal || null;
  const periodGoal = weeklyGoal ? (period.key === 'all_time' ? null : weeklyGoal * periodWeeks) : null;
  const goalPct = periodGoal ? Math.round((minutes / periodGoal) * 100) : null;

  // Timed checks & accuracy/fluency
  const allTimed = allReadings
    .map((r) => ({ ...r, wcpm: wcpmOfReading(r), accuracy: accuracyOfReading(r) }))
    .filter((r) => r.wcpm != null)
    .sort((a, b) => a.read_on.localeCompare(b.read_on) || (a.id || 0) - (b.id || 0));
  const periodTimed = filterByPeriod(allTimed, 'read_on', period);
  const latestTimed = periodTimed.at(-1) || allTimed.at(-1) || null;
  const firstTimed = allTimed[0] || null;
  const overallPaceGain = allTimed.length >= 2 && latestTimed && firstTimed ? latestTimed.wcpm - firstTimed.wcpm : null;
  const periodPaceGain = periodTimed.length >= 2 ? periodTimed.at(-1).wcpm - periodTimed[0].wcpm : null;
  const effectivePaceGain = periodPaceGain != null && periodPaceGain >= 5 ? periodPaceGain : overallPaceGain;
  const paceStartVal = periodPaceGain != null && periodPaceGain >= 5 ? periodTimed[0].wcpm : firstTimed?.wcpm ?? null;
  const hitPaceGoal = !!(student.wcpm_goal && latestTimed && latestTimed.wcpm >= student.wcpm_goal);

  // Family reading & enjoyment
  const familyReadings = periodReadings.filter((r) => isFamilyListener(r.listener_type));
  const familyMinutes = familyReadings.reduce((s, r) => s + (r.minutes || 0), 0);
  const distinctListeners = new Set(
    familyReadings.map((r) => (r.listener_name || '').trim() || r.listener_type),
  ).size;
  const joyfulCount = periodReadings.filter((r) => r.enjoyment >= 4).length;
  const weekendDays = new Set(
    periodReadings.map((r) => r.read_on).filter((iso) => parseIsoDate(iso).getDay() >= 5),
  ).size;

  // Books
  const periodBooks = [...new Set(periodReadings.map((r) => (r.book_title || r.text_title || '').trim()).filter(Boolean))];
  const allBooks = [...new Set(allReadings.map((r) => (r.book_title || r.text_title || '').trim()).filter(Boolean))];

  // Word practice
  const pSessions = periodPractice.length;
  const pPoints = periodPractice.reduce((s, p) => s + (p.points || 0), 0);
  const totalPracticePoints = (practiceSessions || []).reduce((s, p) => s + (p.points || 0), 0);
  const masteredWords = practiceWordsSummary?.mastered_count || 0;

  // Achievements / stickers
  const achievements = computeAchievements(allReadings, student, stats);
  const stickersTotal = earnedCount(achievements);
  const unlockedCategories = achievements.filter((a) => a.level > 0).length;
  const highestSticker = [...achievements].filter((a) => a.level > 0).sort((a, b) => b.level - a.level)[0] || null;

  // Recent issuance history (for freshness boost / avoiding immediate repetition)
  const recentlyIssuedKeys = new Set(
    (issuedCertificates || [])
      .filter((c) => c.award_date && diffDaysIso(c.award_date, todayIso) <= 14)
      .map((c) => c.opportunity_key),
  );
  const lastIssued = (issuedCertificates || [])[0] || null;

  const opportunities = [];
  const push = (opp) => {
    const meta = OPPORTUNITY_TYPES[opp.key];
    const recentPenalty = recentlyIssuedKeys.has(opp.key) ? 18 : 0;
    opportunities.push({
      ...meta,
      ...opp,
      score: Math.max(1, opp.score - recentPenalty),
      recentlyIssued: recentlyIssuedKeys.has(opp.key),
    });
  };

  // 1. Weekly / Periodic Goal Achievement
  if (periodGoal && minutes >= periodGoal) {
    push({
      key: 'weekly_goal',
      score: 96,
      reasonChip: `${minutes}/${periodGoal} דק׳ (${goalPct}%)`,
      subtitle: period.key === 'this_week' || period.key === 'last_week'
        ? 'על עמידה ביעד הקריאה השבועי בתכנית ״בקצב הקריאה״'
        : 'על עמידה ביעד הקריאה התקופתי בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(days), label: `ימי קריאה ${period.metricUnit}` },
        { value: String(minutes), label: `דקות קריאה ${period.metricUnit}`, major: true },
        { value: `${goalPct}%`, label: `מיעד ${periodGoal} הדקות` },
      ],
      praise1: `כל הכבוד על העמידה המרשימה ביעד הקריאה שלך!`,
      praise2: goalPct >= 120
        ? `קראת ${minutes} דקות ועברת את היעד (${periodGoal} דקות) בהתמדה ובשמחה. יישר כוח!`
        : `הגעת ליעד הקריאה שלך (${periodGoal} דקות) והוכחת שאפשר לסמוך על ההתמדה שלך!`,
    });
  }

  // 2. Reading Pace Leap / Goal
  if ((effectivePaceGain != null && effectivePaceGain >= 5 && periodTimed.length >= 1) || (hitPaceGoal && periodTimed.length >= 1)) {
    const isGoal = hitPaceGoal && (effectivePaceGain == null || effectivePaceGain < 5);
    push({
      key: 'pace_growth',
      score: 94,
      reasonChip: isGoal
        ? `הגיע${g(student, '', 'ה', '/ה')} ליעד ${latestTimed.wcpm} מ״ד`
        : `+${effectivePaceGain} מ״ד (${latestTimed.wcpm} מ״ד)`,
      subtitle: isGoal
        ? 'על הגעה ליעד קצב הקריאה בתכנית ״בקצב הקריאה״'
        : 'על קפיצת מדרגה בקצב הקריאה בתכנית ״בקצב הקריאה״',
      stats: isGoal
        ? [
          { value: String(student.wcpm_goal), label: 'יעד הקצב (מ״ד)' },
          { value: String(latestTimed.wcpm), label: 'קצב קריאה אחרון (מ״ד)', major: true },
          { value: latestTimed.accuracy != null ? `${latestTimed.accuracy}%` : String(allTimed.length), label: latestTimed.accuracy != null ? 'אחוז דיוק' : 'בדיקות קצב' },
        ]
        : [
          { value: String(paceStartVal), label: 'קצב התחלתי (מ״ד)' },
          { value: `+${effectivePaceGain}`, label: 'שיפור בקצב (מ״ד)', major: true },
          { value: String(latestTimed.wcpm), label: 'קצב נוכחי (מ״ד)' },
        ],
      praise1: isGoal
        ? `איזה הישג נהדר! הגעת ליעד קצב הקריאה שלך!`
        : `כל הכבוד על ההתקדמות המרשימה בקצב הקריאה שלך!`,
      praise2: isGoal
        ? `הגעת לקצב של ${latestTimed.wcpm} מילים בדקה בזכות תרגול עקבי ומאמץ אמיתי.`
        : `שיפרת את קצב הקריאה ב־${effectivePaceGain} מילים בדקה – מ־${paceStartVal} ל־${latestTimed.wcpm} מילים בדקה!`,
    });
  }

  // 3. Consistency & Reading Streak
  if (periodBestStreak >= 3 || days >= 4) {
    const mainIsStreak = periodBestStreak >= 3;
    push({
      key: 'consistency_streak',
      score: periodBestStreak >= 5 || days >= 5 ? 92 : 84,
      reasonChip: mainIsStreak ? `רצף ${periodBestStreak} ימים` : `${days} ימי קריאה`,
      subtitle: 'על התמדה ורצף קריאה מרשים בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(sessions), label: `מפגשי קריאה ${period.metricUnit}` },
        { value: String(mainIsStreak ? periodBestStreak : days), label: mainIsStreak ? 'ימי קריאה ברצף' : `ימי קריאה ${period.metricUnit}`, major: true },
        { value: String(minutes), label: `דקות קריאה ${period.metricUnit}` },
      ],
      praise1: 'כל הכבוד על ההתמדה המופלאה והחזרה לקריאה יום אחר יום!',
      praise2: mainIsStreak
        ? `שמרת על רצף של ${periodBestStreak} ימי קריאה רצופים ובנית הרגל נפלא להמשך.`
        : `קראת ב־${days} ימים שונים ${period.metricUnit} ובנית שגרת קריאה נהדרת.`,
    });
  }

  // 4. Accuracy & Fluency Excellence (strictly based on recorded staff assessments)
  const strongAccOrFlu = periodTimed.find((r) => (r.accuracy != null && r.accuracy >= 94) || (r.fluency != null && r.fluency >= 5))
    || (period.key === 'all_time' && latestTimed && ((latestTimed.accuracy != null && latestTimed.accuracy >= 94) || (latestTimed.fluency != null && latestTimed.fluency >= 5)) ? latestTimed : null);
  if (strongAccOrFlu) {
    const acc = strongAccOrFlu.accuracy;
    const flu = strongAccOrFlu.fluency;
    const comp = strongAccOrFlu.comprehension;
    push({
      key: 'accuracy_fluency',
      score: 88,
      reasonChip: [acc != null && `${acc}% דיוק`, flu != null && `שטף ${flu}/6`].filter(Boolean).join(' · '),
      subtitle: 'על קריאה מדויקת, קולחת ומרשימה בתכנית ״בקצב הקריאה״',
      stats: [
        { value: `${strongAccOrFlu.wcpm}`, label: 'קצב קריאה (מ״ד)' },
        { value: acc != null ? `${acc}%` : `${flu}/6`, label: acc != null ? 'אחוז דיוק בקריאה' : 'שטף והבעה', major: true },
        { value: comp != null ? `${comp}/6` : (flu != null ? `${flu}/6` : String(sessions || 1)), label: comp != null ? 'הבנת הנקרא' : (flu != null ? 'שטף והבעה' : 'מפגשי קריאה') },
      ],
      praise1: 'כל הכבוד על קריאה מדויקת, נעימה ומלאת ביטחון!',
      praise2: acc != null && acc >= 95
        ? `במדידת הקריאה הגעת לדיוק גבוה של ${acc}% — תוצאה של הקשבה, תשומת לב ותרגול.`
        : 'הפגנת שליטה יפה בקריאה והתקדמות שמרגישים בכל משפט.',
    });
  }

  // 5. Reading Volume / Marathon
  const volumeThreshold = periodWeeks === 1 ? 45 : 45 * periodWeeks;
  if (minutes >= volumeThreshold || longestSession >= 20) {
    const isMarathon = minutes < volumeThreshold && longestSession >= 20;
    push({
      key: 'reading_volume',
      score: minutes >= volumeThreshold ? 85 : 78,
      reasonChip: isMarathon ? `מרתון ${longestSession} דק׳` : `${minutes} דק׳ קריאה`,
      subtitle: isMarathon
        ? 'על קריאה ממושכת ומלאת ריכוז בתכנית ״בקצב הקריאה״'
        : 'על השקעה יוצאת דופן בזמן הקריאה בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(days), label: `ימי קריאה ${period.metricUnit}` },
        { value: String(isMarathon ? longestSession : minutes), label: isMarathon ? 'דקות במפגש אחד' : `דקות קריאה ${period.metricUnit}`, major: true },
        { value: String(sessions), label: `מפגשי קריאה ${period.metricUnit}` },
      ],
      praise1: isMarathon
        ? `כל הכבוד על הריכוז וההתמדה במפגש קריאה של ${longestSession} דקות!`
        : 'כל הכבוד על הזמן הרב שהקדשת לקריאה ועל ההשקעה המרשימה שלך!',
      praise2: `צברת ${minutes} דקות של קריאה ב־${sessions} מפגשים — כל דקה מחזקת את הקריאה שלך.`,
    });
  }

  // 6. Word Practice & Games Champion
  if (pSessions >= 2 || pPoints >= 40 || (period.key === 'all_time' && (totalPracticePoints >= 60 || masteredWords >= 2))) {
    const showPoints = period.key === 'all_time' ? totalPracticePoints : pPoints;
    const showSessions = period.key === 'all_time' ? (practiceSessions || []).length : pSessions;
    push({
      key: 'word_practice',
      score: 86,
      reasonChip: `${showPoints} נק׳ · ${showSessions} אימונים`,
      subtitle: 'על הצטיינות והשקעה באימון המילים בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(showSessions), label: `סבבי אימון ${period.metricUnit}` },
        { value: String(showPoints), label: 'נקודות אימון', major: true },
        { value: String(masteredWords), label: 'מילים בשליטה' },
      ],
      praise1: `כל הכבוד! השקעת באימון המילים והראית רצון אמיתי להשתפר!`,
      praise2: masteredWords >= 1
        ? `השלמת ${showSessions} סבבי אימון וצברת ${showPoints} נקודות, וכבר ${masteredWords} מילים בשליטה מלאה!`
        : `השלמת ${showSessions} סבבי אימון וצברת ${showPoints} נקודות — כל תרגול מחזק את הדיוק והשטף!`,
    });
  }

  // 7. Home & Family Reading
  if (familyReadings.length >= 2 && (distinctListeners >= 2 || joyfulCount >= 2 || weekendDays >= 1 || familyMinutes >= 20)) {
    push({
      key: 'family_reading',
      score: 80,
      reasonChip: `${familyReadings.length} קריאות בבית${weekendDays ? ' · סופ״ש' : ''}`,
      subtitle: 'על קריאה משפחתית מהנה בבית בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(distinctListeners), label: 'מאזינים שונים בבית' },
        { value: String(familyReadings.length), label: `מפגשי קריאה בבית`, major: true },
        { value: String(familyMinutes), label: 'דקות קריאה בבית' },
      ],
      praise1: 'כל הכבוד על הקריאה המשותפת והמהנה בבית עם המשפחה!',
      praise2: weekendDays >= 1
        ? `הקדשת זמן לקריאה גם בסוף השבוע ושיתפת את המשפחה בחוויית הקריאה שלך.`
        : `קראת בבית ${familyMinutes} דקות בקול — שותפות נפלאה בין הבית לבית הספר!`,
    });
  }

  // 8. Book Explorer
  if (periodBooks.length >= 2 || (period.key === 'all_time' && allBooks.length >= 3)) {
    const countBooks = period.key === 'all_time' ? allBooks.length : periodBooks.length;
    push({
      key: 'book_explorer',
      score: 79,
      reasonChip: `${countBooks} ספרים שונים`,
      subtitle: 'על סקרנות וגילוי עולמות דרך ספרים בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(sessions), label: `מפגשי קריאה ${period.metricUnit}` },
        { value: String(countBooks), label: 'ספרים וטקסטים שונים', major: true },
        { value: String(minutes), label: `דקות קריאה ${period.metricUnit}` },
      ],
      praise1: 'כל הכבוד על הסקרנות והרצון לגלות סיפורים וספרים מגוונים!',
      praise2: `קראת מתוך ${countBooks} ספרים וטקסטים שונים — כל ספר פותח עולם חדש של דמיון וידע.`,
    });
  }

  // 9. Stickers & Milestones
  if (stickersTotal >= 3 || (highestSticker && highestSticker.level >= 2)) {
    push({
      key: 'stickers_milestone',
      score: 76,
      reasonChip: `${stickersTotal} מדבקות${highestSticker?.tier ? ` · ${highestSticker.tier.name}` : ''}`,
      subtitle: 'על צבירת הישגים ומדבקות בתכנית ״בקצב הקריאה״',
      stats: [
        { value: String(unlockedCategories), label: 'תחומי הצטיינות' },
        { value: String(stickersTotal), label: 'מדבקות שהושגו', major: true },
        { value: String(overallBestStreak), label: 'שיא ימים ברצף' },
      ],
      praise1: `כל הכבוד על ההישגים הנהדרים שצברת באלבום הקריאה שלך!`,
      praise2: highestSticker?.tier
        ? `הגעת כבר ל־${stickersTotal} מדבקות, כולל דרגת ${highestSticker.tier.name} ב״${highestSticker.name}״!`
        : `השגת כבר ${stickersTotal} מדבקות בזכות השקעה, סקרנות והתמדה.`,
    });
  }

  // 10. Classic Periodic Summary (exact spiritual match to the original 27.11.2026 certificate!)
  if (sessions >= 1) {
    let praise2;
    if (periodGoal && minutes >= periodGoal) {
      praise2 = `הגעת ליעד הקריאה שלך: ${periodGoal} דקות. יישר כוח!`;
    } else if (days >= 4) {
      praise2 = 'חזרת אל הקריאה יום אחר יום ובנית הרגל נהדר להמשך.';
    } else if (sessions >= 2) {
      praise2 = 'כל מפגש נוסף עם ספר הוא עוד צעד בדרך שלך.';
    } else {
      praise2 = 'הקדשת זמן לספר ועשית צעד חשוב במסע הקריאה שלך.';
    }
    const encouragement = minutes < 20 && periodWeeks === 1
      ? `אנחנו מאמינים שבשבוע הבא ${g(student, 'תקרא', 'תקראי', 'תקראו')} יותר!`
      : '';
    push({
      key: 'periodic_summary',
      score: sessions >= 2 ? 74 : 62,
      reasonChip: `${minutes} דק׳ · ${sessions} מפגשים · ${days} ימים`,
      subtitle: period.subtitlePeriod,
      stats: [
        { value: String(days), label: `ימי קריאה ${period.metricUnit}` },
        { value: String(minutes), label: `דקות קריאה ${period.metricUnit}`, major: true },
        { value: String(sessions), label: `מפגשי קריאה ${period.metricUnit}` },
      ],
      praise1: 'כל הכבוד על הזמן שהקדשת לקריאה ועל ההשקעה שלך!',
      praise2,
      encouragement,
    });
  } else {
    // Graceful encouragement option when no reading reports exist in the period
    push({
      key: 'encouragement',
      score: 20,
      reasonChip: 'ללא דיווח בתקופה · תעודת עידוד',
      subtitle: period.subtitlePeriod,
      emptyState: {
        heading: `סך דקות הקריאה ${period.metricUnit}: טרם התקבל דיווח`,
        sub: 'היעדר דיווח אינו מעיד שלא התקיימה קריאה.',
      },
      praise1: 'שמחים על הצטרפותך למסע הקריאה שלנו!',
      praise2: 'המשך הדרך מלא הזדמנויות לגלות סיפורים וליהנות מספרים.',
      encouragement: `אנחנו מאמינים שבשבוע הבא ${g(student, 'תקרא', 'תקראי', 'תקראו')} יותר!`,
    });
  }

  opportunities.sort((a, b) => b.score - a.score);
  const recommended = opportunities[0];
  const hasRealActivity = sessions >= 1 || pSessions >= 1;

  return {
    periodMetrics: { minutes, sessions, days, streak: periodBestStreak, practiceSessions: pSessions, practicePoints: pPoints },
    opportunities,
    recommended,
    hasRealActivity,
    eligibleRecommended: sessions >= 2 || pSessions >= 2 || (recommended && recommended.score >= 78),
    lastIssued,
    issuedCount: (issuedCertificates || []).length,
  };
}

/**
 * Builds the complete, ready-to-render certificate model for DOM/Print AND Canvas PNG export.
 * Accepts optional user overrides (custom title, subtitle, praise, quote, signer, date).
 */
export function buildCertificateModel({
  student,
  opportunity,
  period,
  todayIso,
  overrides = {},
}) {
  const awardDate = overrides.awardDate || defaultAwardDate(todayIso);
  const signerName = (overrides.signerName ?? DEFAULT_SIGNER_NAME).trim() || DEFAULT_SIGNER_NAME;
  const signerTitle = (overrides.signerTitle ?? DEFAULT_SIGNER_TITLE).trim() || DEFAULT_SIGNER_TITLE;
  const title = (overrides.title ?? opportunity.defaultTitle ?? 'תעודת הוקרה').trim() || 'תעודת הוקרה';
  const subtitle = (overrides.subtitle ?? opportunity.subtitle ?? period.subtitlePeriod).trim();
  const praise1 = (overrides.praise1 ?? opportunity.praise1 ?? '').trim();
  const praise2 = (overrides.praise2 ?? opportunity.praise2 ?? '').trim();
  const encouragement = (overrides.encouragement ?? opportunity.encouragement ?? '').trim();
  const quote = (overrides.quote ?? opportunity.quote ?? DEFAULT_QUOTE).trim();

  const rangePart = period.from && period.to
    ? `לימים ${formatRangeHebrew(period.from, period.to)}`
    : 'מתחילת התכנית';
  const footnote = overrides.footnote !== undefined
    ? String(overrides.footnote).trim()
    : `הנתונים על פי הדיווחים בתכנית ${rangePart}, נכון למועד ההפקה ב־${formatDotDate(todayIso)}.`;

  return {
    studentId: student.id,
    studentName: `${student.first_name} ${student.last_name}`.trim(),
    className: student.class_name || '',
    opportunityKey: opportunity.key,
    opportunityLabel: opportunity.label,
    schoolLine: DEFAULT_SCHOOL_LINE,
    title,
    subtitle,
    recipientPrefix: 'מוענקת בהערכה ל־',
    stats: opportunity.stats || null,
    emptyState: opportunity.emptyState || null,
    praise1,
    praise2,
    encouragement,
    quote,
    awardDate,
    awardDateLine: formatAwardDateLine(awardDate),
    awardDateCaption: 'תאריך הענקת התעודה',
    signerName,
    signerTitle,
    footnote,
    periodFrom: period.from || null,
    periodTo: period.to || null,
    summary: opportunity.reasonChip || opportunity.label,
  };
}
