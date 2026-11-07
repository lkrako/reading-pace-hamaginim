// Adds two clearly-marked example students with ~6 weeks of readings.
// Usage: DATABASE_URL=... node server/demo.js   (without DATABASE_URL: local dev database)
// Safe to re-run: skips students that already exist.
import { openLocalDb } from './dev.js';
import { generateAccessToken } from './auth.js';
import { isoDate, israelToday } from './stats.js';

const db = await openLocalDb();
const owner = await db.one(`SELECT id FROM users WHERE role = 'owner' LIMIT 1`);
const today = israelToday();
const WEEKS = 6;
// Sunday six weeks ago.
const start = new Date(today); start.setDate(start.getDate() - start.getDay() - 7 * (WEEKS - 1));

const BOOKS = {
  noa: ['הזחל הרעב', 'אליעזר והגזר', 'מעשה בחמישה בלונים', 'דירה להשכיר', 'שמוליק הוא שמוליק', 'מיץ פטל'],
  itai: ['אליעזר והגזר', 'אליעזר והגזר', 'הדובי שלי', 'יובל המבולבל', 'יובל המבולבל', 'מעשה בחמישה בלונים'],
};

const students = [
  {
    key: 'noa', gender: 'f', first: 'נועה', last: 'כהן (דוגמה)', grade: 'ב', cls: 'ב2', wcpmGoal: 70, weeklyGoal: 90,
    notes: 'תלמידה דוגמה. מתקדמת בקצב יפה, קוראת כמעט כל יום.',
    // Reading days per week (0=Sun .. 6=Sat) and timed-check results (one per week, done by the teacher on Sunday).
    days: [[0, 1, 2, 4, 5], [0, 1, 3, 4, 6], [0, 1, 2, 3, 4], [0, 2, 3, 4, 5], [0, 1, 2, 4, 6], [0, 1, 2, 3, 4]],
    wcpm: [42, 47, 52, 57, 61, 66], errors: [5, 4, 4, 3, 2, 2],
    fluency: [3, 3, 4, 4, 5, 6], comprehension: [4, 4, 5, 5, 5, 6], minutes: [15, 17, 19, 22, 24, 25],
    listeners: [['parent', 'אמא'], ['grandparent', 'סבתא רחל'], ['parent', 'אבא'], ['uncle', 'דודה מיכל'], ['parent', 'אמא']],
    joy: [4, 4, 5, 5, 4, 5],
    parentNotes: { 3: 'קראה בהנאה רבה, ביקשה עוד פרק', 9: 'התחילה לשנות את הקול לדמויות 😊', 24: 'קראה לבד לאח הקטן' },
    teacherNotes: ['בדיקת פתיחה. קוראת במילים בודדות, מדלגת על סופיות', 'שיפור בזיהוי מילים מוכרות', 'קוראת בצירופים קצרים',
      'שימוש יפה בסימני פיסוק', 'קריאה שוטפת יותר, פחות היסוסים', 'כמעט הגיעה ליעד! קריאה מוטעמת'],
  },
  {
    key: 'itai', gender: 'm', first: 'איתי', last: 'לוי (דוגמה)', grade: 'ב', cls: 'ב2', wcpmGoal: 60, weeklyGoal: 60,
    notes: 'תלמיד דוגמה. התחיל לאט; בשבוע 3 הייתה שיחה עם ההורים וקבענו זמן קריאה קבוע לפני השינה.',
    days: [[0, 3], [0, 2, 5], [0, 1, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 6], [0, 1, 2, 3, 4]],
    wcpm: [30, 31, 33, 37, 41, 45], errors: [8, 8, 7, 6, 5, 4],
    fluency: [1, 2, 2, 3, 3, 4], comprehension: [2, 3, 3, 4, 4, 5], minutes: [7, 8, 10, 12, 13, 15],
    listeners: [['parent', 'אבא'], ['parent', 'אמא'], ['parent', 'אבא'], ['grandparent', 'סבא משה'], ['uncle', 'דוד יואב']],
    joy: [1, 2, 3, 4, 4, 5],
    parentNotes: { 3: 'היה קשה, התעייף מהר', 15: 'התחלנו לקרוא כל ערב לפני השינה', 22: 'ביקש בעצמו לקרוא!', 33: 'קרא עמוד שלם בלי עזרה 👏' },
    teacherNotes: ['בדיקת פתיחה. מפענח אות-אות, קושי בקריאה רציפה', 'ללא שינוי משמעותי. כדאי לחזק קריאה בבית',
      'שיחה עם ההורים. סיכמנו 10 דקות קריאה כל ערב', 'שיפור! מזהה יותר מילים שלמות', 'ממשיך להתקדם, הביטחון עולה',
      'קפיצה יפה מתחילת הדרך: +15 מילים בדקה'],
  },
];

for (const st of students) {
  if (await db.one('SELECT 1 FROM students WHERE first_name = $1 AND last_name = $2', [st.first, st.last])) {
    console.log(`${st.first} ${st.last} כבר קיים/ת. מדלג.`);
    continue;
  }
  const { id } = await db.one(`INSERT INTO students (first_name, last_name, grade, class_name, wcpm_goal, weekly_minutes_goal, notes, gender, access_token)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
  [st.first, st.last, st.grade, st.cls, st.wcpmGoal, st.weeklyGoal, st.notes, st.gender, generateAccessToken()]);

  let n = 0;
  for (let w = 0; w < WEEKS; w++) {
    for (const dow of st.days[w]) {
      const date = new Date(start); date.setDate(date.getDate() + w * 7 + dow);
      if (date > today) continue;
      const read_on = isoDate(date);
      const book = BOOKS[st.key][w];
      if (dow === 0) {
        // Weekly timed check with the teacher at school.
        const wcpm = st.wcpm[w], errors = st.errors[w];
        await db.query(`INSERT INTO readings (student_id, read_on, listener_type, listener_name, minutes, book_title, pages,
            timed_words, timed_seconds, errors, fluency, comprehension, enjoyment, notes, source, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,60,$9,$10,$11,$12,$13,'staff',$14)`,
        [id, read_on, w === 2 ? 'language_coord' : 'homeroom', w === 2 ? 'רכזת השפה' : 'המחנכת', 5, book, 2,
          wcpm + errors, errors, st.fluency[w], st.comprehension[w], Math.max(1, st.joy[w] - 1), st.teacherNotes[w], owner?.id ?? null]);
      } else {
        const [type, name] = st.listeners[n % st.listeners.length];
        const minutes = st.minutes[w] + ((n * 7) % 5) - 2;
        await db.query(`INSERT INTO readings (student_id, read_on, listener_type, listener_name, minutes, book_title, pages,
            fluency, comprehension, enjoyment, notes, source)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'parent')`,
        [id, read_on, type, name, Math.max(5, minutes), book, Math.max(1, Math.round(minutes / 4)),
          null, null, st.joy[w], st.parentNotes[w * 7 + dow] ?? null]);
      }
      n++;
    }
  }
  const { access_token } = await db.one('SELECT access_token FROM students WHERE id = $1', [id]);
  console.log(`נוצר: ${st.first} ${st.last} (${n} רישומים)\n  קישור הורים: ${process.env.PUBLIC_URL || 'http://localhost:3000'}/p/${access_token}`);
}
await db.close();
