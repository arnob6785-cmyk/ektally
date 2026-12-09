import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { AppUser, UserProfileData } from '../types';
import {
  changePasswordApi,
  emitAuthSession,
  fetchServerSession,
  getCurrentAuthUser,
  registerWithEmail as registerWithEmailApi,
  signInWithEmail as signInWithEmailApi,
  signInWithGoogle,
  signOutUser,
  subscribeAuthSession,
  subscribeFirebaseAuthState,
} from '../lib/api/auth';
import { ApiError } from '../lib/api/client';
import { dbService } from '../lib/api/db';
import { processAvatarImage } from '../lib/api/storage';

interface RegisterInput {
  displayName: string;
  businessName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

interface AuthContextValue {
  user: AppUser | null;
  userProfile: UserProfileData | null;
  profileDisplayName: string;
  profilePhotoUrl: string;
  canChangePassword: boolean;
  authLoading: boolean;
  verifyingTenant: boolean;
  isAuthorized: boolean;
  isAdmin: boolean;
  authError: string | null;
  loginWithEmail: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  registerWithEmail: (input: RegisterInput) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  updateMyProfile: (input: {
    displayName: string;
    photoFile?: File | null;
    photoUrl?: string;
  }) => Promise<void>;
  changeMyPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { language, t } = useLanguage();
  const [user, setUser] = useState<AppUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [verifyingTenant, setVerifyingTenant] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const pendingFreshLoginRef = useRef(false);
  const activeAuthProviderRef = useRef<'google' | 'password' | null>(null);

  const hydrateWorkspace = useCallback(
    async (
      nextUser: AppUser,
      recordLogin: boolean,
      businessName?: string
    ) => {
      setVerifyingTenant(true);
      try {
        const result = await dbService.bootstrapWorkspace(nextUser, {
          businessName,
          ownerName: nextUser.displayName || undefined,
          recordLogin,
        });
        activeAuthProviderRef.current = nextUser.authProvider || 'google';
        setUser(nextUser);
        setIsAuthorized(true);
        setIsAdmin(Boolean(result.isAdmin));
        emitAuthSession({ user: nextUser, isAdmin: Boolean(result.isAdmin) });
        setAuthError(null);
      } catch (err) {
        setIsAuthorized(false);
        setIsAdmin(false);
        setAuthError(
          err instanceof Error && err.message ? err.message : t.authErrors.initFailed
        );
      } finally {
        setVerifyingTenant(false);
        setAuthLoading(false);
      }
    },
    [t.authErrors.initFailed]
  );

  useEffect(() => {
    let active = true;
    let serverSessionChecked = false;

    const unsubSession = subscribeAuthSession((session) => {
      if (!active) return;
      if (!session.user) {
        activeAuthProviderRef.current = null;
        setUser(null);
        setUserProfile(null);
        setIsAuthorized(false);
        setIsAdmin(false);
        setVerifyingTenant(false);
        setAuthLoading(false);
      } else {
        activeAuthProviderRef.current = session.user.authProvider || null;
        setUser(session.user);
        setIsAdmin(session.isAdmin);
      }
    });

    const restoreCookieSession = async () => {
      const serverSession = await fetchServerSession();
      serverSessionChecked = true;
      if (!active) return;
      if (serverSession.user && serverSession.user.authProvider === 'password') {
        await hydrateWorkspace(serverSession.user, false);
        return;
      }
      if (!activeAuthProviderRef.current) {
        setAuthLoading(false);
      }
    };

    const unsubFirebase = subscribeFirebaseAuthState(async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        pendingFreshLoginRef.current = false;
        if (activeAuthProviderRef.current === 'password') {
          return;
        }
        if (!serverSessionChecked) {
          return;
        }
        setUser(null);
        setUserProfile(null);
        setIsAuthorized(false);
        setIsAdmin(false);
        setVerifyingTenant(false);
        setAuthLoading(false);
        return;
      }

      const isFreshLogin = pendingFreshLoginRef.current;
      pendingFreshLoginRef.current = false;
      await hydrateWorkspace(fbUser, isFreshLogin);
    });

    restoreCookieSession();

    return () => {
      active = false;
      unsubSession();
      unsubFirebase();
    };
  }, [hydrateWorkspace]);

  useEffect(() => {
    if (!user || !isAuthorized) {
      setUserProfile(null);
      return;
    }
    const unsub = dbService.subscribeUserProfile(
      user,
      (profile) => setUserProfile(profile),
      () => undefined
    );
    return () => unsub();
  }, [user, isAuthorized]);

  const mapAuthError = useCallback(
    (err: unknown, fallback: string): string => {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return language === 'bn'
          ? 'Google সাইন-ইন বাতিল করা হয়েছে।'
          : 'Google sign-in was cancelled.';
      }
      if (code === 'auth/popup-blocked') {
        return language === 'bn'
          ? 'ব্রাউজারে পপ-আপ ব্লক করা হয়েছে। অনুগ্রহ করে পপ-আপ অনুমতি দিন।'
          : 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
      }
      if (code === 'auth/unauthorized-domain') {
        return language === 'bn'
          ? 'এই ডোমেইনের জন্য Google সাইন-ইন অনুমোদিত নয়। অনুগ্রহ করে ইমেইল ও পাসওয়ার্ড দিয়ে Sign In অথবা Create Account ব্যবহার করুন।'
          : 'Google sign-in is not authorized for this preview domain. Please use Email & Password Sign In or Create Account above, or authorize this domain in your Firebase Console.';
      }
      if (code === 'auth/operation-not-allowed') {
        return t.authErrors.operationNotAllowed;
      }
      if (code === 'auth/email-already-in-use') {
        return t.authErrors.emailInUse;
      }
      if (code === 'auth/invalid-credential') {
        return t.authErrors.invalidCredential;
      }
      if (code === 'auth/too-many-requests') {
        return t.authErrors.tooManyRequests;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return language === 'bn'
          ? 'সার্ভারের সাথে সংযোগ করতে ইন্টারনেট সংযোগ প্রয়োজন।'
          : 'An internet connection is required to connect to your server.';
      }
      if (err instanceof ApiError && err.message) {
        return err.message;
      }
      return err instanceof Error && err.message ? err.message : fallback;
    },
    [language, t.authErrors.emailInUse, t.authErrors.invalidCredential, t.authErrors.tooManyRequests]
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string, rememberMe = true) => {
      setAuthError(null);
      try {
        const res = await signInWithEmailApi(email, password, rememberMe);
        await hydrateWorkspace(res.user, false);
      } catch (err) {
        dbService.clearSessionLoginMarker();
        setAuthError(mapAuthError(err, t.authErrors.signInFailed));
        throw err;
      }
    },
    [hydrateWorkspace, mapAuthError, t.authErrors.signInFailed]
  );

  const registerWithEmail = useCallback(
    async (input: RegisterInput) => {
      setAuthError(null);
      try {
        const res = await registerWithEmailApi(input);
        await hydrateWorkspace(res.user, false, input.businessName);
      } catch (err) {
        dbService.clearSessionLoginMarker();
        setAuthError(mapAuthError(err, t.authErrors.registerFailed));
        throw err;
      }
    },
    [hydrateWorkspace, mapAuthError, t.authErrors.registerFailed]
  );

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    pendingFreshLoginRef.current = true;
    try {
      await signInWithGoogle();
    } catch (err) {
      pendingFreshLoginRef.current = false;
      dbService.clearSessionLoginMarker();
      setAuthError(mapAuthError(err, t.authErrors.signInFailed));
      throw err;
    }
  }, [mapAuthError, t.authErrors.signInFailed]);

  const updateMyProfile = useCallback(
    async (input: { displayName: string; photoFile?: File | null; photoUrl?: string }) => {
      const currentUser = getCurrentAuthUser() || user;
      if (!currentUser) {
        throw new Error('You must be signed in to update your profile.');
      }
      const cleanName = input.displayName.trim().slice(0, 120);
      if (!cleanName) {
        throw new Error('Your name is required.');
      }

      let resolvedPhotoUrl =
        input.photoUrl !== undefined
          ? input.photoUrl
          : userProfile?.photoUrl ?? currentUser.photoURL ?? '';

      if (input.photoFile) {
        resolvedPhotoUrl = await processAvatarImage(input.photoFile);
      }

      resolvedPhotoUrl = (resolvedPhotoUrl || '').slice(0, 80000);

      await dbService.saveUserProfile(
        currentUser,
        { displayName: cleanName, photoUrl: resolvedPhotoUrl },
        Boolean(userProfile)
      );

      const updatedUser: AppUser = {
        ...currentUser,
        displayName: cleanName,
        photoURL: resolvedPhotoUrl,
      };
      setUser(updatedUser);
      emitAuthSession({ user: updatedUser, isAdmin });
      setUserProfile((prev) => ({
        id: currentUser.uid,
        userId: currentUser.uid,
        displayName: cleanName,
        photoUrl: resolvedPhotoUrl,
        createdAt: prev?.createdAt,
        updatedAt: prev?.updatedAt,
      }));
    },
    [isAdmin, user, userProfile]
  );

  const changeMyPassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (user?.authProvider !== 'password') {
        throw new Error(t.profile.providerNoPassword);
      }
      await changePasswordApi({
        currentPassword,
        newPassword,
        confirmPassword: newPassword,
      });
    },
    [t.profile.providerNoPassword, user?.authProvider]
  );

  const logout = useCallback(async () => {
    const currentUid = user?.uid;
    pendingFreshLoginRef.current = false;
    activeAuthProviderRef.current = null;
    setAuthError(null);
    setIsAdmin(false);
    setIsAuthorized(false);
    setUserProfile(null);
    dbService.clearSessionLoginMarker(currentUid);
    await signOutUser();
    setUser(null);
  }, [user?.uid]);

  const clearError = useCallback(() => setAuthError(null), []);

  const profileDisplayName =
    userProfile?.displayName?.trim() ||
    user?.displayName?.trim() ||
    user?.email?.split('@')[0]?.trim() ||
    t.nav.workspaceOwner;

  const profilePhotoUrl = userProfile?.photoUrl ?? user?.photoURL ?? '';

  return (
    <AuthContext.Provider
      value={{
        user,
        userProfile,
        profileDisplayName,
        profilePhotoUrl,
        canChangePassword: user?.authProvider === 'password',
        authLoading,
        verifyingTenant,
        isAuthorized,
        isAdmin,
        authError,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        updateMyProfile,
        changeMyPassword,
        logout,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
