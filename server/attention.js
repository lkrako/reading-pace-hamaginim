import { israelToday, isoDate, wcpmOf } from './stats.js';
import { isStaffListener, isFamilyListener, ENJOYMENT } from '../public/scales.js';
import { accuracyOf, gradeNormFor } from '../public/pedagogy.js';

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

const toIsraelDate = (ts) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(ts));

/**
 * Suggestions for staff review, never diagnoses. Ignore future records.
 * @param {object} student
 * @param {object[]} readings
 * @param {string} [today]
 * @param {{ lastVisitOn?: string|null }} [opts]  optional cross-referenced family visit date (YYYY-MM-DD or null)
 */
export function attentionSignals(student, readings, today = isoDate(israelToday()), opts = {}) {
  if (!student.active) return [];
  const rows = readings.filter((r) => r.read_on <= today)
    .sort((a, b) => b.read_on.localeCompare(a.read_on) || b.id - a.id);
  const signals = [];
  const enrolled = student.created_at ? toIsraelDate(student.created_at) : today;

  // 1. No reading recorded in 5+ days
  const last = rows[0]?.read_on;
  if (last && daysBetween(last, today) >= 5) {
    signals.push({ key: 'no_record', category: 'reading', label: 'לא תועדה קריאה 5 ימים ומעלה', detail: `הדיווח האחרון: ${last}` });
  } else if (!last && daysBetween(enrolled, today) >= 5) {
    signals.push({ key: 'no_record', category: 'reading', label: 'טרם תועדה קריאה', detail: 'הכרטיס קיים לפחות 5 ימים ללא דיווח.' });
  }

  // 2. No staff pace assessment in 21+ days
  const staff = rows.filter((r) => r.source === 'staff' && isStaffListener(r.listener_type));
  const checks = staff.filter((r) => wcpmOf(r) !== null);
  if ((checks.length && daysBetween(checks[0].read_on, today) >= 21)
    || (!checks.length && daysBetween(enrolled, today) >= 21)) {
    signals.push({ key: 'assessment', category: 'reading', label: 'כדאי לתאם בדיקת קצב', detail: checks.length
      ? `לא תועדה בדיקת צוות ב־21 הימים האחרונים. האחרונה: ${checks[0].read_on}` : 'טרם תועדה בדיקת קצב של הצוות; הכרטיס קיים לפחות 21 ימים.' });
  }

  // 3. Pace decline across 3 distinct days on the same known text within 30 days
  const recentStaff = staff.filter((r) => daysBetween(r.read_on, today) <= 30);
  const comparable = recentStaff.filter((r) => r.text_id && r.text_id === checks[0]?.text_id && wcpmOf(r) !== null)
    .filter((r, i, all) => all.findIndex((x) => x.read_on === r.read_on) === i).slice(0, 3);
  if (comparable.length === 3 && wcpmOf(comparable[0]) < wcpmOf(comparable[1]) && wcpmOf(comparable[1]) < wcpmOf(comparable[2])) {
    signals.push({ key: 'pace', category: 'reading', label: 'ירידה בקצב בשלוש בדיקות באותו טקסט', detail: 'שלוש מדידות בימים שונים בחודש האחרון. כדאי לבדוק את תנאי המדידה ואת צורך התלמיד/ה בתמיכה.' });
  }

  // 4. Repeated low comprehension ratings (1-2) across 3 distinct staff checks within 30 days
  const understanding = recentStaff.filter((r) => r.comprehension != null)
    .filter((r, i, all) => all.findIndex((x) => x.read_on === r.read_on) === i).slice(0, 3);
  if (understanding.length === 3 && understanding.every((r) => r.comprehension <= 2)) {
    signals.push({ key: 'comprehension', category: 'learning', label: 'כדאי לבדוק קושי בהבנת הנקרא', detail: 'דירוג הבנה 1–2 בשלושת רישומי הצוות האחרונים בחודש, בימים שונים.' });
  }

  // 5. Emotional-pedagogical: repeated home frustration (last 3 home readings marked "היה קשה" or "קצת קשה")
  const homeRated = rows.filter((r) => (r.source === 'parent' || isFamilyListener(r.listener_type)) && r.enjoyment != null);
  const lastThreeHome = homeRated.slice(0, 3);
  if (lastThreeHome.length === 3 && lastThreeHome.every((r) => r.enjoyment <= 2)) {
    const labels = lastThreeHome.map((r) => `${r.read_on} (${ENJOYMENT[r.enjoyment]?.short || 'קשה'})`).join(', ');
    signals.push({
      key: 'home_frustration',
      category: 'emotional',
      label: 'תסכול חוזר בקריאה בבית',
      detail: `שלוש הקריאות האחרונות בבית סומנו כ"היה קשה" או "קצת קשה" (${labels}). כדאי לבדוק התאמת רמת טקסט ותמיכה רגשית לפני שמתפתחת הימנעות.`,
    });
  }

  // 6. Pedagogical: speed-accuracy gap (rising or high pace with accuracy below 90%)
  if (checks.length) {
    const latest = checks[0];
    const prev = checks[1] || null;
    const latestWcpm = wcpmOf(latest);
    const latestAcc = accuracyOf(latest);
    const norm = gradeNormFor(student);
    const paceRising = prev ? latestWcpm > wcpmOf(prev) : false;
    const paceHigh = (student.wcpm_goal && latestWcpm >= student.wcpm_goal)
      || (norm && latestWcpm >= norm.target)
      || (!student.wcpm_goal && !norm && latestWcpm >= 60);
    if (latestAcc != null && latestAcc < 90 && (paceRising || paceHigh)) {
      const reason = paceRising && prev
        ? `הקצב עלה מ־${wcpmOf(prev)} ל־${latestWcpm} מילים/דקה`
        : `הקצב גבוה (${latestWcpm} מילים/דקה)`;
      signals.push({
        key: 'speed_accuracy_gap',
        category: 'reading',
        label: 'פער בין מהירות לדיוק',
        detail: `${reason}, אך אחוז הדיוק הוא ${latestAcc}% (מתחת ל־90%). כדאי לתרגל האטה מבוקרת ודיוק פענוח.`,
      });
    }
  }

  // 7. Family engagement: no family visit to the personal card in 14+ days (when visit data is supplied)
  if (Object.hasOwn(opts, 'lastVisitOn')) {
    const lastVisitOn = opts.lastVisitOn;
    if (lastVisitOn && daysBetween(lastVisitOn, today) >= 14) {
      signals.push({
        key: 'low_family_engagement',
        category: 'family',
        label: 'חוסר מעורבות בכרטיס המשפחתי (14+ יום)',
        detail: `הכניסה האחרונה לכרטיס הייתה ב־${lastVisitOn}. כדאי להרים טלפון תומך למשפחה או לבדוק אם הקישור אבד.`,
      });
    } else if (lastVisitOn === null && daysBetween(enrolled, today) >= 14) {
      signals.push({
        key: 'low_family_engagement',
        category: 'family',
        label: 'המשפחה טרם נכנסה לכרטיס (14+ יום)',
        detail: 'הכרטיס פעיל לפחות 14 ימים ללא כניסה משפחתית מתועדת. כדאי לבדוק שהקישור הגיע למשפחה.',
      });
    }
  }

  return signals;
}

export function attentionWeek(today = isoDate(israelToday())) {
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6);
  return { today, from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}
