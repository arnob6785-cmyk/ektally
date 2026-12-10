import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

interface DecodedIdToken {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
}

let cachedAuth: { verifyIdToken: (token: string) => Promise<DecodedIdToken> } | null = null;
let initAttempted = false;

export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken | null> {
  if (cachedAuth) {
    try {
      return await cachedAuth.verifyIdToken(token);
    } catch {
      return null;
    }
  }

  if (initAttempted) return null;
  initAttempted = true;

  try {
    const { getApps, initializeApp } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');

    if (!getApps().length) {
      initializeApp({
        projectId: firebaseConfig.projectId,
      });
    }

    cachedAuth = getAuth() as unknown as { verifyIdToken: (token: string) => Promise<DecodedIdToken> };
    return await cachedAuth.verifyIdToken(token);
  } catch (err) {
    console.warn('[EkTally Auth] firebase-admin not available or initialization failed:', err);
    return null;
  }
}
