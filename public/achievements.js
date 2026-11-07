// Leveled achievement stickers – pure computation (used by the browser and by tests).

export const TIERS = [
  { key: 'bronze', name: 'ארד', medal: '🥉' },
  { key: 'silver', name: 'כסף', medal: '🥈' },
  { key: 'gold', name: 'זהב', medal: '🥇' },
  { key: 'diamond', name: 'יהלום', medal: '💎' },
  { key: 'legend', name: 'אגדה', medal: '👑' },
];

const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const weekKey = (iso) => { const d = toDate(iso); d.setDate(d.getDate() - d.getDay()); return isoOf(d); };

/** Longest run of consecutive reading days ever. */
export function maxStreak(readings) {
  const days = [...new Set(readings.map((r) => r.read_on))].sort();
  let best = 0, run = 0, prev = null;
  for (const iso of days) {
    const t = toDate(iso).getTime();
    run = prev !== null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

/**
 * Category definitions. `value(ctx)` returns the student's current number; `levels` are ascending thresholds
 * (one per tier); `desc(t)` describes reaching threshold t; `unit` is used for "עוד N <unit>".
 * `applies(ctx)` – optional; categories that need a goal are hidden when no goal is set.
 */
export const CATEGORIES = [
  { key: 'streak', icon: '🔥', name: 'רצף קריאה', unit: 'ימים ברצף', levels: [3, 7, 14, 30, 60],
    desc: (t) => `${t} ימי קריאה ברצף`, value: (c) => c.bestStreak },
  { key: 'minutes', icon: '⏱️', name: 'דקות קריאה', unit: 'דקות', levels: [60, 200, 500, 1000, 2000],
    desc: (t) => `${t} דקות קריאה בסך הכול`, value: (c) => c.totalMinutes },
  { key: 'sessions', icon: '📚', name: 'מפגשי קריאה', unit: 'מפגשים', levels: [5, 15, 30, 60, 120],
    desc: (t) => `${t} מפגשי קריאה`, value: (c) => c.sessions },
  { key: 'goal_weeks', icon: '🎯', name: 'יעד שבועי', unit: 'שבועות ביעד', levels: [1, 3, 6, 10, 20],
    desc: (t) => (t === 1 ? 'שבוע אחד ביעד הדקות' : `${t} שבועות ביעד הדקות`), value: (c) => c.goalWeeks,
    applies: (c) => !!c.weeklyGoal },
  { key: 'full_weeks', icon: '🗓️', name: 'שבוע מלא', unit: 'שבועות מלאים', levels: [1, 3, 6, 10, 15],
    desc: (t) => (t === 1 ? 'שבוע עם 5 ימי קריאה ומעלה' : `${t} שבועות עם 5 ימי קריאה ומעלה`), value: (c) => c.fullWeeks },
  { key: 'pace_up', icon: '🚀', name: 'שיפור בקצב', unit: 'מילים בדקה', levels: [5, 10, 20, 30, 45],
    desc: (t) => `שיפור של ${t} מילים בדקה מההתחלה`, value: (c) => c.paceGain },
  { key: 'pace_goal', icon: '🏁', name: 'יעד הקצב', unit: 'מילים בדקה', levels: [0, 5, 10, 20, 30],
    desc: (t) => (t === 0 ? 'הגעה ליעד הקצב' : `${t} מילים בדקה מעל היעד`),
    value: (c) => (c.latestPace == null ? -Infinity : c.latestPace - c.paceGoal), applies: (c) => !!c.paceGoal },
  { key: 'books', icon: '📖', name: 'ספרים שונים', unit: 'ספרים', levels: [1, 3, 6, 10, 20],
    desc: (t) => (t === 1 ? 'הספר הראשון' : `${t} ספרים שונים`), value: (c) => c.books },
  { key: 'marathon', icon: '🏃', name: 'מרתון קריאה', unit: 'דקות', levels: [15, 20, 30, 45, 60],
    desc: (t) => `${t} דקות קריאה בפעם אחת`, value: (c) => c.longestSession },
  { key: 'audience', icon: '👨‍👩‍👧', name: 'קוראים לכולם', unit: 'מאזינים שונים', levels: [2, 4, 6, 8, 10],
    desc: (t) => `קריאה ל-${t} מאזינים שונים`, value: (c) => c.audience },
  { key: 'joy', icon: '🤩', name: 'אוהבים לקרוא', unit: 'פעמים', levels: [3, 10, 25, 50, 100],
    desc: (t) => `${t} פעמים שהקריאה הייתה טובה או מעולה`, value: (c) => c.joyful },
  { key: 'weekend', icon: '🌅', name: 'קוראים גם בסופ״ש', unit: 'ימי סופ״ש', levels: [1, 4, 10, 20, 40],
    desc: (t) => (t === 1 ? 'קריאה ביום שישי או שבת' : `${t} ימי קריאה בשישי-שבת`), value: (c) => c.weekendDays },
];

/** Raw numbers the categories are computed from. */
export function achievementContext(readings, student = {}, stats = {}) {
  const weeklyGoal = student.weekly_minutes_goal || null;
  const weeks = new Map(); // week start -> { minutes, days:Set }
  for (const r of readings) {
    const k = weekKey(r.read_on);
    if (!weeks.has(k)) weeks.set(k, { minutes: 0, days: new Set() });
    const w = weeks.get(k);
    w.minutes += r.minutes;
    w.days.add(r.read_on);
  }
  const series = stats.wcpm_series || [];
  return {
    bestStreak: maxStreak(readings),
    totalMinutes: readings.reduce((s, r) => s + r.minutes, 0),
    sessions: readings.length,
    weeklyGoal,
    goalWeeks: weeklyGoal ? [...weeks.values()].filter((w) => w.minutes >= weeklyGoal).length : 0,
    fullWeeks: [...weeks.values()].filter((w) => w.days.size >= 5).length,
    paceGain: series.length > 1 ? series.at(-1).wcpm - series[0].wcpm : 0,
    paceGoal: student.wcpm_goal || null,
    latestPace: series.length ? series.at(-1).wcpm : null,
    books: new Set(readings.map((r) => (r.book_title || '').trim()).filter(Boolean)).size,
    longestSession: readings.reduce((m, r) => Math.max(m, r.minutes), 0),
    audience: new Set(readings.map((r) => (r.listener_name || '').trim() || r.listener_type)).size,
    joyful: readings.filter((r) => r.enjoyment >= 4).length,
    weekendDays: new Set(readings.map((r) => r.read_on).filter((iso) => toDate(iso).getDay() >= 5)).size,
  };
}

/** All applicable categories with the reached level (0 = none yet, 1..5 = tier) and progress to the next level. */
export function computeAchievements(readings, student, stats) {
  const ctx = achievementContext(readings, student, stats);
  return CATEGORIES.filter((c) => !c.applies || c.applies(ctx)).map((c) => {
    const value = c.value(ctx);
    const level = c.levels.filter((t) => value >= t).length;
    const nextT = c.levels[level];
    const prevT = level ? c.levels[level - 1] : Math.min(0, c.levels[0]);
    const shown = Number.isFinite(value) ? value : null;
    return {
      key: c.key, icon: c.icon, name: c.name, unit: c.unit, value: shown, level,
      tier: level ? TIERS[level - 1] : null,
      levels: c.levels.map((t, i) => ({ threshold: t, desc: c.desc(t), tier: TIERS[i], got: value >= t })),
      next: nextT === undefined ? null : {
        tier: TIERS[level], desc: c.desc(nextT),
        remaining: shown === null ? null : nextT - shown,
        progress: shown === null ? 0 : Math.max(0, Math.min(1, (shown - prevT) / (nextT - prevT || 1))),
      },
    };
  });
}

/** Ids of every earned level, e.g. "streak:2" – used to spot newly unlocked stickers. */
export function earnedIds(achievements) {
  return achievements.flatMap((a) => Array.from({ length: a.level }, (_, i) => `${a.key}:${i + 1}`));
}

export const totalLevels = (achievements) => achievements.reduce((s, a) => s + a.levels.length, 0);
export const earnedCount = (achievements) => achievements.reduce((s, a) => s + a.level, 0);
