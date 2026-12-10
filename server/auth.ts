import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { verifyFirebaseIdToken } from '../src/lib/firebase-admin.ts';
import { getOrCreateUser, getUserByUidInDb, normalizeAuthEmail } from '../src/db/users.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  isAdmin: boolean;
  emailVerified: boolean;
  authProvider: 'google' | 'password';
}

export interface AuthedRequest extends express.Request {
  authUser?: AuthenticatedUser;
}

const DEFAULT_ADMIN_EMAILS = ['shihabahmmed700@gmail.com'];
const SESSION_COOKIE_NAME = 'ektally_session';
const TOKEN_PREFIX = 'ekt1.';

declare global {
  var _ektallySessionSecret: string | undefined;
  var _ektallyRateLimitMap: Map<string, { count: number; resetAt: number }> | undefined;
  var _ektallyLoginFailMap: Map<string, { count: number; lockedUntil: number; resetAt: number }> | undefined;
}

function getSessionSigningSecret(): string {
  const envSecret = (process.env.AUTH_SESSION_SECRET || process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;
  if (!global._ektallySessionSecret) {
    const rawDataDir = (process.env.DATA_DIR || '').trim();
    const dataDir = rawDataDir ? path.resolve(rawDataDir) : path.resolve(process.cwd(), 'data');
    const secretFile = path.join(dataDir, '.session_secret');
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(secretFile)) {
        const stored = fs.readFileSync(secretFile, 'utf8').trim();
        if (stored.length >= 32) {
          global._ektallySessionSecret = stored;
          return stored;
        }
      }
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
      global._ektallySessionSecret = generated;
    } catch {
      global._ektallySessionSecret = crypto.randomBytes(32).toString('hex');
    }
  }
  return global._ektallySessionSecret;
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const configured = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const allowed = configured.length > 0 ? configured : DEFAULT_ADMIN_EMAILS;
  return allowed.includes(email.trim().toLowerCase());
}

export function isSafeId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function assertSafeId(id: string, label = 'identifier'): string {
  const clean = String(id || '').trim();
  if (!isSafeId(clean)) {
    throw new Error(`Invalid ${label}.`);
  }
  return clean;
}

// =========================================================================
// Scrypt Password Hashing & Timing-Safe Verification
// =========================================================================

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6) return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
    return false;
  }
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, expectedBuf.length, { N: n, r, p }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

// =========================================================================
// Signed Session Tokens (HMAC-SHA256) & Partitioned HttpOnly Cookie
// =========================================================================

interface SessionTokenPayload {
  uid: string;
  email: string;
  iat: number;
  exp: number;
}

export function signSessionToken(
  input: { uid: string; email: string },
  ttlSeconds = 60 * 60 * 12
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    uid: input.uid,
    email: normalizeAuthEmail(input.email),
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${TOKEN_PREFIX}${encodedPayload}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const rest = token.slice(TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0) return null;
  const encodedPayload = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SessionTokenPayload>;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !parsed.uid ||
      !parsed.email ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowSec
    ) {
      return null;
    }
    return parsed as SessionTokenPayload;
  } catch {
    return null;
  }
}

function isHttpsRequest(req: express.Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || forwardedProto.includes('https');
}

export function setSessionCookie(
  res: express.Response,
  req: express.Request,
  token: string,
  maxAgeSeconds: number
): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.max(60, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: express.Response, req: express.Request): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function parseSessionCookie(req: express.Request): string | null {
  const raw = String(req.headers.cookie || '');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

// =========================================================================
// Rate Limiting & Brute-Force Lockout
// =========================================================================

const rateLimitMap = (global._ektallyRateLimitMap ??= new Map());
const loginFailMap = (global._ektallyLoginFailMap ??= new Map());

export function getClientIp(req: express.Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
  return fwd || req.ip || req.socket?.remoteAddress || 'unknown';
}

export function checkAuthRateLimit(
  key: string,
  maxRequests = 25,
  windowMs = 15 * 60 * 1000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function isLoginLocked(ip: string, email: string): { locked: boolean; retryAfterSec: number } {
  const key = `${ip}::${normalizeAuthEmail(email)}`;
  const now = Date.now();
  const entry = loginFailMap.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
    };
  }
  if (entry.resetAt <= now) {
    loginFailMap.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedLoginAttempt(ip: string, email: string): void {
  const key = `${ip}::${normalizeAuthEmail(email)}`;
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginFailMap.get(key);
  if (!entry || entry.resetAt <= now) {
    loginFailMap.set(key, { count: 1, lockedUntil: 0, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
  if (entry.count >= 8) {
    entry.lockedUntil = now + 10 * 60 * 1000;
  }
}

export function clearFailedLoginAttempts(ip: string, email: string): void {
  loginFailMap.delete(`${ip}::${normalizeAuthEmail(email)}`);
}

// =========================================================================
// CSRF, Origin Verification & Auth Middleware
// =========================================================================

export function enforceCsrfHeader(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const hasBearer = String(req.headers.authorization || '')
    .toLowerCase()
    .startsWith('bearer ');
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();

  if (hasBearer) {
    next();
    return;
  }

  if (requestedWith !== 'XMLHttpRequest') {
    res.status(403).json({
      error: 'Missing required security header (X-Requested-With).',
    });
    return;
  }

  const origin = String(req.headers.origin || '').trim();
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();

  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== expectedHost) {
        res.status(403).json({ error: 'Cross-origin mutation rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
  }

  next();
}

export async function resolveAuthUserFromRequest(
  req: express.Request
): Promise<AuthenticatedUser | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const cookieToken = parseSessionCookie(req) || '';
  const token = bearerToken || cookieToken;

  if (!token) return null;

  if (token.startsWith(TOKEN_PREFIX)) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const dbUser = await getUserByUidInDb(payload.uid);
    if (!dbUser) return null;
    const adminFlag = Boolean(dbUser.isAdmin || isAdminEmail(dbUser.email));
    return {
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      photoURL: dbUser.photoUrl,
      isAdmin: adminFlag,
      emailVerified: true,
      authProvider: dbUser.authProvider === 'password' ? 'password' : 'google',
    };
  }

  const decoded = await verifyFirebaseIdToken(token);
  if (!decoded) return null;

  const email = normalizeAuthEmail(decoded.email || `${decoded.uid}@firebase.local`);
  const adminFlag = isAdminEmail(email);

  const dbUser = await getOrCreateUser({
    uid: decoded.uid,
    email,
    displayName: decoded.name || '',
    photoUrl: decoded.picture || '',
    isAdmin: adminFlag,
  });

  return {
    uid: dbUser.uid,
    email: dbUser.email,
    displayName: dbUser.displayName,
    photoURL: dbUser.photoUrl,
    isAdmin: Boolean(dbUser.isAdmin || adminFlag),
    emailVerified: Boolean(decoded.email_verified ?? true),
    authProvider: dbUser.passwordHash ? 'password' : 'google',
  };
}

export async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  try {
    const authed = await resolveAuthUserFromRequest(req);
    if (!authed) {
      res.status(401).json({ error: 'Unauthorized: Missing or invalid session.' });
      return;
    }
    (req as AuthedRequest).authUser = authed;
    next();
  } catch (err) {
    console.error('Error verifying authentication:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
}

export function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const authed = (req as AuthedRequest).authUser;
  if (!authed) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!authed.isAdmin) {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  next();
}
