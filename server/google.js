// "Sign in with Google" – server-side OAuth 2.0 authorization-code flow with PKCE.
// No Google script runs in the page; the browser is redirected to Google and back.
import crypto from 'node:crypto';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export function newOAuthState() {
  const state = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { state, verifier, challenge };
}

export function authorizationUrl({ clientId, redirectUri, state, challenge }) {
  const u = new URL(AUTH_URL);
  u.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return u.toString();
}

/**
 * Exchanges the authorization code for an ID token and returns the verified identity.
 * The ID token comes straight from Google's token endpoint over TLS, so (per OpenID Connect Core 3.1.3.7)
 * its claims can be validated without checking the signature.
 */
export async function exchangeCode({ code, verifier, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
      grant_type: 'authorization_code', code_verifier: verifier,
    }).toString(),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const { id_token: idToken } = await res.json();
  if (!idToken) throw new Error('Google did not return an ID token');

  const claims = JSON.parse(Buffer.from(idToken.split('.')[1] || '', 'base64url').toString('utf8'));
  if (claims.aud !== clientId) throw new Error('ID token audience mismatch');
  if (!ISSUERS.includes(claims.iss)) throw new Error('ID token issuer mismatch');
  if (!claims.exp || claims.exp * 1000 < Date.now()) throw new Error('ID token expired');
  if (!claims.email || claims.email_verified !== true) throw new Error('Email not verified by Google');
  return { sub: String(claims.sub), email: String(claims.email).toLowerCase(), name: claims.name || null };
}
