import { israelToday, isoDate, wcpmOf } from './stats.js';
import { isStaffListener } from '../public/scales.js';

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

/** Suggestions for staff review, never diagnoses. Ignore future records. */
export function attentionSignals(student, readings, today = isoDate(israelToday())) {
  if (!student.active) return [];
  const rows = readings.filter((r) => r.read_on <= today)
    .sort((a, b) => b.read_on.localeCompare(a.read_on) || b.id - a.id);
  const signals = [];
  const enrolled = student.created_at ? new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(student.created_at)) : today;
  const last = rows[0]?.read_on;
  if (last && daysBetween(last, today) >= 5) {
    signals.push({ key: 'no_record', category: 'reading', label: 'לא תועדה קריאה 5 ימים ומעלה', detail: `הדיווח האחרון: ${last}` });
  } else if (!last && daysBetween(enrolled, today) >= 5) {
    signals.push({ key: 'no_record', category: 'reading', label: 'טרם תועדה קריאה', detail: 'הכרטיס קיים לפחות 5 ימים ללא דיווח.' });
  }
  const staff = rows.filter((r) => r.source === 'staff' && isStaffListener(r.listener_type));
  const checks = staff.filter((r) => wcpmOf(r) !== null);
  if ((checks.length && daysBetween(checks[0].read_on, today) >= 21)
    || (!checks.length && daysBetween(enrolled, today) >= 21)) {
    signals.push({ key: 'assessment', category: 'reading', label: 'כדאי לתאם בדיקת קצב', detail: checks.length
      ? `לא תועדה בדיקת צוות ב־21 הימים האחרונים. האחרונה: ${checks[0].read_on}` : 'טרם תועדה בדיקת קצב של הצוות; הכרטיס קיים לפחות 21 ימים.' });
  }
  const recentStaff = staff.filter((r) => daysBetween(r.read_on, today) <= 30);
  const comparable = recentStaff.filter((r) => r.text_id && r.text_id === checks[0]?.text_id && wcpmOf(r) !== null)
    .filter((r, i, all) => all.findIndex((x) => x.read_on === r.read_on) === i).slice(0, 3);
  if (comparable.length === 3 && wcpmOf(comparable[0]) < wcpmOf(comparable[1]) && wcpmOf(comparable[1]) < wcpmOf(comparable[2])) {
    signals.push({ key: 'pace', category: 'reading', label: 'ירידה בקצב בשלוש בדיקות באותו טקסט', detail: 'שלוש מדידות בימים שונים בחודש האחרון. כדאי לבדוק את תנאי המדידה ואת צורך התלמיד/ה בתמיכה.' });
  }
  const understanding = recentStaff.filter((r) => r.comprehension != null)
    .filter((r, i, all) => all.findIndex((x) => x.read_on === r.read_on) === i).slice(0, 3);
  if (understanding.length === 3 && understanding.every((r) => r.comprehension <= 2)) {
    signals.push({ key: 'comprehension', category: 'learning', label: 'כדאי לבדוק קושי בהבנת הנקרא', detail: 'דירוג הבנה 1–2 בשלושת רישומי הצוות האחרונים בחודש, בימים שונים.' });
  }
  return signals;
}

export function attentionWeek(today = isoDate(israelToday())) {
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6);
  return { today, from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}
