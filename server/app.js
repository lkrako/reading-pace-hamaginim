// API request handler. Used by the Vercel function (api/index.js) and by the local dev server.
import crypto from 'node:crypto';
import {
  generateAccessToken, generateShareId, createSession, getSessionUser, destroySession, destroyUserSessions,
  isStaff, isAdmin, RateLimiter, cleanup,
} from './auth.js';
import { newOAuthState, authorizationUrl, exchangeCode } from './google.js';
import { computeStats, wcpmOf } from './stats.js';
import { attentionSignals, attentionWeek } from './attention.js';
import { ATTENTION_CATEGORIES, ATTENTION_PRIORITIES, ATTENTION_STATUSES } from '../public/attention.js';
import { REMINDER_SCHEDULE, parseSubscription, reminderPayload, sendDailyReminders, webPushSender } from './reminders.js';

const COOKIE = 'rc_session';
const OAUTH_COOKIE = 'rc_oauth';
const LOGIN_FAILURE_COOKIE = 'rc_login_failure';
export const DEFAULT_OWNER_EMAIL = 'lkrako@gmail.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
import { isStaffListener, isFamilyListener } from '../public/scales.js';
import { pickCentralSentence, splitSentenceWords } from '../public/hebrew-words.js';
import {
  analyzeErrorProfile, buildFourDimProfile, classifyInstructionalGroup,
  computeAttentionImpact, COMPREHENSION_QUESTION_TYPES, generateComprehensionQuestions,
} from '../public/pedagogy.js';
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- helpers ----------

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const clientIp = (req) =>
  String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';

async function readJson(req, maxBytes = 100_000) {
  if (!['POST', 'PUT', 'DELETE'].includes(req.method)) return {};
  const hasBody = Number(req.headers['content-length'] || 0) > 0 || req.headers['transfer-encoding'];
  if (!hasBody) return {};
  // Requiring JSON blocks cross-site HTML form posts (CSRF), on top of SameSite=Strict cookies.
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'נדרש JSON');

  let text, pre;
  // Vercel's Node runtime may expose an already-parsed body (a getter that throws on bad JSON).
  try { pre = req.body; } catch { throw new HttpError(400, 'JSON לא תקין'); }
  if (pre !== undefined) {
    if (pre && typeof pre === 'object' && !Buffer.isBuffer(pre)) return pre;
    text = pre == null ? '' : String(pre);
  } else {
    const chunks = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > maxBytes) throw new HttpError(413, 'הבקשה גדולה מדי');
      chunks.push(c);
    }
    text = Buffer.concat(chunks).toString('utf8');
  }
  if (text.length > maxBytes) throw new HttpError(413, 'הבקשה גדולה מדי');
  try { return text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, 'JSON לא תקין'); }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function redirect(res, location, cookies = []) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
  res.end();
}

const str = (v, max = 200) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};
function int(v, { min = 0, max = 100000, name = 'ערך' } = {}) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} לא תקין`);
  return n;
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/**
 * @param b  request body
 * @param opts.allowStaff  staff listeners allowed (false on the parent link – family only)
 * @param opts.currentType  when editing, an older (legacy) listener type may be kept as-is
 */
function validateReading(b, { allowStaff, currentType } = {}) {
  const read_on = str(b.read_on, 10);
  if (!read_on || !isDate(read_on)) throw new HttpError(400, 'תאריך לא תקין');
  const listener_type = str(b.listener_type, 20);
  const school = isStaffListener(listener_type);
  if (!(isFamilyListener(listener_type) || (allowStaff && (school || listener_type === currentType)))) {
    throw new HttpError(400, 'יש לבחור למי הקריא/ה');
  }
  const minutes = int(b.minutes, { min: 1, max: 600, name: 'מספר דקות' });
  if (minutes === null) throw new HttpError(400, 'יש להזין מספר דקות');
  const r = {
    read_on, listener_type, minutes,
    listener_name: str(b.listener_name, 80),
    book_title: str(b.book_title, 150),
    pages: int(b.pages, { max: 2000, name: 'מספר עמודים' }),
    timed_words: int(b.timed_words, { min: 1, max: 2000, name: 'מספר מילים' }),
    timed_seconds: int(b.timed_seconds, { min: 5, max: 3600, name: 'זמן הבדיקה' }),
    errors: int(b.errors, { max: 2000, name: 'מספר שגיאות' }),
    fluency: int(b.fluency, { min: 1, max: 6, name: 'שטף' }),
    comprehension: int(b.comprehension, { min: 1, max: 6, name: 'הבנה' }),
    enjoyment: int(b.enjoyment, { min: 1, max: 5, name: 'איך היה' }),
    notes: str(b.notes, 1000),
  };
  r.text_id = school ? int(b.text_id, { min: 1, max: 1e9, name: 'טקסט' }) : null;
  r.reading_marks = r.text_id ? validateMarks(b.reading_marks) : null;
  // Pace check, fluency and comprehension are assessed by school staff only.
  if (!school && listener_type !== currentType) {
    r.timed_words = r.timed_seconds = r.errors = r.fluency = r.comprehension = null;
  }
  if (r.timed_words !== null && r.timed_seconds === null) r.timed_seconds = 60;
  if (r.timed_words === null) { r.timed_seconds = null; r.errors = null; }
  if (r.errors !== null && r.errors > r.timed_words) throw new HttpError(400, 'מספר השגיאות גדול ממספר המילים');
  return r;
}

/**
 * Teacher's error marks on a library text. Kept as compact JSON:
 * { end: last word index read (null = whole text), marks: [{ t: 'w', i } | { t: 'p', i, j } | { t: 'v', i, c }] }
 *   w = word error, p = phrase error (words i..j), v = vowel/letter error (letter cluster c in word i)
 */
function validateMarks(v) {
  if (v === undefined || v === null || v === '') return null;
  let o = v;
  if (typeof v === 'string') { try { o = JSON.parse(v); } catch { throw new HttpError(400, 'סימוני שגיאות לא תקינים'); } }
  if (!o || typeof o !== 'object' || !Array.isArray(o.marks) || o.marks.length > 3000) throw new HttpError(400, 'סימוני שגיאות לא תקינים');
  const idx = (x) => int(x, { max: 50000, name: 'סימון' });
  const marks = o.marks.map((m) => {
    if (m?.t === 'w') return { t: 'w', i: idx(m.i) };
    if (m?.t === 'p') { const i = idx(m.i), j = idx(m.j); return { t: 'p', i: Math.min(i, j), j: Math.max(i, j) }; }
    if (m?.t === 'v') return { t: 'v', i: idx(m.i), c: int(m.c, { max: 100, name: 'סימון' }) };
    throw new HttpError(400, 'סימוני שגיאות לא תקינים');
  }).filter((m) => m.i !== null);
  return JSON.stringify({ end: o.end === null || o.end === undefined ? null : idx(o.end), marks });
}

function validateStudent(b) {
  const first_name = str(b.first_name, 60);
  const last_name = str(b.last_name, 60);
  if (!first_name || !last_name) throw new HttpError(400, 'יש להזין שם פרטי ושם משפחה');
  return {
    first_name, last_name,
    grade: str(b.grade, 20),
    class_name: str(b.class_name, 40),
    wcpm_goal: int(b.wcpm_goal, { max: 400, name: 'יעד קצב' }),
    weekly_minutes_goal: int(b.weekly_minutes_goal, { max: 3000, name: 'יעד דקות שבועי' }) ?? 60,
    notes: str(b.notes, 2000),
    gender: ['m', 'f'].includes(b.gender) ? b.gender : null,
  };
}

const READING_COLS = ['read_on', 'listener_type', 'listener_name', 'minutes', 'book_title', 'pages',
  'timed_words', 'timed_seconds', 'errors', 'fluency', 'comprehension', 'enjoyment', 'notes', 'text_id', 'reading_marks'];
const STUDENT_PUBLIC_COLS = 'id, first_name, last_name, gender, grade, class_name, wcpm_goal, weekly_minutes_goal, active';

function validateAttention(b) {
  const text = (name, max, required = false) => {
    if (typeof b[name] !== 'string' || b[name].length > max || (required && !b[name].trim())) {
      throw new HttpError(400, 'יש למלא את סיבת המעקב ולשמור על אורך השדות המותר');
    }
    return b[name].trim();
  };
  if (!Object.hasOwn(ATTENTION_CATEGORIES, b.category) || !Object.hasOwn(ATTENTION_PRIORITIES, b.priority)
    || !Object.hasOwn(ATTENTION_STATUSES, b.status)) throw new HttpError(400, 'פרטי מעקב לא תקינים');
  const review = b.review_on || null;
  if (review !== null && (typeof review !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(review)
    || !isDate(review) || new Date(review).toISOString().slice(0, 10) !== review)) throw new HttpError(400, 'תאריך מעקב לא תקין');
  const outcome = text('outcome', 2000);
  if (b.status === 'resolved' && !outcome) throw new HttpError(400, 'יש להוסיף סיכום לפני סגירת המעקב');
  return { category: b.category, reason: text('reason', 2000, true), priority: b.priority,
    action: text('action', 2000), assignee: text('assignee', 100), review_on: review, status: b.status, outcome };
}
const ATTENTION_COLS = ['category', 'reason', 'priority', 'action', 'assignee', 'review_on', 'status', 'outcome'];

const PRACTICE_GAMES = new Set([
  'cards', 'builder', 'patterns', 'flash', 'pyramid', 'fluency_grid',
  'missing_vowel', 'impostor', 'memory', 'word_hunter', 'unvocalized', 'sentences',
]);
const PRACTICE_DIFFICULTIES = new Set(['normal', 'challenge']);
const PRACTICE_STATUSES = new Set(['active', 'mastered', 'archived']);
const israelToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

function validateSyllables(v) {
  if (v === undefined || v === null || v === '') return null;
  let arr = v;
  if (typeof v === 'string') {
    try { arr = JSON.parse(v); } catch { arr = v.split(/[·\-/|]+/); }
  }
  if (!Array.isArray(arr)) throw new HttpError(400, 'פירוק הברות לא תקין');
  const cleaned = arr.map((s) => str(s, 30)).filter(Boolean);
  if (!cleaned.length || cleaned.length > 12) throw new HttpError(400, 'פירוק הברות לא תקין');
  return JSON.stringify(cleaned);
}

function validatePracticeWord(item) {
  const word = str(item?.word, 60);
  if (!word || !/[\u05D0-\u05EA]/.test(word)) throw new HttpError(400, 'יש להזין מילה בעברית לאימון');
  return {
    word,
    focus_cluster: int(item?.focus_cluster, { min: 0, max: 60, name: 'מיקום אות' }),
    syllables: validateSyllables(item?.syllables),
    teacher_tip: str(item?.teacher_tip, 240),
    context_sentence: str(item?.context_sentence, 260),
  };
}

function parseSyllables(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

function validateTextPracticeWords(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let arr = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch { throw new HttpError(400, 'רשימת מילות האימון של הטקסט לא תקינה'); }
  }
  if (!Array.isArray(arr)) throw new HttpError(400, 'רשימת מילות האימון של הטקסט לא תקינה');
  if (arr.length > 15) throw new HttpError(400, 'אפשר להגדיר עד 15 מילות אימון קבועות לטקסט');
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const validated = validatePracticeWord(typeof item === 'string' ? { word: item } : item);
    if (seen.has(validated.word)) continue;
    seen.add(validated.word);
    out.push({ word: validated.word, context_sentence: validated.context_sentence });
  }
  return out.length ? JSON.stringify(out) : null;
}

function parseTextPracticeWords(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function validatePyramidSentence(raw) {
  const s = str(raw, 260);
  if (!s) return null;
  const words = splitSentenceWords(s);
  if (words.length < 3) throw new HttpError(400, 'משפט לפירמידה חייב לכלול לפחות 3 מילים בעברית');
  return s.replace(/\s+/g, ' ');
}

function validateComprehensionQuestions(raw, { autoTitle, autoContent } = {}) {
  if (raw === undefined) {
    if (autoContent) {
      const generated = generateComprehensionQuestions(autoTitle, autoContent);
      return generated.length ? JSON.stringify(generated) : null;
    }
    return null;
  }
  if (raw === null || raw === '') return '[]';
  let arr = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch { throw new HttpError(400, 'רשימת שאלות ההבנה לא תקינה'); }
  }
  if (!Array.isArray(arr)) throw new HttpError(400, 'רשימת שאלות ההבנה לא תקינה');
  if (arr.length > 8) throw new HttpError(400, 'אפשר להוסיף עד 8 שאלות הבנה לטקסט');
  const out = [];
  for (const item of arr) {
    const question = str(typeof item === 'string' ? item : item?.question, 280);
    if (!question) continue;
    const rawType = typeof item === 'object' ? str(item?.type, 20) : 'literal';
    const type = rawType && Object.hasOwn(COMPREHENSION_QUESTION_TYPES, rawType) ? rawType : 'literal';
    const answer = typeof item === 'object' ? str(item?.answer, 280) : null;
    out.push({ type, question, ...(answer ? { answer } : {}) });
  }
  return JSON.stringify(out);
}

function parseComprehensionQuestions(raw, { title, content } = {}) {
  if (raw === null || raw === undefined) {
    if (content) return { questions: generateComprehensionQuestions(title, content), auto: true };
    return { questions: [], auto: false };
  }
  try {
    const parsed = JSON.parse(raw);
    return { questions: Array.isArray(parsed) ? parsed : [], auto: false };
  } catch { return { questions: [], auto: false }; }
}

const toIsraelDate = (ts) => (ts ? new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(ts)) : null);

// ---------- app ----------

/**
 * @param {Promise<object>|object|(() => Promise<object>|object)} dbOrPromise  result or factory of createDb()
 * @param {object} opts
 * @param {boolean} [opts.secureCookies]
 * @param {string}  [opts.ownerEmail]     the owner account (cannot be removed)
 * @param {{clientId: string, clientSecret: string}} [opts.google]  Google OAuth credentials
 * @param {string}  [opts.publicUrl]      e.g. https://my-app.vercel.app (otherwise derived from the request)
 * @param {boolean} [opts.devLogin]       LOCAL DEVELOPMENT ONLY: sign in by typing an email
 * @param {Function} [opts.fetchImpl]     for tests
 * @param {{publicKey:string, privateKey:string, subject?:string}} [opts.push]  VAPID keys for the evening reminder
 * @param {string}  [opts.cronSecret]     Vercel Cron sends "Authorization: Bearer <CRON_SECRET>"
 * @param {Function} [opts.pushSender]    for tests: async (subscriptionRow, payload) => void
 */
export function createApp(dbOrPromise, {
  secureCookies = false, ownerEmail = DEFAULT_OWNER_EMAIL, google, publicUrl, devLogin = false, openAccess = false, fetchImpl,
  push, cronSecret, pushSender, visitDocumentSync,
} = {}) {
  ownerEmail = ownerEmail.trim().toLowerCase();
  const pushEnabled = !!(pushSender || (push?.publicKey && push?.privateKey));
  let senderPromise;
  const getSender = () => (senderPromise ??= pushSender ? Promise.resolve(pushSender)
    : webPushSender({ ...push, subject: push.subject || `mailto:${ownerEmail}` }));
  const googleEnabled = !!(google?.clientId && google?.clientSecret);
  const cookieAttrs = `Path=/; HttpOnly; SameSite=Strict${secureCookies ? '; Secure' : ''}`;

  let ready;
  const init = () => (ready ??= (async () => {
    const db = await (typeof dbOrPromise === 'function' ? dbOrPromise() : dbOrPromise);
    // Make sure the owner exists and is the only owner.
    await db.query(`INSERT INTO users (email, role) VALUES ($1, 'owner')
      ON CONFLICT ((lower(email))) DO UPDATE SET role = 'owner'`, [ownerEmail]);
    await db.query(`UPDATE users SET role = 'admin' WHERE role = 'owner' AND lower(email) <> $1`, [ownerEmail]);
    return db;
  })().catch((e) => { ready = undefined; throw e; }));

  // --- routes ---
  const routes = [];
  const route = (method, pattern, opts, handler) => {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    routes.push({ method, re: new RegExp(`^${pattern}$`), handler, ...opts });
  };

  const withWcpm = (r) => ({ ...r, wcpm: wcpmOf(r) });

  async function loadStudent(db, id) {
    const s = await db.one('SELECT * FROM students WHERE id = $1', [Number(id)]);
    if (!s) throw new HttpError(404, 'התלמיד/ה לא נמצא/ה');
    return s;
  }

  async function practiceFor(db, studentId, { forParent }) {
    const wordsRaw = await db.query(
      `SELECT w.*, COALESCE(u.display_name, u.email) AS created_by_name
       FROM practice_words w LEFT JOIN users u ON u.id = w.created_by
       WHERE w.student_id = $1 AND w.status IN ('active', 'mastered')
       ORDER BY CASE w.status WHEN 'active' THEN 0 ELSE 1 END, w.id DESC`,
      [studentId],
    );
    const words = wordsRaw.map((w) => {
      const item = {
        id: w.id,
        word: w.word,
        focus_cluster: w.focus_cluster,
        syllables: parseSyllables(w.syllables),
        teacher_tip: w.teacher_tip,
        context_sentence: w.context_sentence,
        status: w.status,
        mastery: w.mastery,
        practice_count: w.practice_count,
        last_practiced_at: w.last_practiced_at,
        created_at: w.created_at,
      };
      if (!forParent) {
        item.reading_id = w.reading_id;
        item.created_by_name = w.created_by_name;
      }
      return item;
    });
    const agg = await db.one(
      `SELECT COALESCE(SUM(points), 0)::int AS points,
              COUNT(*)::int AS sessions,
              MAX(played_on) AS last_played_on,
              MIN(CASE WHEN game_type = 'fluency_grid' THEN duration_ms END)::int AS best_grid_ms,
              MIN(CASE WHEN game_type = 'pyramid' THEN duration_ms END)::int AS best_pyramid_ms
       FROM practice_sessions WHERE student_id = $1`,
      [studentId],
    );
    const activeCount = words.filter((w) => w.status === 'active').length;
    const masteredCount = words.filter((w) => w.status === 'mastered' || w.mastery >= 3).length;

    // Collect real central pyramid sentences (never invented!):
    // 1. Custom student sentence (if staff set one)
    // 2. Explicit central pyramid sentences on library texts this student has read
    // 3. Fallback: auto-picked central sentence from the most recently read library text
    // 4. Fallback: real context_sentence from active practice_words
    const pyramidSentences = [];
    const seenSentences = new Set();
    const pushPyramid = (sentence, title, source) => {
      const clean = String(sentence || '').replace(/\s+/g, ' ').trim();
      if (!clean || seenSentences.has(clean) || splitSentenceWords(clean).length < 3) return;
      seenSentences.add(clean);
      const entry = { sentence: clean, title: title || '' };
      if (!forParent) entry.source = source;
      pyramidSentences.push(entry);
    };

    const stRow = await db.one('SELECT pyramid_sentence FROM students WHERE id = $1', [studentId]);
    if (stRow?.pyramid_sentence) pushPyramid(stRow.pyramid_sentence, 'משפט מהמורה', 'student');

    const readTexts = await db.query(
      `SELECT DISTINCT ON (t.id) t.id, t.title, t.content, t.pyramid_sentence, r.read_on, r.id AS reading_id
       FROM readings r JOIN texts t ON t.id = r.text_id
       WHERE r.student_id = $1 AND r.text_id IS NOT NULL
       ORDER BY t.id, r.read_on DESC, r.id DESC`,
      [studentId],
    );
    readTexts.sort((a, b) => String(b.read_on).localeCompare(String(a.read_on)) || b.reading_id - a.reading_id);
    for (const t of readTexts) {
      if (t.pyramid_sentence) pushPyramid(t.pyramid_sentence, t.title, 'text');
    }
    if (!pyramidSentences.length && readTexts.length) {
      const picked = pickCentralSentence(readTexts[0].content);
      if (picked) pushPyramid(picked, readTexts[0].title, 'auto_text');
    }
    if (!pyramidSentences.length) {
      const withCtx = words.filter((w) => w.status === 'active' && w.context_sentence && splitSentenceWords(w.context_sentence).length >= 3);
      if (withCtx.length) {
        const best = withCtx.find((w) => {
          const n = splitSentenceWords(w.context_sentence).length;
          return n >= 4 && n <= 9;
        }) || withCtx[0];
        pushPyramid(best.context_sentence, 'מהטקסט שקראנו', 'word_context');
      }
    }

    return {
      words,
      pyramid_sentences: pyramidSentences.slice(0, 6),
      student_pyramid_sentence: forParent ? undefined : (stRow?.pyramid_sentence || null),
      stats: {
        points: agg?.points ?? 0,
        sessions: agg?.sessions ?? 0,
        last_played_on: agg?.last_played_on ?? null,
        best_grid_ms: agg?.best_grid_ms ?? null,
        best_pyramid_ms: agg?.best_pyramid_ms ?? null,
        active_count: activeCount,
        mastered_count: masteredCount,
      },
    };
  }

  async function recordPractice(db, studentId, body) {
    const gameType = str(body?.game_type, 20);
    if (!gameType || !PRACTICE_GAMES.has(gameType)) throw new HttpError(400, 'סוג משחק לא תקין');
    const difficulty = PRACTICE_DIFFICULTIES.has(body?.difficulty) ? body.difficulty : 'normal';
    const durationMs = int(body?.duration_ms, { min: 1000, max: 600_000, name: 'משך זמן' });
    const pyramidSteps = int(body?.pyramid_steps, { min: 2, max: 25, name: 'שלבי פירמידה' });
    const playedOn = body?.played_on && isDate(String(body.played_on)) ? String(body.played_on) : israelToday();
    const rawResults = Array.isArray(body?.results) ? body.results : [];
    const allowEmptyResults = gameType === 'pyramid' && pyramidSteps !== null;
    if ((!rawResults.length && !allowEmptyResults) || rawResults.length > 20) {
      throw new HttpError(400, 'חסרות תוצאות תרגול');
    }
    const ownedRows = await db.query(
      `SELECT id, mastery FROM practice_words WHERE student_id = $1 AND status IN ('active', 'mastered')`,
      [studentId],
    );
    const owned = new Map(ownedRows.map((r) => [r.id, r]));
    const dedup = new Map();
    for (const entry of rawResults) {
      const wid = int(entry?.word_id, { min: 1, max: 1e9, name: 'מילה' });
      if (!wid || !owned.has(wid)) throw new HttpError(404, 'מילת האימון לא נמצאה');
      const prev = dedup.get(wid);
      const correct = !!entry.correct;
      const firstTry = !!entry.first_try;
      if (!prev || (correct && !prev.correct)) dedup.set(wid, { word_id: wid, correct, first_try: firstTry });
    }
    const entries = [...dedup.values()];
    if (!entries.length && !allowEmptyResults) throw new HttpError(400, 'חסרות תוצאות תרגול');

    // Check previous personal best time for timed fluency games (server-side truth).
    let prevBestMs = null;
    let beatRecord = false;
    if (durationMs !== null && (gameType === 'fluency_grid' || gameType === 'pyramid')) {
      const bestRow = await db.one(
        `SELECT MIN(duration_ms)::int AS best FROM practice_sessions WHERE student_id = $1 AND game_type = $2 AND duration_ms IS NOT NULL`,
        [studentId, gameType],
      );
      prevBestMs = bestRow?.best ?? null;
      if (prevBestMs !== null && durationMs < prevBestMs) beatRecord = true;
    }

    let basePoints = 0;
    let correctCount = 0;
    for (const e of entries) {
      if (!e.correct) continue;
      correctCount++;
      if (gameType === 'cards') basePoints += 5;
      else if (gameType === 'builder') basePoints += 15 + (e.first_try ? 5 : 0);
      else if (gameType === 'missing_vowel') basePoints += 20 + (e.first_try ? 5 : 0);
      else if (gameType === 'patterns' || gameType === 'flash' || gameType === 'impostor' || gameType === 'word_hunter' || gameType === 'unvocalized') basePoints += 20;
      else if (gameType === 'sentences') basePoints += 25;
      else if (gameType === 'memory') basePoints += 15;
    }
    if (gameType === 'fluency_grid' && correctCount > 0) basePoints = 30;
    if (gameType === 'pyramid') {
      basePoints = pyramidSteps !== null ? (pyramidSteps >= 6 ? 30 : 25) : Math.max(25, correctCount * 25);
      if (pyramidSteps !== null) correctCount = pyramidSteps;
    }

    let bonus = 0;
    if ((gameType === 'fluency_grid' || gameType === 'pyramid') && (beatRecord || body?.improved_round)) bonus += 15;
    else if (gameType === 'memory' && body?.efficient) bonus += 15;
    else if (gameType !== 'cards' && gameType !== 'fluency_grid' && gameType !== 'memory' && gameType !== 'pyramid' && correctCount >= 3 && correctCount === entries.length) bonus += 15;

    const multiplier = difficulty === 'challenge' && gameType !== 'cards' ? 2 : 1;
    const points = Math.min(500, (basePoints + bonus) * multiplier);

    for (const e of entries) {
      if (!e.correct) continue;
      if (gameType === 'cards') {
        await db.query(
          `UPDATE practice_words
           SET practice_count = practice_count + 1, mastery = GREATEST(mastery, 1), last_practiced_at = now()
           WHERE id = $1 AND student_id = $2`,
          [e.word_id, studentId],
        );
      } else {
        await db.query(
          `UPDATE practice_words
           SET practice_count = practice_count + 1, mastery = LEAST(3, mastery + 1), last_practiced_at = now()
           WHERE id = $1 AND student_id = $2`,
          [e.word_id, studentId],
        );
      }
    }

    const totalCount = gameType === 'pyramid' && pyramidSteps !== null ? pyramidSteps : entries.length;
    const session = await db.one(
      `INSERT INTO practice_sessions (student_id, game_type, difficulty, duration_ms, points, correct_count, total_count, word_ids, played_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [studentId, gameType, difficulty, durationMs, points, correctCount, totalCount, JSON.stringify(entries.map((e) => e.word_id)), playedOn],
    );
    return { session, points_earned: points, bonus: bonus * multiplier, multiplier, difficulty, beat_record: beatRecord, prev_best_ms: prevBestMs };
  }

  async function cardFor(db, student, { forParent }) {
    const rows = await db.query(`
      SELECT r.*, u.display_name AS created_by_name,
             t.title AS text_title, t.level AS text_level, t.content AS text_content
      FROM readings r
      LEFT JOIN users u ON u.id = r.created_by
      LEFT JOIN texts t ON t.id = r.text_id
      WHERE r.student_id = $1 ORDER BY r.read_on DESC, r.id DESC`, [student.id]);
    const readings = rows.map(withWcpm);
    const markedForAnalysis = forParent ? [] : readings
      .filter((r) => r.text_id && r.reading_marks && r.text_content)
      .map((r) => ({
        id: r.id,
        read_on: r.read_on,
        text_id: r.text_id,
        text_title: r.text_title || r.book_title || '',
        text_level: r.text_level || null,
        content: r.text_content,
        reading_marks: r.reading_marks,
      }));
    for (const r of readings) delete r.text_content;

    const s = { ...student };
    delete s.access_token;
    if (forParent) {
      delete s.notes; // staff-only
      delete s.pyramid_sentence; // exposed cleanly via practice.pyramid_sentences
      for (const r of readings) {
        delete r.created_by_name; delete r.created_by;
        delete r.text_title; delete r.text_level;
        // Professional assessments stay with the staff; families see the pace result only.
        if (r.source === 'staff') { delete r.notes; delete r.fluency; delete r.comprehension; }
        delete r.reading_marks; delete r.text_id;
      }
      const practice = await practiceFor(db, student.id, { forParent: true });
      return { student: s, readings, stats: computeStats(readings, student), practice };
    }

    const practice = await practiceFor(db, student.id, { forParent: false });
    const stats = computeStats(readings, student);
    const error_profile = analyzeErrorProfile(markedForAnalysis);
    const profile_4d = buildFourDimProfile(readings, student);
    const instructional_group = classifyInstructionalGroup(student, profile_4d, error_profile);
    const lastVisitRow = await db.one('SELECT MAX(visited_at) AS last_visited_at FROM family_visits WHERE student_id = $1', [student.id]);
    return {
      student: s,
      readings,
      stats,
      practice,
      error_profile,
      profile_4d,
      instructional_group,
      family_last_visit_on: toIsraelDate(lastVisitRow?.last_visited_at),
    };
  }

  async function insertPracticeWordsForStudent(db, { studentId, readingId = null, items = [], userId = null }) {
    if (!items.length) return [];
    const existingActive = await db.query(
      `SELECT id, word FROM practice_words WHERE student_id = $1 AND status = 'active'`,
      [studentId],
    );
    const existingSet = new Set(existingActive.map((w) => w.word));
    const added = [];
    for (const item of items) {
      if (existingSet.has(item.word)) continue;
      existingSet.add(item.word);
      const row = await db.one(
        `INSERT INTO practice_words (student_id, reading_id, word, focus_cluster, syllables, teacher_tip, context_sentence, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [studentId, readingId, item.word, item.focus_cluster ?? null, item.syllables ?? null, item.teacher_tip ?? null, item.context_sentence ?? null, userId],
      );
      added.push(row);
    }
    return added;
  }

  async function checkText(db, r) {
    if (r.text_id && !(await db.one('SELECT 1 FROM texts WHERE id = $1', [r.text_id]))) throw new HttpError(400, 'הטקסט לא נמצא');
  }

  async function addReading(db, studentId, body, source, userId) {
    const r = validateReading(body, { allowStaff: source === 'staff' });
    await checkText(db, r);
    const row = await db.one(`
      INSERT INTO readings (student_id, source, created_by, ${READING_COLS.join(', ')})
      VALUES ($1, $2, $3, ${READING_COLS.map((_, i) => `$${i + 4}`).join(', ')}) RETURNING *`,
    [studentId, source, userId, ...READING_COLS.map((c) => r[c])]);
    let autoPracticeAdded = 0;
    if (source === 'staff' && r.text_id) {
      const textRow = await db.one('SELECT practice_words FROM texts WHERE id = $1', [r.text_id]);
      const stdWords = parseTextPracticeWords(textRow?.practice_words);
      if (stdWords.length) {
        const added = await insertPracticeWordsForStudent(db, {
          studentId, readingId: row.id, items: stdWords, userId,
        });
        autoPracticeAdded = added.length;
      }
    }
    return { ...withWcpm(row), auto_practice_added: autoPracticeAdded };
  }

  // ----- staff sign-in (Google) -----
  async function startSession(db, user, res, location, extraCookies = []) {
    if (Math.random() < 0.05) await cleanup(db);
    const { token, maxAge } = await createSession(db, user.id);
    redirect(res, location, [`${COOKIE}=${token}; ${cookieAttrs}; Max-Age=${maxAge}`, ...extraCookies]);
  }

  const baseUrl = (req) => {
    if (publicUrl) return publicUrl.replace(/\/$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || (secureCookies ? 'https' : 'http')).split(',')[0];
    const host = String(req.headers['x-forwarded-host'] || req.headers.host).split(',')[0];
    return `${proto}://${host}`;
  };
  const callbackUrl = (req) => `${baseUrl(req)}/api/auth/google/callback`;
  // Display-only diagnostic, never an authorization credential. Keep the email out of URLs/logs.
  const failureCookie = (value, maxAge = 0) => `${LOGIN_FAILURE_COOKIE}=${value}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;

  route('GET', '/api/auth/config', { public: true }, ({ req, res }) => {
    const raw = parseCookies(req)[LOGIN_FAILURE_COOKIE];
    let loginFailure;
    try {
      const value = JSON.parse(Buffer.from(raw || '', 'base64url').toString('utf8'));
      if (['not_allowed', 'account_mismatch'].includes(value.code) && typeof value.email === 'string'
        && value.email.length <= 254 && EMAIL_RE.test(value.email)
        && Number.isFinite(value.expiresAt) && value.expiresAt > Date.now() && value.expiresAt <= Date.now() + 120_000) {
        loginFailure = { code: value.code, email: value.email };
      }
    } catch { /* Missing or malformed display-only cookie. */ }
    send(res, 200, { google: googleEnabled, devLogin, ...(loginFailure ? { loginFailure } : {}) },
      raw ? { 'Set-Cookie': failureCookie('') } : {});
  });

  route('GET', '/api/auth/google', { public: true }, ({ req, res }) => {
    if (!googleEnabled) throw new HttpError(503, 'הכניסה עם Google עדיין לא הוגדרה');
    const { state, verifier, challenge } = newOAuthState();
    // SameSite=Lax so the cookie comes back on Google's top-level redirect to the callback.
    const cookie = `${OAUTH_COOKIE}=${state}.${verifier}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=600${secureCookies ? '; Secure' : ''}`;
    redirect(res, authorizationUrl({ clientId: google.clientId, redirectUri: callbackUrl(req), state, challenge }), [cookie, failureCookie('')]);
  });

  route('GET', '/api/auth/google/callback', { public: true }, async ({ db, req, res, query }) => {
    const clearOauth = `${OAUTH_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secureCookies ? '; Secure' : ''}`;
    const fail = (code, email) => {
      const diagnostic = email ? Buffer.from(JSON.stringify({ code, email, expiresAt: Date.now() + 120_000 })).toString('base64url') : '';
      redirect(res, `/?login_error=${code}`, [clearOauth, failureCookie(diagnostic, email ? 120 : 0)]);
    };
    if (!googleEnabled) return fail('not_configured');
    if (query.get('error')) return fail('cancelled');

    const [state, verifier] = String(parseCookies(req)[OAUTH_COOKIE] || '').split('.');
    if (!state || !verifier || query.get('state') !== state || !query.get('code')) return fail('failed');

    let identity;
    try {
      identity = await exchangeCode({ code: query.get('code'), verifier, clientId: google.clientId,
        clientSecret: google.clientSecret, redirectUri: callbackUrl(req), fetchImpl });
    } catch (e) {
      console.error('Google sign-in failed:', e.message);
      return fail('failed');
    }
    const user = await db.one('SELECT * FROM users WHERE lower(email) = $1', [identity.email]);
    // Only emails that were granted access may enter. Once bound, the Google account id must match.
    if (!user) return fail('not_allowed', identity.email);
    if (user.google_sub && user.google_sub !== identity.sub) return fail('account_mismatch', identity.email);
    await db.query(`UPDATE users SET google_sub = $1, last_login_at = now(),
      display_name = COALESCE(display_name, $2) WHERE id = $3`, [identity.sub, identity.name, user.id]);
    await startSession(db, user, res, '/', [clearOauth, failureCookie('')]);
  });

  // LOCAL DEVELOPMENT ONLY – never enabled on Vercel (see api/index.js).
  route('POST', '/api/auth/dev', { public: true }, async ({ db, body, res }) => {
    if (!devLogin) throw new HttpError(404, 'לא נמצא');
    const user = await db.one('SELECT * FROM users WHERE lower(email) = lower($1)', [String(body.email || '').trim()]);
    if (!user) throw new HttpError(403, 'לכתובת המייל הזו אין הרשאת גישה');
    const { token, maxAge } = await createSession(db, user.id);
    send(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=${token}; ${cookieAttrs}; Max-Age=${maxAge}` });
  });

  route('POST', '/api/logout', { public: true }, async ({ db, req, res }) => {
    await destroySession(db, parseCookies(req)[COOKIE]);
    send(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; ${cookieAttrs}; Max-Age=0` });
  });

  route('GET', '/api/me', ({ user }) => ({ user }));

  // ----- internal staff attention board -----
  route('GET', '/api/attention', async ({ db }) => {
    const week = attentionWeek();
    const students = await db.query(`SELECT ${STUDENT_PUBLIC_COLS}, created_at FROM students WHERE active = true`);
    const byStudent = new Map();
    // Read only assessment fields, with no polling or per-pupil database round trips.
    const rows = await db.query(`SELECT r.id, r.student_id, r.read_on, r.source, r.listener_type, r.minutes,
      r.timed_words, r.timed_seconds, r.errors, r.text_id, r.fluency, r.comprehension, r.enjoyment
      FROM readings r JOIN students s ON s.id = r.student_id
      WHERE s.active = true AND r.read_on <= $1`, [week.today]);
    for (const row of rows) {
      if (!byStudent.has(row.student_id)) byStudent.set(row.student_id, []);
      byStudent.get(row.student_id).push(withWcpm(row));
    }
    const visitRows = await db.query(`SELECT v.student_id, MAX(v.visited_at) AS last_visited_at
      FROM family_visits v JOIN students s ON s.id = v.student_id
      WHERE s.active = true GROUP BY v.student_id`);
    const lastVisitBy = new Map(visitRows.map((v) => [v.student_id, toIsraelDate(v.last_visited_at)]));

    const itemsRaw = await db.query(`SELECT a.*, COALESCE(u.display_name, u.email) AS updated_by_name
      FROM attention_items a LEFT JOIN users u ON u.id = a.updated_by ORDER BY a.updated_at DESC, a.id DESC`);
    const activeIds = new Set(students.map((s) => s.id));
    const items = itemsRaw
      .filter((a) => activeIds.has(a.student_id))
      .map((a) => (a.status === 'resolved'
        ? { ...a, impact: computeAttentionImpact(a, byStudent.get(a.student_id) || []) }
        : a));
    return {
      week,
      students: students.map((s) => ({
        ...s,
        last_visit_on: lastVisitBy.get(s.id) ?? null,
        signals: attentionSignals(s, byStudent.get(s.id) || [], week.today, { lastVisitOn: lastVisitBy.get(s.id) ?? null }),
      })),
      items,
    };
  });

  route('GET', '/api/students/(\\d+)/attention', async ({ db, params }) => {
    const student = await loadStudent(db, params[0]);
    const itemsRaw = await db.query(`SELECT a.*, COALESCE(u.display_name, u.email) AS updated_by_name
      FROM attention_items a LEFT JOIN users u ON u.id = a.updated_by
      WHERE a.student_id = $1 ORDER BY a.updated_at DESC, a.id DESC`, [student.id]);
    const readingsRaw = itemsRaw.some((a) => a.status === 'resolved')
      ? await db.query(`SELECT id, read_on, source, listener_type, minutes, timed_words, timed_seconds, errors, fluency, comprehension
          FROM readings WHERE student_id = $1`, [student.id])
      : [];
    const readings = readingsRaw.map(withWcpm);
    const items = itemsRaw.map((a) => (a.status === 'resolved' ? { ...a, impact: computeAttentionImpact(a, readings) } : a));
    const history = await db.query(`SELECT h.*, COALESCE(u.display_name, u.email) AS changed_by_name
      FROM attention_history h JOIN attention_items a ON a.id = h.item_id
      LEFT JOIN users u ON u.id = h.changed_by WHERE a.student_id = $1 ORDER BY h.id DESC`, [student.id]);
    return { items, history };
  });

  // ----- class / grade mapping & staff meeting overview (staff only) -----
  route('GET', '/api/mapping', async ({ db }) => {
    const week = attentionWeek();
    const students = await db.query(`SELECT ${STUDENT_PUBLIC_COLS}, created_at FROM students WHERE active = true
      ORDER BY class_name NULLS LAST, first_name, last_name`);
    const readingRows = await db.query(`
      SELECT r.id, r.student_id, r.read_on, r.source, r.listener_type, r.minutes, r.book_title,
             r.timed_words, r.timed_seconds, r.errors, r.fluency, r.comprehension, r.enjoyment,
             r.text_id, r.reading_marks, t.title AS text_title, t.level AS text_level, t.content AS text_content
      FROM readings r
      JOIN students s ON s.id = r.student_id
      LEFT JOIN texts t ON t.id = r.text_id
      WHERE s.active = true
      ORDER BY r.read_on ASC, r.id ASC`);
    const readingsBy = new Map();
    const markedBy = new Map();
    const allMarked = [];
    for (const row of readingRows) {
      const r = withWcpm(row);
      const textContent = r.text_content;
      delete r.text_content;
      if (!readingsBy.has(r.student_id)) readingsBy.set(r.student_id, []);
      readingsBy.get(r.student_id).push(r);
      if (r.text_id && r.reading_marks && textContent) {
        const entry = {
          id: r.id,
          read_on: r.read_on,
          text_id: r.text_id,
          text_title: r.text_title || r.book_title || '',
          text_level: r.text_level || null,
          content: textContent,
          reading_marks: r.reading_marks,
        };
        if (!markedBy.has(r.student_id)) markedBy.set(r.student_id, []);
        markedBy.get(r.student_id).push(entry);
        allMarked.push(entry);
      }
    }

    const visitRows = await db.query(`SELECT v.student_id, MAX(v.visited_at) AS last_visited_at
      FROM family_visits v JOIN students s ON s.id = v.student_id
      WHERE s.active = true GROUP BY v.student_id`);
    const lastVisitBy = new Map(visitRows.map((v) => [v.student_id, toIsraelDate(v.last_visited_at)]));

    const practiceRows = await db.query(`SELECT student_id,
        COUNT(*) FILTER (WHERE status = 'active')::int AS active_words,
        COUNT(*) FILTER (WHERE status = 'mastered')::int AS mastered_words
      FROM practice_words GROUP BY student_id`);
    const practiceBy = new Map(practiceRows.map((p) => [p.student_id, p]));

    const resolvedItems = await db.query(`SELECT a.*, COALESCE(u.display_name, u.email) AS updated_by_name
      FROM attention_items a
      JOIN students s ON s.id = a.student_id
      LEFT JOIN users u ON u.id = a.updated_by
      WHERE s.active = true AND a.status = 'resolved'
      ORDER BY a.updated_at DESC, a.id DESC`);

    const studentById = new Map(students.map((s) => [s.id, s]));
    const mappedStudents = students.map((s) => {
      const sReadings = readingsBy.get(s.id) || [];
      const stats = computeStats(sReadings, s);
      const profile_4d = buildFourDimProfile(sReadings, s);
      const error_profile = analyzeErrorProfile(markedBy.get(s.id) || []);
      const instructional_group = classifyInstructionalGroup(s, profile_4d, error_profile);
      const lastVisitOn = lastVisitBy.get(s.id) ?? null;
      const signals = attentionSignals(s, sReadings, week.today, { lastVisitOn });
      const pw = practiceBy.get(s.id) || { active_words: 0, mastered_words: 0 };
      return {
        ...s,
        last_visit_on: lastVisitOn,
        stats: {
          week_minutes: stats.week_minutes,
          weekly_goal: stats.weekly_goal,
          total_minutes: stats.total_minutes,
          total_sessions: stats.total_sessions,
          streak: stats.streak,
          last_read_on: stats.last_read_on,
          wcpm_first: stats.wcpm_first,
          wcpm_latest: stats.wcpm_latest,
          wcpm_change: stats.wcpm_change,
          wcpm_goal: stats.wcpm_goal,
        },
        profile_4d: {
          latest: profile_4d.latest,
          norm: profile_4d.norm,
          norm_status: profile_4d.norm_status,
          balance_insight: profile_4d.balance_insight,
          repeated_count: profile_4d.repeated_texts.length,
        },
        error_summary: {
          total_marks: error_profile.counts.total,
          breakdown: error_profile.breakdown,
          top_vowels: error_profile.recurring_vowels.slice(0, 3),
          top_letters: error_profile.confusable_pairs.slice(0, 2),
          top_words: error_profile.challenging_words.slice(0, 4),
        },
        instructional_group,
        signals,
        practice_counts: pw,
      };
    });

    const resolved_impacts = resolvedItems.map((item) => {
      const st = studentById.get(item.student_id);
      return {
        ...item,
        student_name: st ? `${st.first_name} ${st.last_name}` : '',
        grade: st?.grade || null,
        class_name: st?.class_name || null,
        impact: computeAttentionImpact(item, readingsBy.get(item.student_id) || []),
      };
    });

    return {
      generated_on: week.today,
      students: mappedStudents,
      school_error_profile: analyzeErrorProfile(allMarked),
      resolved_impacts,
    };
  });

  // ----- periodic achievement certificates (staff only) -----
  route('GET', '/api/certificates/data', async ({ db }) => {
    const today = israelToday();
    const students = await db.query(`SELECT ${STUDENT_PUBLIC_COLS} FROM students WHERE active = true
      ORDER BY class_name NULLS LAST, first_name, last_name`);
    const readingRows = await db.query(`
      SELECT r.id, r.student_id, r.read_on, r.source, r.listener_type, r.listener_name, r.minutes,
             r.book_title, r.pages, r.timed_words, r.timed_seconds, r.errors, r.fluency, r.comprehension,
             r.enjoyment, r.text_id, t.title AS text_title
      FROM readings r
      JOIN students s ON s.id = r.student_id
      LEFT JOIN texts t ON t.id = r.text_id
      WHERE s.active = true
      ORDER BY r.read_on ASC, r.id ASC`);
    const readingsBy = new Map();
    for (const row of readingRows) {
      if (!readingsBy.has(row.student_id)) readingsBy.set(row.student_id, []);
      readingsBy.get(row.student_id).push(withWcpm(row));
    }

    const practiceSessionRows = await db.query(`
      SELECT ps.id, ps.student_id, ps.game_type, ps.difficulty, ps.points, ps.correct_count, ps.total_count, ps.played_on
      FROM practice_sessions ps
      JOIN students s ON s.id = ps.student_id
      WHERE s.active = true
      ORDER BY ps.played_on ASC, ps.id ASC`);
    const practiceSessionsBy = new Map();
    for (const row of practiceSessionRows) {
      if (!practiceSessionsBy.has(row.student_id)) practiceSessionsBy.set(row.student_id, []);
      practiceSessionsBy.get(row.student_id).push(row);
    }

    const practiceWordRows = await db.query(`
      SELECT pw.student_id,
             COUNT(*) FILTER (WHERE pw.status = 'active')::int AS active_count,
             COUNT(*) FILTER (WHERE pw.status = 'mastered' OR pw.mastery >= 3)::int AS mastered_count
      FROM practice_words pw
      JOIN students s ON s.id = pw.student_id
      WHERE s.active = true
      GROUP BY pw.student_id`);
    const practiceWordsBy = new Map(practiceWordRows.map((r) => [r.student_id, r]));

    const issuedRows = await db.query(`
      SELECT c.*, COALESCE(u.display_name, u.email) AS created_by_name
      FROM issued_certificates c
      JOIN students s ON s.id = c.student_id
      LEFT JOIN users u ON u.id = c.created_by
      WHERE s.active = true
      ORDER BY c.award_date DESC, c.id DESC`);
    const issuedBy = new Map();
    for (const row of issuedRows) {
      if (!issuedBy.has(row.student_id)) issuedBy.set(row.student_id, []);
      issuedBy.get(row.student_id).push(row);
    }

    return {
      today,
      students: students.map((s) => {
        const sReadings = readingsBy.get(s.id) || [];
        const pWords = practiceWordsBy.get(s.id) || { active_count: 0, mastered_count: 0 };
        return {
          ...s,
          stats: computeStats(sReadings, s),
          readings: sReadings,
          practice_sessions: practiceSessionsBy.get(s.id) || [],
          practice_words_summary: pWords,
          issued_certificates: (issuedBy.get(s.id) || []).slice(0, 12),
        };
      }),
      recent_issued: issuedRows.slice(0, 40),
    };
  });

  route('GET', '/api/students/(\\d+)/certificates', async ({ db, params }) => {
    const student = await loadStudent(db, params[0]);
    const items = await db.query(`
      SELECT c.*, COALESCE(u.display_name, u.email) AS created_by_name
      FROM issued_certificates c
      LEFT JOIN users u ON u.id = c.created_by
      WHERE c.student_id = $1
      ORDER BY c.award_date DESC, c.id DESC`, [student.id]);
    const practice_sessions = await db.query(`
      SELECT id, game_type, difficulty, points, correct_count, total_count, played_on
      FROM practice_sessions WHERE student_id = $1
      ORDER BY played_on ASC, id ASC`, [student.id]);
    return { items, practice_sessions };
  });

  route('POST', '/api/certificates/issued', async ({ db, body, user }) => {
    const rawItems = Array.isArray(body?.items) ? body.items : [body];
    if (!rawItems.length || rawItems.length > 200) throw new HttpError(400, 'יש לבחור לפחות תעודה אחת לרישום');
    const saved = [];
    for (const item of rawItems) {
      const studentId = int(item?.student_id, { min: 1, max: 1e9, name: 'תלמיד/ה' });
      if (!studentId) throw new HttpError(400, 'חסר מזהה תלמיד/ה');
      const st = await db.one('SELECT id FROM students WHERE id = $1', [studentId]);
      if (!st) throw new HttpError(404, 'התלמיד/ה לא נמצא/ה');
      const opportunityKey = str(item?.opportunity_key, 40);
      const title = str(item?.title, 120);
      const subtitle = str(item?.subtitle, 220);
      const awardDate = str(item?.award_date, 10);
      const periodFrom = str(item?.period_from, 10);
      const periodTo = str(item?.period_to, 10);
      const summary = str(item?.summary, 300);
      if (!opportunityKey || !title || !subtitle) throw new HttpError(400, 'חסרים פרטי תעודה');
      if (!awardDate || !isDate(awardDate)) throw new HttpError(400, 'תאריך הענקת תעודה לא תקין');
      if (periodFrom && !isDate(periodFrom)) throw new HttpError(400, 'תאריך התחלת תקופה לא תקין');
      if (periodTo && !isDate(periodTo)) throw new HttpError(400, 'תאריך סיום תקופה לא תקין');
      const row = await db.one(`
        INSERT INTO issued_certificates (student_id, opportunity_key, title, subtitle, period_from, period_to, award_date, summary, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [studentId, opportunityKey, title, subtitle, periodFrom, periodTo, awardDate, summary, user.id]);
      saved.push(row);
    }
    return { items: saved };
  });

  route('DELETE', '/api/certificates/issued/(\\d+)', async ({ db, params }) => {
    const cur = await db.one('SELECT id FROM issued_certificates WHERE id = $1', [Number(params[0])]);
    if (!cur) throw new HttpError(404, 'רשומת התעודה לא נמצאה');
    await db.query('DELETE FROM issued_certificates WHERE id = $1', [cur.id]);
    return { ok: true };
  });

  route('POST', '/api/students/(\\d+)/attention', async ({ db, params, body, user }) => {
    const student = await loadStudent(db, params[0]);
    if (!student.active) throw new HttpError(400, 'אפשר לפתוח מעקב רק לתלמיד/ה פעיל/ה');
    const a = validateAttention(body);
    const row = await db.one(`WITH added AS (
      INSERT INTO attention_items (student_id, created_by, updated_by, ${ATTENTION_COLS.join(', ')})
      VALUES ($1, $2, $2, ${ATTENTION_COLS.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING *
    ), logged AS (
      INSERT INTO attention_history (item_id, snapshot, changed_by) SELECT id, to_jsonb(added), $2 FROM added RETURNING id
    ) SELECT added.* FROM added, logged`, [student.id, user.id, ...ATTENTION_COLS.map((k) => a[k])]);
    return { item: row };
  });

  route('PUT', '/api/attention/(\\d+)', async ({ db, params, body, user }) => {
    const a = validateAttention(body);
    const version = int(body.version, { min: 1, max: 1e9, name: 'גרסה' });
    if (!version) throw new HttpError(400, 'חסרה גרסת המעקב; יש לרענן');
    const row = await db.one(`WITH changed AS (
      UPDATE attention_items SET ${ATTENTION_COLS.map((k, i) => `${k}=$${i + 1}`).join(', ')},
        updated_by=$9, updated_at=now(), version=version+1 WHERE id=$10 AND version=$11 RETURNING *
    ), logged AS (
      INSERT INTO attention_history (item_id, snapshot, changed_by) SELECT id, to_jsonb(changed), $9 FROM changed RETURNING id
    ) SELECT changed.* FROM changed, logged`, [...ATTENTION_COLS.map((k) => a[k]), user.id, Number(params[0]), version]);
    if (!row) {
      if (!(await db.one('SELECT id FROM attention_items WHERE id=$1', [Number(params[0])]))) throw new HttpError(404, 'המעקב לא נמצא');
      throw new HttpError(409, 'המעקב עודכן בידי איש/אשת צוות. סגרו את הטופס ורעננו לפני עריכה נוספת');
    }
    return { item: row };
  });

  // ----- students (staff only) -----
  route('GET', '/api/students', async ({ db }) => {
    const students = await db.query(`SELECT ${STUDENT_PUBLIC_COLS} FROM students
      ORDER BY active DESC, class_name NULLS LAST, first_name, last_name`);
    const readingsBy = new Map();
    for (const r of await db.query(`SELECT id, student_id, read_on, minutes, listener_type, timed_words, timed_seconds, errors
                                    FROM readings`)) {
      if (!readingsBy.has(r.student_id)) readingsBy.set(r.student_id, []);
      readingsBy.get(r.student_id).push(withWcpm(r));
    }
    return { students: students.map((s) => ({ ...s, stats: computeStats(readingsBy.get(s.id) || [], s) })) };
  });

  route('POST', '/api/students', async ({ db, body }) => {
    const s = validateStudent(body);
    const row = await db.one(`
      INSERT INTO students (first_name, last_name, grade, class_name, wcpm_goal, weekly_minutes_goal, notes, gender, access_token)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [s.first_name, s.last_name, s.grade, s.class_name, s.wcpm_goal, s.weekly_minutes_goal, s.notes, s.gender, generateAccessToken()]);
    return { id: row.id };
  });

  route('GET', '/api/students/(\\d+)', async ({ db, params }) =>
    cardFor(db, await loadStudent(db, params[0]), { forParent: false }));

  // The parent-link token is only returned when staff explicitly ask for it.
  route('GET', '/api/students/(\\d+)/parent-link', async ({ db, params }) =>
    ({ token: (await loadStudent(db, params[0])).access_token }));

  // Regenerate: the old link stops working immediately.
  route('POST', '/api/students/(\\d+)/parent-link', async ({ db, params }) => {
    const s = await loadStudent(db, params[0]);
    const token = generateAccessToken();
    await db.query('UPDATE students SET access_token = $1 WHERE id = $2', [token, s.id]);
    // Devices registered through the old link stop getting reminders too.
    await db.query('DELETE FROM push_subscriptions WHERE student_id = $1', [s.id]);
    return { token };
  });

  route('PUT', '/api/students/(\\d+)', async ({ db, params, body }) => {
    const cur = await loadStudent(db, params[0]);
    const s = validateStudent(body);
    const active = body.active === undefined ? cur.active : !!body.active;
    await db.query(`UPDATE students SET first_name=$1, last_name=$2, grade=$3, class_name=$4, wcpm_goal=$5,
      weekly_minutes_goal=$6, notes=$7, active=$8, gender=$9 WHERE id=$10`,
    [s.first_name, s.last_name, s.grade, s.class_name, s.wcpm_goal, s.weekly_minutes_goal, s.notes, active, s.gender, cur.id]);
    return { ok: true };
  });

  route('DELETE', '/api/students/(\\d+)', { adminOnly: true }, async ({ db, params }) => {
    await db.query('DELETE FROM students WHERE id = $1', [(await loadStudent(db, params[0])).id]);
    return { ok: true };
  });

  route('POST', '/api/students/(\\d+)/readings', async ({ db, params, body, user }) =>
    ({ reading: await addReading(db, (await loadStudent(db, params[0])).id, body, 'staff', user.id) }));

  async function loadReading(db, id) {
    const r = await db.one('SELECT * FROM readings WHERE id = $1', [Number(id)]);
    if (!r) throw new HttpError(404, 'הרישום לא נמצא');
    return r;
  }

  route('PUT', '/api/readings/(\\d+)', async ({ db, params, body }) => {
    const cur = await loadReading(db, params[0]);
    const r = validateReading(body, { allowStaff: true, currentType: cur.listener_type });
    await checkText(db, r);
    const row = await db.one(
      `UPDATE readings SET ${READING_COLS.map((c, i) => `${c} = $${i + 1}`).join(', ')}
       WHERE id = $${READING_COLS.length + 1} RETURNING *`,
      [...READING_COLS.map((c) => r[c]), cur.id]);
    return { reading: withWcpm(row) };
  });

  route('DELETE', '/api/readings/(\\d+)', async ({ db, params }) => {
    await db.query('DELETE FROM readings WHERE id = $1', [(await loadReading(db, params[0])).id]);
    return { ok: true };
  });

  // ----- personalized practice words (staff manages; student/staff can practice) -----
  route('POST', '/api/students/(\\d+)/practice-words', async ({ db, params, body, user }) => {
    const student = await loadStudent(db, params[0]);
    if (!Array.isArray(body.words) || !body.words.length || body.words.length > 10) {
      throw new HttpError(400, 'יש לבחור בין מילה אחת ל-10 מילים לאימון');
    }
    let readingId = int(body.reading_id, { min: 1, max: 1e9, name: 'בדיקת קריאה' });
    if (readingId) {
      const r = await db.one('SELECT id FROM readings WHERE id = $1 AND student_id = $2', [readingId, student.id]);
      if (!r) throw new HttpError(400, 'בדיקת הקריאה לא נמצאה');
    }
    const items = body.words.map(validatePracticeWord);
    if (body.replace_active) {
      await db.query(`UPDATE practice_words SET status = 'archived' WHERE student_id = $1 AND status = 'active'`, [student.id]);
    }
    const added = await insertPracticeWordsForStudent(db, {
      studentId: student.id, readingId, items, userId: user.id,
    });
    return { added_count: added.length, practice: await practiceFor(db, student.id, { forParent: false }) };
  });

  route('PUT', '/api/practice-words/(\\d+)', async ({ db, params, body }) => {
    const cur = await db.one('SELECT * FROM practice_words WHERE id = $1', [Number(params[0])]);
    if (!cur) throw new HttpError(404, 'מילת האימון לא נמצאה');
    const word = body.word === undefined ? cur.word : validatePracticeWord({ word: body.word }).word;
    const status = body.status === undefined ? cur.status : str(body.status, 20);
    if (!PRACTICE_STATUSES.has(status)) throw new HttpError(400, 'מצב מילה לא תקין');
    const focusCluster = body.focus_cluster === undefined ? cur.focus_cluster : int(body.focus_cluster, { min: 0, max: 60, name: 'מיקום אות' });
    const syllables = body.syllables === undefined ? cur.syllables : validateSyllables(body.syllables);
    const teacherTip = body.teacher_tip === undefined ? cur.teacher_tip : str(body.teacher_tip, 240);
    const contextSentence = body.context_sentence === undefined ? cur.context_sentence : str(body.context_sentence, 260);
    const mastery = status === 'mastered' ? 3 : cur.mastery;
    const row = await db.one(
      `UPDATE practice_words SET word=$1, status=$2, focus_cluster=$3, syllables=$4, teacher_tip=$5, context_sentence=$6, mastery=$7
       WHERE id=$8 RETURNING *`,
      [word, status, focusCluster, syllables, teacherTip, contextSentence, mastery, cur.id],
    );
    return { word: { ...row, syllables: parseSyllables(row.syllables) } };
  });

  route('DELETE', '/api/practice-words/(\\d+)', async ({ db, params }) => {
    const cur = await db.one('SELECT id FROM practice_words WHERE id = $1', [Number(params[0])]);
    if (!cur) throw new HttpError(404, 'מילת האימון לא נמצאה');
    await db.query('DELETE FROM practice_words WHERE id = $1', [cur.id]);
    return { ok: true };
  });

  route('POST', '/api/students/(\\d+)/practice', async ({ db, params, body }) => {
    const student = await loadStudent(db, params[0]);
    const outcome = await recordPractice(db, student.id, body);
    return { ...outcome, practice: await practiceFor(db, student.id, { forParent: false }) };
  });

  route('PUT', '/api/students/(\\d+)/pyramid-sentence', async ({ db, params, body }) => {
    const student = await loadStudent(db, params[0]);
    const sentence = validatePyramidSentence(body?.pyramid_sentence);
    await db.query('UPDATE students SET pyramid_sentence = $1 WHERE id = $2', [sentence, student.id]);
    return { pyramid_sentence: sentence, practice: await practiceFor(db, student.id, { forParent: false }) };
  });

  // ----- text library (school staff) -----
  const countWords = (t) => t.replace(/\u05BE/g, ' ').split(/\s+/)
    .filter((w) => /[\u05D0-\u05EA0-9A-Za-z]/.test(w)).length;
  function validateText(b, { autoQuestions = false } = {}) {
    const title = str(b.title, 120);
    const content = String(b.content ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 30000);
    if (!title) throw new HttpError(400, 'יש לתת שם לטקסט');
    if (countWords(content) < 3) throw new HttpError(400, 'הטקסט קצר מדי');
    const qsInput = b.comprehension_questions;
    const shouldAuto = autoQuestions && (qsInput === undefined || qsInput === null || (Array.isArray(qsInput) && qsInput.length === 0));
    return {
      title, level: str(b.level, 40), content, word_count: countWords(content),
      practice_words: validateTextPracticeWords(b.practice_words),
      pyramid_sentence: validatePyramidSentence(b.pyramid_sentence),
      comprehension_questions: validateComprehensionQuestions(
        shouldAuto ? undefined : qsInput,
        shouldAuto ? { autoTitle: title, autoContent: content } : {},
      ),
    };
  }

  route('GET', '/api/texts', async ({ db }) => {
    const rows = await db.query(`SELECT t.id, t.title, t.level, t.content, t.word_count, t.practice_words, t.pyramid_sentence, t.comprehension_questions, t.active, t.created_at, u.display_name AS created_by_name,
        (SELECT count(*)::int FROM readings r WHERE r.text_id = t.id) AS times_read
      FROM texts t LEFT JOIN users u ON u.id = t.created_by ORDER BY t.active DESC, t.created_at DESC`);
    return {
      texts: rows.map((t) => {
        const parsed = parseComprehensionQuestions(t.comprehension_questions, { title: t.title, content: t.content });
        const row = { ...t };
        delete row.content;
        return {
          ...row,
          practice_words: parseTextPracticeWords(t.practice_words),
          comprehension_questions: parsed.questions,
          questions_auto: parsed.auto,
        };
      }),
    };
  });

  route('GET', '/api/texts/(\\d+)', async ({ db, params }) => {
    const t = await db.one('SELECT id, title, level, content, word_count, practice_words, pyramid_sentence, comprehension_questions, active FROM texts WHERE id = $1', [Number(params[0])]);
    if (!t) throw new HttpError(404, 'הטקסט לא נמצא');
    const parsed = parseComprehensionQuestions(t.comprehension_questions, { title: t.title, content: t.content });
    return {
      text: {
        ...t,
        practice_words: parseTextPracticeWords(t.practice_words),
        comprehension_questions: parsed.questions,
        questions_auto: parsed.auto,
      },
    };
  });

  route('POST', '/api/texts', { maxBody: 200_000 }, async ({ db, body, user }) => {
    const t = validateText(body, { autoQuestions: true });
    const row = await db.one(
      `INSERT INTO texts (title, level, content, word_count, practice_words, pyramid_sentence, comprehension_questions, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [t.title, t.level, t.content, t.word_count, t.practice_words, t.pyramid_sentence, t.comprehension_questions, user.id],
    );
    return { id: row.id };
  });

  route('PUT', '/api/texts/(\\d+)', { maxBody: 200_000 }, async ({ db, params, body, user }) => {
    const id = Number(params[0]);
    if (!(await db.one('SELECT 1 FROM texts WHERE id = $1', [id]))) throw new HttpError(404, 'הטקסט לא נמצא');
    // Changing the words of a text that was already read would shift saved error marks.
    const used = await db.one('SELECT 1 FROM readings WHERE text_id = $1 LIMIT 1', [id]);
    const t = validateText(body);
    if (used) {
      const cur = await db.one('SELECT content FROM texts WHERE id = $1', [id]);
      if (cur.content !== t.content) throw new HttpError(409, 'כבר הקריאו את הטקסט הזה, ולכן אי אפשר לשנות את התוכן שלו (אפשר לשנות שם, רמה, שאלות הבנה, משפט פירמידה ומילות אימון). כדי לשנות תוכן, יוצרים טקסט חדש.');
    }
    const active = body.active === undefined ? true : !!body.active;
    await db.query(
      'UPDATE texts SET title = $1, level = $2, content = $3, word_count = $4, practice_words = $5, pyramid_sentence = $6, comprehension_questions = $7, active = $8 WHERE id = $9',
      [t.title, t.level, t.content, t.word_count, t.practice_words, t.pyramid_sentence, t.comprehension_questions, active, id],
    );
    let syncedStudents = 0;
    const stdWords = parseTextPracticeWords(t.practice_words);
    if (body.sync_to_readers && stdWords.length) {
      const readers = await db.query(
        `SELECT DISTINCT r.student_id FROM readings r JOIN students s ON s.id = r.student_id
         WHERE r.text_id = $1 AND s.active = true`,
        [id],
      );
      for (const r of readers) {
        const added = await insertPracticeWordsForStudent(db, { studentId: r.student_id, items: stdWords, userId: user.id });
        if (added.length) syncedStudents++;
      }
    }
    return { ok: true, synced_students: syncedStudents };
  });

  // Delete a text that was never read; a text that was read is archived instead (its marks stay viewable).
  route('DELETE', '/api/texts/(\\d+)', async ({ db, params }) => {
    const id = Number(params[0]);
    if (await db.one('SELECT 1 FROM readings WHERE text_id = $1 LIMIT 1', [id])) {
      await db.query('UPDATE texts SET active = false WHERE id = $1', [id]);
      return { archived: true };
    }
    await db.query('DELETE FROM texts WHERE id = $1', [id]);
    return { deleted: true };
  });

  // ----- staff access by email (owner & admins) -----
  // Owner: manages everyone. Admin: manages teachers only. Nobody can remove or change the owner.
  const canManage = (actor, role) => actor.role === 'owner' || (actor.role === 'admin' && role === 'teacher');

  route('GET', '/api/users', { adminOnly: true }, async ({ db }) => ({
    users: await db.query(`SELECT id, email, display_name, role, last_login_at FROM users
      ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, lower(email)`),
  }));

  route('POST', '/api/users', { adminOnly: true }, async ({ db, body, user }) => {
    const email = str(body.email, 200)?.toLowerCase();
    if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, 'כתובת מייל לא תקינה');
    const role = body.role === 'admin' ? 'admin' : 'teacher';
    if (!canManage(user, role)) throw new HttpError(403, 'רק הבעלים יכול/ה להוסיף מנהלי מערכת');
    if (await db.one('SELECT 1 FROM users WHERE lower(email) = $1', [email])) throw new HttpError(409, 'לכתובת הזו כבר יש הרשאה');
    const row = await db.one('INSERT INTO users (email, display_name, role) VALUES ($1, $2, $3) RETURNING id',
      [email, str(body.display_name, 80), role]);
    return { id: row.id };
  });

  async function loadManagedUser(db, actor, id) {
    const target = await db.one('SELECT id, role FROM users WHERE id = $1', [Number(id)]);
    if (!target) throw new HttpError(404, 'המשתמש לא נמצא');
    if (target.role === 'owner') throw new HttpError(403, 'לא ניתן לשנות את הבעלים');
    if (target.id === actor.id) throw new HttpError(400, 'לא ניתן לשנות את ההרשאה של עצמך');
    if (!canManage(actor, target.role)) throw new HttpError(403, 'אין הרשאה');
    return target;
  }

  route('PUT', '/api/users/(\\d+)', { adminOnly: true }, async ({ db, params, body, user }) => {
    const target = await loadManagedUser(db, user, params[0]);
    const role = body.role === 'admin' ? 'admin' : 'teacher';
    if (!canManage(user, role)) throw new HttpError(403, 'רק הבעלים יכול/ה למנות מנהלי מערכת');
    await db.query('UPDATE users SET role = $1, display_name = COALESCE($2, display_name) WHERE id = $3',
      [role, str(body.display_name, 80), target.id]);
    return { ok: true };
  });

  route('DELETE', '/api/users/(\\d+)', { adminOnly: true }, async ({ db, params, user }) => {
    const target = await loadManagedUser(db, user, params[0]);
    await destroyUserSessions(db, target.id);
    await db.query('DELETE FROM users WHERE id = $1', [target.id]);
    return { ok: true };
  });

  // ----- parent link: no login; the secret token IS the credential, scoped to exactly one student -----
  async function studentFromToken(db, req, token) {
    const limiter = new RateLimiter(db, { prefix: 'link', maxAttempts: 30, windowSeconds: 900 });
    const ip = clientIp(req);
    if (await limiter.isBlocked(ip)) throw new HttpError(429, 'יותר מדי ניסיונות. נסו שוב מאוחר יותר');
    const s = TOKEN_RE.test(token)
      ? await db.one('SELECT * FROM students WHERE access_token = $1 AND active', [token]) : null;
    if (!s) {
      await limiter.fail(ip);
      throw new HttpError(404, 'הקישור אינו תקף. פנו לצוות בית הספר לקבלת קישור חדש');
    }
    return s;
  }

  route('GET', '/api/family/([A-Za-z0-9_-]+)', { public: true }, async ({ db, req, params }) =>
    cardFor(db, await studentFromToken(db, req, params[0]), { forParent: true }));

  // A browser posts only after successfully rendering the card. GETs and staff previews do not count.
  route('POST', '/api/family/([A-Za-z0-9_-]+)/visits', { public: true }, async ({ db, req, params, body, user }) => {
    const s = await studentFromToken(db, req, params[0]);
    if (isStaff(user)) return { counted: false };
    if (typeof body.visit_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.visit_id)) {
      throw new HttpError(400, 'מזהה כניסה לא תקין');
    }
    const previous = await db.one('SELECT id FROM family_visits WHERE student_id = $1 AND visit_id = $2', [s.id, body.visit_id]);
    if (!previous) {
      const limiter = new RateLimiter(db, { prefix: 'visits', maxAttempts: 60, windowSeconds: 900 });
      const key = `${s.id}:${clientIp(req)}`;
      if (await limiter.isBlocked(key)) throw new HttpError(429, 'יותר מדי כניסות. נסו שוב מאוחר יותר');
      await limiter.fail(key);
      await db.query('INSERT INTO family_visits (student_id, visit_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [s.id, body.visit_id]);
    }
    // The database is the durable source. Google outages must not block the child's card.
    let synced = false;
    if (visitDocumentSync) {
      try {
        await visitDocumentSync(db);
        synced = !!(await db.one('SELECT synced_at FROM family_visits WHERE student_id = $1 AND visit_id = $2', [s.id, body.visit_id]))?.synced_at;
      }
      catch { console.error('Visit document sync pending; will retry'); }
    }
    return { counted: true, synced };
  });

  route('POST', '/api/family/([A-Za-z0-9_-]+)/readings', { public: true }, async ({ db, req, params, body }) => {
    const s = await studentFromToken(db, req, params[0]);
    const reading = await addReading(db, s.id, body, 'parent', null);
    delete reading.created_by;
    return { reading };
  });

  // Parents may remove only entries they added, and only on their own child's card.
  route('DELETE', '/api/family/([A-Za-z0-9_-]+)/readings/(\\d+)', { public: true }, async ({ db, req, params }) => {
    const s = await studentFromToken(db, req, params[0]);
    const r = await db.one('SELECT id, student_id, source FROM readings WHERE id = $1', [Number(params[1])]);
    if (!r || r.student_id !== s.id || r.source !== 'parent') throw new HttpError(404, 'הרישום לא נמצא');
    await db.query('DELETE FROM readings WHERE id = $1', [r.id]);
    return { ok: true };
  });

  // Student practice submission from the parent/student card.
  route('POST', '/api/family/([A-Za-z0-9_-]+)/practice', { public: true }, async ({ db, req, params, body }) => {
    const s = await studentFromToken(db, req, params[0]);
    const limiter = new RateLimiter(db, { prefix: 'practice', maxAttempts: 60, windowSeconds: 900 });
    const key = `${s.id}:${clientIp(req)}`;
    if (await limiter.isBlocked(key)) throw new HttpError(429, 'יותר מדי אימונים בזמן קצר. קחו הפסקה קצרה ונסו שוב');
    await limiter.fail(key);
    const outcome = await recordPractice(db, s.id, body);
    return { ...outcome, practice: await practiceFor(db, s.id, { forParent: true }) };
  });

  // ----- evening reading reminder (Web Push) -----
  const endpointOf = (body) => (typeof body.endpoint === 'string' && body.endpoint.length <= 1000 ? body.endpoint : '');

  route('POST', '/api/family/([A-Za-z0-9_-]+)/push/status', { public: true }, async ({ db, req, params, body }) => {
    const s = await studentFromToken(db, req, params[0]);
    const endpoint = endpointOf(body);
    const subscribed = !!endpoint && !!(await db.one(
      'SELECT 1 FROM push_subscriptions WHERE student_id = $1 AND endpoint = $2', [s.id, endpoint]));
    return { enabled: pushEnabled, publicKey: pushEnabled ? push?.publicKey || null : null, schedule: REMINDER_SCHEDULE, subscribed };
  });

  route('POST', '/api/family/([A-Za-z0-9_-]+)/push/subscribe', { public: true }, async ({ db, req, params, body }) => {
    if (!pushEnabled) throw new HttpError(503, 'התזכורות אינן זמינות כרגע');
    const s = await studentFromToken(db, req, params[0]);
    const sub = parseSubscription(body.subscription);
    if (!sub) throw new HttpError(400, 'המכשיר לא נרשם. נסו שוב');
    const { n } = await db.one('SELECT count(*)::int AS n FROM push_subscriptions WHERE student_id = $1', [s.id]);
    if (n >= 20) throw new HttpError(429, 'יותר מדי מכשירים רשומים לתזכורת');
    await db.query(`INSERT INTO push_subscriptions (student_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
      ON CONFLICT (student_id, endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [s.id, sub.endpoint, sub.p256dh, sub.auth]);
    return { ok: true };
  });

  route('POST', '/api/family/([A-Za-z0-9_-]+)/push/unsubscribe', { public: true }, async ({ db, req, params, body }) => {
    const s = await studentFromToken(db, req, params[0]);
    await db.query('DELETE FROM push_subscriptions WHERE student_id = $1 AND endpoint = $2', [s.id, endpointOf(body)]);
    return { ok: true };
  });

  // "Send me a test" so the family can check that notifications arrive on this device.
  route('POST', '/api/family/([A-Za-z0-9_-]+)/push/test', { public: true }, async ({ db, req, params, body }) => {
    if (!pushEnabled) throw new HttpError(503, 'התזכורות אינן זמינות כרגע');
    const s = await studentFromToken(db, req, params[0]);
    const row = await db.one('SELECT * FROM push_subscriptions WHERE student_id = $1 AND endpoint = $2', [s.id, endpointOf(body)]);
    if (!row) throw new HttpError(404, 'המכשיר הזה לא רשום לתזכורת');
    const limiter = new RateLimiter(db, { prefix: 'pushtest', maxAttempts: 10, windowSeconds: 86400 });
    if (await limiter.isBlocked(String(s.id))) throw new HttpError(429, 'נשלחו מספיק התראות ניסיון להיום');
    await limiter.fail(String(s.id));
    const payload = { ...reminderPayload(s, s.access_token), title: '🔔 התראת ניסיון – בקצב הקריאה',
      body: `ככה תיראה התזכורת בערב, אם עוד לא נרשמה קריאה בבית (${REMINDER_SCHEDULE}).`, tag: 'reading-test' };
    try { await (await getSender())(row, payload); }
    catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await db.query('DELETE FROM push_subscriptions WHERE id = $1', [row.id]);
        throw new HttpError(410, 'הרישום של המכשיר פג. הפעילו את התזכורת מחדש');
      }
      throw e;
    }
    return { ok: true };
  });

  // Called by Vercel Cron (see vercel.json); the Israel-time hour check lives in sendDailyReminders.
  route('GET', '/api/cron/reminders', { public: true }, async ({ db, req }) => {
    const given = String(req.headers.authorization || '');
    const expected = `Bearer ${cronSecret}`;
    if (!cronSecret || given.length !== expected.length
      || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) throw new HttpError(401, 'אין הרשאה');
    if (visitDocumentSync) {
      try { await visitDocumentSync(db); }
      catch { console.error('Visit document sync pending; will retry'); }
    }
    if (!pushEnabled) return { sent: 0, skipped: 'push not configured' };
    return sendDailyReminders(db, await getSender());
  });

  // ----- shared progress images -----
  // A parent uploads the share image; it gets its own random id, unrelated to the parent-link token,
  // so the share link shows the picture only and never opens the child's card.
  const SHARE_MAX_BYTES = 900_000;
  route('POST', '/api/family/([A-Za-z0-9_-]+)/share', { public: true, maxBody: 1_300_000 }, async ({ db, req, params, body }) => {
    const s = await studentFromToken(db, req, params[0]);
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
    if (!m) throw new HttpError(400, 'תמונה לא תקינה');
    const bytes = Buffer.from(m[1], 'base64');
    if (bytes.length > SHARE_MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new HttpError(400, 'תמונה לא תקינה');
    const limiter = new RateLimiter(db, { prefix: 'share', maxAttempts: 30, windowSeconds: 86400 });
    if (await limiter.isBlocked(String(s.id))) throw new HttpError(429, 'הגעתם למגבלת השיתופים להיום. נסו שוב מחר');
    await limiter.fail(String(s.id));
    const id = generateShareId();
    await db.query('INSERT INTO share_images (id, student_id, title, data) VALUES ($1, $2, $3, $4)',
      [id, s.id, str(body.title, 120) || 'הישג בקריאה', bytes.toString('base64')]);
    return { id, url: `${baseUrl(req)}/s/${id}` };
  });

  const loadShare = async (db, id) => {
    const row = /^[A-Za-z0-9_-]{22}$/.test(id) ? await db.one('SELECT * FROM share_images WHERE id = $1', [id]) : null;
    if (!row) throw new HttpError(404, 'התמונה לא נמצאה');
    return row;
  };

  route('GET', '/api/share/([A-Za-z0-9_-]+)\\.jpg', { public: true }, async ({ db, params, res }) => {
    const row = await loadShare(db, params[0]);
    const bytes = Buffer.from(row.data, 'base64');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.end(bytes);
  });

  // HTML page behind /s/<id>: shows the picture and gives WhatsApp a preview (og:image).
  route('GET', '/api/share-page/([A-Za-z0-9_-]+)', { public: true }, async ({ db, params, req, res }) => {
    let row = null;
    try { row = await loadShare(db, params[0]); } catch { /* 404 page below */ }
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const img = row ? `${baseUrl(req)}/api/share/${row.id}.jpg` : '';
    const title = row ? esc(row.title) : 'התמונה לא נמצאה';
    const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title>
${row ? `<meta property="og:title" content="${title}"><meta property="og:description" content="בקצב הקריאה · המגינים">
<meta property="og:image" content="${img}"><meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1080"><meta property="og:image:height" content="1080"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/styles.css"></head>
<body class="share-page"><main>${row ? `<img src="/api/share/${row.id}.jpg" alt="${title}" width="1080" height="1080">`
    : '<p>התמונה לא נמצאה או שפג תוקפה.</p>'}<p class="muted">📚 בקצב הקריאה · המגינים</p></main></body></html>`;
    res.writeHead(row ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': row ? 'public, max-age=3600' : 'no-store' });
    res.end(html);
  });

  // ---------- dispatcher ----------
  async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    try {
      let matched = null, params = null, methodMismatch = false;
      for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        if (r.method !== req.method) { methodMismatch = true; continue; }
        matched = r; params = m.slice(1); break;
      }
      if (!matched) throw new HttpError(methodMismatch ? 405 : 404, 'לא נמצא');

      const db = await init();
      let user = await getSessionUser(db, parseCookies(req)[COOKIE]);
      if (!user && openAccess && !matched.public) {
        const owner = await db.one(`SELECT id, email, display_name, role FROM users WHERE role = 'owner' LIMIT 1`);
        if (owner) user = { ...owner, open_access: true };
      }
      if (!matched.public) {
        if (!user || !isStaff(user)) throw new HttpError(401, 'יש להתחבר');
        if (matched.adminOnly && !isAdmin(user)) throw new HttpError(403, 'אין הרשאה');
      }
      const body = await readJson(req, matched.maxBody);
      const result = await matched.handler({ db, req, res, user, params, body, query: url.searchParams });
      if (!res.headersSent) send(res, 200, result);
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      console.error(err);
      send(res, 500, { error: 'שגיאת שרת' });
    }
  };
  // Local development runs the reminder on a timer instead of Vercel Cron.
  handler.runReminders = async () => (pushEnabled ? sendDailyReminders(await init(), await getSender()) : null);
  return handler;
}
