import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(input: {
  uid: string;
  email: string;
  displayName?: string;
  photoUrl?: string;
  isAdmin?: boolean;
}) {
  try {
    const cleanEmail = input.email.trim().slice(0, 254);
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
