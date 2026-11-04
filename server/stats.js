// Reading statistics shared by the staff dashboard and the student card.

/** Words-correct-per-minute for a timed check, or null if no check was recorded. */
export function wcpmOf(r) {
  if (!r.timed_words || !r.timed_seconds) return null;
  const correct = r.timed_words - (r.errors || 0);
  return Math.max(0, Math.round((correct * 60) / r.timed_seconds));
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Today's date in Israel (servers on Vercel run in UTC), as a local-midnight Date. */
export function israelToday() {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Start of the week (Sunday, as in Israeli schools) for a local date. */
function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - x.getDay());
  return x;
}

/**
 * @param readings readings for ONE student, any order, each with a `wcpm` field
 * @param student  the student row (for goals)
 */
export function computeStats(readings, student, today = israelToday()) {
  const asc = [...readings].sort((a, b) => a.read_on.localeCompare(b.read_on) || a.id - b.id);
  const totalMinutes = asc.reduce((s, r) => s + r.minutes, 0);

  // Weekly minutes for the last 8 weeks (oldest first).
  const thisWeek = weekStart(today);
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const start = new Date(thisWeek); start.setDate(start.getDate() - 7 * i);
    const end = new Date(start); end.setDate(end.getDate() + 7);
    const from = isoDate(start), to = isoDate(end);
    weeks.push({ week_start: from, minutes: asc.filter((r) => r.read_on >= from && r.read_on < to).reduce((s, r) => s + r.minutes, 0) });
  }

  // Streak: consecutive days with reading, ending today (or yesterday, so the streak isn't "lost" before tonight's reading).
  const days = new Set(asc.map((r) => r.read_on));
  let streak = 0;
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!days.has(isoDate(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(isoDate(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }

  const checks = asc.filter((r) => r.wcpm !== null).map((r) => ({
    date: r.read_on, wcpm: r.wcpm,
    accuracy: r.timed_words ? Math.round(((r.timed_words - (r.errors || 0)) / r.timed_words) * 100) : null,
  }));
  const first = checks[0]?.wcpm ?? null;
  const latest = checks.at(-1)?.wcpm ?? null;

  const listeners = {};
  for (const r of asc) listeners[r.listener_type] = (listeners[r.listener_type] || 0) + 1;

  return {
    total_sessions: asc.length,
    total_minutes: totalMinutes,
    avg_minutes: asc.length ? Math.round(totalMinutes / asc.length) : 0,
    week_minutes: weeks.at(-1).minutes,
    weekly_goal: student.weekly_minutes_goal ?? null,
    weeks,
    streak,
    last_read_on: asc.at(-1)?.read_on ?? null,
    wcpm_first: first,
    wcpm_latest: latest,
    wcpm_change: first !== null && latest !== null ? latest - first : null,
    wcpm_goal: student.wcpm_goal ?? null,
    wcpm_series: checks,
    listeners,
  };
}
