// Database access. Production (Vercel): Neon Postgres via DATABASE_URL.
// Local development & tests: PGlite (Postgres compiled to WASM, runs in-process, no install).

export const SCHEMA_FOR_TESTS = [
  // Staff sign in with Google; access is granted by email address.
  `CREATE TABLE IF NOT EXISTS users (
    id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         TEXT NOT NULL,
    display_name  TEXT,
    role          TEXT NOT NULL CHECK (role IN ('owner','admin','teacher')),
    google_sub    TEXT,              -- Google account id, bound on first sign-in
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at TIMESTAMPTZ
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower ON users (lower(email))`,

  `CREATE TABLE IF NOT EXISTS students (
    id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    first_name           TEXT NOT NULL,
    last_name            TEXT NOT NULL,
    grade                TEXT,
    class_name           TEXT,
    wcpm_goal            INTEGER,
    weekly_minutes_goal  INTEGER DEFAULT 60,
    notes                TEXT,                  -- staff-only, never shown on the parent link
    access_token         TEXT NOT NULL UNIQUE,  -- random secret used in the parent link
    active               BOOLEAN NOT NULL DEFAULT true,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  // A visit is posted by the rendered parent page, never by a GET/link preview.
  `CREATE TABLE IF NOT EXISTS family_visits (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    visit_id UUID NOT NULL,
    visited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    synced_at TIMESTAMPTZ,
    UNIQUE (student_id, visit_id)
  )`,
  `CREATE INDEX IF NOT EXISTS family_visits_student_idx ON family_visits(student_id, id)`,

  // Internal staff follow-up. Kept separate from all parent-facing pupil fields.
  `CREATE TABLE IF NOT EXISTS attention_items (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    reason TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'normal',
    action TEXT NOT NULL DEFAULT '',
    assignee TEXT NOT NULL DEFAULT '',
    review_on TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    outcome TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS attention_student_idx ON attention_items(student_id)`,
  `CREATE TABLE IF NOT EXISTS attention_history (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id INTEGER NOT NULL REFERENCES attention_items(id) ON DELETE CASCADE,
    snapshot JSONB NOT NULL,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  )`,

  // Persistent rate limiting (serverless instances don't share memory).
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key      TEXT PRIMARY KEY,
    count    INTEGER NOT NULL,
    first_at TIMESTAMPTZ NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS readings (
    id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id     INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    read_on        TEXT NOT NULL CHECK (read_on ~ '^\\d{4}-\\d{2}-\\d{2}$'),
    listener_type  TEXT NOT NULL,   -- parent / teacher / sibling / grandparent / friend / self / other
    listener_name  TEXT,
    minutes        INTEGER NOT NULL,
    book_title     TEXT,
    pages          INTEGER,
    timed_words    INTEGER,         -- words read in a timed check
    timed_seconds  INTEGER,         -- duration of the timed check
    errors         INTEGER,         -- errors during the timed check
    fluency        INTEGER,         -- 1-4 expression / fluency rubric
    comprehension  INTEGER,         -- 1-4
    enjoyment      INTEGER,         -- 1-3
    notes          TEXT,
    source         TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('staff','parent')),
    created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS readings_student_idx ON readings (student_id, read_on)`,

  // The speech-recognition prototype was removed.
  `ALTER TABLE readings DROP COLUMN IF EXISTS auto_assessment`,

  // Text library (school staff). Texts are archived, never hard-deleted, so past readings keep their marks.
  `CREATE TABLE IF NOT EXISTS texts (
    id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title          TEXT NOT NULL,
    level          TEXT,
    content        TEXT NOT NULL,
    word_count     INTEGER NOT NULL,
    practice_words TEXT,
    pyramid_sentence TEXT,
    comprehension_questions TEXT,
    active         BOOLEAN NOT NULL DEFAULT true,
    created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE texts ADD COLUMN IF NOT EXISTS practice_words TEXT`,
  `ALTER TABLE texts ADD COLUMN IF NOT EXISTS pyramid_sentence TEXT`,
  `ALTER TABLE texts ADD COLUMN IF NOT EXISTS comprehension_questions TEXT`,
  `ALTER TABLE students ADD COLUMN IF NOT EXISTS pyramid_sentence TEXT`,
  // A reading of a library text, with the teacher's error marks: {"end": <last word index read or null>, "marks": [...]}
  `ALTER TABLE readings ADD COLUMN IF NOT EXISTS text_id INTEGER REFERENCES texts(id) ON DELETE SET NULL`,
  `ALTER TABLE readings ADD COLUMN IF NOT EXISTS reading_marks TEXT`,

  `ALTER TABLE students ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('m','f'))`,

  // Images parents chose to share (first name only). Removed after 180 days, or with the student.
  `CREATE TABLE IF NOT EXISTS share_images (
    id         TEXT PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    data       TEXT NOT NULL,          -- base64 JPEG
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  // Devices that asked for the evening reading reminder on a parent link (Web Push). Removed with the student
  // or when the parent link is regenerated. last_sent_on: Israel date of the last reminder (one per day).
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id   INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    endpoint     TEXT NOT NULL,
    p256dh       TEXT NOT NULL,
    auth         TEXT NOT NULL,
    last_sent_on TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, endpoint)
  )`,

  // Personalized challenging words sent by staff to a student's card for playful decoding & affix practice.
  `CREATE TABLE IF NOT EXISTS practice_words (
    id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id        INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    reading_id        INTEGER REFERENCES readings(id) ON DELETE SET NULL,
    word              TEXT NOT NULL,
    focus_cluster     INTEGER,
    syllables         TEXT,
    teacher_tip       TEXT,
    context_sentence  TEXT,
    status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','mastered','archived')),
    mastery           INTEGER NOT NULL DEFAULT 0 CHECK (mastery >= 0 AND mastery <= 3),
    practice_count    INTEGER NOT NULL DEFAULT 0,
    last_practiced_at TIMESTAMPTZ,
    created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE practice_words ADD COLUMN IF NOT EXISTS context_sentence TEXT`,
  `CREATE INDEX IF NOT EXISTS practice_words_student_idx ON practice_words (student_id, status, id DESC)`,

  `CREATE TABLE IF NOT EXISTS practice_sessions (
    id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id    INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    game_type     TEXT NOT NULL CHECK (game_type IN ('cards','builder','patterns','flash','pyramid','fluency_grid','missing_vowel','impostor','memory','word_hunter','unvocalized','sentences')),
    difficulty    TEXT NOT NULL DEFAULT 'normal' CHECK (difficulty IN ('normal','challenge')),
    duration_ms   INTEGER,
    points        INTEGER NOT NULL CHECK (points >= 0 AND points <= 500),
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_count   INTEGER NOT NULL DEFAULT 0,
    word_ids      TEXT,
    played_on     TEXT NOT NULL CHECK (played_on ~ '^\\d{4}-\\d{2}-\\d{2}$'),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'normal'`,
  `ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS duration_ms INTEGER`,
  `ALTER TABLE practice_sessions DROP CONSTRAINT IF EXISTS practice_sessions_game_type_check`,
  `ALTER TABLE practice_sessions ADD CONSTRAINT practice_sessions_game_type_check CHECK (game_type IN ('cards','builder','patterns','flash','pyramid','fluency_grid','missing_vowel','impostor','memory','word_hunter','unvocalized','sentences'))`,
  `CREATE INDEX IF NOT EXISTS practice_sessions_student_idx ON practice_sessions (student_id, id DESC)`,

  // Issued periodic achievement certificates log (staff-only tracking so teachers see who received what and when).
  `CREATE TABLE IF NOT EXISTS issued_certificates (
    id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    student_id      INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    opportunity_key TEXT NOT NULL,
    title           TEXT NOT NULL,
    subtitle        TEXT NOT NULL,
    period_from     TEXT CHECK (period_from IS NULL OR period_from ~ '^\\d{4}-\\d{2}-\\d{2}$'),
    period_to       TEXT CHECK (period_to IS NULL OR period_to ~ '^\\d{4}-\\d{2}-\\d{2}$'),
    award_date      TEXT NOT NULL CHECK (award_date ~ '^\\d{4}-\\d{2}-\\d{2}$'),
    summary         TEXT,
    created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS issued_certificates_student_idx ON issued_certificates (student_id, award_date DESC, id DESC)`,

  `CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,

  // v2: finer rating scales (fluency/comprehension 1-4 → 1-6, "how was it" 1-3 → 1-5) and split listener types.
  // One statement: the UPDATE only runs if this instance is the one that inserted the migration marker,
  // so concurrent cold starts can never apply it twice.
  `WITH m AS (
     INSERT INTO migrations (name) VALUES ('v2_scales') ON CONFLICT DO NOTHING RETURNING 1
   )
   UPDATE readings SET
     fluency       = (ARRAY[2,3,5,6])[fluency],
     comprehension = (ARRAY[3,4,5,6])[comprehension],
     enjoyment     = (ARRAY[2,4,5])[enjoyment],
     listener_type = CASE listener_type WHEN 'teacher' THEN 'homeroom' ELSE listener_type END
   WHERE EXISTS (SELECT 1 FROM m)`,
];

/**
 * Returns { query(text, params) => rows[], one(text, params) => row|null, close() }.
 * @param {string|undefined} url  Postgres connection string; when empty, PGlite is used.
 * @param {{ dataDir?: string }} opts  PGlite directory (omit for in-memory).
 */
export async function createDb(url, { dataDir } = {}) {
  let query, close;
  if (url) {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    query = (text, params = []) => sql.query(text, params);
    close = async () => {};
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = new PGlite(dataDir);
    query = async (text, params = []) => (await pg.query(text, params)).rows;
    close = () => pg.close();
  }
  for (const stmt of SCHEMA_FOR_TESTS) await query(stmt);
  return { query, one: async (t, p) => (await query(t, p))[0] ?? null, close };
}
