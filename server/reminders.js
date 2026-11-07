// Evening reminders (Web Push): if nobody at home has listened to the child read today by 19:00 (Israel time),
// every device the family registered on the parent link gets a notification.
import { STAFF_LISTENERS } from '../public/scales.js';

// Israel weekday (0 = Sunday) -> reminder hour. No reminder on Friday; Saturday later, after Shabbat dinner.
const HOUR_BY_WEEKDAY = { 0: 19, 1: 19, 2: 19, 3: 19, 4: 19, 5: null, 6: 20 };
export const reminderHour = (weekday) => HOUR_BY_WEEKDAY[weekday];
export const REMINDER_SCHEDULE = 'בימים א׳–ה׳ ב-19:00 ובשבת ב-20:00. בשישי אין תזכורת';
const LAST_HOUR = 22; // a late cron run after this hour sends nothing (too late in the evening)

// Push services we deliver to. Anything else is refused, so the server never POSTs to arbitrary URLs.
const PUSH_HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** Validates a PushSubscription JSON from the browser. Returns { endpoint, p256dh, auth } or null. */
export function parseSubscription(sub) {
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint : '';
  const { p256dh, auth } = sub?.keys || {};
  if (endpoint.length > 1000 || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (!B64URL.test(p256dh) || p256dh.length > 200 || !B64URL.test(auth) || auth.length > 100) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  return { endpoint, p256dh, auth };
}

/** Current date (YYYY-MM-DD), hour and weekday (0 = Sunday) in Israel. */
export function israelClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const weekday = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day)).getUTCDay();
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), weekday };
}

const g = (gender, m, f, both) => (gender === 'f' ? f : gender === 'm' ? m : both);

export function reminderPayload(student, token) {
  return {
    title: `📚 עוד לא שמעתם היום את ${student.first_name} ${g(student.gender, 'קורא', 'קוראת', 'קורא/ת')}`,
    body: 'כמה דקות של קריאה יחד? לוחצים כאן כדי לרשום 💛',
    url: `/p/${token}#add`,
    tag: 'reading-reminder',
  };
}

// A reading "at home" = any listener that isn't school staff.
const STAFF_SQL = Object.keys(STAFF_LISTENERS).map((k) => `'${k}'`).join(', ');

/**
 * Sends today's reminders. Safe to call many times a day (e.g. two cron runs, for summer and winter time):
 * each device is claimed atomically for the date before sending, so it gets at most one reminder per day.
 * @param send async (subscriptionRow, payload) => void; throws an error with statusCode 404/410 for dead subscriptions.
 */
export async function sendDailyReminders(db, send, { now = new Date() } = {}) {
  const { date, hour, weekday } = israelClock(now);
  const start = reminderHour(weekday);
  if (start == null) return { date, hour, sent: 0, skipped: 'no reminders today' };
  if (hour < start || hour > LAST_HOUR) return { date, hour, sent: 0, skipped: 'outside reminder hours' };
  const due = await db.query(`
    SELECT p.id, p.endpoint, p.p256dh, p.auth, s.first_name, s.gender, s.access_token
    FROM push_subscriptions p JOIN students s ON s.id = p.student_id
    WHERE s.active AND p.last_sent_on IS DISTINCT FROM $1
      AND NOT EXISTS (SELECT 1 FROM readings r WHERE r.student_id = s.id AND r.read_on = $1
                      AND r.listener_type NOT IN (${STAFF_SQL}))`, [date]);
  let sent = 0, removed = 0, failed = 0;
  for (const row of due) {
    const claimed = await db.one(`UPDATE push_subscriptions SET last_sent_on = $1
      WHERE id = $2 AND last_sent_on IS DISTINCT FROM $1 RETURNING id`, [date, row.id]);
    if (!claimed) continue; // another run got it first
    try {
      await send(row, reminderPayload(row, row.access_token));
      sent++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) { // the browser unsubscribed / expired
        await db.query('DELETE FROM push_subscriptions WHERE id = $1', [row.id]);
        removed++;
      } else { failed++; console.error('push failed', e?.statusCode || e?.message); }
    }
  }
  return { date, hour, sent, removed, failed };
}

/** Real sender using the web-push library and the app's VAPID keys. */
export async function webPushSender({ publicKey, privateKey, subject }) {
  const { default: webpush } = await import('web-push');
  return (row, payload) => webpush.sendNotification(
    { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
    JSON.stringify(payload),
    { vapidDetails: { subject, publicKey, privateKey }, TTL: 4 * 3600, urgency: 'normal' });
}
