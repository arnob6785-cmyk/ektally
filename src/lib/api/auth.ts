import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AppUser } from '../../types';
import { auth, googleAuthProvider } from '../firebase';
import { setAuthTokenProvider, setInMemorySessionToken } from './client';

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
      setInMemorySessionToken(null);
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

export async function signInWithGoogle(): Promise<AppUser> {
  const result = await signInWithPopup(auth, googleAuthProvider);
  const token = await result.user.getIdToken();
  setInMemorySessionToken(token);
  return toAppUser(result.user);
}

export async function signOutUser(): Promise<void> {
  try {
    await signOut(auth);
  } finally {
    setInMemorySessionToken(null);
    emitAuthSession({ user: null, isAdmin: false });
  }
}
