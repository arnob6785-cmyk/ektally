import type express from 'express';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { getOrCreateUser } from '../src/db/users.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  isAdmin: boolean;
  emailVerified: boolean;
}

export interface AuthedRequest extends express.Request {
  authUser?: AuthenticatedUser;
}

const DEFAULT_ADMIN_EMAILS = ['shihabahmmed700@gmail.com'];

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
  if (hasBearer || requestedWith === 'XMLHttpRequest') {
    next();
    return;
  }
  res.status(403).json({
    error: 'Missing required security header (X-Requested-With).',
  });
}

export async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || `${decoded.uid}@firebase.local`).trim();
    const adminFlag = isAdminEmail(email);

    const dbUser = await getOrCreateUser({
      uid: decoded.uid,
      email,
      displayName: decoded.name || '',
      photoUrl: decoded.picture || '',
      isAdmin: adminFlag,
    });

    (req as AuthedRequest).authUser = {
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      photoURL: dbUser.photoUrl,
      isAdmin: Boolean(dbUser.isAdmin || adminFlag),
      emailVerified: Boolean(decoded.email_verified ?? true),
    };
    next();
  } catch (err) {
    console.error('Error verifying Firebase ID token:', err);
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
