import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  businesses,
  businessPartners,
  courierIntegrations,
  customerReceipts,
  customers,
  expenseCategories,
  expenseReceipts,
  expenses,
  pathaoParcels,
  personalLoans,
  type ProductCategoryAttributes,
  type ProductColorVariant,
  productPhotos,
  products,
  productStockLogs,
  receiptTemplates,
  type StockDeductedItem,
  type StoredCustomerOrderItem,
  type StoredReceiptLineItem,
  users,
  userSettings,
  websiteIntegrations,
} from './schema.ts';

export const BUSINESS_EXPENSE_CATEGORIES: Record<string, string> = {
  facebook_ads: 'Facebook & Meta Ads',
  marketing_promo: 'Marketing & Influencers',
  photoshoot_model: 'Photoshoot & Model Costs',
  operations_packaging: 'Packaging & Courier',
  raw_materials: 'Raw Materials & Stock',
  rent_utilities: 'Rent & Office Utilities',
};

export const PERSONAL_EXPENSE_CATEGORIES: Record<string, string> = {
  groceries_bazaar: 'Groceries & Bazaar',
  bills_utilities: 'Bills & Utilities',
  transportation: 'Transportation & CNG/Uber',
  personal_shopping: 'Personal Shopping',
  family_health: 'Family & Healthcare',
  dining_out: 'Dining & Tea/Coffee',
};

export function generateServerId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'id';
  return `${cleanPrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function wrapDbError(label: string, error: unknown): never {
  console.error(`Database query failed (${label}):`, error);
  throw new Error('Database query failed. Please try again later.', { cause: error });
}

export async function appendActivityLogInDb(entry: {
  userId: string;
  actorEmail: string;
  businessId?: string;
  mode: 'business' | 'personal';
  action: string;
  summary: string;
  entityType: string;
  entityId: string;
  amount: number;
  currency: 'BDT' | 'USD';
}) {
  try {
    const id = generateServerId('log');
    await db.insert(activityLogs).values({
      id,
      userId: entry.userId,
      actorEmail: (entry.actorEmail || 'user@ektally.local').slice(0, 254),
      businessId: (entry.mode === 'business' ? entry.businessId || '' : '').slice(0, 128),
      mode: entry.mode,
      action: entry.action,
      summary: entry.summary.trim().slice(0, 240) || 'Updated record',
      entityType: entry.entityType,
      entityId: entry.entityId,
      amount: Math.max(0, Math.min(999999999, Math.round((Number(entry.amount) || 0) * 100) / 100)),
      currency: entry.currency,
      createdAt: new Date(),
    });
    return await listActivityLogsInDb(entry.userId);
  } catch (error) {
    wrapDbError('appendActivityLogInDb', error);
  }
}

export async function listActivityLogsInDb(uid: string) {
  try {
    return await db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.userId, uid))
      .orderBy(desc(activityLogs.createdAt))
      .limit(200);
  } catch (error) {
    wrapDbError('listActivityLogsInDb', error);
  }
}

export async function ensureWorkspaceDefaultsInDb(
  user: { uid: string; email: string; displayName: string },
  defaults?: { businessName?: string; ownerName?: string }
) {
  try {
    const now = new Date();
    const existingSettingsRows = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, user.uid))
      .limit(1);

    let settingsRow = existingSettingsRows[0];
    if (!settingsRow) {
      const bizName = (defaults?.businessName?.trim() || 'EkTally').slice(0, 140);
      const ownerName = (
        defaults?.ownerName?.trim() ||
        user.displayName?.trim() ||
        user.email.split('@')[0] ||
        'Owner'
      ).slice(0, 120);

      const inserted = await db
        .insert(userSettings)
        .values({
          id: user.uid,
          userId: user.uid,
          businessName: bizName,
          ownerName,
          currencyCode: 'BDT',
          currencySymbol: '৳',
          lowStockThreshold: 5,
          usdToBdtRate: 120,
          personalMonthlyBudget: 35000,
          address: 'Dhaka, Bangladesh',
          phone: '',
          businessesCleared: false,
          categoriesSeeded: false,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      settingsRow =
        inserted[0] ||
        (
          await db
            .select()
            .from(userSettings)
            .where(eq(userSettings.userId, user.uid))
            .limit(1)
        )[0];
    }

    const existingBusinesses = await db
      .select()
      .from(businesses)
      .where(eq(businesses.userId, user.uid));

    if (existingBusinesses.length === 0 && !settingsRow.businessesCleared) {
      const bizName = (
        defaults?.businessName?.trim() ||
        settingsRow.businessName?.trim() ||
        'EkTally'
      ).slice(0, 140);

      await db
        .insert(businesses)
        .values({
          id: `biz_default_${user.uid}`.slice(0, 128),
          userId: user.uid,
          name: bizName,
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    if (!settingsRow.categoriesSeeded) {
      const existingCats = await db
        .select()
        .from(expenseCategories)
        .where(eq(expenseCategories.userId, user.uid));
      const existingKeys = new Set(existingCats.map((c) => `${c.mode}:${c.key}`));
      const toInsert: Array<typeof expenseCategories.$inferInsert> = [];

      for (const [key, label] of Object.entries(BUSINESS_EXPENSE_CATEGORIES)) {
        if (existingKeys.has(`business:${key}`)) continue;
        toInsert.push({
          id: `${user.uid}_business_${key}`.slice(0, 128),
          userId: user.uid,
          mode: 'business',
          key,
          label,
          photoUrl: '',
          quantity: 0,
          unitPrice: 0,
          createdAt: now,
          updatedAt: now,
        });
      }
      for (const [key, label] of Object.entries(PERSONAL_EXPENSE_CATEGORIES)) {
        if (existingKeys.has(`personal:${key}`)) continue;
        toInsert.push({
          id: `${user.uid}_personal_${key}`.slice(0, 128),
          userId: user.uid,
          mode: 'personal',
          key,
          label,
          photoUrl: '',
          quantity: 0,
          unitPrice: 0,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (toInsert.length > 0) {
        await db.insert(expenseCategories).values(toInsert).onConflictDoNothing();
      }
      await db
        .update(userSettings)
        .set({ categoriesSeeded: true, updatedAt: now })
        .where(eq(userSettings.userId, user.uid));
    }

    return await getWorkspaceSnapshotInDb(user.uid);
  } catch (error) {
    wrapDbError('ensureWorkspaceDefaultsInDb', error);
  }
}

export function sanitizeCourierIntegrationRow(row: typeof courierIntegrations.$inferSelect) {
  const secretSource = row.apiKey || row.clientSecret || row.password || '';
  const tail = secretSource.length >= 4 ? `••••${secretSource.slice(-4)}` : secretSource ? '••••' : '';
  return {
    id: row.id,
    userId: row.userId,
    businessId: row.businessId,
    provider: row.provider,
    label: row.label,
    isDefault: row.isDefault,
    isActive: row.isActive,
    environment: row.environment,
    baseUrl: row.baseUrl,
    merchantId: row.merchantId,
    storeId: row.storeId,
    storeName: row.storeName,
    clientId: row.clientId,
    username: row.username,
    hasClientSecret: Boolean(row.clientSecret),
    hasPassword: Boolean(row.password),
    hasApiKey: Boolean(row.apiKey),
    hasApiSecret: Boolean(row.apiSecret),
    maskedKeyTail: tail,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function sanitizeWebsiteIntegrationRow(row: typeof websiteIntegrations.$inferSelect) {
  return {
    id: row.id,
    userId: row.userId,
    businessId: row.businessId,
    name: row.name,
    platform: row.platform,
    websiteUrl: row.websiteUrl,
    webhookTokenPreview: row.webhookTokenPreview,
    autoApprove: row.autoApprove,
    isActive: row.isActive,
    orderCount: row.orderCount,
    lastOrderAt: row.lastOrderAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getWorkspaceSnapshotInDb(uid: string) {
  try {
    const [
      userRows,
      settingsRows,
      templateRows,
      bizRows,
      catRows,
      expRows,
      prodRows,
      stockLogRows,
      custRows,
      partnerRows,
      loanRows,
      parcelRows,
      courierRows,
      receiptRows,
      websiteRows,
      logRows,
    ] = await Promise.all([
      db.select().from(users).where(eq(users.uid, uid)).limit(1),
      db.select().from(userSettings).where(eq(userSettings.userId, uid)).limit(1),
      db.select().from(receiptTemplates).where(eq(receiptTemplates.userId, uid)).limit(1),
      db.select().from(businesses).where(eq(businesses.userId, uid)),
      db.select().from(expenseCategories).where(eq(expenseCategories.userId, uid)),
      db.select().from(expenses).where(eq(expenses.userId, uid)),
      db.select().from(products).where(eq(products.userId, uid)),
      db
        .select()
        .from(productStockLogs)
        .where(eq(productStockLogs.userId, uid))
        .orderBy(desc(productStockLogs.createdAt))
        .limit(300),
      db.select().from(customers).where(eq(customers.userId, uid)),
      db.select().from(businessPartners).where(eq(businessPartners.userId, uid)),
      db.select().from(personalLoans).where(eq(personalLoans.userId, uid)),
      db.select().from(pathaoParcels).where(eq(pathaoParcels.userId, uid)),
      db.select().from(courierIntegrations).where(eq(courierIntegrations.userId, uid)),
      db.select().from(customerReceipts).where(eq(customerReceipts.userId, uid)),
      db.select().from(websiteIntegrations).where(eq(websiteIntegrations.userId, uid)),
      db
        .select()
        .from(activityLogs)
        .where(eq(activityLogs.userId, uid))
        .orderBy(desc(activityLogs.createdAt))
        .limit(200),
    ]);

    const userRow = userRows[0];
    const profile = userRow
      ? {
          id: userRow.uid,
          userId: userRow.uid,
          displayName: userRow.displayName,
          photoUrl: userRow.photoUrl,
          createdAt: userRow.createdAt,
          updatedAt: userRow.updatedAt,
        }
      : null;

    return {
      settings: settingsRows[0] ?? null,
      profile,
      receiptTemplate: templateRows[0] ?? null,
      businesses: bizRows,
      expenseCategories: catRows,
      expenses: expRows,
      products: prodRows,
      productStockLogs: stockLogRows,
      customers: custRows,
      businessPartners: partnerRows,
      personalLoans: loanRows,
      pathaoParcels: parcelRows,
      courierIntegrations: courierRows.map(sanitizeCourierIntegrationRow),
      customerReceipts: receiptRows,
      websiteIntegrations: websiteRows.map(sanitizeWebsiteIntegrationRow),
      activityLogs: logRows,
    };
  } catch (error) {
    wrapDbError('getWorkspaceSnapshotInDb', error);
  }
}

export async function listBusinessesInDb(uid: string) {
  try {
    return await db.select().from(businesses).where(eq(businesses.userId, uid));
  } catch (error) {
    wrapDbError('listBusinessesInDb', error);
  }
}

export async function createBusinessInDb(uid: string, name: string) {
  try {
    const cleanName = name.trim().slice(0, 140);
    const existingList = await db.select().from(businesses).where(eq(businesses.userId, uid));
    if (existingList.some((b) => b.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      const err = new Error('A business with this name already exists.') as Error & { status?: number };
      err.status = 409;
      throw err;
    }

    const now = new Date();
    const [created] = await db
      .insert(businesses)
      .values({
        id: generateServerId('biz'),
        userId: uid,
        name: cleanName,
        isDefault: existingList.length === 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const [settingsRow] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, uid))
      .limit(1);

    let updatedSettings = settingsRow ?? null;
    if (settingsRow?.businessesCleared) {
      const [s] = await db
        .update(userSettings)
        .set({ businessName: cleanName, businessesCleared: false, updatedAt: now })
        .where(eq(userSettings.userId, uid))
        .returning();
      updatedSettings = s ?? updatedSettings;
    }

    const nextBusinesses = await listBusinessesInDb(uid);
    return { created, businesses: nextBusinesses, settings: updatedSettings };
  } catch (error) {
    if ((error as { status?: number })?.status) throw error;
    wrapDbError('createBusinessInDb', error);
  }
}

export async function renameBusinessInDb(uid: string, bizId: string, name: string) {
  try {
    const cleanName = name.trim().slice(0, 140);
    const existingList = await db.select().from(businesses).where(eq(businesses.userId, uid));
    const target = existingList.find((b) => b.id === bizId);
    if (!target) {
      const err = new Error('Business not found.') as Error & { status?: number };
      err.status = 404;
      throw err;
    }
    if (
      existingList.some(
        (b) => b.id !== bizId && b.name.trim().toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      const err = new Error('A business with this name already exists.') as Error & { status?: number };
      err.status = 409;
      throw err;
    }

    const now = new Date();
    await db
      .update(businesses)
      .set({ name: cleanName, updatedAt: now })
      .where(and(eq(businesses.id, bizId), eq(businesses.userId, uid)));

    if (target.isDefault) {
      await db
        .update(userSettings)
        .set({ businessName: cleanName, updatedAt: now })
        .where(eq(userSettings.userId, uid));
    }

    const [nextBusinesses, settingsRows] = await Promise.all([
      listBusinessesInDb(uid),
      db.select().from(userSettings).where(eq(userSettings.userId, uid)).limit(1),
    ]);
    return { businesses: nextBusinesses, settings: settingsRows[0] ?? null };
  } catch (error) {
    if ((error as { status?: number })?.status) throw error;
    wrapDbError('renameBusinessInDb', error);
  }
}

export async function deleteBusinessInDb(uid: string, bizId: string) {
  try {
    const existingList = await db.select().from(businesses).where(eq(businesses.userId, uid));
    const target = existingList.find((b) => b.id === bizId);
    if (!target) {
      const [settingsRows] = await Promise.all([
        db.select().from(userSettings).where(eq(userSettings.userId, uid)).limit(1),
      ]);
      return { businesses: existingList, settings: settingsRows[0] ?? null };
    }

    const now = new Date();
    await db
      .delete(businesses)
      .where(and(eq(businesses.id, bizId), eq(businesses.userId, uid)));

    const remaining = await listBusinessesInDb(uid);
    const nextName = (remaining[0]?.name || 'EkTally').trim().slice(0, 140) || 'EkTally';
    const [settingsRow] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, uid))
      .limit(1);

    let nextSettings = settingsRow ?? null;
    if (
      settingsRow &&
      (target.isDefault || settingsRow.businessName === target.name || remaining.length === 0)
    ) {
      const [updated] = await db
        .update(userSettings)
        .set({
          businessName: nextName,
          businessesCleared: remaining.length === 0,
          updatedAt: now,
        })
        .where(eq(userSettings.userId, uid))
        .returning();
      nextSettings = updated ?? nextSettings;
    } else if (remaining.length === 0) {
      await db
        .update(userSettings)
        .set({ businessesCleared: true, updatedAt: now })
        .where(eq(userSettings.userId, uid));
    }

    return { businesses: remaining, settings: nextSettings };
  } catch (error) {
    wrapDbError('deleteBusinessInDb', error);
  }
}

export async function listExpenseCategoriesInDb(uid: string) {
  try {
    return await db.select().from(expenseCategories).where(eq(expenseCategories.userId, uid));
  } catch (error) {
    wrapDbError('listExpenseCategoriesInDb', error);
  }
}

export async function createExpenseCategoryInDb(input: {
  uid: string;
  mode: 'business' | 'personal';
  key: string;
  label: string;
  photoUrl: string;
  quantity: number;
  unitPrice: number;
}) {
  try {
    const now = new Date();
    const [category] = await db
      .insert(expenseCategories)
      .values({
        id: generateServerId('cat'),
        userId: input.uid,
        mode: input.mode,
        key: input.key,
        label: input.label,
        photoUrl: input.photoUrl,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await db
      .update(userSettings)
      .set({ categoriesSeeded: true, updatedAt: now })
      .where(eq(userSettings.userId, input.uid));

    const all = await listExpenseCategoriesInDb(input.uid);
    return { category, expenseCategories: all };
  } catch (error) {
    wrapDbError('createExpenseCategoryInDb', error);
  }
}

export async function updateExpenseCategoryInDb(
  uid: string,
  catId: string,
  updates: { label?: string; photoUrl?: string; quantity?: number; unitPrice?: number }
) {
  try {
    await db
      .update(expenseCategories)
      .set({
        ...(updates.label !== undefined ? { label: updates.label } : {}),
        ...(updates.photoUrl !== undefined ? { photoUrl: updates.photoUrl } : {}),
        ...(updates.quantity !== undefined ? { quantity: updates.quantity } : {}),
        ...(updates.unitPrice !== undefined ? { unitPrice: updates.unitPrice } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(expenseCategories.id, catId), eq(expenseCategories.userId, uid)));

    return await listExpenseCategoriesInDb(uid);
  } catch (error) {
    wrapDbError('updateExpenseCategoryInDb', error);
  }
}

export async function deleteExpenseCategoryInDb(uid: string, catId: string) {
  try {
    await db
      .delete(expenseCategories)
      .where(and(eq(expenseCategories.id, catId), eq(expenseCategories.userId, uid)));
    return await listExpenseCategoriesInDb(uid);
  } catch (error) {
    wrapDbError('deleteExpenseCategoryInDb', error);
  }
}

export async function restoreDefaultExpenseCategoriesInDb(
  uid: string,
  mode: 'business' | 'personal'
) {
  try {
    const defaults = mode === 'business' ? BUSINESS_EXPENSE_CATEGORIES : PERSONAL_EXPENSE_CATEGORIES;
    const existing = await db
      .select()
      .from(expenseCategories)
      .where(and(eq(expenseCategories.userId, uid), eq(expenseCategories.mode, mode)));
    const existingKeys = new Set(existing.map((c) => c.key));
    const now = new Date();
    const toInsert: Array<typeof expenseCategories.$inferInsert> = [];

    for (const [key, label] of Object.entries(defaults)) {
      if (existingKeys.has(key)) continue;
      toInsert.push({
        id: `${uid}_${mode}_${key}`.slice(0, 128),
        userId: uid,
        mode,
        key,
        label,
        photoUrl: '',
        quantity: 0,
        unitPrice: 0,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (toInsert.length > 0) {
      await db.insert(expenseCategories).values(toInsert).onConflictDoNothing();
    }
    await db
      .update(userSettings)
      .set({ categoriesSeeded: true, updatedAt: now })
      .where(eq(userSettings.userId, uid));

    return await listExpenseCategoriesInDb(uid);
  } catch (error) {
    wrapDbError('restoreDefaultExpenseCategoriesInDb', error);
  }
}

export async function listExpensesInDb(uid: string) {
  try {
    return await db.select().from(expenses).where(eq(expenses.userId, uid));
  } catch (error) {
    wrapDbError('listExpensesInDb', error);
  }
}

export async function getExpenseByIdInDb(uid: string, expenseId: string) {
  try {
    const rows = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.id, expenseId), eq(expenses.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getExpenseByIdInDb', error);
  }
}

export async function listExpenseReceiptsInDb(uid: string, expenseId: string) {
  try {
    return await db
      .select()
      .from(expenseReceipts)
      .where(and(eq(expenseReceipts.expenseId, expenseId), eq(expenseReceipts.userId, uid)));
  } catch (error) {
    wrapDbError('listExpenseReceiptsInDb', error);
  }
}

export async function upsertExpenseWithReceiptsInDb(input: {
  expenseRow: typeof expenses.$inferInsert;
  isUpdate: boolean;
  newReceipts: Array<typeof expenseReceipts.$inferInsert>;
  removedReceiptIds: string[];
}) {
  try {
    const { expenseRow, isUpdate, newReceipts, removedReceiptIds } = input;
    if (isUpdate) {
      await db
        .update(expenses)
        .set({ ...expenseRow, createdAt: undefined })
        .where(and(eq(expenses.id, expenseRow.id), eq(expenses.userId, expenseRow.userId)));
    } else {
      await db.insert(expenses).values(expenseRow);
    }

    for (const rid of removedReceiptIds) {
      await db
        .delete(expenseReceipts)
        .where(and(eq(expenseReceipts.id, rid), eq(expenseReceipts.userId, expenseRow.userId)));
    }

    if (newReceipts.length > 0) {
      await db.insert(expenseReceipts).values(newReceipts);
    }

    return await listExpensesInDb(expenseRow.userId);
  } catch (error) {
    wrapDbError('upsertExpenseWithReceiptsInDb', error);
  }
}

export async function updateExpensePaymentInDb(
  uid: string,
  expenseId: string,
  payment: { paidAmount: number; dueAmount: number; paymentStatus: 'paid' | 'partial' | 'due' }
) {
  try {
    await db
      .update(expenses)
      .set({
        paidAmount: payment.paidAmount,
        dueAmount: payment.dueAmount,
        paymentStatus: payment.paymentStatus,
        updatedAt: new Date(),
      })
      .where(and(eq(expenses.id, expenseId), eq(expenses.userId, uid)));

    return await listExpensesInDb(uid);
  } catch (error) {
    wrapDbError('updateExpensePaymentInDb', error);
  }
}

export async function deleteExpenseInDb(uid: string, expenseId: string) {
  try {
    await db.delete(expenses).where(and(eq(expenses.id, expenseId), eq(expenses.userId, uid)));
    return await listExpensesInDb(uid);
  } catch (error) {
    wrapDbError('deleteExpenseInDb', error);
  }
}

export async function listProductsInDb(uid: string) {
  try {
    return await db.select().from(products).where(eq(products.userId, uid));
  } catch (error) {
    wrapDbError('listProductsInDb', error);
  }
}

export async function getProductByIdInDb(uid: string, productId: string) {
  try {
    const rows = await db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), eq(products.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getProductByIdInDb', error);
  }
}

export async function listProductPhotosInDb(uid: string, productId: string) {
  try {
    return await db
      .select()
      .from(productPhotos)
      .where(and(eq(productPhotos.productId, productId), eq(productPhotos.userId, uid)));
  } catch (error) {
    wrapDbError('listProductPhotosInDb', error);
  }
}

export async function upsertProductWithPhotosInDb(input: {
  productRow: typeof products.$inferInsert;
  isUpdate: boolean;
  newPhotos: Array<typeof productPhotos.$inferInsert>;
  captionUpdates: Array<{ id: string; caption: string }>;
  removedPhotoIds: string[];
}) {
  try {
    const { productRow, isUpdate, newPhotos, captionUpdates, removedPhotoIds } = input;
    if (isUpdate) {
      await db
        .update(products)
        .set({ ...productRow, createdAt: undefined })
        .where(and(eq(products.id, productRow.id), eq(products.userId, productRow.userId)));
    } else {
      await db.insert(products).values(productRow);
    }

    for (const pid of removedPhotoIds) {
      await db
        .delete(productPhotos)
        .where(and(eq(productPhotos.id, pid), eq(productPhotos.userId, productRow.userId)));
    }

    for (const upd of captionUpdates) {
      await db
        .update(productPhotos)
        .set({ caption: upd.caption, updatedAt: new Date() })
        .where(and(eq(productPhotos.id, upd.id), eq(productPhotos.userId, productRow.userId)));
    }

    if (newPhotos.length > 0) {
      await db.insert(productPhotos).values(newPhotos);
    }

    return await listProductsInDb(productRow.userId);
  } catch (error) {
    wrapDbError('upsertProductWithPhotosInDb', error);
  }
}

export async function listProductStockLogsInDb(uid: string) {
  try {
    return await db
      .select()
      .from(productStockLogs)
      .where(eq(productStockLogs.userId, uid))
      .orderBy(desc(productStockLogs.createdAt))
      .limit(300);
  } catch (error) {
    wrapDbError('listProductStockLogsInDb', error);
  }
}

export async function appendProductStockLogInDb(entry: {
  userId: string;
  businessId?: string;
  productId: string;
  productName: string;
  sku: string;
  variantColor?: string;
  variantSize?: string;
  changeType: 'initial' | 'restock' | 'order_deduct' | 'order_restore' | 'manual_adjust';
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  unitCost: number;
  date: string;
  referenceId?: string;
  notes?: string;
}) {
  try {
    const id = generateServerId('stkl');
    await db.insert(productStockLogs).values({
      id,
      userId: entry.userId,
      businessId: (entry.businessId || '').slice(0, 128),
      productId: entry.productId,
      productName: entry.productName.slice(0, 200),
      sku: (entry.sku || '').slice(0, 60),
      variantColor: (entry.variantColor || '').slice(0, 60),
      variantSize: (entry.variantSize || '').slice(0, 32),
      changeType: entry.changeType,
      quantityDelta: Math.round(entry.quantityDelta),
      previousQty: Math.max(0, Math.round(entry.previousQty)),
      newQty: Math.max(0, Math.round(entry.newQty)),
      unitCost: Math.max(0, Math.round((Number(entry.unitCost) || 0) * 100) / 100),
      date: entry.date.slice(0, 10),
      referenceId: (entry.referenceId || '').slice(0, 128),
      notes: (entry.notes || '').slice(0, 400),
      createdAt: new Date(),
    });
    return id;
  } catch (error) {
    wrapDbError('appendProductStockLogInDb', error);
  }
}

function sumVariantsStock(variants: ProductColorVariant[]): number {
  return variants.reduce((sum, v) => {
    if (Array.isArray(v.sizes) && v.sizes.length > 0) {
      return sum + v.sizes.reduce((s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)), 0);
    }
    return sum + Math.max(0, Math.round(Number(v.quantity) || 0));
  }, 0);
}

export async function adjustProductStockInDb(
  uid: string,
  productId: string,
  stockQty: number,
  dateStr?: string
) {
  try {
    const existing = await getProductByIdInDb(uid, productId);
    const prevQty = Number(existing?.stockQty) || 0;
    const nextQty = Math.max(0, Math.round(stockQty));
    await db
      .update(products)
      .set({ stockQty: nextQty, updatedAt: new Date() })
      .where(and(eq(products.id, productId), eq(products.userId, uid)));

    if (existing && nextQty !== prevQty) {
      await appendProductStockLogInDb({
        userId: uid,
        businessId: existing.businessId || '',
        productId,
        productName: existing.name,
        sku: existing.sku,
        changeType: 'manual_adjust',
        quantityDelta: nextQty - prevQty,
        previousQty: prevQty,
        newQty: nextQty,
        unitCost: Number(existing.purchaseCost) || 0,
        date: (dateStr || new Date().toISOString().slice(0, 10)).slice(0, 10),
        notes: 'Manual stock adjustment',
      });
    }

    const [nextProducts, nextStockLogs] = await Promise.all([
      listProductsInDb(uid),
      listProductStockLogsInDb(uid),
    ]);
    return { products: nextProducts, productStockLogs: nextStockLogs };
  } catch (error) {
    wrapDbError('adjustProductStockInDb', error);
  }
}

export async function restockProductInDb(
  uid: string,
  productId: string,
  input: {
    quantityAdded: number;
    variantColor?: string;
    variantSize?: string;
    unitCost?: number;
    date: string;
    notes?: string;
  }
) {
  try {
    const existing = await getProductByIdInDb(uid, productId);
    if (!existing) {
      return null;
    }

    const qtyAdd = Math.max(1, Math.round(input.quantityAdded));
    const prevTotal = Math.max(0, Number(existing.stockQty) || 0);
    const variants: ProductColorVariant[] = Array.isArray(existing.variants)
      ? JSON.parse(JSON.stringify(existing.variants))
      : [];
    const targetColor = (input.variantColor || '').trim();
    const targetSize = (input.variantSize || '').trim();

    let nextTotal = prevTotal + qtyAdd;

    if (variants.length > 0 && targetColor) {
      let colorVariant = variants.find(
        (v) => v.color.trim().toLowerCase() === targetColor.toLowerCase()
      );
      if (!colorVariant) {
        colorVariant = { color: targetColor, sizes: [], quantity: 0 };
        variants.push(colorVariant);
      }
      if (targetSize) {
        if (!Array.isArray(colorVariant.sizes)) colorVariant.sizes = [];
        const sizeObj = colorVariant.sizes.find(
          (s) => s.size.trim().toLowerCase() === targetSize.toLowerCase()
        );
        if (sizeObj) {
          sizeObj.quantity = Math.max(0, Math.round(Number(sizeObj.quantity) || 0)) + qtyAdd;
        } else {
          colorVariant.sizes.push({ size: targetSize, quantity: qtyAdd });
        }
        colorVariant.quantity = colorVariant.sizes.reduce(
          (s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)),
          0
        );
      } else {
        colorVariant.quantity =
          Math.max(0, Math.round(Number(colorVariant.quantity) || 0)) + qtyAdd;
      }
      nextTotal = sumVariantsStock(variants);
    }

    const nextPurchaseCost =
      input.unitCost !== undefined && input.unitCost >= 0
        ? Math.round(input.unitCost * 100) / 100
        : Number(existing.purchaseCost) || 0;

    await db
      .update(products)
      .set({
        stockQty: nextTotal,
        variants,
        purchaseCost: nextPurchaseCost,
        updatedAt: new Date(),
      })
      .where(and(eq(products.id, productId), eq(products.userId, uid)));

    const stockLogId = await appendProductStockLogInDb({
      userId: uid,
      businessId: existing.businessId || '',
      productId,
      productName: existing.name,
      sku: existing.sku,
      variantColor: targetColor,
      variantSize: targetSize,
      changeType: 'restock',
      quantityDelta: qtyAdd,
      previousQty: prevTotal,
      newQty: nextTotal,
      unitCost: nextPurchaseCost,
      date: input.date.slice(0, 10),
      notes: input.notes || 'Restocked inventory',
    });

    const [nextProducts, nextStockLogs] = await Promise.all([
      listProductsInDb(uid),
      listProductStockLogsInDb(uid),
    ]);
    return {
      product: { ...existing, stockQty: nextTotal, purchaseCost: nextPurchaseCost },
      stockLogId,
      products: nextProducts,
      productStockLogs: nextStockLogs,
    };
  } catch (error) {
    wrapDbError('restockProductInDb', error);
  }
}

export async function reconcileCustomerOrderInventoryInDb(input: {
  uid: string;
  businessId: string;
  customerId: string;
  customerName: string;
  orderStatus: string;
  orderDate: string;
  oldDeducted: StockDeductedItem[];
  orderItems: Array<{
    productId?: string;
    productColor?: string;
    productSize?: string;
    quantity: number;
  }>;
}): Promise<{
  nextDeductedItems: StockDeductedItem[];
  products: Awaited<ReturnType<typeof listProductsInDb>>;
  productStockLogs: Awaited<ReturnType<typeof listProductStockLogsInDb>>;
}> {
  try {
    const NON_STOCK_STATUSES = new Set(['paid_return', 'unpaid_return', 'rejected', 'no_call']);
    const normalizedStatus = String(input.orderStatus || 'pending').trim().toLowerCase();
    const shouldHoldStock = !NON_STOCK_STATUSES.has(normalizedStatus);

    const makeKey = (productId: string, color = '', size = '') =>
      `${productId}::${color.trim().toLowerCase()}::${size.trim().toLowerCase()}`;

    const desiredMap = new Map<string, StockDeductedItem>();
    if (shouldHoldStock) {
      for (const item of input.orderItems) {
        const pid = String(item.productId || '').trim();
        const qty = Math.max(0, Math.round(Number(item.quantity) || 0));
        if (!pid || qty <= 0) continue;
        const color = String(item.productColor || '').trim();
        const size = String(item.productSize || '').trim();
        const key = makeKey(pid, color, size);
        const existing = desiredMap.get(key);
        if (existing) {
          existing.quantity += qty;
        } else {
          desiredMap.set(key, {
            productId: pid,
            productColor: color,
            productSize: size,
            quantity: qty,
          });
        }
      }
    }

    const oldMap = new Map<string, StockDeductedItem>();
    for (const oldItem of Array.isArray(input.oldDeducted) ? input.oldDeducted : []) {
      const pid = String(oldItem.productId || '').trim();
      const qty = Math.max(0, Math.round(Number(oldItem.quantity) || 0));
      if (!pid || qty <= 0) continue;
      const color = String(oldItem.productColor || '').trim();
      const size = String(oldItem.productSize || '').trim();
      const key = makeKey(pid, color, size);
      const existing = oldMap.get(key);
      if (existing) {
        existing.quantity += qty;
      } else {
        oldMap.set(key, {
          productId: pid,
          productColor: color,
          productSize: size,
          quantity: qty,
        });
      }
    }

    const allKeys = new Set([...oldMap.keys(), ...desiredMap.keys()]);
    const actualDeducted: StockDeductedItem[] = [];

    for (const key of allKeys) {
      const oldEntry = oldMap.get(key);
      const desiredEntry = desiredMap.get(key);
      const oldQty = oldEntry?.quantity || 0;
      const desiredQty = desiredEntry?.quantity || 0;
      const pid = (desiredEntry || oldEntry)!.productId;
      const color = (desiredEntry || oldEntry)!.productColor || '';
      const size = (desiredEntry || oldEntry)!.productSize || '';

      if (oldQty === desiredQty) {
        if (desiredQty > 0) {
          actualDeducted.push({ productId: pid, productColor: color, productSize: size, quantity: desiredQty });
        }
        continue;
      }

      const product = await getProductByIdInDb(input.uid, pid);
      if (!product) {
        continue;
      }

      const deltaStock = oldQty - desiredQty; // negative = deduct from stock, positive = restore to stock
      const prevTotal = Math.max(0, Number(product.stockQty) || 0);
      const variants: ProductColorVariant[] = Array.isArray(product.variants)
        ? JSON.parse(JSON.stringify(product.variants))
        : [];
      let nextTotal = Math.max(0, prevTotal + deltaStock);

      if (variants.length > 0 && color) {
        const colorVar = variants.find(
          (v) => v.color.trim().toLowerCase() === color.toLowerCase()
        );
        if (colorVar) {
          if (size && Array.isArray(colorVar.sizes) && colorVar.sizes.length > 0) {
            const sizeObj = colorVar.sizes.find(
              (s) => s.size.trim().toLowerCase() === size.toLowerCase()
            );
            if (sizeObj) {
              sizeObj.quantity = Math.max(
                0,
                Math.round(Number(sizeObj.quantity) || 0) + deltaStock
              );
              colorVar.quantity = colorVar.sizes.reduce(
                (s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)),
                0
              );
            }
          } else {
            colorVar.quantity = Math.max(
              0,
              Math.round(Number(colorVar.quantity) || 0) + deltaStock
            );
          }
          nextTotal = sumVariantsStock(variants);
        }
      }

      await db
        .update(products)
        .set({
          stockQty: nextTotal,
          variants,
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, pid), eq(products.userId, input.uid)));

      await appendProductStockLogInDb({
        userId: input.uid,
        businessId: input.businessId || product.businessId || '',
        productId: pid,
        productName: product.name,
        sku: product.sku,
        variantColor: color,
        variantSize: size,
        changeType: deltaStock < 0 ? 'order_deduct' : 'order_restore',
        quantityDelta: nextTotal - prevTotal,
        previousQty: prevTotal,
        newQty: nextTotal,
        unitCost: Number(product.purchaseCost) || 0,
        date: input.orderDate.slice(0, 10),
        referenceId: input.customerId,
        notes:
          deltaStock < 0
            ? `Order stock deducted (${input.customerName})`
            : `Order stock restored (${input.customerName} · ${normalizedStatus})`,
      });

      if (desiredQty > 0) {
        actualDeducted.push({
          productId: pid,
          productColor: color,
          productSize: size,
          quantity: desiredQty,
        });
      }
    }

    const [nextProducts, nextStockLogs] = await Promise.all([
      listProductsInDb(input.uid),
      listProductStockLogsInDb(input.uid),
    ]);

    return {
      nextDeductedItems: actualDeducted,
      products: nextProducts,
      productStockLogs: nextStockLogs,
    };
  } catch (error) {
    wrapDbError('reconcileCustomerOrderInventoryInDb', error);
  }
}

export async function deleteProductInDb(uid: string, productId: string) {
  try {
    await db.delete(products).where(and(eq(products.id, productId), eq(products.userId, uid)));
    return await listProductsInDb(uid);
  } catch (error) {
    wrapDbError('deleteProductInDb', error);
  }
}

export async function listCustomersInDb(uid: string) {
  try {
    return await db.select().from(customers).where(eq(customers.userId, uid));
  } catch (error) {
    wrapDbError('listCustomersInDb', error);
  }
}

export async function getCustomerByIdInDb(uid: string, customerId: string) {
  try {
    const rows = await db
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getCustomerByIdInDb', error);
  }
}

export async function upsertCustomerInDb(
  customerRow: typeof customers.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (isUpdate) {
      await db
        .update(customers)
        .set({ ...customerRow, createdAt: undefined })
        .where(and(eq(customers.id, customerRow.id), eq(customers.userId, customerRow.userId)));
    } else {
      await db.insert(customers).values(customerRow);
    }
    return await listCustomersInDb(customerRow.userId);
  } catch (error) {
    wrapDbError('upsertCustomerInDb', error);
  }
}

export async function updateCustomerFieldsInDb(
  uid: string,
  customerId: string,
  fields: Partial<typeof customers.$inferInsert>
) {
  try {
    await db
      .update(customers)
      .set({ ...fields, updatedAt: new Date() })
      .where(and(eq(customers.id, customerId), eq(customers.userId, uid)));
    return await listCustomersInDb(uid);
  } catch (error) {
    wrapDbError('updateCustomerFieldsInDb', error);
  }
}

export async function deleteCustomerInDb(uid: string, customerId: string) {
  try {
    await db.delete(customers).where(and(eq(customers.id, customerId), eq(customers.userId, uid)));
    return await listCustomersInDb(uid);
  } catch (error) {
    wrapDbError('deleteCustomerInDb', error);
  }
}

export async function listPartnersInDb(uid: string) {
  try {
    return await db.select().from(businessPartners).where(eq(businessPartners.userId, uid));
  } catch (error) {
    wrapDbError('listPartnersInDb', error);
  }
}

export async function getPartnerByIdInDb(uid: string, partnerId: string) {
  try {
    const rows = await db
      .select()
      .from(businessPartners)
      .where(and(eq(businessPartners.id, partnerId), eq(businessPartners.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getPartnerByIdInDb', error);
  }
}

export async function upsertPartnerInDb(
  row: typeof businessPartners.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (isUpdate) {
      await db
        .update(businessPartners)
        .set({ ...row, createdAt: undefined })
        .where(and(eq(businessPartners.id, row.id), eq(businessPartners.userId, row.userId)));
    } else {
      await db.insert(businessPartners).values(row);
    }
  } catch (error) {
    wrapDbError('upsertPartnerInDb', error);
  }
}

export async function recomputePartnerSharesInDb(uid: string, businessId: string) {
  try {
    const all = await db
      .select()
      .from(businessPartners)
      .where(and(eq(businessPartners.userId, uid), eq(businessPartners.businessId, businessId || '')));
    if (all.length === 0) return [];

    const totalPaid = all.reduce((sum, p) => {
      const pPaid =
        Number(p.paidAmount) > 0
          ? Number(p.paidAmount)
          : Math.max(0, (Number(p.investedAmount) || 0) - (Number(p.dueAmount) || 0));
      return sum + Math.max(0, pPaid);
    }, 0);

    const now = new Date();
    for (const p of all) {
      const pPaid =
        Number(p.paidAmount) > 0
          ? Number(p.paidAmount)
          : Math.max(0, (Number(p.investedAmount) || 0) - (Number(p.dueAmount) || 0));
      const share = totalPaid > 0 ? Math.round((pPaid / totalPaid) * 10000) / 100 : 0;
      await db
        .update(businessPartners)
        .set({ sharePercent: share, paidAmount: Math.max(0, pPaid), updatedAt: now })
        .where(and(eq(businessPartners.id, p.id), eq(businessPartners.userId, uid)));
    }
    return await listPartnersInDb(uid);
  } catch (error) {
    wrapDbError('recomputePartnerSharesInDb', error);
  }
}

export async function deletePartnerInDb(uid: string, partnerId: string) {
  try {
    const target = await getPartnerByIdInDb(uid, partnerId);
    await db
      .delete(businessPartners)
      .where(and(eq(businessPartners.id, partnerId), eq(businessPartners.userId, uid)));
    if (target) {
      await recomputePartnerSharesInDb(uid, target.businessId || '');
    }
    return await listPartnersInDb(uid);
  } catch (error) {
    wrapDbError('deletePartnerInDb', error);
  }
}

export async function listLoansInDb(uid: string) {
  try {
    return await db.select().from(personalLoans).where(eq(personalLoans.userId, uid));
  } catch (error) {
    wrapDbError('listLoansInDb', error);
  }
}

export async function getLoanByIdInDb(uid: string, loanId: string) {
  try {
    const rows = await db
      .select()
      .from(personalLoans)
      .where(and(eq(personalLoans.id, loanId), eq(personalLoans.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getLoanByIdInDb', error);
  }
}

export async function upsertLoanInDb(
  row: typeof personalLoans.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (isUpdate) {
      await db
        .update(personalLoans)
        .set({ ...row, createdAt: undefined })
        .where(and(eq(personalLoans.id, row.id), eq(personalLoans.userId, row.userId)));
    } else {
      await db.insert(personalLoans).values(row);
    }
  } catch (error) {
    wrapDbError('upsertLoanInDb', error);
  }
}

export async function deleteLoanInDb(uid: string, loanId: string) {
  try {
    await db
      .delete(personalLoans)
      .where(and(eq(personalLoans.id, loanId), eq(personalLoans.userId, uid)));
    return await listLoansInDb(uid);
  } catch (error) {
    wrapDbError('deleteLoanInDb', error);
  }
}

export async function listCourierIntegrationsInDb(uid: string) {
  try {
    const rows = await db
      .select()
      .from(courierIntegrations)
      .where(eq(courierIntegrations.userId, uid));
    return rows.map(sanitizeCourierIntegrationRow);
  } catch (error) {
    wrapDbError('listCourierIntegrationsInDb', error);
  }
}

export async function getCourierIntegrationRawInDb(uid: string, integrationId: string) {
  try {
    const rows = await db
      .select()
      .from(courierIntegrations)
      .where(and(eq(courierIntegrations.id, integrationId), eq(courierIntegrations.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getCourierIntegrationRawInDb', error);
  }
}

export async function resolveActiveCourierIntegrationInDb(
  uid: string,
  opts: { integrationId?: string; provider?: string; businessId?: string }
) {
  try {
    const all = await db
      .select()
      .from(courierIntegrations)
      .where(eq(courierIntegrations.userId, uid));
    if (all.length === 0) return null;

    if (opts.integrationId) {
      const exact = all.find((c) => c.id === opts.integrationId && c.isActive);
      if (exact) return exact;
    }

    const active = all.filter((c) => c.isActive);
    const candidates = opts.provider
      ? active.filter((c) => c.provider === opts.provider)
      : active;
    if (candidates.length === 0) return null;

    if (opts.businessId) {
      const bizDefault = candidates.find(
        (c) => c.businessId === opts.businessId && c.isDefault
      );
      if (bizDefault) return bizDefault;
      const bizAny = candidates.find((c) => c.businessId === opts.businessId);
      if (bizAny) return bizAny;
    }

    return (
      candidates.find((c) => c.isDefault && !c.businessId) ||
      candidates.find((c) => c.isDefault) ||
      candidates[0] ||
      null
    );
  } catch (error) {
    wrapDbError('resolveActiveCourierIntegrationInDb', error);
  }
}

export async function upsertCourierIntegrationInDb(
  row: typeof courierIntegrations.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (row.isDefault) {
      await db
        .update(courierIntegrations)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(
          and(
            eq(courierIntegrations.userId, row.userId),
            eq(courierIntegrations.businessId, row.businessId || '')
          )
        );
    }

    if (isUpdate) {
      await db
        .update(courierIntegrations)
        .set({ ...row, createdAt: undefined })
        .where(
          and(
            eq(courierIntegrations.id, row.id),
            eq(courierIntegrations.userId, row.userId)
          )
        );
    } else {
      await db.insert(courierIntegrations).values(row);
    }
    return await listCourierIntegrationsInDb(row.userId);
  } catch (error) {
    wrapDbError('upsertCourierIntegrationInDb', error);
  }
}

export async function deleteCourierIntegrationInDb(uid: string, integrationId: string) {
  try {
    await db
      .delete(courierIntegrations)
      .where(
        and(
          eq(courierIntegrations.id, integrationId),
          eq(courierIntegrations.userId, uid)
        )
      );
    return await listCourierIntegrationsInDb(uid);
  } catch (error) {
    wrapDbError('deleteCourierIntegrationInDb', error);
  }
}

export async function listPathaoParcelsInDb(uid: string) {
  try {
    return await db.select().from(pathaoParcels).where(eq(pathaoParcels.userId, uid));
  } catch (error) {
    wrapDbError('listPathaoParcelsInDb', error);
  }
}

export async function getPathaoParcelByIdInDb(uid: string, parcelId: string) {
  try {
    const rows = await db
      .select()
      .from(pathaoParcels)
      .where(and(eq(pathaoParcels.id, parcelId), eq(pathaoParcels.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getPathaoParcelByIdInDb', error);
  }
}

export async function upsertPathaoParcelInDb(
  row: typeof pathaoParcels.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (isUpdate) {
      await db
        .update(pathaoParcels)
        .set({ ...row, createdAt: undefined })
        .where(and(eq(pathaoParcels.id, row.id), eq(pathaoParcels.userId, row.userId)));
    } else {
      await db.insert(pathaoParcels).values(row);
    }
    return await listPathaoParcelsInDb(row.userId);
  } catch (error) {
    wrapDbError('upsertPathaoParcelInDb', error);
  }
}

export async function updatePathaoParcelStatusInDb(
  uid: string,
  parcelId: string,
  orderStatus: string,
  deliveryFee?: number
) {
  try {
    const patch: Partial<typeof pathaoParcels.$inferInsert> = {
      orderStatus,
      updatedAt: new Date(),
    };
    if (typeof deliveryFee === 'number' && Number.isFinite(deliveryFee) && deliveryFee >= 0) {
      patch.deliveryFee = Math.round(deliveryFee * 100) / 100;
    }
    await db
      .update(pathaoParcels)
      .set(patch)
      .where(and(eq(pathaoParcels.id, parcelId), eq(pathaoParcels.userId, uid)));
    return await listPathaoParcelsInDb(uid);
  } catch (error) {
    wrapDbError('updatePathaoParcelStatusInDb', error);
  }
}

export async function deletePathaoParcelInDb(uid: string, parcelId: string) {
  try {
    await db
      .delete(pathaoParcels)
      .where(and(eq(pathaoParcels.id, parcelId), eq(pathaoParcels.userId, uid)));
    return await listPathaoParcelsInDb(uid);
  } catch (error) {
    wrapDbError('deletePathaoParcelInDb', error);
  }
}

export async function saveSettingsInDb(input: {
  uid: string;
  businessName: string;
  ownerName: string;
  currencyCode: 'BDT' | 'USD';
  currencySymbol: string;
  lowStockThreshold: number;
  usdToBdtRate: number;
  personalMonthlyBudget: number;
  address: string;
  phone: string;
}) {
  try {
    const now = new Date();
    const [saved] = await db
      .insert(userSettings)
      .values({
        id: input.uid,
        userId: input.uid,
        businessName: input.businessName,
        ownerName: input.ownerName,
        currencyCode: input.currencyCode,
        currencySymbol: input.currencySymbol,
        lowStockThreshold: input.lowStockThreshold,
        usdToBdtRate: input.usdToBdtRate,
        personalMonthlyBudget: input.personalMonthlyBudget,
        address: input.address,
        phone: input.phone,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          businessName: input.businessName,
          ownerName: input.ownerName,
          currencyCode: input.currencyCode,
          currencySymbol: input.currencySymbol,
          lowStockThreshold: input.lowStockThreshold,
          usdToBdtRate: input.usdToBdtRate,
          personalMonthlyBudget: input.personalMonthlyBudget,
          address: input.address,
          phone: input.phone,
          updatedAt: now,
        },
      })
      .returning();

    return saved;
  } catch (error) {
    wrapDbError('saveSettingsInDb', error);
  }
}

export async function saveReceiptTemplateInDb(input: typeof receiptTemplates.$inferInsert) {
  try {
    const [saved] = await db
      .insert(receiptTemplates)
      .values(input)
      .onConflictDoUpdate({
        target: receiptTemplates.userId,
        set: {
          businessName: input.businessName,
          businessTagline: input.businessTagline,
          businessPhone: input.businessPhone,
          businessAddress: input.businessAddress,
          memoTitle: input.memoTitle,
          logoType: input.logoType,
          logoText: input.logoText,
          logoDataUrl: input.logoDataUrl,
          logoSize: input.logoSize,
          logoPosition: input.logoPosition,
          textStyle: input.textStyle,
          fontSizeScale: input.fontSizeScale,
          accentColor: input.accentColor,
          headerBgColor: input.headerBgColor,
          paperStyle: input.paperStyle,
          footerNote: input.footerNote,
          updatedAt: input.updatedAt,
        },
      })
      .returning();
    return saved;
  } catch (error) {
    wrapDbError('saveReceiptTemplateInDb', error);
  }
}

export async function listCustomerReceiptsInDb(uid: string) {
  try {
    return await db.select().from(customerReceipts).where(eq(customerReceipts.userId, uid));
  } catch (error) {
    wrapDbError('listCustomerReceiptsInDb', error);
  }
}

export async function getCustomerReceiptByIdInDb(uid: string, receiptId: string) {
  try {
    const rows = await db
      .select()
      .from(customerReceipts)
      .where(and(eq(customerReceipts.id, receiptId), eq(customerReceipts.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getCustomerReceiptByIdInDb', error);
  }
}

export async function upsertCustomerReceiptInDb(
  row: typeof customerReceipts.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (isUpdate) {
      await db
        .update(customerReceipts)
        .set({ ...row, createdAt: undefined })
        .where(and(eq(customerReceipts.id, row.id), eq(customerReceipts.userId, row.userId)));
    } else {
      await db.insert(customerReceipts).values(row);
    }
    return await listCustomerReceiptsInDb(row.userId);
  } catch (error) {
    wrapDbError('upsertCustomerReceiptInDb', error);
  }
}

export async function deleteCustomerReceiptInDb(uid: string, receiptId: string) {
  try {
    await db
      .delete(customerReceipts)
      .where(and(eq(customerReceipts.id, receiptId), eq(customerReceipts.userId, uid)));
    return await listCustomerReceiptsInDb(uid);
  } catch (error) {
    wrapDbError('deleteCustomerReceiptInDb', error);
  }
}

export async function updateFraudThresholdInDb(uid: string, thresholdPercent: number) {
  try {
    const clamped = Math.max(1, Math.min(100, Math.round(thresholdPercent * 100) / 100));
    const [updated] = await db
      .update(userSettings)
      .set({ fraudThresholdPercent: clamped, updatedAt: new Date() })
      .where(eq(userSettings.userId, uid))
      .returning();
    return updated ?? null;
  } catch (error) {
    wrapDbError('updateFraudThresholdInDb', error);
  }
}

export async function insertExpenseBatchInDb(uid: string, rows: Array<typeof expenses.$inferInsert>) {
  try {
    if (rows.length > 0) {
      await db.insert(expenses).values(rows);
    }
    return await listExpensesInDb(uid);
  } catch (error) {
    wrapDbError('insertExpenseBatchInDb', error);
  }
}

export async function listWebsiteIntegrationsInDb(uid: string) {
  try {
    const rows = await db
      .select()
      .from(websiteIntegrations)
      .where(eq(websiteIntegrations.userId, uid));
    return rows.map(sanitizeWebsiteIntegrationRow);
  } catch (error) {
    wrapDbError('listWebsiteIntegrationsInDb', error);
  }
}

export async function getWebsiteIntegrationByIdPublicInDb(integrationId: string) {
  try {
    const rows = await db
      .select()
      .from(websiteIntegrations)
      .where(eq(websiteIntegrations.id, integrationId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getWebsiteIntegrationByIdPublicInDb', error);
  }
}

export async function getWebsiteIntegrationOwnedInDb(uid: string, integrationId: string) {
  try {
    const rows = await db
      .select()
      .from(websiteIntegrations)
      .where(and(eq(websiteIntegrations.id, integrationId), eq(websiteIntegrations.userId, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getWebsiteIntegrationOwnedInDb', error);
  }
}

export async function upsertWebsiteIntegrationInDb(
  row: typeof websiteIntegrations.$inferInsert,
  isUpdate: boolean
) {
  try {
    if (isUpdate) {
      await db
        .update(websiteIntegrations)
        .set({ ...row, createdAt: undefined })
        .where(
          and(eq(websiteIntegrations.id, row.id), eq(websiteIntegrations.userId, row.userId))
        );
    } else {
      await db.insert(websiteIntegrations).values(row);
    }
    return await listWebsiteIntegrationsInDb(row.userId);
  } catch (error) {
    wrapDbError('upsertWebsiteIntegrationInDb', error);
  }
}

export async function bumpWebsiteIntegrationOrderCountInDb(integrationId: string, orderDateIso: string) {
  try {
    const existing = await getWebsiteIntegrationByIdPublicInDb(integrationId);
    if (!existing) return;
    await db
      .update(websiteIntegrations)
      .set({
        orderCount: (Number(existing.orderCount) || 0) + 1,
        lastOrderAt: orderDateIso,
        updatedAt: new Date(),
      })
      .where(eq(websiteIntegrations.id, integrationId));
  } catch (error) {
    wrapDbError('bumpWebsiteIntegrationOrderCountInDb', error);
  }
}

export async function deleteWebsiteIntegrationInDb(uid: string, integrationId: string) {
  try {
    await db
      .delete(websiteIntegrations)
      .where(and(eq(websiteIntegrations.id, integrationId), eq(websiteIntegrations.userId, uid)));
    return await listWebsiteIntegrationsInDb(uid);
  } catch (error) {
    wrapDbError('deleteWebsiteIntegrationInDb', error);
  }
}

export async function findPathaoParcelForLookupInDb(
  uid: string,
  params: { consignmentId?: string; merchantOrderId?: string; customerId?: string }
) {
  try {
    const rows = await db.select().from(pathaoParcels).where(eq(pathaoParcels.userId, uid));
    if (params.consignmentId) {
      const target = params.consignmentId.trim().toLowerCase();
      const match = rows.find((p) => p.consignmentId.trim().toLowerCase() === target);
      if (match) return match;
    }
    if (params.merchantOrderId) {
      const target = params.merchantOrderId.trim().toLowerCase();
      const match = rows.find((p) => p.merchantOrderId.trim().toLowerCase() === target);
      if (match) return match;
    }
    if (params.customerId) {
      const target = params.customerId.trim();
      const matching = rows.filter((p) => p.customerId === target);
      if (matching.length > 0) {
        matching.sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
        return matching[0];
      }
    }
    return null;
  } catch (error) {
    wrapDbError('findPathaoParcelForLookupInDb', error);
  }
}

export async function getAdminOverviewInDb() {
  try {
    const [allUsers, allSettings, allBusinesses] = await Promise.all([
      db.select().from(users),
      db.select().from(userSettings),
      db.select().from(businesses),
    ]);

    const settingsByUid = new Map(allSettings.map((s) => [s.userId, s]));
    const directory = allUsers.map((u) => ({
      id: u.uid,
      userId: u.uid,
      email: u.email,
      displayName: u.displayName,
      businessName: settingsByUid.get(u.uid)?.businessName || 'EkTally',
      loginCount: u.loginCount,
      firstLoginAt: u.firstLoginAt,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    }));

    return {
      directory,
      settings: allSettings,
      businesses: allBusinesses,
    };
  } catch (error) {
    wrapDbError('getAdminOverviewInDb', error);
  }
}

export type {
  ProductCategoryAttributes,
  ProductColorVariant,
  StockDeductedItem,
  StoredCustomerOrderItem,
  StoredReceiptLineItem,
};
