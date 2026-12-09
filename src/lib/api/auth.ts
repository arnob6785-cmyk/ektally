import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AppUser } from '../../types';
import { auth, googleAuthProvider } from '../firebase';
import { apiFetch, setAuthTokenProvider, setInMemorySessionToken } from './client';

type AuthListener = (session: { user: AppUser | null; isAdmin: boolean }) => void;

const authListeners = new Set<AuthListener>();
let currentSession: { user: AppUser | null; isAdmin: boolean } = {
  user: null,
  isAdmin: false,
};

setAuthTokenProvider(async () => {
  const current = auth.currentUser;
  if (!current) return null;
  return current.getIdToken();
});

export function toAppUser(fbUser: User): AppUser {
  return {
    uid: fbUser.uid,
    email: fbUser.email,
    displayName: fbUser.displayName,
    photoURL: fbUser.photoURL,
    emailVerified: fbUser.emailVerified,
    authProvider: 'google',
  };
}

export function getCurrentAuthUser(): AppUser | null {
  return currentSession.user;
}

export function emitAuthSession(next: { user: AppUser | null; isAdmin: boolean }): void {
  currentSession = next;
  for (const listener of authListeners) {
    listener(next);
  }
}

export function subscribeAuthSession(listener: AuthListener): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function subscribeFirebaseAuthState(
  onUser: (user: AppUser | null) => void | Promise<void>
): () => void {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      await onUser(null);
      return;
    }
    try {
      const token = await fbUser.getIdToken();
      setInMemorySessionToken(token);
      await onUser(toAppUser(fbUser));
    } catch {
      setInMemorySessionToken(null);
      await onUser(null);
    }
  });
}

export async function fetchServerSession(): Promise<{ user: AppUser | null; isAdmin: boolean }> {
  try {
    const res = await apiFetch<{ user: AppUser | null; isAdmin: boolean }>('/api/auth/me');
    return {
      user: res.user || null,
      isAdmin: Boolean(res.isAdmin),
    };
  } catch {
    return { user: null, isAdmin: false };
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
  rememberMe = true
): Promise<{ user: AppUser; isAdmin: boolean }> {
  const res = await apiFetch<{ token: string; user: AppUser; isAdmin: boolean }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, rememberMe }),
  });
  setInMemorySessionToken(res.token);
  return { user: res.user, isAdmin: Boolean(res.isAdmin) };
}

export async function registerWithEmail(input: {
  displayName: string;
  businessName: string;
  email: string;
  password: string;
  confirmPassword: string;
}): Promise<{ user: AppUser; isAdmin: boolean }> {
  const res = await apiFetch<{ token: string; user: AppUser; isAdmin: boolean }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
  setInMemorySessionToken(res.token);
  return { user: res.user, isAdmin: Boolean(res.isAdmin) };
}

export async function changePasswordApi(input: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<void> {
  const res = await apiFetch<{ ok: boolean; token?: string }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (res.token) {
    setInMemorySessionToken(res.token);
  }
}

export async function signInWithGoogle(): Promise<AppUser> {
  const result = await signInWithPopup(auth, googleAuthProvider);
  const token = await result.user.getIdToken();
  setInMemorySessionToken(token);
  return toAppUser(result.user);
}

export async function signOutUser(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    await signOut(auth).catch(() => undefined);
  } finally {
    setInMemorySessionToken(null);
    emitAuthSession({ user: null, isAdmin: false });
  }
}
