// Demo data for local development: one teacher, a few students and ~2 months of readings.
import { openLocalDb } from './dev.js';
import { generateAccessToken } from './auth.js';
import { isoDate } from './stats.js';

const db = await openLocalDb();
if (await db.one('SELECT 1 FROM students LIMIT 1')) {
  console.log('כבר יש תלמידים במסד – לא נוספו נתוני דוגמה.');
  process.exit(0);
}

await db.query(`INSERT INTO users (email, display_name, role)
  VALUES ('teacher@example.com', 'המורה רותי', 'teacher') ON CONFLICT DO NOTHING`);
const teacher = await db.one(`SELECT id FROM users WHERE email = 'teacher@example.com'`);

const kids = [
  ['נועה', 'כהן', 'ב', 'ב1', 70, 90, 38],
  ['איתי', 'לוי', 'ב', 'ב1', 70, 60, 25],
  ['מאיה', 'פרץ', 'ב', 'ב2', 80, 90, 52],
  ['יונתן', 'אברהם', 'ג', 'ג1', 95, 120, 64],
];
const books = ['הזחל הרעב', 'אליעזר והגזר', 'מעשה בחמישה בלונים', 'דירה להשכיר', 'הנסיך הקטן'];
const listeners = [['parent', 'אמא'], ['parent', 'אבא'], ['uncle', 'דודה'], ['grandparent', 'סבתא'], ['homeroom', 'המחנכת רותי']];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const links = [];
for (const [first, last, grade, cls, goal, weekly, startWcpm] of kids) {
  const token = generateAccessToken();
  const { id } = await db.one(`INSERT INTO students (first_name, last_name, grade, class_name, wcpm_goal, weekly_minutes_goal, access_token)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [first, last, grade, cls, goal, weekly, token]);
  links.push(`${first} ${last}: http://localhost:3000/p/${token}`);
  for (let d = 60; d >= 0; d--) {
    if (Math.random() < 0.3) continue;
    const date = new Date(); date.setDate(date.getDate() - d);
    const [type, name] = pick(listeners);
    const staff = type === 'homeroom';
    const timed = staff && d % 2 === 0;
    const wcpm = Math.round(startWcpm + (60 - d) * 0.35 + (Math.random() * 6 - 3));
    const errors = timed ? Math.floor(Math.random() * 4) : null;
    await db.query(`INSERT INTO readings (student_id, read_on, listener_type, listener_name, minutes, book_title, pages,
        timed_words, timed_seconds, errors, fluency, comprehension, enjoyment, source, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [id, isoDate(date), type, name, 5 + Math.floor(Math.random() * 20), pick(books), 2 + Math.floor(Math.random() * 8),
      timed ? wcpm + errors : null, timed ? 60 : null, errors,
      staff ? 1 + Math.floor(Math.random() * 6) : null, staff ? 2 + Math.floor(Math.random() * 5) : null, 1 + Math.floor(Math.random() * 5),
      staff ? 'staff' : 'parent', staff ? teacher.id : null]);
  }
}
console.log('נוספו נתוני דוגמה. מורה לדוגמה: teacher@example.com\nקישורי הורים:\n' + links.join('\n'));
await db.close();
