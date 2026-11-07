import crypto from 'node:crypto';

const SESSION_TTL_S = 60 * 60 * 24 * 14; // 14 days

/** Unguessable secret for a student's parent link (192 bits, URL-safe, contains no student data). */
export function generateAccessToken() {
  return crypto.randomBytes(24).toString('base64url');
}

/** Id for a shared image (128 bits); deliberately unrelated to the parent-link token. */
export function generateShareId() {
  return crypto.randomBytes(16).toString('base64url');
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export async function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [sha256(token), userId, SESSION_TTL_S]);
  return { token, maxAge: SESSION_TTL_S };
}

export async function getSessionUser(db, token) {
  if (!token) return null;
  return db.one(`
    SELECT u.id, u.email, u.display_name, u.role
    FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
}

export async function destroySession(db, token) {
  if (token) await db.query('DELETE FROM auth_sessions WHERE token_hash = $1', [sha256(token)]);
}

export async function destroyUserSessions(db, userId) {
  await db.query('DELETE FROM auth_sessions WHERE user_id = $1', [userId]);
}

export const ROLES = ['owner', 'admin', 'teacher'];
export const isStaff = (user) => ROLES.includes(user?.role);
export const isAdmin = (user) => user?.role === 'owner' || user?.role === 'admin';

/** Brute-force protection stored in the database (works across serverless instances). */
export class RateLimiter {
  constructor(db, { prefix, maxAttempts, windowSeconds }) {
    Object.assign(this, { db, prefix, max: maxAttempts, window: windowSeconds });
  }
  async isBlocked(key) {
    const row = await this.db.one(
      `SELECT count FROM rate_limits WHERE key = $1 AND first_at > now() - make_interval(secs => $2)`,
      [`${this.prefix}:${key}`, this.window]);
    return !!row && row.count >= this.max;
  }
  async fail(key) {
    await this.db.query(`
      INSERT INTO rate_limits (key, count, first_at) VALUES ($1, 1, now())
      ON CONFLICT (key) DO UPDATE SET
        count    = CASE WHEN rate_limits.first_at > now() - make_interval(secs => $2) THEN rate_limits.count + 1 ELSE 1 END,
        first_at = CASE WHEN rate_limits.first_at > now() - make_interval(secs => $2) THEN rate_limits.first_at ELSE now() END`,
    [`${this.prefix}:${key}`, this.window]);
  }
  async reset(key) {
    await this.db.query('DELETE FROM rate_limits WHERE key = $1', [`${this.prefix}:${key}`]);
  }
}

/** Housekeeping: drop expired sessions and stale rate-limit rows. */
export async function cleanup(db) {
  await db.query('DELETE FROM auth_sessions WHERE expires_at < now()');
  await db.query(`DELETE FROM rate_limits WHERE first_at < now() - interval '1 day'`);
  await db.query(`DELETE FROM share_images WHERE created_at < now() - interval '180 days'`);
}
