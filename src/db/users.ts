import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 254);
}

export async function getOrCreateUser(input: {
  uid: string;
  email: string;
  displayName?: string;
  photoUrl?: string;
  isAdmin?: boolean;
}) {
  try {
    const cleanEmail = normalizeAuthEmail(input.email);
    const cleanName = (
      input.displayName?.trim() ||
      cleanEmail.split('@')[0] ||
      'Owner'
    ).slice(0, 120);
    const cleanPhoto = (input.photoUrl || '').slice(0, 80000);
    const now = new Date();

    const result = await db
      .insert(users)
      .values({
        uid: input.uid,
        email: cleanEmail,
        displayName: cleanName,
        photoUrl: cleanPhoto,
        passwordHash: '',
        authProvider: 'google',
        isAdmin: Boolean(input.isAdmin),
        loginCount: 1,
        firstLoginAt: now,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          isAdmin: Boolean(input.isAdmin),
          updatedAt: now,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserByEmailInDb(email: string) {
  try {
    const cleanEmail = normalizeAuthEmail(email);
    if (!cleanEmail) return null;
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserByEmailInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserByUidInDb(uid: string) {
  try {
    const cleanUid = uid.trim();
    if (!cleanUid) return null;
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.uid, cleanUid))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserByUidInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createPasswordUserInDb(input: {
  email: string;
  displayName: string;
  passwordHash: string;
  isAdmin?: boolean;
}) {
  try {
    const cleanEmail = normalizeAuthEmail(input.email);
    const cleanName = (
      input.displayName.trim() ||
      cleanEmail.split('@')[0] ||
      'Owner'
    ).slice(0, 120);
    const uid = `usr_${crypto.randomUUID().replace(/-/g, '')}`;
    const now = new Date();

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: cleanName,
        photoUrl: '',
        passwordHash: input.passwordHash,
        authProvider: 'password',
        isAdmin: Boolean(input.isAdmin),
        loginCount: 1,
        firstLoginAt: now,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return created;
  } catch (error) {
    console.error('Database query failed in createPasswordUserInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserPasswordHashInDb(uid: string, passwordHash: string) {
  try {
    const now = new Date();
    const [updated] = await db
      .update(users)
      .set({
        passwordHash,
        authProvider: 'password',
        updatedAt: now,
      })
      .where(eq(users.uid, uid))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Database query failed in updateUserPasswordHashInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function recordUserLoginInDb(uid: string, incrementLoginCount = true) {
  try {
    const now = new Date();
    await db
      .update(users)
      .set({
        ...(incrementLoginCount
          ? {
              loginCount: sql`LEAST(1000000, ${users.loginCount} + 1)`,
              lastLoginAt: now,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(users.uid, uid));
  } catch (error) {
    console.error('Database query failed in recordUserLoginInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserProfileInDb(
  uid: string,
  displayName: string,
  photoUrl: string
) {
  try {
    const now = new Date();
    const [updated] = await db
      .update(users)
      .set({
        displayName: displayName.trim().slice(0, 120),
        photoUrl: photoUrl.slice(0, 80000),
        updatedAt: now,
      })
      .where(eq(users.uid, uid))
      .returning();

    return updated;
  } catch (error) {
    console.error('Database query failed in updateUserProfileInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listAllUsersInDb() {
  try {
    return await db.select().from(users);
  } catch (error) {
    console.error('Database query failed in listAllUsersInDb:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
