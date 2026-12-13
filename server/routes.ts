import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import {
  assertSafeId,
  type AuthedRequest,
  checkAuthRateLimit,
  clearFailedLoginAttempts,
  clearSessionCookie,
  enforceCsrfHeader,
  getClientIp,
  hashPassword,
  isAdminEmail,
  isLoginLocked,
  recordFailedLoginAttempt,
  requireAdmin,
  requireAuth,
  resolveAuthUserFromRequest,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './auth.ts';
import { lookupPathaoCustomerStats } from './pathaoRating.ts';
import {
  isValidFontSizeValue,
  isValidLogoSizeValue,
} from '../src/lib/receiptSizing.ts';
import {
  createPasswordUserInDb,
  getUserByEmailInDb,
  getUserByUidInDb,
  normalizeAuthEmail,
  recordUserLoginInDb,
  updateUserPasswordHashInDb,
  updateUserProfileInDb,
} from '../src/db/users.ts';
import {
  adjustProductStockInDb,
  appendActivityLogInDb,
  appendProductStockLogInDb,
  bumpWebsiteIntegrationOrderCountInDb,
  createBusinessInDb,
  createExpenseCategoryInDb,
  deleteBusinessInDb,
  deleteCourierIntegrationInDb,
  deleteCustomerInDb,
  deleteCustomerReceiptInDb,
  deleteExpenseCategoryInDb,
  deleteExpenseInDb,
  deleteLoanInDb,
  deletePartnerInDb,
  deletePathaoParcelInDb,
  deleteProductInDb,
  deleteWebsiteIntegrationInDb,
  ensureWorkspaceDefaultsInDb,
  generateServerId,
  getAdminOverviewInDb,
  getCourierIntegrationRawInDb,
  getCustomerByIdInDb,
  getCustomerReceiptByIdInDb,
  getExpenseByIdInDb,
  getLoanByIdInDb,
  getPartnerByIdInDb,
  getPathaoParcelByIdInDb,
  getProductByIdInDb,
  getWebsiteIntegrationOwnedInDb,
  getWorkspaceSnapshotInDb,
  insertExpenseBatchInDb,
  listCustomersInDb,
  listExpenseReceiptsInDb,
  listExpensesInDb,
  listLoansInDb,
  listPartnersInDb,
  listPathaoParcelsInDb,
  listProductPhotosInDb,
  listProductStockLogsInDb,
  listWebsiteIntegrationsInDb,
  type ProductColorVariant,
  recomputePartnerSharesInDb,
  reconcileCustomerOrderInventoryInDb,
  renameBusinessInDb,
  resolveActiveCourierIntegrationInDb,
  restoreDefaultExpenseCategoriesInDb,
  restockProductInDb,
  saveReceiptTemplateInDb,
  saveSettingsInDb,
  updateCustomerFieldsInDb,
  updateExpenseCategoryInDb,
  updateExpensePaymentInDb,
  updateFraudThresholdInDb,
  updatePathaoParcelStatusInDb,
  upsertCourierIntegrationInDb,
  upsertCustomerInDb,
  upsertCustomerReceiptInDb,
  upsertExpenseWithReceiptsInDb,
  upsertLoanInDb,
  upsertPartnerInDb,
  upsertPathaoParcelInDb,
  upsertProductWithPhotosInDb,
  upsertWebsiteIntegrationInDb,
} from '../src/db/ledger.ts';
import {
  changePasswordSchema,
  expenseImportBatchSchema,
  fraudThresholdSchema,
  loginSchema,
  phoneCheckSchema,
  registerSchema,
  websiteIntegrationSchema,
} from '../src/lib/validators/schemas.ts';

function getTodayDhakaDate(): string {
  const now = new Date();
  const dhaka = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
  const y = dhaka.getFullYear();
  const m = String(dhaka.getMonth() + 1).padStart(2, '0');
  const d = String(dhaka.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function clampMoney(n: unknown): number {
  return Math.max(0, Math.min(999999999, Math.round((Number(n) || 0) * 100) / 100));
}

function resolveExpensePaymentServer(input: {
  amount: number;
  paidAmount?: number;
  dueAmount?: number;
  paymentStatus?: 'paid' | 'partial' | 'due';
}): { paidAmount: number; dueAmount: number; paymentStatus: 'paid' | 'partial' | 'due' } {
  const total = clampMoney(input.amount);
  if (
    input.paidAmount === undefined &&
    input.dueAmount === undefined &&
    input.paymentStatus === undefined
  ) {
    return { paidAmount: total, dueAmount: 0, paymentStatus: 'paid' };
  }

  let paid: number;
  let due: number;

  if (input.paidAmount !== undefined && !Number.isNaN(Number(input.paidAmount))) {
    paid = Math.max(0, Math.min(total, clampMoney(input.paidAmount)));
    due = Math.max(0, Math.round((total - paid) * 100) / 100);
  } else if (input.dueAmount !== undefined && !Number.isNaN(Number(input.dueAmount))) {
    due = Math.max(0, Math.min(total, clampMoney(input.dueAmount)));
    paid = Math.max(0, Math.round((total - due) * 100) / 100);
  } else if (input.paymentStatus === 'due') {
    paid = 0;
    due = total;
  } else {
    paid = total;
    due = 0;
  }

  const paymentStatus: 'paid' | 'partial' | 'due' =
    due <= 0.001 ? 'paid' : paid <= 0.001 ? 'due' : 'partial';

  return { paidAmount: paid, dueAmount: due, paymentStatus };
}

const CUSTOMER_ORDER_STATUS_ENUM = [
  'pending',
  'packed',
  'sent_to_hub',
  'booked',
  'due',
  'paid_delivered',
  'paid_return',
  'unpaid_return',
  'no_call',
  'received',
  'rejected',
] as const;

const RETURN_STATUS_SET = new Set(['paid_return', 'unpaid_return', 'rejected', 'no_call']);

function normalizeOrderStatusServer(status: unknown): string {
  const s = String(status || 'pending').trim().toLowerCase();
  if (s === 'received') return 'paid_delivered';
  if (s === 'rejected') return 'unpaid_return';
  if (
    s === 'pending' ||
    s === 'packed' ||
    s === 'sent_to_hub' ||
    s === 'booked' ||
    s === 'due' ||
    s === 'paid_delivered' ||
    s === 'paid_return' ||
    s === 'unpaid_return' ||
    s === 'no_call'
  ) {
    return s;
  }
  return 'pending';
}

function formatOrderStatusLabelServer(status: string, bookedDate?: string): string {
  switch (normalizeOrderStatusServer(status)) {
    case 'packed':
      return 'Packed';
    case 'sent_to_hub':
      return 'Sent to Hub';
    case 'booked':
      return bookedDate ? `Booked (${bookedDate})` : 'Booked';
    case 'due':
      return 'Due';
    case 'paid_delivered':
      return 'Paid / Delivered';
    case 'paid_return':
      return 'Paid / Return';
    case 'unpaid_return':
      return 'Unpaid Return';
    case 'no_call':
      return 'Not Receive Call (Fraud)';
    default:
      return 'Pending';
  }
}

function resolveCourierBaseUrlServer(
  provider: string,
  environment: string,
  rawCustomUrl?: string
): string {
  if (provider === 'pathao') {
    return environment === 'sandbox'
      ? 'https://courier-api-sandbox.pathao.com'
      : 'https://api-hermes.pathao.com';
  }
  if (provider === 'steadfast') {
    return 'https://portal.packzy.com/api/v1';
  }
  if (provider === 'redx') {
    return environment === 'sandbox'
      ? 'https://sandbox.redx.com.bd/v1.0.0-beta'
      : 'https://openapi.redx.com.bd/v1.0.0-beta';
  }
  const trimmed = String(rawCustomUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function getCustomerOrderTotalsServer(customer: Record<string, unknown>) {
  const rawItems = Array.isArray(customer.items) ? customer.items : [];
  const normalizedItems = rawItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      productId: String(entry.productId || '').trim(),
      productName: String(entry.productName || '').trim(),
      productColor: String(entry.productColor || '').trim(),
      productSize: String(entry.productSize || '').trim(),
      quantity: Math.max(0, Math.min(99999, Number(entry.quantity) || 0)),
      unitPrice: clampMoney(entry.unitPrice),
    }))
    .filter(
      (item) =>
        item.productId !== '' ||
        item.productName !== '' ||
        item.productColor !== '' ||
        item.productSize !== '' ||
        item.unitPrice > 0 ||
        item.quantity > 0
    );

  const deliveryCharge = Math.max(0, Number(customer.deliveryCharge) || 0);
  const explicitCollect = Math.max(0, Number(customer.amountToCollect) || 0);

  if (normalizedItems.length > 0) {
    const itemsSubtotal =
      Math.round(
        normalizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100
      ) / 100;
    const totalQuantity = normalizedItems.reduce((sum, item) => sum + item.quantity, 0);
    const productSubtotal =
      itemsSubtotal > 0
        ? itemsSubtotal
        : explicitCollect > 0
        ? Math.max(0, Math.round((explicitCollect - deliveryCharge) * 100) / 100)
        : 0;
    const orderTotal =
      explicitCollect > 0 && itemsSubtotal === 0
        ? Math.round(explicitCollect * 100) / 100
        : Math.round((productSubtotal + deliveryCharge) * 100) / 100;
    return {
      items: normalizedItems,
      totalQuantity,
      productSubtotal,
      orderTotal,
    };
  }

  const qty = Math.max(0, Number(customer.quantity) || 0);
  const unitPrice = Math.max(0, Number(customer.unitPrice) || 0);
  const legacySub = Math.round(qty * unitPrice * 100) / 100;
  const productSubtotal =
    legacySub > 0
      ? legacySub
      : explicitCollect > 0
      ? Math.max(0, Math.round((explicitCollect - deliveryCharge) * 100) / 100)
      : 0;
  return {
    items: [],
    totalQuantity: qty,
    productSubtotal,
    orderTotal:
      explicitCollect > 0 && legacySub === 0
        ? Math.round(explicitCollect * 100) / 100
        : Math.round((productSubtotal + deliveryCharge) * 100) / 100,
  };
}

function resolveCustomerPaymentServer(customer: Record<string, unknown>) {
  const totals = getCustomerOrderTotalsServer(customer);
  const currentOrderTotal = totals.orderTotal;
  const deliveryCharge = Math.max(0, Number(customer.deliveryCharge) || 0);
  const spentFallback =
    Math.max(0, Math.round((Number(customer.totalSpent) || 0) * 100) / 100) +
    (totals.productSubtotal > 0 ? 0 : deliveryCharge);
  const baseTotal = currentOrderTotal > 0 ? currentOrderTotal : spentFallback;

  const orderStatus = normalizeOrderStatusServer(customer.orderStatus);
  if (orderStatus === 'paid_return') {
    const hasExplicitPaid =
      customer.paidAmount !== undefined && !Number.isNaN(Number(customer.paidAmount));
    const paidAmount = hasExplicitPaid ? clampMoney(customer.paidAmount) : 0;
    const dueAmount = Math.max(0, Math.round((deliveryCharge - paidAmount) * 100) / 100);
    return { billTotal: deliveryCharge, paidAmount, dueAmount };
  }
  if (RETURN_STATUS_SET.has(orderStatus)) {
    return { billTotal: baseTotal, paidAmount: 0, dueAmount: 0 };
  }

  const hasExplicitPaid =
    customer.paidAmount !== undefined && !Number.isNaN(Number(customer.paidAmount));
  const hasExplicitDue =
    customer.dueAmount !== undefined && !Number.isNaN(Number(customer.dueAmount));

  let paidAmount = 0;
  let dueAmount = 0;

  if (hasExplicitPaid || hasExplicitDue) {
    paidAmount = hasExplicitPaid ? clampMoney(customer.paidAmount) : 0;
    dueAmount = hasExplicitDue
      ? clampMoney(customer.dueAmount)
      : Math.max(0, Math.round((baseTotal - paidAmount) * 100) / 100);

    if (paidAmount === 0 && dueAmount === 0 && baseTotal > 0) {
      if (orderStatus === 'paid_delivered') paidAmount = baseTotal;
      else if (orderStatus === 'due') dueAmount = baseTotal;
    } else if (
      orderStatus !== 'paid_delivered' &&
      baseTotal > 0 &&
      dueAmount <= 0.001 &&
      paidAmount >= baseTotal - 0.001
    ) {
      paidAmount = 0;
      dueAmount = baseTotal;
    }
  } else if (orderStatus === 'paid_delivered') {
    paidAmount = baseTotal;
  } else if (orderStatus === 'due') {
    dueAmount = baseTotal;
  }

  const billTotal = Math.max(baseTotal, Math.round((paidAmount + dueAmount) * 100) / 100);
  return { billTotal, paidAmount, dueAmount };
}

const stagedAssetSchema = z.object({
  id: z.string().max(128).optional(),
  fileName: z.string().max(200).default('asset.jpg'),
  mimeType: z.enum(['image/jpeg', 'image/webp', 'image/png']).default('image/jpeg'),
  caption: z.string().max(300).optional().default(''),
  width: z.coerce.number().int().min(1).max(8000).default(100),
  height: z.coerce.number().int().min(1).max(8000).default(100),
  sizeBytes: z.coerce.number().int().min(1).max(800000).default(1),
  dataUrl: z.string().max(750000).default(''),
  thumbDataUrl: z.string().max(90000).optional(),
  isExisting: z.boolean().optional(),
});

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.use(enforceCsrfHeader);

  // =========================================================================
  // Auth Endpoints (Email/Password + Google Firebase Auth)
  // =========================================================================

  router.get('/auth/me', async (req, res) => {
    try {
      const authed = await resolveAuthUserFromRequest(req);
      if (!authed) {
        res.json({ user: null, isAdmin: false });
        return;
      }
      res.json({
        user: {
          uid: authed.uid,
          email: authed.email,
          displayName: authed.displayName,
          photoURL: authed.photoURL,
          emailVerified: authed.emailVerified,
          authProvider: authed.authProvider,
        },
        isAdmin: Boolean(authed.isAdmin),
      });
    } catch {
      res.json({ user: null, isAdmin: false });
    }
  });

  router.post('/auth/register', async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const rate = checkAuthRateLimit(`register:${ip}`, 12, 15 * 60 * 1000);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: 'Too many signup attempts. Please wait a few minutes and try again.',
        });
        return;
      }

      const parsed = registerSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid registration details.',
        });
        return;
      }

      const cleanEmail = normalizeAuthEmail(parsed.data.email);
      const existing = await getUserByEmailInDb(cleanEmail);
      if (existing) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in instead.',
          code: 'auth/email-already-in-use',
        });
        return;
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const adminFlag = isAdminEmail(cleanEmail);
      const created = await createPasswordUserInDb({
        email: cleanEmail,
        displayName: parsed.data.displayName,
        passwordHash,
        isAdmin: adminFlag,
      });

      await ensureWorkspaceDefaultsInDb(
        {
          uid: created.uid,
          email: created.email,
          displayName: created.displayName,
        },
        {
          businessName: parsed.data.businessName,
          ownerName: parsed.data.displayName,
        }
      );

      const ttlSeconds = 60 * 60 * 24 * 7;
      const token = signSessionToken({ uid: created.uid, email: created.email }, ttlSeconds);
      setSessionCookie(res, req, token, ttlSeconds);

      res.status(201).json({
        token,
        user: {
          uid: created.uid,
          email: created.email,
          displayName: created.displayName,
          photoURL: created.photoUrl,
          emailVerified: true,
          authProvider: 'password',
        },
        isAdmin: Boolean(created.isAdmin || adminFlag),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const rate = checkAuthRateLimit(`login:${ip}`, 30, 15 * 60 * 1000);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
          code: 'auth/too-many-requests',
        });
        return;
      }

      const parsed = loginSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Enter a valid email and password.',
        });
        return;
      }

      const cleanEmail = normalizeAuthEmail(parsed.data.email);
      const lock = isLoginLocked(ip, cleanEmail);
      if (lock.locked) {
        res.setHeader('Retry-After', String(lock.retryAfterSec));
        res.status(429).json({
          error: 'Too many failed sign-in attempts. Please wait 10 minutes before trying again.',
          code: 'auth/too-many-requests',
        });
        return;
      }

      const dbUser = await getUserByEmailInDb(cleanEmail);
      const passwordOk =
        dbUser && dbUser.passwordHash
          ? await verifyPassword(parsed.data.password, dbUser.passwordHash)
          : false;

      if (!dbUser || !passwordOk) {
        recordFailedLoginAttempt(ip, cleanEmail);
        res.status(401).json({
          error: 'Invalid email or password.',
          code: 'auth/invalid-credential',
        });
        return;
      }

      clearFailedLoginAttempts(ip, cleanEmail);
      await recordUserLoginInDb(dbUser.uid, true);

      const ttlSeconds = parsed.data.rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 12;
      const token = signSessionToken({ uid: dbUser.uid, email: dbUser.email }, ttlSeconds);
      setSessionCookie(res, req, token, ttlSeconds);

      const adminFlag = Boolean(dbUser.isAdmin || isAdminEmail(dbUser.email));
      res.json({
        token,
        user: {
          uid: dbUser.uid,
          email: dbUser.email,
          displayName: dbUser.displayName,
          photoURL: dbUser.photoUrl,
          emailVerified: true,
          authProvider: 'password',
        },
        isAdmin: adminFlag,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/change-password', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const ip = getClientIp(req);
      const rate = checkAuthRateLimit(`chgpw:${ip}:${authed.uid}`, 10, 15 * 60 * 1000);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({ error: 'Too many password change attempts. Please wait and try again.' });
        return;
      }

      const parsed = changePasswordSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Check your password entries.',
        });
        return;
      }

      const dbUser = await getUserByUidInDb(authed.uid);
      if (!dbUser || !dbUser.passwordHash) {
        res.status(400).json({
          error: 'Password change is unavailable for Google sign-in accounts.',
        });
        return;
      }

      const currentOk = await verifyPassword(parsed.data.currentPassword, dbUser.passwordHash);
      if (!currentOk) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      const newHash = await hashPassword(parsed.data.newPassword);
      await updateUserPasswordHashInDb(authed.uid, newHash);

      const ttlSeconds = 60 * 60 * 24 * 7;
      const token = signSessionToken({ uid: dbUser.uid, email: dbUser.email }, ttlSeconds);
      setSessionCookie(res, req, token, ttlSeconds);

      res.json({ ok: true, token });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  router.put('/auth/profile', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const bodySchema = z.object({
        displayName: z.string().trim().min(2, 'Your name is required.').max(120),
        photoUrl: z.string().max(90000).optional().default(''),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
        return;
      }

      const cleanName = parsed.data.displayName.trim().slice(0, 120);
      const cleanPhoto = (parsed.data.photoUrl || '').slice(0, 80000);
      const updated = await updateUserProfileInDb(authed.uid, cleanName, cleanPhoto);

      res.json({
        profile: {
          id: authed.uid,
          userId: authed.uid,
          displayName: updated?.displayName || cleanName,
          photoUrl: updated?.photoUrl ?? cleanPhoto,
          createdAt: updated?.createdAt,
          updatedAt: updated?.updatedAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/is-admin', requireAuth, (req, res) => {
    const authed = (req as AuthedRequest).authUser!;
    res.json({ isAdmin: Boolean(authed.isAdmin || isAdminEmail(authed.email)) });
  });

  // =========================================================================
  // Workspace Bootstrap & Bulk Snapshot
  // =========================================================================

  router.post('/workspace/bootstrap', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const bodySchema = z.object({
        businessName: z.string().trim().max(140).optional(),
        ownerName: z.string().trim().max(120).optional(),
        recordLogin: z.boolean().optional(),
      });
      const parsed = bodySchema.safeParse(req.body || {});
      const defaults = parsed.success ? parsed.data : undefined;

      if (defaults?.recordLogin) {
        await recordUserLoginInDb(authed.uid, true);
      }

      const workspace = await ensureWorkspaceDefaultsInDb(authed, defaults);
      res.json({
        workspace,
        isAdmin: Boolean(authed.isAdmin || isAdminEmail(authed.email)),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/workspace/all', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const workspace = await ensureWorkspaceDefaultsInDb(authed);
      res.json({ workspace });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Businesses
  // =========================================================================

  router.post('/businesses', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = z.object({ name: z.string().trim().min(1).max(140) }).safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message || 'Business name is required.' });
        return;
      }

      const result = await createBusinessInDb(authed.uid, parsed.data.name);
      res.status(201).json(result);
    } catch (err) {
      const custom = err as Error & { status?: number };
      if (custom.status) {
        res.status(custom.status).json({ error: custom.message });
        return;
      }
      next(err);
    }
  });

  router.put('/businesses/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const bizId = assertSafeId(req.params.id, 'business ID');
      const parsed = z.object({ name: z.string().trim().min(1).max(140) }).safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message || 'Business name is required.' });
        return;
      }

      const result = await renameBusinessInDb(authed.uid, bizId, parsed.data.name);
      res.json(result);
    } catch (err) {
      const custom = err as Error & { status?: number };
      if (custom.status) {
        res.status(custom.status).json({ error: custom.message });
        return;
      }
      next(err);
    }
  });

  router.delete('/businesses/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const bizId = assertSafeId(req.params.id, 'business ID');
      const result = await deleteBusinessInDb(authed.uid, bizId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Expense Categories
  // =========================================================================

  router.post('/expense-categories', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        mode: z.enum(['business', 'personal']),
        label: z.string().trim().min(1).max(60),
        photoUrl: z.string().max(90000).optional().default(''),
        quantity: z.coerce.number().min(0).max(9999999).optional().default(0),
        unitPrice: z.coerce.number().min(0).max(999999999).optional().default(0),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
        return;
      }

      const cleanLabel = parsed.data.label.trim().slice(0, 60);
      const slug = cleanLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
      const key = `cat_${slug || 'item'}_${crypto.randomBytes(2).toString('hex')}`;

      const result = await createExpenseCategoryInDb({
        uid: authed.uid,
        mode: parsed.data.mode,
        key,
        label: cleanLabel,
        photoUrl: (parsed.data.photoUrl || '').slice(0, 80000),
        quantity: Math.max(0, Math.min(9999999, Math.round(parsed.data.quantity * 100) / 100)),
        unitPrice: clampMoney(parsed.data.unitPrice),
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.put('/expense-categories/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const catId = assertSafeId(req.params.id, 'category ID');
      const schema = z.object({
        label: z.string().trim().min(1).max(60).optional(),
        photoUrl: z.string().max(90000).optional(),
        quantity: z.coerce.number().min(0).max(9999999).optional(),
        unitPrice: z.coerce.number().min(0).max(999999999).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message || 'Invalid category update.' });
        return;
      }

      const list = await updateExpenseCategoryInDb(authed.uid, catId, {
        ...(parsed.data.label !== undefined ? { label: parsed.data.label.trim().slice(0, 60) } : {}),
        ...(parsed.data.photoUrl !== undefined
          ? { photoUrl: parsed.data.photoUrl.slice(0, 80000) }
          : {}),
        ...(parsed.data.quantity !== undefined
          ? { quantity: Math.max(0, Math.min(9999999, Math.round(parsed.data.quantity * 100) / 100)) }
          : {}),
        ...(parsed.data.unitPrice !== undefined
          ? { unitPrice: clampMoney(parsed.data.unitPrice) }
          : {}),
      });

      res.json({ expenseCategories: list });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/expense-categories/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const catId = assertSafeId(req.params.id, 'category ID');
      const list = await deleteExpenseCategoryInDb(authed.uid, catId);
      res.json({ expenseCategories: list });
    } catch (err) {
      next(err);
    }
  });

  router.post('/expense-categories/restore-defaults', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = z.object({ mode: z.enum(['business', 'personal']) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid mode.' });
        return;
      }
      const list = await restoreDefaultExpenseCategoriesInDb(authed.uid, parsed.data.mode);
      res.json({ expenseCategories: list });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Expenses & Receipt Blobs
  // =========================================================================

  router.get('/expenses/:id/receipts', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const expenseId = assertSafeId(req.params.id, 'expense ID');
      const receipts = await listExpenseReceiptsInDb(authed.uid, expenseId);
      res.json({ receipts });
    } catch (err) {
      next(err);
    }
  });

  router.post('/expenses/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        existingId: z.string().max(128).optional(),
        businessId: z.string().max(128).optional(),
        values: z.object({
          mode: z.enum(['business', 'personal']),
          title: z.string().trim().min(1).max(200),
          description: z.string().trim().max(4000).default(''),
          category: z.string().trim().min(1).max(64),
          amount: z.coerce.number().min(0).max(999999999),
          paidAmount: z.coerce.number().min(0).max(999999999).optional(),
          dueAmount: z.coerce.number().min(0).max(999999999).optional(),
          paymentStatus: z.enum(['paid', 'partial', 'due']).optional(),
          quantity: z.coerce.number().min(0).max(9999999).default(0),
          unitPrice: z.coerce.number().min(0).max(999999999).default(0),
          currency: z.enum(['BDT', 'USD']),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          paymentMethod: z.enum(['bKash', 'Nagad', 'Rocket', 'Bank Transfer', 'Cash', 'Card']),
          adAccountId: z.string().trim().max(120).default(''),
          campaignName: z.string().trim().max(160).default(''),
          partnerOrAgency: z.string().trim().max(160).default(''),
          modelName: z.string().trim().max(120).default(''),
          photographerName: z.string().trim().max(120).default(''),
          studioName: z.string().trim().max(120).default(''),
          vendorOrCourier: z.string().trim().max(160).default(''),
          sourceProductId: z.string().trim().max(128).optional(),
          sourceStockLogId: z.string().trim().max(128).optional(),
        }),
        receipts: z.array(stagedAssetSchema).max(10).default([]),
        removedReceiptIds: z.array(z.string().max(128)).max(20).default([]),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense data.' });
        return;
      }

      const { existingId, businessId, values, receipts, removedReceiptIds } = parsed.data;
      const expenseId = existingId ? assertSafeId(existingId, 'expense ID') : generateServerId('exp');
      const now = new Date();
      const existing = existingId ? await getExpenseByIdInDb(authed.uid, expenseId) : null;

      const thumb =
        receipts.find((r) => r.thumbDataUrl)?.thumbDataUrl ||
        (receipts.length > 0 ? existing?.receiptThumb || '' : '');
      const resolvedBusinessId =
        values.mode === 'business'
          ? (businessId !== undefined ? businessId : existing?.businessId || '').slice(0, 128)
          : '';

      const amountRounded = clampMoney(values.amount);
      const payment = resolveExpensePaymentServer({
        amount: amountRounded,
        paidAmount: values.paidAmount,
        dueAmount: values.dueAmount,
        paymentStatus: values.paymentStatus,
      });

      const newReceipts = receipts
        .slice(0, 10)
        .filter((asset) => !asset.isExisting)
        .map((asset) => ({
          id: generateServerId('rcp'),
          expenseId,
          userId: authed.uid,
          fileName: asset.fileName.slice(0, 200) || 'receipt.jpg',
          mimeType: asset.mimeType,
          width: Math.max(1, Math.min(8000, Math.round(asset.width))),
          height: Math.max(1, Math.min(8000, Math.round(asset.height))),
          sizeBytes: Math.max(1, Math.min(700000, asset.dataUrl.length)),
          dataUrl: asset.dataUrl.slice(0, 700000),
          createdAt: now,
          updatedAt: now,
        }));

      const safeRemovedIds = removedReceiptIds.map((rid) => assertSafeId(rid, 'receipt ID'));

      const nextExpenses = await upsertExpenseWithReceiptsInDb({
        expenseRow: {
          id: expenseId,
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: resolvedBusinessId,
          mode: values.mode,
          title: values.title.trim().slice(0, 200),
          description: values.description.trim().slice(0, 4000),
          category: values.category,
          amount: amountRounded,
          paidAmount: payment.paidAmount,
          dueAmount: payment.dueAmount,
          paymentStatus: payment.paymentStatus,
          quantity: Math.max(0, Math.min(9999999, Math.round((values.quantity || 0) * 100) / 100)),
          unitPrice: clampMoney(values.unitPrice),
          currency: values.currency,
          date: values.date,
          paymentMethod: values.paymentMethod,
          adAccountId: values.adAccountId.trim().slice(0, 120),
          campaignName: values.campaignName.trim().slice(0, 160),
          partnerOrAgency: values.partnerOrAgency.trim().slice(0, 160),
          modelName: values.modelName.trim().slice(0, 120),
          photographerName: values.photographerName.trim().slice(0, 120),
          studioName: values.studioName.trim().slice(0, 120),
          vendorOrCourier: values.vendorOrCourier.trim().slice(0, 160),
          sourceProductId: (values.sourceProductId ?? existing?.sourceProductId ?? '').slice(0, 128),
          sourceStockLogId: (values.sourceStockLogId ?? existing?.sourceStockLogId ?? '').slice(0, 128),
          receiptThumb: thumb.slice(0, 80000),
          receiptCount: Math.min(10, receipts.length),
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        isUpdate: Boolean(existing),
        newReceipts,
        removedReceiptIds: safeRemovedIds,
      });

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: values.mode,
        businessId: resolvedBusinessId,
        action: existing ? 'expense_updated' : 'expense_created',
        summary: `${existing ? 'Updated' : 'Logged'} ${values.mode} expense: ${values.title.trim().slice(0, 200)}`,
        entityType: 'expense',
        entityId: expenseId,
        amount: amountRounded,
        currency: values.currency,
      });

      res.json({ expenseId, expenses: nextExpenses, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/expenses/import', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = expenseImportBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense CSV batch.' });
        return;
      }

      const now = new Date();
      const resolvedBusinessId = (parsed.data.businessId || '').slice(0, 128);
      let totalImportedAmount = 0;

      const rowsToInsert = parsed.data.rows.map((row) => {
        const amountRounded = clampMoney(row.amount);
        totalImportedAmount = Math.round((totalImportedAmount + amountRounded) * 100) / 100;
        const payment = resolveExpensePaymentServer({
          amount: amountRounded,
          paidAmount: row.paidAmount,
          dueAmount: row.dueAmount,
          paymentStatus: row.paymentStatus,
        });
        return {
          id: generateServerId('exp'),
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: row.mode === 'business' ? resolvedBusinessId : '',
          mode: row.mode,
          title: row.title.trim().slice(0, 200),
          description: row.description.trim().slice(0, 4000),
          category: row.category.trim().slice(0, 64),
          amount: amountRounded,
          paidAmount: payment.paidAmount,
          dueAmount: payment.dueAmount,
          paymentStatus: payment.paymentStatus,
          quantity: Math.max(0, Math.min(9999999, Math.round((row.quantity || 0) * 100) / 100)),
          unitPrice: clampMoney(row.unitPrice),
          currency: row.currency,
          date: row.date,
          paymentMethod: row.paymentMethod,
          adAccountId: row.adAccountId.trim().slice(0, 120),
          campaignName: row.campaignName.trim().slice(0, 160),
          partnerOrAgency: row.partnerOrAgency.trim().slice(0, 160),
          modelName: row.modelName.trim().slice(0, 120),
          photographerName: row.photographerName.trim().slice(0, 120),
          studioName: row.studioName.trim().slice(0, 120),
          vendorOrCourier: row.vendorOrCourier.trim().slice(0, 160),
          sourceProductId: '',
          sourceStockLogId: '',
          receiptThumb: '',
          receiptCount: 0,
          createdAt: now,
          updatedAt: now,
        };
      });

      const nextExpenses = await insertExpenseBatchInDb(authed.uid, rowsToInsert);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: resolvedBusinessId,
        action: 'expense_created',
        summary: `Imported ${rowsToInsert.length} expense(s) via CSV`,
        entityType: 'expense',
        entityId: '',
        amount: totalImportedAmount,
        currency: 'BDT',
      });

      res.json({
        importedCount: rowsToInsert.length,
        expenses: nextExpenses,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/expenses/:id/payment', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const expenseId = assertSafeId(req.params.id, 'expense ID');
      const parsed = z
        .object({ nextPaidAmount: z.coerce.number().min(0).max(999999999) })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment amount.' });
        return;
      }

      const target = await getExpenseByIdInDb(authed.uid, expenseId);
      if (!target) {
        res.status(404).json({ error: 'Expense not found.' });
        return;
      }

      const payment = resolveExpensePaymentServer({
        amount: Number(target.amount) || 0,
        paidAmount: parsed.data.nextPaidAmount,
      });
      const nextExpenses = await updateExpensePaymentInDb(authed.uid, expenseId, payment);

      const statusNote =
        payment.paymentStatus === 'paid'
          ? 'marked fully paid'
          : payment.paymentStatus === 'partial'
          ? `partial paid (${payment.paidAmount} paid, ${payment.dueAmount} due)`
          : `marked due (${payment.dueAmount} due)`;

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: (target.mode as 'business' | 'personal') || 'business',
        businessId: target.businessId || '',
        action: 'expense_updated',
        summary: `Expense "${target.title}" ${statusNote}`,
        entityType: 'expense',
        entityId: expenseId,
        amount: payment.paidAmount,
        currency: (target.currency as 'BDT' | 'USD') || 'BDT',
      });

      res.json({ expenses: nextExpenses, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/expenses/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const expenseId = assertSafeId(req.params.id, 'expense ID');
      const target = await getExpenseByIdInDb(authed.uid, expenseId);
      const nextExpenses = await deleteExpenseInDb(authed.uid, expenseId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: (target.mode as 'business' | 'personal') || 'business',
          businessId: target.businessId || '',
          action: 'expense_deleted',
          summary: `Deleted expense: ${target.title}`,
          entityType: 'expense',
          entityId: expenseId,
          amount: Number(target.amount) || 0,
          currency: (target.currency as 'BDT' | 'USD') || 'BDT',
        });
      }

      res.json({ expenses: nextExpenses, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Products & Photos
  // =========================================================================

  router.get('/products/:id/photos', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const productId = assertSafeId(req.params.id, 'product ID');
      const photos = await listProductPhotosInDb(authed.uid, productId);
      res.json({ photos });
    } catch (err) {
      next(err);
    }
  });

  router.post('/products/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        existingId: z.string().max(128).optional(),
        businessId: z.string().max(128).optional(),
        values: z.object({
          name: z.string().trim().min(1).max(200),
          sku: z.string().trim().min(1).max(60),
          category: z.string().trim().min(1).max(80),
          purchaseCost: z.coerce.number().min(0).max(999999999),
          sellingPrice: z.coerce.number().min(0).max(999999999),
          currency: z.enum(['BDT', 'USD']),
          stockQty: z.coerce.number().int().min(0).max(9999999),
          lowStockThreshold: z.coerce.number().int().min(0).max(99999),
          notes: z.string().trim().max(4000).default(''),
          variants: z
            .array(
              z.object({
                id: z.string().trim().max(64).optional(),
                color: z.string().trim().min(1).max(60),
                hex: z.string().trim().max(20).optional(),
                sizes: z
                  .array(
                    z.object({
                      size: z.string().trim().min(1).max(32),
                      quantity: z.coerce.number().int().min(0).max(999999),
                    })
                  )
                  .max(40)
                  .default([]),
                quantity: z.coerce.number().int().min(0).max(999999).optional(),
              })
            )
            .max(40)
            .default([]),
          attributes: z
            .object({
              brand: z.string().trim().max(100).optional(),
              fabricOrMaterial: z.string().trim().max(120).optional(),
              fitOrStyle: z.string().trim().max(120).optional(),
              shadeOrFlavor: z.string().trim().max(120).optional(),
              volumeOrWeight: z.string().trim().max(80).optional(),
              expiryDate: z.string().trim().max(32).optional(),
              modelCode: z.string().trim().max(80).optional(),
              warrantyMonths: z.coerce.number().int().min(0).max(240).optional(),
              dimensions: z.string().trim().max(120).optional(),
            })
            .default({}),
          logInitialExpense: z.boolean().optional().default(true),
          initialExpensePaymentStatus: z.enum(['paid', 'partial', 'due']).optional().default('paid'),
          initialExpensePaidAmount: z.coerce.number().min(0).max(999999999).optional(),
        }),
        photos: z.array(stagedAssetSchema).max(20).default([]),
        removedPhotoIds: z.array(z.string().max(128)).max(30).default([]),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data.' });
        return;
      }

      const { existingId, businessId, values, photos, removedPhotoIds } = parsed.data;
      const productId = existingId ? assertSafeId(existingId, 'product ID') : generateServerId('prd');
      const now = new Date();
      const existing = existingId ? await getProductByIdInDb(authed.uid, productId) : null;

      const captionUpdates: Array<{ id: string; caption: string }> = [];
      const newPhotos = [];

      for (const photo of photos.slice(0, 20)) {
        if (photo.isExisting && photo.id) {
          captionUpdates.push({
            id: assertSafeId(photo.id, 'photo ID'),
            caption: (photo.caption || '').trim().slice(0, 300),
          });
        } else {
          newPhotos.push({
            id: generateServerId('pph'),
            productId,
            userId: authed.uid,
            fileName: photo.fileName.slice(0, 200) || 'product.jpg',
            mimeType: photo.mimeType,
            caption: (photo.caption || '').trim().slice(0, 300),
            width: Math.max(1, Math.min(8000, Math.round(photo.width))),
            height: Math.max(1, Math.min(8000, Math.round(photo.height))),
            sizeBytes: Math.max(1, Math.min(700000, photo.dataUrl.length)),
            dataUrl: photo.dataUrl.slice(0, 700000),
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      const thumb =
        photos.find((p) => p.thumbDataUrl)?.thumbDataUrl ||
        (photos.length > 0 ? existing?.thumbnailUrl || '' : '');
      const resolvedBusinessId = (
        businessId !== undefined ? businessId : existing?.businessId || ''
      ).slice(0, 128);
      const purchaseCost = clampMoney(values.purchaseCost);
      const sanitizedVariants: ProductColorVariant[] = (values.variants || [])
        .map((v, idx) => {
          const sizes = (v.sizes || []).map((sz) => ({
            size: sz.size.trim().slice(0, 32),
            quantity: Math.max(0, Math.round(Number(sz.quantity) || 0)),
          }));
          const colorQty =
            sizes.length > 0
              ? sizes.reduce((sum, sz) => sum + sz.quantity, 0)
              : Math.max(0, Math.round(Number(v.quantity) || 0));
          return {
            id: (v.id || `var_${idx + 1}`).slice(0, 64),
            color: v.color.trim().slice(0, 60),
            hex: (v.hex || '').trim().slice(0, 20),
            sizes,
            quantity: colorQty,
          };
        })
        .filter((v) => v.color !== '');

      const variantsTotalStock = sanitizedVariants.reduce(
        (sum, v) => sum + (v.quantity || 0),
        0
      );
      const stockQty =
        sanitizedVariants.length > 0
          ? variantsTotalStock
          : Math.max(0, Math.round(values.stockQty));
      const cleanName = values.name.trim().slice(0, 200);
      const cleanSku = values.sku.trim().slice(0, 60);

      const nextProducts = await upsertProductWithPhotosInDb({
        productRow: {
          id: productId,
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: resolvedBusinessId,
          name: cleanName,
          sku: cleanSku,
          category: values.category.trim().slice(0, 80),
          purchaseCost,
          sellingPrice: clampMoney(values.sellingPrice),
          currency: values.currency,
          stockQty,
          lowStockThreshold: Math.max(0, Math.round(values.lowStockThreshold)),
          notes: values.notes.trim().slice(0, 4000),
          variants: sanitizedVariants,
          attributes: values.attributes || {},
          thumbnailUrl: thumb.slice(0, 80000),
          photoCount: Math.min(20, photos.length),
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        isUpdate: Boolean(existing),
        newPhotos,
        captionUpdates,
        removedPhotoIds: removedPhotoIds.map((pid) => assertSafeId(pid, 'photo ID')),
      });

      const prevStock = Number(existing?.stockQty) || 0;
      let nextExpenses: Awaited<ReturnType<typeof listExpensesInDb>> | undefined = undefined;
      if (!existing && stockQty > 0) {
        const stockLogId = await appendProductStockLogInDb({
          userId: authed.uid,
          businessId: resolvedBusinessId,
          productId,
          productName: cleanName,
          sku: cleanSku,
          changeType: 'initial',
          quantityDelta: stockQty,
          previousQty: 0,
          newQty: stockQty,
          unitCost: purchaseCost,
          date: getTodayDhakaDate(),
          notes: 'Initial stock created',
        });

        const initialInventoryTotal = clampMoney(stockQty * purchaseCost);
        if (values.logInitialExpense !== false && initialInventoryTotal > 0) {
          const payment = resolveExpensePaymentServer({
            amount: initialInventoryTotal,
            paidAmount: values.initialExpensePaidAmount,
            paymentStatus: values.initialExpensePaymentStatus,
          });
          nextExpenses = await upsertExpenseWithReceiptsInDb({
            expenseRow: {
              id: generateServerId('exp'),
              userId: authed.uid,
              userEmail: authed.email.slice(0, 254),
              businessId: resolvedBusinessId,
              mode: 'business',
              title: `Stock Purchase: ${cleanName} (${cleanSku})`.slice(0, 200),
              description: `Auto-added from initial inventory (${stockQty} pcs × ${purchaseCost} ${values.currency}). Edit Paid/Due anytime.`,
              category: 'raw_materials',
              amount: initialInventoryTotal,
              paidAmount: payment.paidAmount,
              dueAmount: payment.dueAmount,
              paymentStatus: payment.paymentStatus,
              quantity: stockQty,
              unitPrice: purchaseCost,
              currency: values.currency,
              date: getTodayDhakaDate(),
              paymentMethod: 'Cash',
              adAccountId: '',
              campaignName: '',
              partnerOrAgency: '',
              modelName: '',
              photographerName: '',
              studioName: '',
              vendorOrCourier: '',
              sourceProductId: productId,
              sourceStockLogId: stockLogId || '',
              receiptThumb: '',
              receiptCount: 0,
              createdAt: now,
              updatedAt: now,
            },
            isUpdate: false,
            newReceipts: [],
            removedReceiptIds: [],
          });
        }
      } else if (existing && stockQty !== prevStock) {
        await appendProductStockLogInDb({
          userId: authed.uid,
          businessId: resolvedBusinessId,
          productId,
          productName: cleanName,
          sku: cleanSku,
          changeType: 'manual_adjust',
          quantityDelta: stockQty - prevStock,
          previousQty: prevStock,
          newQty: stockQty,
          unitCost: purchaseCost,
          date: getTodayDhakaDate(),
          notes: 'Stock updated from product form',
        });
      }

      const [nextStockLogs, logs] = await Promise.all([
        listProductStockLogsInDb(authed.uid),
        appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: resolvedBusinessId,
          action: existing ? 'product_updated' : 'product_created',
          summary: `${existing ? 'Updated' : 'Added'} product ${cleanSku}: ${cleanName} (${stockQty} units)`,
          entityType: 'product',
          entityId: productId,
          amount: purchaseCost * stockQty,
          currency: values.currency,
        }),
      ]);

      res.json({
        productId,
        products: nextProducts,
        productStockLogs: nextStockLogs,
        ...(nextExpenses ? { expenses: nextExpenses } : {}),
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/products/:id/restock', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const productId = assertSafeId(req.params.id, 'product ID');
      const parsed = z
        .object({
          quantityAdded: z.coerce.number().int().min(1).max(9999999),
          variantColor: z.string().trim().max(60).default(''),
          variantSize: z.string().trim().max(32).default(''),
          unitCost: z.coerce.number().min(0).max(999999999).optional(),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          notes: z.string().trim().max(400).default(''),
          logExpense: z.boolean().optional().default(true),
          expensePaymentStatus: z.enum(['paid', 'partial', 'due']).optional().default('paid'),
          expensePaidAmount: z.coerce.number().min(0).max(999999999).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid restock request.' });
        return;
      }

      const result = await restockProductInDb(authed.uid, productId, parsed.data);
      if (!result) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const variantTag = [parsed.data.variantColor, parsed.data.variantSize]
        .filter(Boolean)
        .join(' / ');
      const effectiveUnitCost = Number(result.product.purchaseCost) || 0;
      const restockCostTotal = clampMoney(effectiveUnitCost * parsed.data.quantityAdded);
      let nextExpenses: Awaited<ReturnType<typeof listExpensesInDb>> | undefined = undefined;

      if (parsed.data.logExpense !== false && restockCostTotal > 0) {
        const now = new Date();
        const payment = resolveExpensePaymentServer({
          amount: restockCostTotal,
          paidAmount: parsed.data.expensePaidAmount,
          paymentStatus: parsed.data.expensePaymentStatus,
        });
        nextExpenses = await upsertExpenseWithReceiptsInDb({
          expenseRow: {
            id: generateServerId('exp'),
            userId: authed.uid,
            userEmail: authed.email.slice(0, 254),
            businessId: result.product.businessId || '',
            mode: 'business',
            title: `Restock: ${result.product.name}${variantTag ? ` (${variantTag})` : ''}`.slice(0, 200),
            description: `Auto-added from inventory restock (+${parsed.data.quantityAdded} pcs × ${effectiveUnitCost} ${result.product.currency})${parsed.data.notes ? ` · ${parsed.data.notes}` : ''}`.slice(0, 4000),
            category: 'raw_materials',
            amount: restockCostTotal,
            paidAmount: payment.paidAmount,
            dueAmount: payment.dueAmount,
            paymentStatus: payment.paymentStatus,
            quantity: parsed.data.quantityAdded,
            unitPrice: effectiveUnitCost,
            currency: (result.product.currency as 'BDT' | 'USD') || 'BDT',
            date: parsed.data.date,
            paymentMethod: 'Cash',
            adAccountId: '',
            campaignName: '',
            partnerOrAgency: '',
            modelName: '',
            photographerName: '',
            studioName: '',
            vendorOrCourier: '',
            sourceProductId: productId,
            sourceStockLogId: result.stockLogId || '',
            receiptThumb: '',
            receiptCount: 0,
            createdAt: now,
            updatedAt: now,
          },
          isUpdate: false,
          newReceipts: [],
          removedReceiptIds: [],
        });
      }

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: result.product.businessId || '',
        action: 'product_restocked',
        summary: `Restocked +${parsed.data.quantityAdded} units of ${result.product.sku}: ${result.product.name}${
          variantTag ? ` (${variantTag})` : ''
        }`,
        entityType: 'product',
        entityId: productId,
        amount: restockCostTotal,
        currency: (result.product.currency as 'BDT' | 'USD') || 'BDT',
      });

      res.json({
        products: result.products,
        productStockLogs: result.productStockLogs,
        ...(nextExpenses ? { expenses: nextExpenses } : {}),
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/products/:id/stock', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const productId = assertSafeId(req.params.id, 'product ID');
      const parsed = z
        .object({ newStockQty: z.coerce.number().min(0).max(9999999) })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid stock quantity.' });
        return;
      }

      const target = await getProductByIdInDb(authed.uid, productId);
      if (!target) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const cleanQty = Math.max(0, Math.min(9999999, Math.round(parsed.data.newStockQty)));
      const stockResult = await adjustProductStockInDb(
        authed.uid,
        productId,
        cleanQty,
        getTodayDhakaDate()
      );

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: target.businessId || '',
        action: 'product_updated',
        summary: `Adjusted stock for ${target.sku} (${target.name}) to ${cleanQty} units`,
        entityType: 'product',
        entityId: productId,
        amount: (Number(target.purchaseCost) || 0) * cleanQty,
        currency: (target.currency as 'BDT' | 'USD') || 'BDT',
      });

      res.json({
        products: stockResult.products,
        productStockLogs: stockResult.productStockLogs,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/products/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const productId = assertSafeId(req.params.id, 'product ID');
      const target = await getProductByIdInDb(authed.uid, productId);
      const nextProducts = await deleteProductInDb(authed.uid, productId);

      const [nextStockLogs, snap] = await Promise.all([
        listProductStockLogsInDb(authed.uid),
        getWorkspaceSnapshotInDb(authed.uid),
      ]);

      let logs = snap.activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: target.businessId || '',
          action: 'product_deleted',
          summary: `Removed product ${target.sku}: ${target.name}`,
          entityType: 'product',
          entityId: productId,
          amount: (Number(target.purchaseCost) || 0) * (Number(target.stockQty) || 0),
          currency: (target.currency as 'BDT' | 'USD') || 'BDT',
        });
      }

      res.json({ products: nextProducts, productStockLogs: nextStockLogs, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Customers & Orders
  // =========================================================================

  router.post('/customers/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        existingId: z.string().max(128).optional(),
        businessId: z.string().max(128).optional(),
        recordOrder: z.boolean().optional(),
        values: z.object({
          serialNumber: z.coerce.number().int().min(1).max(9999999).default(1),
          orderDate: z.string().max(20).default(''),
          bookedDate: z.string().max(20).default(''),
          name: z.string().trim().min(1).max(140),
          phone: z.string().trim().min(5).max(30),
          numberOption: z
            .enum(['Call / Phone', 'WhatsApp', 'bKash', 'Nagad', 'Rocket', 'Alternate'])
            .default('Call / Phone'),
          email: z.string().trim().max(140).default(''),
          address: z.string().trim().max(240).default(''),
          district: z.string().trim().max(80).default('Dhaka'),
          zone: z.string().trim().max(80).default(''),
          area: z.string().trim().max(80).default(''),
          itemType: z.enum(['parcel', 'document']).default('parcel'),
          storeName: z.string().trim().max(120).default(''),
          merchantOrderId: z.string().trim().max(64).default(''),
          itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
          productName: z.string().trim().max(160).default(''),
          productSize: z.string().trim().max(40).default(''),
          quantity: z.coerce.number().min(0).max(99999).default(1),
          unitPrice: z.coerce.number().min(0).max(999999999).default(0),
          items: z
            .array(
              z.object({
                id: z.string().trim().max(64).optional(),
                productId: z.string().trim().max(128).optional().default(''),
                productName: z.string().trim().max(160).default(''),
                productColor: z.string().trim().max(60).optional().default(''),
                productSize: z.string().trim().max(40).default(''),
                quantity: z.coerce.number().min(0).max(99999).default(1),
                unitPrice: z.coerce.number().min(0).max(999999999).default(0),
              })
            )
            .max(30)
            .optional(),
          deliveryCharge: z.coerce.number().min(0).max(999999999).default(0),
          actualDeliveryCharge: z
            .union([z.literal(''), z.null(), z.coerce.number().min(0).max(999999999)])
            .optional(),
          amountToCollect: z.coerce.number().min(0).max(999999999).default(0),
          paidAmount: z.coerce.number().min(0).max(999999999).default(0),
          dueAmount: z.coerce.number().min(0).max(999999999).default(0),
          orderDetails: z.string().trim().max(500).default(''),
          orderStatus: z.enum(CUSTOMER_ORDER_STATUS_ENUM).default('pending'),
          returnReason: z.string().trim().max(500).default(''),
          source: z.enum(['manual', 'csv', 'website']).default('manual'),
          approvalStatus: z.enum(['approved', 'pending_approval', 'rejected']).default('approved'),
          externalOrderId: z.string().trim().max(120).default(''),
          notes: z.string().trim().max(1000).default(''),
        }),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customer data.' });
        return;
      }

      const { existingId, businessId, recordOrder, values } = parsed.data;
      const customerId = existingId
        ? assertSafeId(existingId, 'customer ID')
        : generateServerId('cst');
      const now = new Date();
      const existing = existingId ? await getCustomerByIdInDb(authed.uid, customerId) : null;

      const resolvedBusinessId = (
        businessId !== undefined ? businessId : existing?.businessId || ''
      ).slice(0, 128);

      const sanitizedItems = (values.items || [])
        .map((item, idx) => ({
          id: (item.id || `item_${idx + 1}`).slice(0, 64),
          productId: (item.productId || '').trim().slice(0, 128),
          productName: item.productName.trim().slice(0, 160),
          productColor: (item.productColor || '').trim().slice(0, 60),
          productSize: item.productSize.trim().slice(0, 40),
          quantity: Math.max(0, Math.min(99999, Number(item.quantity) || 0)),
          unitPrice: clampMoney(item.unitPrice),
        }))
        .filter(
          (item) =>
            item.productId !== '' ||
            item.productName !== '' ||
            item.productColor !== '' ||
            item.productSize !== '' ||
            item.unitPrice > 0 ||
            item.quantity > 0
        );

      const deliveryCharge = clampMoney(values.deliveryCharge);
      const explicitAmountToCollect = clampMoney(values.amountToCollect);
      let quantity = Math.max(0, Math.min(99999, Number(values.quantity) || 0));
      let unitPrice = clampMoney(values.unitPrice);
      let resolvedProductName = values.productName.trim().slice(0, 160);
      let resolvedProductSize = values.productSize.trim().slice(0, 40);
      let productSubtotal = Math.round(quantity * unitPrice * 100) / 100;

      if (sanitizedItems.length > 0) {
        quantity = sanitizedItems.reduce((sum, item) => sum + item.quantity, 0);
        const itemsSubtotal =
          Math.round(
            sanitizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100
          ) / 100;
        if (itemsSubtotal > 0) {
          productSubtotal = itemsSubtotal;
        } else if (explicitAmountToCollect > 0) {
          productSubtotal = Math.max(
            0,
            Math.round((explicitAmountToCollect - deliveryCharge) * 100) / 100
          );
        } else {
          productSubtotal = 0;
        }
        unitPrice =
          sanitizedItems.length === 1
            ? sanitizedItems[0].unitPrice > 0
              ? sanitizedItems[0].unitPrice
              : quantity > 0
              ? Math.round((productSubtotal / quantity) * 100) / 100
              : 0
            : quantity > 0
            ? Math.round((productSubtotal / quantity) * 100) / 100
            : sanitizedItems[0].unitPrice;
        const namesSummary = sanitizedItems
          .map((item) => item.productName)
          .filter(Boolean)
          .join(', ');
        if (namesSummary) {
          resolvedProductName = namesSummary.slice(0, 160);
        }
        const sizesSummary = sanitizedItems
          .map((item) => item.productSize)
          .filter(Boolean)
          .join(', ');
        if (sizesSummary) {
          resolvedProductSize = sizesSummary.slice(0, 40);
        }
      } else if (productSubtotal === 0 && explicitAmountToCollect > 0) {
        productSubtotal = Math.max(
          0,
          Math.round((explicitAmountToCollect - deliveryCharge) * 100) / 100
        );
      }

      const resolvedAmountToCollect =
        explicitAmountToCollect > 0 && productSubtotal === 0 && sanitizedItems.length === 0
          ? explicitAmountToCollect
          : Math.round((productSubtotal + deliveryCharge) * 100) / 100;

      const canonicalStatus = normalizeOrderStatusServer(values.orderStatus);
      const isReturned = RETURN_STATUS_SET.has(canonicalStatus);
      const hasOrderInfo = Boolean(
        resolvedProductName ||
          sanitizedItems.length > 0 ||
          productSubtotal > 0 ||
          deliveryCharge > 0 ||
          resolvedAmountToCollect > 0
      );

      const serialNumber = Math.max(
        1,
        Math.min(
          9999999,
          Math.round(Number(values.serialNumber) || Number(existing?.serialNumber) || 1)
        )
      );
      const resolvedOrderDate =
        (values.orderDate || '').trim().slice(0, 10) ||
        existing?.orderDate ||
        existing?.lastOrderDate ||
        getTodayDhakaDate();

      // Fix revenue (strictly excluding deliveryCharge) AND fix stale totalSpent on order edit!
      const baseOrders = existing ? Number(existing.totalOrders) || 0 : 0;
      const baseSpent = existing ? Number(existing.totalSpent) || 0 : 0;
      const effectiveNewRevenue = isReturned ? 0 : productSubtotal;
      let nextOrders = baseOrders;
      let nextSpent = baseSpent;

      if (!existing) {
        nextOrders = hasOrderInfo ? 1 : 0;
        nextSpent = hasOrderInfo ? effectiveNewRevenue : 0;
      } else if (recordOrder && hasOrderInfo) {
        nextOrders = Math.min(999999, baseOrders + 1);
        nextSpent = Math.min(
          999999999,
          Math.round((baseSpent + effectiveNewRevenue) * 100) / 100
        );
      } else {
        // Editing existing order: recalculate revenue cleanly without deliveryCharge!
        nextOrders = baseOrders === 0 && hasOrderInfo ? 1 : baseOrders;
        if (baseOrders <= 1) {
          nextSpent = effectiveNewRevenue;
        } else {
          const oldTotals = getCustomerOrderTotalsServer(
            existing as unknown as Record<string, unknown>
          );
          const wasReturned = RETURN_STATUS_SET.has(
            normalizeOrderStatusServer(existing.orderStatus)
          );
          const oldOrderRevenue = wasReturned ? 0 : oldTotals.productSubtotal;
          nextSpent = Math.max(
            0,
            Math.min(
              999999999,
              Math.round((baseSpent - oldOrderRevenue + effectiveNewRevenue) * 100) / 100
            )
          );
        }
      }

      const nextLastOrderDate =
        recordOrder && hasOrderInfo
          ? resolvedOrderDate
          : existing
          ? existing.lastOrderDate || resolvedOrderDate
          : resolvedOrderDate;

      const itemWeight = Math.max(
        0.1,
        Math.min(500, Math.round((Number(values.itemWeight) || 0.5) * 100) / 100)
      );

      let paidAmount = clampMoney(values.paidAmount);
      let dueAmount = clampMoney(values.dueAmount);
      const referenceTotal =
        resolvedAmountToCollect > 0 ? resolvedAmountToCollect : nextSpent;

      if (canonicalStatus === 'paid_return') {
        dueAmount = Math.max(0, Math.round((deliveryCharge - paidAmount) * 100) / 100);
      } else if (isReturned) {
        paidAmount = 0;
        dueAmount = 0;
      } else if (
        canonicalStatus === 'paid_delivered' &&
        paidAmount === 0 &&
        dueAmount === 0 &&
        referenceTotal > 0
      ) {
        paidAmount = referenceTotal;
        dueAmount = 0;
      } else if (canonicalStatus === 'due' && dueAmount <= 0.001 && referenceTotal > 0) {
        if (paidAmount >= referenceTotal - 0.01) {
          paidAmount = 0;
        }
        dueAmount = Math.max(0, Math.round((referenceTotal - paidAmount) * 100) / 100);
      } else if (
        canonicalStatus !== 'paid_delivered' &&
        existing &&
        normalizeOrderStatusServer(existing.orderStatus) === 'paid_delivered' &&
        paidAmount >= referenceTotal - 0.01 &&
        referenceTotal > 0
      ) {
        paidAmount = 0;
        dueAmount = referenceTotal;
      }

      const resolvedBookedDate =
        canonicalStatus === 'booked'
          ? (values.bookedDate || '').trim().slice(0, 10) ||
            existing?.bookedDate ||
            getTodayDhakaDate()
          : (values.bookedDate || '').trim().slice(0, 10);

      const cleanName = values.name.trim().slice(0, 140);
      const cleanPhone = values.phone.trim().slice(0, 20);

      const resolvedApprovalStatus =
        values.approvalStatus || existing?.approvalStatus || 'approved';
      const resolvedSource = values.source || existing?.source || 'manual';
      const resolvedExternalOrderId = (
        values.externalOrderId || existing?.externalOrderId || ''
      ).slice(0, 120);

      // Reconcile linked inventory products (only deduct if approved and not returned)
      const invResult = await reconcileCustomerOrderInventoryInDb({
        uid: authed.uid,
        businessId: resolvedBusinessId,
        customerId,
        customerName: cleanName,
        orderStatus: resolvedApprovalStatus === 'approved' ? canonicalStatus : 'rejected',
        orderDate: resolvedOrderDate,
        oldDeducted: Array.isArray(existing?.stockDeductedItems)
          ? existing.stockDeductedItems
          : [],
        orderItems: resolvedApprovalStatus === 'approved' ? sanitizedItems : [],
      });

      const resolvedActualDeliveryCharge =
        values.actualDeliveryCharge === undefined
          ? existing?.actualDeliveryCharge ?? null
          : values.actualDeliveryCharge === '' || values.actualDeliveryCharge === null
          ? null
          : clampMoney(values.actualDeliveryCharge);

      const nextCustomers = await upsertCustomerInDb(
        {
          id: customerId,
          userId: authed.uid,
          businessId: resolvedBusinessId,
          serialNumber,
          orderDate: resolvedOrderDate,
          bookedDate: resolvedBookedDate,
          name: cleanName,
          phone: cleanPhone,
          numberOption: values.numberOption,
          email: values.email.trim().slice(0, 140),
          address: values.address.trim().slice(0, 240),
          district: values.district.trim().slice(0, 80) || 'Dhaka',
          zone: (values.zone || '').trim().slice(0, 80),
          area: (values.area || '').trim().slice(0, 80),
          itemType: values.itemType === 'document' ? 'document' : 'parcel',
          storeName: (values.storeName || '').trim().slice(0, 120),
          merchantOrderId: (values.merchantOrderId || '').trim().slice(0, 64),
          itemWeight,
          productName: resolvedProductName,
          productSize: resolvedProductSize,
          quantity,
          unitPrice,
          items: sanitizedItems,
          deliveryCharge,
          actualDeliveryCharge: resolvedActualDeliveryCharge,
          amountToCollect: resolvedAmountToCollect,
          paidAmount,
          dueAmount,
          stockDeductedItems: invResult.nextDeductedItems,
          orderDetails: values.orderDetails.trim().slice(0, 500),
          orderStatus: canonicalStatus,
          returnReason: (values.returnReason || '').trim().slice(0, 500),
          source: resolvedSource,
          approvalStatus: resolvedApprovalStatus,
          externalOrderId: resolvedExternalOrderId,
          notes: values.notes.trim().slice(0, 1000),
          totalOrders: nextOrders,
          totalSpent: nextSpent,
          lastOrderDate: nextLastOrderDate,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        Boolean(existing)
      );

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: resolvedBusinessId,
        action: existing ? 'customer_updated' : 'customer_created',
        summary: `${existing ? 'Updated' : 'Added'} order: ${cleanName} (${cleanPhone})${
          resolvedProductName ? ` · ${resolvedProductName}` : ''
        }`,
        entityType: 'customer',
        entityId: customerId,
        amount: effectiveNewRevenue,
        currency: 'BDT',
      });

      res.json({
        customerId,
        customers: nextCustomers,
        products: invResult.products,
        productStockLogs: invResult.productStockLogs,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/import', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const BD_PHONE_RE = /^(?:\+?88)?01[3-9]\d{8}$/;
      const normalizeBdPhoneServer = (raw: string) => {
        const compact = raw.replace(/[\s\-()]/g, '');
        if (/^01[3-9]\d{8}$/.test(compact)) return `+88${compact}`;
        if (/^8801[3-9]\d{8}$/.test(compact)) return `+${compact}`;
        if (/^\+8801[3-9]\d{8}$/.test(compact)) return compact;
        return raw.trim();
      };

      const rowSchema = z.object({
        serialNumber: z.coerce.number().int().min(0).max(9999999).optional().default(0),
        orderDate: z
          .string()
          .trim()
          .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v))
          .default(''),
        bookedDate: z
          .string()
          .trim()
          .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v))
          .default(''),
        name: z.string().trim().min(1).max(140),
        phone: z
          .string()
          .trim()
          .refine((v) => BD_PHONE_RE.test(v.replace(/[\s\-()]/g, '')), 'Invalid BD phone')
          .transform((v) => normalizeBdPhoneServer(v)),
        numberOption: z
          .enum(['Call / Phone', 'WhatsApp', 'bKash', 'Nagad', 'Rocket', 'Alternate'])
          .default('Call / Phone'),
        email: z.string().trim().max(140).default(''),
        address: z.string().trim().max(240).default(''),
        district: z.string().trim().max(80).default('Dhaka'),
        zone: z.string().trim().max(80).default(''),
        area: z.string().trim().max(80).default(''),
        itemType: z.enum(['parcel', 'document']).default('parcel'),
        storeName: z.string().trim().max(120).default(''),
        merchantOrderId: z.string().trim().max(64).default(''),
        itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
        productName: z.string().trim().max(160).default(''),
        productColor: z.string().trim().max(60).default(''),
        productSize: z.string().trim().max(40).default(''),
        quantity: z.coerce.number().min(1).max(99999).default(1),
        unitPrice: z.coerce.number().min(0).max(999999999).default(0),
        items: z
          .array(
            z.object({
              id: z.string().trim().max(64).optional(),
              productId: z.string().trim().max(128).optional().default(''),
              productName: z.string().trim().max(160).default(''),
              productColor: z.string().trim().max(60).optional().default(''),
              productSize: z.string().trim().max(40).default(''),
              quantity: z.coerce.number().min(0).max(99999).default(1),
              unitPrice: z.coerce.number().min(0).max(999999999).default(0),
            })
          )
          .max(30)
          .optional(),
        deliveryCharge: z.coerce.number().min(0).max(999999999).default(0),
        actualDeliveryCharge: z
          .union([z.literal(''), z.null(), z.coerce.number().min(0).max(999999999)])
          .optional(),
        amountToCollect: z.coerce.number().min(0).max(999999999).default(0),
        paidAmount: z.coerce.number().min(0).max(999999999).optional(),
        dueAmount: z.coerce.number().min(0).max(999999999).optional(),
        orderStatus: z.enum(CUSTOMER_ORDER_STATUS_ENUM).default('pending'),
        returnReason: z.string().trim().max(500).default(''),
        orderDetails: z.string().trim().max(500).default(''),
        notes: z.string().trim().max(1000).default(''),
      });

      const batchSchema = z.object({
        businessId: z.string().max(128).optional(),
        rows: z.array(rowSchema).min(1).max(500),
      });

      const parsed = batchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid customer CSV import batch.',
        });
        return;
      }

      const resolvedBusinessId = (parsed.data.businessId || '').slice(0, 128);
      const existingCustomers = await listCustomersInDb(authed.uid);
      const matchingBusiness = existingCustomers.filter(
        (c) => (c.businessId || '') === resolvedBusinessId
      );
      let serialCursor =
        matchingBusiness.reduce((max, c) => Math.max(max, Number(c.serialNumber) || 0), 0) + 1;

      const now = new Date();
      const todayDhaka = getTodayDhakaDate();
      let nextCustomers = existingCustomers;
      let totalImportedRevenue = 0;

      for (const row of parsed.data.rows) {
        const customerId = generateServerId('cst');
        const serialNumber =
          row.serialNumber && row.serialNumber > 0 ? row.serialNumber : serialCursor++;
        if (serialNumber >= serialCursor) {
          serialCursor = serialNumber + 1;
        }
        const resolvedOrderDate = (row.orderDate || '').trim().slice(0, 10) || todayDhaka;
        const deliveryCharge = clampMoney(row.deliveryCharge);
        const explicitCollect = clampMoney(row.amountToCollect);

        const explicitItems = Array.isArray(row.items) && row.items.length > 0
          ? row.items.map((it, idx) => ({
              id: (it.id || `item_${idx + 1}`).slice(0, 64),
              productId: (it.productId || '').trim().slice(0, 128),
              productName: it.productName.trim().slice(0, 160),
              productColor: (it.productColor || '').trim().slice(0, 60),
              productSize: it.productSize.trim().slice(0, 40),
              quantity: Math.max(1, Math.min(99999, Math.round(Number(it.quantity) || 1))),
              unitPrice: clampMoney(it.unitPrice),
            }))
          : null;

        let qty = Math.max(1, Math.min(99999, Math.round(Number(row.quantity) || 1)));
        let unitPrice = clampMoney(row.unitPrice);
        let productSubtotal = Math.round(qty * unitPrice * 100) / 100;
        let cleanProductName = row.productName.trim().slice(0, 160);
        const cleanColor = row.productColor.trim().slice(0, 60);
        let cleanSize = row.productSize.trim().slice(0, 40);

        if (explicitItems) {
          qty = explicitItems.reduce((s, it) => s + it.quantity, 0);
          productSubtotal = Math.round(
            explicitItems.reduce((s, it) => s + it.quantity * it.unitPrice, 0) * 100
          ) / 100;
          unitPrice = qty > 0 ? Math.round((productSubtotal / qty) * 100) / 100 : 0;
          if (!cleanProductName) {
            cleanProductName = explicitItems.map((i) => i.productName).filter(Boolean).join(', ').slice(0, 160);
          }
          if (!cleanSize) {
            cleanSize = explicitItems.map((i) => i.productSize).filter(Boolean).join(', ').slice(0, 40);
          }
        } else if (productSubtotal === 0 && explicitCollect > 0) {
          productSubtotal = Math.max(
            0,
            Math.round((explicitCollect - deliveryCharge) * 100) / 100
          );
          unitPrice = Math.round((productSubtotal / qty) * 100) / 100;
        }

        const resolvedAmountToCollect =
          explicitCollect > 0 && productSubtotal === 0
            ? explicitCollect
            : Math.round((productSubtotal + deliveryCharge) * 100) / 100;

        const canonicalStatus = normalizeOrderStatusServer(row.orderStatus);
        const isReturned = RETURN_STATUS_SET.has(canonicalStatus);
        const netRevenue = isReturned ? 0 : productSubtotal;
        totalImportedRevenue = Math.round((totalImportedRevenue + netRevenue) * 100) / 100;

        const items = explicitItems
          ? explicitItems
          : cleanProductName || cleanColor || cleanSize || unitPrice > 0
          ? [
              {
                id: 'item_1',
                productId: '',
                productName: cleanProductName,
                productColor: cleanColor,
                productSize: cleanSize,
                quantity: qty,
                unitPrice,
              },
            ]
          : [];

        const hasOrderInfo = Boolean(
          items.length > 0 || deliveryCharge > 0 || resolvedAmountToCollect > 0
        );

        let paidAmount = row.paidAmount !== undefined ? clampMoney(row.paidAmount) : 0;
        let dueAmount = row.dueAmount !== undefined ? clampMoney(row.dueAmount) : 0;
        if (canonicalStatus === 'paid_return') {
          dueAmount = Math.max(0, Math.round((deliveryCharge - paidAmount) * 100) / 100);
        } else if (isReturned) {
          paidAmount = 0;
          dueAmount = 0;
        } else if (canonicalStatus === 'paid_delivered') {
          paidAmount = resolvedAmountToCollect > 0 ? resolvedAmountToCollect : netRevenue;
          dueAmount = 0;
        } else if (row.paidAmount === undefined && row.dueAmount === undefined) {
          paidAmount = 0;
          dueAmount = resolvedAmountToCollect;
        }

        const resolvedBookedDate =
          row.bookedDate.trim().slice(0, 10) || (canonicalStatus === 'booked' ? resolvedOrderDate : '');

        nextCustomers = await upsertCustomerInDb(
          {
            id: customerId,
            userId: authed.uid,
            businessId: resolvedBusinessId,
            serialNumber,
            orderDate: resolvedOrderDate,
            bookedDate: resolvedBookedDate,
            name: row.name.trim().slice(0, 140),
            phone: row.phone.trim().slice(0, 20),
            numberOption: row.numberOption,
            email: row.email.trim().slice(0, 140),
            address: row.address.trim().slice(0, 240),
            district: row.district.trim().slice(0, 80) || 'Dhaka',
            zone: row.zone.trim().slice(0, 80),
            area: row.area.trim().slice(0, 80),
            itemType: row.itemType === 'document' ? 'document' : 'parcel',
            storeName: row.storeName.trim().slice(0, 120),
            merchantOrderId: row.merchantOrderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
            itemWeight: Math.max(0.1, Math.min(500, Math.round((Number(row.itemWeight) || 0.5) * 100) / 100)),
            productName: cleanProductName,
            productSize: cleanSize,
            quantity: qty,
            unitPrice,
            items,
            deliveryCharge,
            actualDeliveryCharge:
              row.actualDeliveryCharge === undefined ||
              row.actualDeliveryCharge === null ||
              row.actualDeliveryCharge === ''
                ? null
                : clampMoney(row.actualDeliveryCharge),
            amountToCollect: resolvedAmountToCollect,
            paidAmount,
            dueAmount,
            stockDeductedItems: [],
            orderDetails: row.orderDetails.trim().slice(0, 500),
            orderStatus: canonicalStatus,
            returnReason: row.returnReason.trim().slice(0, 500),
            source: 'csv',
            approvalStatus: 'approved',
            externalOrderId: '',
            notes: row.notes.trim().slice(0, 1000),
            totalOrders: hasOrderInfo ? 1 : 0,
            totalSpent: hasOrderInfo ? netRevenue : 0,
            lastOrderDate: resolvedOrderDate,
            createdAt: now,
            updatedAt: now,
          },
          false
        );
      }

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: resolvedBusinessId,
        action: 'customer_created',
        summary: `Imported ${parsed.data.rows.length} customer(s) via CSV`,
        entityType: 'customer',
        entityId: '',
        amount: totalImportedRevenue,
        currency: 'BDT',
      });

      res.json({
        importedCount: parsed.data.rows.length,
        customers: nextCustomers,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/:id/increment-metrics', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const customerId = assertSafeId(req.params.id, 'customer ID');
      const parsed = z
        .object({
          orderAmount: z.coerce.number().min(0).max(999999999),
          orderDate: z.string().trim().min(4).max(20),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid order metrics.' });
        return;
      }

      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }

      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        totalOrders: Math.min(999999, (Number(target.totalOrders) || 0) + 1),
        totalSpent: Math.min(
          999999999,
          Math.round(((Number(target.totalSpent) || 0) + Math.max(0, parsed.data.orderAmount)) * 100) /
            100
        ),
        lastOrderDate: parsed.data.orderDate.slice(0, 10),
      });

      res.json({ customers: nextCustomers });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id/status', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const customerId = assertSafeId(req.params.id, 'customer ID');
      const parsed = z
        .object({
          orderStatus: z.enum(CUSTOMER_ORDER_STATUS_ENUM),
          bookedDate: z.string().max(20).optional(),
          returnReason: z.string().trim().max(500).optional(),
          actualDeliveryCharge: z
            .union([z.null(), z.coerce.number().min(0).max(999999999)])
            .optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }

      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }

      const canonicalStatus = normalizeOrderStatusServer(parsed.data.orderStatus);
      const oldStatus = normalizeOrderStatusServer(target.orderStatus);
      const { bookedDate, returnReason, actualDeliveryCharge } = parsed.data;
      const currentPayment = resolveCustomerPaymentServer(target as unknown as Record<string, unknown>);
      const targetTotals = getCustomerOrderTotalsServer(target as unknown as Record<string, unknown>);
      const wasFullPaid =
        oldStatus === 'paid_delivered' ||
        (currentPayment.billTotal > 0 &&
          currentPayment.paidAmount >= currentPayment.billTotal - 0.01 &&
          currentPayment.dueAmount <= 0.01);
      let nextPaid = currentPayment.paidAmount;
      let nextDue = currentPayment.dueAmount;

      if (canonicalStatus === 'paid_delivered') {
        if (currentPayment.billTotal > 0) {
          nextPaid = currentPayment.billTotal;
          nextDue = 0;
        }
      } else if (canonicalStatus === 'paid_return') {
        const targetDelivery = Math.max(0, Number(target.deliveryCharge) || 0);
        nextPaid = wasFullPaid ? targetDelivery : currentPayment.paidAmount;
        nextDue = Math.max(0, Math.round((targetDelivery - nextPaid) * 100) / 100);
      } else if (RETURN_STATUS_SET.has(canonicalStatus)) {
        nextPaid = 0;
        nextDue = 0;
      } else if (wasFullPaid || (canonicalStatus === 'due' && nextDue <= 0.001)) {
        nextPaid = 0;
        nextDue = currentPayment.billTotal;
      }

      const resolvedBookedDate =
        canonicalStatus === 'booked'
          ? (bookedDate || target.bookedDate || getTodayDhakaDate()).trim().slice(0, 10)
          : target.bookedDate || '';

      const wasReturned = RETURN_STATUS_SET.has(normalizeOrderStatusServer(target.orderStatus));
      const nowReturned = RETURN_STATUS_SET.has(canonicalStatus);
      let nextTotalSpent = Number(target.totalSpent) || 0;
      if ((target.totalOrders || 0) <= 1) {
        nextTotalSpent = nowReturned ? 0 : targetTotals.productSubtotal;
      } else if (wasReturned && !nowReturned) {
        nextTotalSpent = Math.round((nextTotalSpent + targetTotals.productSubtotal) * 100) / 100;
      } else if (!wasReturned && nowReturned) {
        nextTotalSpent = Math.max(0, Math.round((nextTotalSpent - targetTotals.productSubtotal) * 100) / 100);
      }

      const invResult = await reconcileCustomerOrderInventoryInDb({
        uid: authed.uid,
        businessId: target.businessId || '',
        customerId,
        customerName: target.name,
        orderStatus: canonicalStatus,
        orderDate: target.orderDate || getTodayDhakaDate(),
        oldDeducted: Array.isArray(target.stockDeductedItems) ? target.stockDeductedItems : [],
        orderItems: targetTotals.items,
      });

      const resolvedReturnReason =
        returnReason !== undefined
          ? returnReason.slice(0, 500)
          : target.returnReason || '';

      const updateFields: Parameters<typeof updateCustomerFieldsInDb>[2] = {
        orderStatus: canonicalStatus,
        paidAmount: clampMoney(nextPaid),
        dueAmount: clampMoney(nextDue),
        bookedDate: resolvedBookedDate,
        returnReason: resolvedReturnReason,
        totalSpent: nextTotalSpent,
        stockDeductedItems: invResult.nextDeductedItems,
      };
      if (actualDeliveryCharge !== undefined) {
        updateFields.actualDeliveryCharge =
          actualDeliveryCharge === null ? null : clampMoney(actualDeliveryCharge);
      }

      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, updateFields);

      const statusLabel = formatOrderStatusLabelServer(canonicalStatus, resolvedBookedDate);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: target.businessId || '',
        action: 'customer_updated',
        summary: `Order status (${statusLabel}): ${target.name} (${target.phone})`,
        entityType: 'customer',
        entityId: customerId,
        amount: 0,
        currency: 'BDT',
      });

      res.json({
        customers: nextCustomers,
        products: invResult.products,
        productStockLogs: invResult.productStockLogs,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/bulk-apply-pathao', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const itemSchema = z.object({
        customerId: z.string().trim().min(1).max(128),
        orderStatus: z.enum(CUSTOMER_ORDER_STATUS_ENUM),
        actualDeliveryCharge: z
          .union([z.null(), z.coerce.number().min(0).max(999999999)])
          .optional(),
        returnReason: z.string().trim().max(500).optional(),
      });
      const batchSchema = z.object({
        updates: z.array(itemSchema).min(1).max(200),
      });

      const parsed = batchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid Pathao status batch.',
        });
        return;
      }

      let appliedCount = 0;
      let latestCustomers = await listCustomersInDb(authed.uid);
      let latestProducts = await listProductsInDb(authed.uid);
      let latestStockLogs = await listProductStockLogsInDb(authed.uid);
      let businessIdForLog = '';

      for (const entry of parsed.data.updates) {
        const safeId = assertSafeId(entry.customerId, 'customer ID');
        const target = await getCustomerByIdInDb(authed.uid, safeId);
        if (!target) continue;

        if (!businessIdForLog && target.businessId) {
          businessIdForLog = target.businessId;
        }

        const canonicalStatus = normalizeOrderStatusServer(entry.orderStatus);
        const oldStatus = normalizeOrderStatusServer(target.orderStatus);
        const currentPayment = resolveCustomerPaymentServer(target as unknown as Record<string, unknown>);
        const targetTotals = getCustomerOrderTotalsServer(target as unknown as Record<string, unknown>);
        const wasFullPaid =
          oldStatus === 'paid_delivered' ||
          (currentPayment.billTotal > 0 &&
            currentPayment.paidAmount >= currentPayment.billTotal - 0.01 &&
            currentPayment.dueAmount <= 0.01);

        let nextPaid = currentPayment.paidAmount;
        let nextDue = currentPayment.dueAmount;

        if (canonicalStatus === 'paid_delivered') {
          if (currentPayment.billTotal > 0) {
            nextPaid = currentPayment.billTotal;
            nextDue = 0;
          }
        } else if (canonicalStatus === 'paid_return') {
          const targetDelivery = Math.max(0, Number(target.deliveryCharge) || 0);
          nextPaid = wasFullPaid ? targetDelivery : currentPayment.paidAmount;
          nextDue = Math.max(0, Math.round((targetDelivery - nextPaid) * 100) / 100);
        } else if (RETURN_STATUS_SET.has(canonicalStatus)) {
          nextPaid = 0;
          nextDue = 0;
        } else if (wasFullPaid || (canonicalStatus === 'due' && nextDue <= 0.001)) {
          nextPaid = 0;
          nextDue = currentPayment.billTotal;
        }

        const resolvedBookedDate =
          canonicalStatus === 'booked'
            ? target.bookedDate || getTodayDhakaDate()
            : target.bookedDate || '';

        const wasReturned = RETURN_STATUS_SET.has(oldStatus);
        const nowReturned = RETURN_STATUS_SET.has(canonicalStatus);
        let nextTotalSpent = Number(target.totalSpent) || 0;
        if ((target.totalOrders || 0) <= 1) {
          nextTotalSpent = nowReturned ? 0 : targetTotals.productSubtotal;
        } else if (wasReturned && !nowReturned) {
          nextTotalSpent = Math.round((nextTotalSpent + targetTotals.productSubtotal) * 100) / 100;
        } else if (!wasReturned && nowReturned) {
          nextTotalSpent = Math.max(0, Math.round((nextTotalSpent - targetTotals.productSubtotal) * 100) / 100);
        }

        const invResult = await reconcileCustomerOrderInventoryInDb({
          uid: authed.uid,
          businessId: target.businessId || '',
          customerId: safeId,
          customerName: target.name,
          orderStatus: canonicalStatus,
          orderDate: target.orderDate || getTodayDhakaDate(),
          oldDeducted: Array.isArray(target.stockDeductedItems) ? target.stockDeductedItems : [],
          orderItems: targetTotals.items,
        });
        latestProducts = invResult.products;
        latestStockLogs = invResult.productStockLogs;

        const updateFields: Parameters<typeof updateCustomerFieldsInDb>[2] = {
          orderStatus: canonicalStatus,
          paidAmount: clampMoney(nextPaid),
          dueAmount: clampMoney(nextDue),
          bookedDate: resolvedBookedDate,
          totalSpent: nextTotalSpent,
          stockDeductedItems: invResult.nextDeductedItems,
        };
        if (entry.returnReason !== undefined) {
          updateFields.returnReason = entry.returnReason.slice(0, 500);
        }
        if (entry.actualDeliveryCharge !== undefined) {
          updateFields.actualDeliveryCharge =
            entry.actualDeliveryCharge === null ? null : clampMoney(entry.actualDeliveryCharge);
        }

        latestCustomers = await updateCustomerFieldsInDb(authed.uid, safeId, updateFields);
        appliedCount += 1;
      }

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: businessIdForLog,
        action: 'customer_updated',
        summary: `Synced ${appliedCount} order${appliedCount === 1 ? '' : 's'} from Pathao Courier`,
        entityType: 'customer',
        entityId: '',
        amount: 0,
        currency: 'BDT',
      });

      res.json({
        appliedCount,
        customers: latestCustomers,
        products: latestProducts,
        productStockLogs: latestStockLogs,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id/approval', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const customerId = assertSafeId(req.params.id, 'customer ID');
      const parsed = z
        .object({ approvalStatus: z.enum(['approved', 'rejected']) })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid approval status.' });
        return;
      }

      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isApproved = parsed.data.approvalStatus === 'approved';
      const targetTotals = getCustomerOrderTotalsServer(target as unknown as Record<string, unknown>);
      const nextStatus = isApproved ? normalizeOrderStatusServer(target.orderStatus) : 'unpaid_return';

      const invResult = await reconcileCustomerOrderInventoryInDb({
        uid: authed.uid,
        businessId: target.businessId || '',
        customerId,
        customerName: target.name,
        orderStatus: isApproved ? nextStatus : 'rejected',
        orderDate: target.orderDate || getTodayDhakaDate(),
        oldDeducted: Array.isArray(target.stockDeductedItems) ? target.stockDeductedItems : [],
        orderItems: isApproved ? targetTotals.items : [],
      });

      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        approvalStatus: parsed.data.approvalStatus,
        orderStatus: nextStatus,
        stockDeductedItems: invResult.nextDeductedItems,
      });

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: target.businessId || '',
        action: 'website_order_approved',
        summary: `${isApproved ? 'Approved' : 'Rejected'} website order: ${target.name} (${target.phone})`,
        entityType: 'website',
        entityId: customerId,
        amount: isApproved ? targetTotals.productSubtotal : 0,
        currency: 'BDT',
      });

      res.json({
        customers: nextCustomers,
        products: invResult.products,
        productStockLogs: invResult.productStockLogs,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id/booked-date', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const customerId = assertSafeId(req.params.id, 'customer ID');
      const parsed = z
        .object({ bookedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Use YYYY-MM-DD booked date format.' });
        return;
      }

      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }

      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        bookedDate: parsed.data.bookedDate,
      });

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: target.businessId || '',
        action: 'customer_updated',
        summary: `Booked date (${parsed.data.bookedDate}): ${target.name} (${target.phone})`,
        entityType: 'customer',
        entityId: customerId,
        amount: 0,
        currency: 'BDT',
      });

      res.json({ customers: nextCustomers, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id/payment', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const customerId = assertSafeId(req.params.id, 'customer ID');
      const parsed = z
        .object({
          nextPaidAmount: z.coerce.number().min(0).max(999999999),
          nextDueAmount: z.coerce.number().min(0).max(999999999).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment values.' });
        return;
      }

      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }

      const targetStatus = normalizeOrderStatusServer(target.orderStatus);
      const currentPayment = resolveCustomerPaymentServer(target as unknown as Record<string, unknown>);
      const clampedPaid = clampMoney(parsed.data.nextPaidAmount);
      const targetDelivery = Math.max(0, Number(target.deliveryCharge) || 0);
      const billTotal =
        targetStatus === 'paid_return'
          ? targetDelivery
          : Math.max(currentPayment.billTotal, clampedPaid);
      const resolvedDue =
        parsed.data.nextDueAmount !== undefined
          ? clampMoney(parsed.data.nextDueAmount)
          : Math.max(0, Math.round((billTotal - clampedPaid) * 100) / 100);
      const nextStatus =
        targetStatus === 'paid_return'
          ? 'paid_return'
          : resolvedDue <= 0.001
          ? 'paid_delivered'
          : 'due';

      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        paidAmount: clampedPaid,
        dueAmount: resolvedDue,
        orderStatus: nextStatus,
      });

      const addedPaid = Math.max(0, Math.round((clampedPaid - currentPayment.paidAmount) * 100) / 100);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: target.businessId || '',
        action: 'customer_updated',
        summary:
          resolvedDue <= 0.001
            ? `Customer paid full Tk: ${target.name} (Paid ৳${clampedPaid})`
            : `Updated customer payment: ${target.name} (Paid ৳${clampedPaid}, Due ৳${resolvedDue})`,
        entityType: 'customer',
        entityId: customerId,
        amount: addedPaid,
        currency: 'BDT',
      });

      res.json({ customers: nextCustomers, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/customers/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const customerId = assertSafeId(req.params.id, 'customer ID');
      const target = await getCustomerByIdInDb(authed.uid, customerId);

      let productsAfter = undefined;
      let stockLogsAfter = undefined;
      if (target && Array.isArray(target.stockDeductedItems) && target.stockDeductedItems.length > 0) {
        const invResult = await reconcileCustomerOrderInventoryInDb({
          uid: authed.uid,
          businessId: target.businessId || '',
          customerId,
          customerName: target.name,
          orderStatus: 'unpaid_return',
          orderDate: getTodayDhakaDate(),
          oldDeducted: target.stockDeductedItems,
          orderItems: [],
        });
        productsAfter = invResult.products;
        stockLogsAfter = invResult.productStockLogs;
      }

      const nextCustomers = await deleteCustomerInDb(authed.uid, customerId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: target.businessId || '',
          action: 'customer_deleted',
          summary: `Removed customer: ${target.name} (${target.phone})`,
          entityType: 'customer',
          entityId: customerId,
          amount: 0,
          currency: 'BDT',
        });
      }

      res.json({
        customers: nextCustomers,
        ...(productsAfter ? { products: productsAfter } : {}),
        ...(stockLogsAfter ? { productStockLogs: stockLogsAfter } : {}),
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Per-Account Courier API Integrations
  // =========================================================================

  router.post('/couriers/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        existingId: z.string().max(128).optional(),
        clearSecrets: z.boolean().optional(),
        values: z.object({
          provider: z.enum(['pathao', 'steadfast', 'redx', 'custom']),
          label: z.string().trim().min(1).max(100),
          businessId: z.string().trim().max(128).default(''),
          isDefault: z.boolean().default(false),
          isActive: z.boolean().default(true),
          environment: z.enum(['production', 'sandbox']).default('production'),
          baseUrl: z.string().trim().max(240).default(''),
          merchantId: z.string().trim().max(100).default(''),
          storeId: z.coerce.number().int().min(0).max(99999999).default(0),
          storeName: z.string().trim().max(120).default(''),
          clientId: z.string().trim().max(200).default(''),
          clientSecret: z.string().trim().max(500).default(''),
          username: z.string().trim().max(200).default(''),
          password: z.string().trim().max(300).default(''),
          apiKey: z.string().trim().max(500).default(''),
          apiSecret: z.string().trim().max(500).default(''),
        }),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid courier settings.' });
        return;
      }

      const { existingId, clearSecrets, values } = parsed.data;
      const courierId = existingId
        ? assertSafeId(existingId, 'courier ID')
        : generateServerId('cour');
      const existing = existingId
        ? await getCourierIntegrationRawInDb(authed.uid, courierId)
        : null;
      const now = new Date();

      const resolvedBaseUrl = resolveCourierBaseUrlServer(
        values.provider,
        values.environment,
        values.baseUrl
      );

      const clientSecret =
        values.clientSecret || (clearSecrets ? '' : existing?.clientSecret || '');
      const password = values.password || (clearSecrets ? '' : existing?.password || '');
      const apiKey = values.apiKey || (clearSecrets ? '' : existing?.apiKey || '');
      const apiSecret = values.apiSecret || (clearSecrets ? '' : existing?.apiSecret || '');

      const courierIntegrations = await upsertCourierIntegrationInDb(
        {
          id: courierId,
          userId: authed.uid,
          businessId: values.businessId.slice(0, 128),
          provider: values.provider,
          label: values.label.trim().slice(0, 100),
          isDefault: values.isDefault,
          isActive: values.isActive,
          environment: values.environment,
          baseUrl: resolvedBaseUrl,
          merchantId: values.merchantId.trim().slice(0, 100),
          storeId: Math.max(0, Math.round(Number(values.storeId) || 0)),
          storeName: values.storeName.trim().slice(0, 120),
          clientId: values.clientId.trim().slice(0, 200),
          clientSecret: clientSecret.slice(0, 500),
          username: values.username.trim().slice(0, 200),
          password: password.slice(0, 300),
          apiKey: apiKey.slice(0, 500),
          apiSecret: apiSecret.slice(0, 500),
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        Boolean(existing)
      );

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: values.businessId.slice(0, 128),
        action: 'courier_updated',
        summary: `${existing ? 'Updated' : 'Connected'} ${values.provider.toUpperCase()} courier: ${values.label}`,
        entityType: 'courier',
        entityId: courierId,
        amount: 0,
        currency: 'BDT',
      });

      const integration =
        courierIntegrations.find((c) => c.id === courierId) || courierIntegrations[0];

      res.json({ courierId, integration, courierIntegrations, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/couriers/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const courierId = assertSafeId(req.params.id, 'courier ID');
      const existing = await getCourierIntegrationRawInDb(authed.uid, courierId);
      const courierIntegrations = await deleteCourierIntegrationInDb(authed.uid, courierId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (existing) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: existing.businessId || '',
          action: 'courier_updated',
          summary: `Removed ${existing.provider.toUpperCase()} courier: ${existing.label}`,
          entityType: 'courier',
          entityId: courierId,
          amount: 0,
          currency: 'BDT',
        });
      }

      res.json({ courierIntegrations, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Business Partners
  // =========================================================================

  const partnerEntrySchema = z.object({
    name: z.string().trim().min(1).max(140),
    phone: z.string().trim().max(40).default(''),
    sharePercent: z.coerce.number().min(0).max(100).default(0),
    investedAmount: z.coerce.number().min(0).max(999999999).default(0),
    paidAmount: z.coerce.number().min(0).max(999999999).optional(),
    dueAmount: z.coerce.number().min(0).max(999999999).default(0),
    currency: z.enum(['BDT', 'USD']).default('BDT'),
    notes: z.string().trim().max(1000).default(''),
  });

  router.post('/partners/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = z
        .object({
          existingId: z.string().max(128).optional(),
          businessId: z.string().max(128).optional(),
          entries: z.array(partnerEntrySchema).min(1).max(50),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid partner data.' });
        return;
      }

      const now = new Date();
      const { existingId, businessId, entries } = parsed.data;
      const savedIds: string[] = [];
      const touchedBusinesses = new Set<string>();

      for (const values of entries) {
        const partnerId =
          existingId && entries.length === 1
            ? assertSafeId(existingId, 'partner ID')
            : generateServerId('prt');
        savedIds.push(partnerId);
        const existing = existingId ? await getPartnerByIdInDb(authed.uid, partnerId) : null;
        const resolvedBusinessId = (
          businessId !== undefined ? businessId : existing?.businessId || ''
        ).slice(0, 128);
        touchedBusinesses.add(resolvedBusinessId);

        const cleanName = values.name.trim().slice(0, 140);
        const investedAmount = clampMoney(values.investedAmount);
        let paidAmount: number;
        let dueAmount: number;

        if (values.paidAmount !== undefined && !Number.isNaN(Number(values.paidAmount))) {
          paidAmount = Math.min(investedAmount, clampMoney(values.paidAmount));
          dueAmount = Math.max(0, Math.round((investedAmount - paidAmount) * 100) / 100);
        } else {
          dueAmount = Math.min(investedAmount, clampMoney(values.dueAmount));
          paidAmount = Math.max(0, Math.round((investedAmount - dueAmount) * 100) / 100);
        }

        await upsertPartnerInDb(
          {
            id: partnerId,
            userId: authed.uid,
            businessId: resolvedBusinessId,
            name: cleanName,
            phone: values.phone.trim().slice(0, 40),
            sharePercent: Math.max(
              0,
              Math.min(100, Math.round((Number(values.sharePercent) || 0) * 100) / 100)
            ),
            investedAmount,
            paidAmount,
            dueAmount,
            currency: values.currency,
            notes: values.notes.trim().slice(0, 1000),
            createdAt: existing?.createdAt || now,
            updatedAt: now,
          },
          Boolean(existing)
        );

        await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: resolvedBusinessId,
          action: existing ? 'partner_updated' : 'partner_created',
          summary: `${existing ? 'Updated' : 'Added'} partner ${cleanName} (Paid: ${paidAmount}, Due: ${dueAmount})`,
          entityType: 'partner',
          entityId: partnerId,
          amount: paidAmount,
          currency: values.currency,
        });
      }

      for (const biz of touchedBusinesses) {
        await recomputePartnerSharesInDb(authed.uid, biz);
      }

      const [nextPartners, snap] = await Promise.all([
        listPartnersInDb(authed.uid),
        getWorkspaceSnapshotInDb(authed.uid),
      ]);

      res.json({
        partnerIds: savedIds,
        businessPartners: nextPartners,
        activityLogs: snap.activityLogs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/partners/:id/payment', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const partnerId = assertSafeId(req.params.id, 'partner ID');
      const parsed = z
        .object({ nextPaidAmount: z.coerce.number().min(0).max(999999999) })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment amount.' });
        return;
      }

      const target = await getPartnerByIdInDb(authed.uid, partnerId);
      if (!target) {
        res.status(404).json({ error: 'Partner not found.' });
        return;
      }

      const invested = clampMoney(target.investedAmount);
      const paid = Math.min(invested, clampMoney(parsed.data.nextPaidAmount));
      const due = Math.max(0, Math.round((invested - paid) * 100) / 100);

      await upsertPartnerInDb(
        {
          ...target,
          paidAmount: paid,
          dueAmount: due,
          updatedAt: new Date(),
        },
        true
      );
      const nextPartners = await recomputePartnerSharesInDb(authed.uid, target.businessId || '');

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: target.businessId || '',
        action: 'partner_updated',
        summary: `Partner "${target.name}" payment updated (Paid ${paid}, Due ${due})`,
        entityType: 'partner',
        entityId: partnerId,
        amount: paid,
        currency: (target.currency as 'BDT' | 'USD') || 'BDT',
      });

      res.json({ businessPartners: nextPartners, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/partners/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const partnerId = assertSafeId(req.params.id, 'partner ID');
      const target = await getPartnerByIdInDb(authed.uid, partnerId);
      const nextPartners = await deletePartnerInDb(authed.uid, partnerId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: target.businessId || '',
          action: 'partner_deleted',
          summary: `Removed partner: ${target.name}`,
          entityType: 'partner',
          entityId: partnerId,
          amount: Number(target.investedAmount) || 0,
          currency: (target.currency as 'BDT' | 'USD') || 'BDT',
        });
      }

      res.json({ businessPartners: nextPartners, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Personal Loans
  // =========================================================================

  const loanEntrySchema = z.object({
    direction: z.enum(['given', 'taken']),
    personName: z.string().trim().min(1).max(140),
    phone: z.string().trim().max(40).default(''),
    amount: z.coerce.number().min(0.01).max(999999999),
    paidAmount: z.coerce.number().min(0).max(999999999).default(0),
    currency: z.enum(['BDT', 'USD']).default('BDT'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().trim().max(20).default(''),
    notes: z.string().trim().max(1000).default(''),
  });

  router.post('/loans/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = z
        .object({
          existingId: z.string().max(128).optional(),
          entries: z.array(loanEntrySchema).min(1).max(50),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid loan data.' });
        return;
      }

      const now = new Date();
      const { existingId, entries } = parsed.data;
      const loanIds: string[] = [];

      for (const values of entries) {
        const loanId =
          existingId && entries.length === 1
            ? assertSafeId(existingId, 'loan ID')
            : generateServerId('lon');
        loanIds.push(loanId);
        const existing = existingId ? await getLoanByIdInDb(authed.uid, loanId) : null;
        const amount = clampMoney(values.amount);
        const paidAmount = Math.min(amount, clampMoney(values.paidAmount));
        const personName = values.personName.trim().slice(0, 140) || 'Unnamed Person';

        await upsertLoanInDb(
          {
            id: loanId,
            userId: authed.uid,
            direction: values.direction,
            personName,
            phone: values.phone.trim().slice(0, 40),
            amount,
            paidAmount,
            currency: values.currency,
            date: values.date,
            dueDate: values.dueDate.trim().slice(0, 10),
            notes: values.notes.trim().slice(0, 1000),
            createdAt: existing?.createdAt || now,
            updatedAt: now,
          },
          Boolean(existing)
        );

        const directionLabel = values.direction === 'given' ? 'Lent to' : 'Borrowed from';
        await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'personal',
          businessId: '',
          action: existing ? 'loan_updated' : 'loan_created',
          summary: `${existing ? 'Updated' : directionLabel} ${personName} (${amount} ${values.currency})`,
          entityType: 'loan',
          entityId: loanId,
          amount,
          currency: values.currency,
        });
      }

      const [nextLoans, snap] = await Promise.all([
        listLoansInDb(authed.uid),
        getWorkspaceSnapshotInDb(authed.uid),
      ]);

      res.json({
        loanIds,
        personalLoans: nextLoans,
        activityLogs: snap.activityLogs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/loans/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const loanId = assertSafeId(req.params.id, 'loan ID');
      const target = await getLoanByIdInDb(authed.uid, loanId);
      const nextLoans = await deleteLoanInDb(authed.uid, loanId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'personal',
          businessId: '',
          action: 'loan_deleted',
          summary: `Deleted personal loan (${target.direction === 'given' ? 'Lent to' : 'Borrowed from'} ${target.personName})`,
          entityType: 'loan',
          entityId: loanId,
          amount: Number(target.amount) || 0,
          currency: (target.currency as 'BDT' | 'USD') || 'BDT',
        });
      }

      res.json({ personalLoans: nextLoans, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Pathao Parcels Persistence
  // =========================================================================

  router.post('/pathao-parcels/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        existingId: z.string().max(128).optional(),
        businessId: z.string().max(128).optional(),
        parcel: z.object({
          customerId: z.string().max(128).default(''),
          courierProvider: z.enum(['pathao', 'steadfast', 'redx', 'custom']).default('pathao'),
          courierIntegrationId: z.string().max(128).default(''),
          merchantOrderId: z.string().max(64).default(''),
          consignmentId: z.string().max(80).default(''),
          storeId: z.coerce.number().int().min(0).default(0),
          storeName: z.string().max(120).default(''),
          cityId: z.coerce.number().int().min(0).default(0),
          zoneId: z.coerce.number().int().min(0).default(0),
          areaId: z.coerce.number().int().min(0).default(0),
          recipientName: z.string().trim().min(1).max(140),
          recipientPhone: z.string().trim().max(25),
          recipientAddress: z.string().trim().max(300),
          recipientDistrict: z.string().trim().max(80).default('Dhaka'),
          deliveryType: z.union([z.literal(48), z.literal(12)]).default(48),
          itemType: z.union([z.literal(2), z.literal(1)]).default(2),
          itemQuantity: z.coerce.number().int().min(1).max(99999).default(1),
          itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
          amountToCollect: z.coerce.number().min(0).max(999999999).default(0),
          deliveryFee: z.coerce.number().min(0).max(999999).default(0),
          itemDescription: z.string().max(300).default(''),
          specialInstruction: z.string().max(300).default(''),
          orderStatus: z.string().max(80).default('Queued (Draft)'),
          dispatchMode: z.enum(['api', 'queued']).default('queued'),
        }),
        customerSync: z
          .object({
            actualDeliveryCharge: z
              .union([z.null(), z.coerce.number().min(0).max(999999999)])
              .optional(),
            deliveryCharge: z.coerce.number().min(0).max(999999999).optional(),
            amountToCollect: z.coerce.number().min(0).max(999999999).optional(),
            district: z.string().trim().max(80).optional(),
            zone: z.string().trim().max(80).optional(),
            area: z.string().trim().max(80).optional(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid parcel data.' });
        return;
      }

      const { existingId, businessId, parcel, customerSync } = parsed.data;
      const parcelId = existingId ? assertSafeId(existingId, 'parcel ID') : generateServerId('pth');
      const now = new Date();
      const existing = existingId ? await getPathaoParcelByIdInDb(authed.uid, parcelId) : null;
      const resolvedBusinessId = (
        businessId !== undefined ? businessId : existing?.businessId || ''
      ).slice(0, 128);

      const nextParcels = await upsertPathaoParcelInDb(
        {
          id: parcelId,
          userId: authed.uid,
          businessId: resolvedBusinessId,
          ...parcel,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        Boolean(existing)
      );

      let nextCustomers: Awaited<ReturnType<typeof listCustomersInDb>> | undefined;
      if (parcel.customerId && customerSync) {
        const safeCustomerId = assertSafeId(parcel.customerId, 'customer ID');
        const targetCustomer = await getCustomerByIdInDb(authed.uid, safeCustomerId);
        if (targetCustomer) {
          const customerUpdates: Parameters<typeof updateCustomerFieldsInDb>[2] = {};
          if (customerSync.actualDeliveryCharge !== undefined) {
            customerUpdates.actualDeliveryCharge =
              customerSync.actualDeliveryCharge === null
                ? null
                : clampMoney(customerSync.actualDeliveryCharge);
          }
          if (customerSync.deliveryCharge !== undefined) {
            const nextCustDelivery = clampMoney(customerSync.deliveryCharge);
            customerUpdates.deliveryCharge = nextCustDelivery;
            const cTotals = getCustomerOrderTotalsServer(
              targetCustomer as unknown as Record<string, unknown>
            );
            const nextBill =
              cTotals.productSubtotal > 0
                ? Math.round((cTotals.productSubtotal + nextCustDelivery) * 100) / 100
                : customerSync.amountToCollect !== undefined
                ? clampMoney(customerSync.amountToCollect)
                : nextCustDelivery;
            customerUpdates.amountToCollect = nextBill;
            const canonStatus = normalizeOrderStatusServer(targetCustomer.orderStatus);
            if (!RETURN_STATUS_SET.has(canonStatus)) {
              const paid = Math.max(0, Number(targetCustomer.paidAmount) || 0);
              if (canonStatus === 'paid_delivered') {
                customerUpdates.paidAmount = nextBill;
                customerUpdates.dueAmount = 0;
              } else {
                customerUpdates.dueAmount = Math.max(
                  0,
                  Math.round((nextBill - paid) * 100) / 100
                );
              }
            }
          }
          if (customerSync.district) {
            customerUpdates.district = customerSync.district.slice(0, 80);
          }
          if (customerSync.zone) {
            customerUpdates.zone = customerSync.zone.slice(0, 80);
          }
          if (customerSync.area) {
            customerUpdates.area = customerSync.area.slice(0, 80);
          }
          if (Object.keys(customerUpdates).length > 0) {
            nextCustomers = await updateCustomerFieldsInDb(
              authed.uid,
              safeCustomerId,
              customerUpdates
            );
          }
        }
      }

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: resolvedBusinessId,
        action: existing ? 'pathao_updated' : 'pathao_created',
        summary:
          parcel.dispatchMode === 'api'
            ? `Dispatched Pathao parcel for ${parcel.recipientName} (${parcel.consignmentId || parcel.merchantOrderId})`
            : `${existing ? 'Updated' : 'Queued'} Pathao draft for ${parcel.recipientName} (${parcel.merchantOrderId})`,
        entityType: 'pathao',
        entityId: parcelId,
        amount: parcel.amountToCollect,
        currency: 'BDT',
      });

      res.json({
        parcelId,
        pathaoParcels: nextParcels,
        ...(nextCustomers ? { customers: nextCustomers } : {}),
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/pathao-parcels/:id/status', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parcelId = assertSafeId(req.params.id, 'parcel ID');
      const parsed = z.object({ orderStatus: z.string().trim().min(1).max(80) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid status.' });
        return;
      }

      const nextParcels = await updatePathaoParcelStatusInDb(
        authed.uid,
        parcelId,
        parsed.data.orderStatus
      );
      res.json({ pathaoParcels: nextParcels });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/pathao-parcels/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parcelId = assertSafeId(req.params.id, 'parcel ID');
      const target = await getPathaoParcelByIdInDb(authed.uid, parcelId);
      const nextParcels = await deletePathaoParcelInDb(authed.uid, parcelId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: 'business',
          businessId: target.businessId || '',
          action: 'pathao_deleted',
          summary: `Removed Pathao parcel for ${target.recipientName} (${target.consignmentId || target.merchantOrderId})`,
          entityType: 'pathao',
          entityId: parcelId,
          amount: Number(target.amountToCollect) || 0,
          currency: 'BDT',
        });
      }

      res.json({ pathaoParcels: nextParcels, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Settings, Receipt Templates & Customer Receipts
  // =========================================================================

  router.put('/settings', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = z
        .object({
          businessName: z.string().trim().min(1).max(140),
          ownerName: z.string().trim().min(1).max(120),
          currencyCode: z.enum(['BDT', 'USD']),
          lowStockThreshold: z.coerce.number().int().min(0).max(10000),
          usdToBdtRate: z.coerce.number().min(1).max(10000),
          personalMonthlyBudget: z.coerce.number().min(0).max(999999999),
          address: z.string().trim().max(240).default(''),
          phone: z.string().trim().max(40).default(''),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
        return;
      }

      const v = parsed.data;
      const settings = await saveSettingsInDb({
        uid: authed.uid,
        businessName: v.businessName.trim().slice(0, 140),
        ownerName: v.ownerName.trim().slice(0, 120),
        currencyCode: v.currencyCode,
        currencySymbol: v.currencyCode === 'BDT' ? '৳' : '$',
        lowStockThreshold: Math.max(0, Math.round(v.lowStockThreshold)),
        usdToBdtRate: Math.max(1, Math.round(v.usdToBdtRate * 100) / 100),
        personalMonthlyBudget: clampMoney(v.personalMonthlyBudget),
        address: v.address.trim().slice(0, 240),
        phone: v.phone.trim().slice(0, 40),
      });

      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/settings/fraud-threshold', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = fraudThresholdSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a percentage from 1 to 100.' });
        return;
      }
      const settings = await updateFraudThresholdInDb(authed.uid, parsed.data.fraudThresholdPercent);
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });

  router.post('/courier/check-phone', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = phoneCheckSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid phone number required.' });
        return;
      }

      const normalizeDigits11 = (raw: string): string => {
        const d = raw.replace(/\D/g, '');
        if (d.startsWith('8801') && d.length === 13) return d.slice(2);
        if (d.startsWith('1') && d.length === 10) return `0${d}`;
        return d.slice(-11);
      };

      const target11 = normalizeDigits11(parsed.data.phone);
      const [allCustomers, allParcels] = await Promise.all([
        listCustomersInDb(authed.uid),
        listPathaoParcelsInDb(authed.uid),
      ]);

      const matchingOrders = allCustomers.filter(
        (c) => normalizeDigits11(c.phone || '') === target11
      );
      let deliveredCount = 0;
      let returnedCount = 0;
      let fraudCount = 0;
      let inProgressCount = 0;

      for (const order of matchingOrders) {
        const st = normalizeOrderStatusServer(order.orderStatus);
        if (st === 'paid_delivered') deliveredCount++;
        else if (st === 'paid_return' || st === 'unpaid_return') returnedCount++;
        else if (st === 'no_call') fraudCount++;
        else inProgressCount++;
      }

      // Also examine dispatched courier parcels not yet reflected if distinct
      const matchingParcels = allParcels.filter(
        (p) => normalizeDigits11(p.recipientPhone || '') === target11
      );
      if (matchingOrders.length === 0 && matchingParcels.length > 0) {
        for (const p of matchingParcels) {
          const ps = String(p.orderStatus || '').toLowerCase();
          if (ps.includes('deliver')) deliveredCount++;
          else if (ps.includes('return') || ps.includes('cancel') || ps.includes('hold')) returnedCount++;
          else inProgressCount++;
        }
      }

      const totalOrdersLocal = Math.max(matchingOrders.length, matchingParcels.length);
      const terminalCount = deliveredCount + returnedCount + fraudCount;
      const localSuccessRate =
        terminalCount > 0 ? Math.round((deliveredCount / terminalCount) * 100) : 100;
      const localHasHistory = terminalCount > 0 || totalOrdersLocal > 0;

      const localStats = {
        totalOrders: totalOrdersLocal,
        deliveredCount,
        returnedCount,
        fraudCount,
        inProgressCount,
        successRate: localSuccessRate,
        hasHistory: localHasHistory,
      };

      let totalOrders = totalOrdersLocal;
      let successRate = localSuccessRate;
      let hasHistory = localHasHistory;
      let source: 'internal' | 'pathao' | 'hybrid' = 'internal';
      let externalSummary: string | undefined;

      // Resolve connected Pathao Merchant account (DB per-user/business or server .env)
      const requestedBusinessId = (
        parsed.data.businessId ||
        String(req.headers['x-ektally-business-id'] || '')
      ).trim();
      const dbPathao = await resolveActiveCourierIntegrationInDb(authed.uid, {
        provider: 'pathao',
        businessId: requestedBusinessId || undefined,
      });
      const pathaoCreds =
        dbPathao && dbPathao.username && dbPathao.password
          ? {
              username: dbPathao.username,
              password: dbPathao.password,
              clientId: dbPathao.clientId,
              clientSecret: dbPathao.clientSecret,
              environment: dbPathao.environment,
            }
          : process.env.PATHAO_USERNAME && process.env.PATHAO_PASSWORD
          ? {
              username: process.env.PATHAO_USERNAME.trim(),
              password: process.env.PATHAO_PASSWORD.trim(),
              clientId: (process.env.PATHAO_CLIENT_ID || '').trim(),
              clientSecret: (process.env.PATHAO_CLIENT_SECRET || '').trim(),
              environment: (process.env.PATHAO_BASE_URL || '').includes('sandbox')
                ? 'sandbox'
                : 'production',
            }
          : null;

      const pathaoStats = await lookupPathaoCustomerStats(target11, pathaoCreds);

      if (pathaoStats.available) {
        if (pathaoStats.processed > 0) {
          const combinedDelivered = deliveredCount + pathaoStats.delivered;
          const combinedReturned = returnedCount + pathaoStats.returned;
          const combinedTerminal = combinedDelivered + combinedReturned + fraudCount;
          deliveredCount = combinedDelivered;
          returnedCount = combinedReturned;
          totalOrders = totalOrdersLocal + pathaoStats.processed;
          successRate =
            combinedTerminal > 0
              ? Math.round((combinedDelivered / combinedTerminal) * 100)
              : 100;
          hasHistory = true;
          source = terminalCount > 0 ? 'hybrid' : 'pathao';
        } else {
          if (pathaoStats.riskLevel === 'risky' && terminalCount === 0) {
            hasHistory = true;
            successRate = 25;
          }
          if (terminalCount === 0) {
            source = 'pathao';
          } else {
            source = 'hybrid';
          }
        }
        externalSummary = `Pathao: ${pathaoStats.customerRating || 'Checked'} (${pathaoStats.processed} processed · ${pathaoStats.delivered} delivered · ${pathaoStats.returned} returned)`;
      }

      // Optional SSRF-allowlisted external courier fraud API integration if configured on server
      const extUrlRaw = (process.env.BD_COURIER_API_URL || '').trim();
      const extKey = (process.env.BD_COURIER_API_KEY || '').trim();
      if (extUrlRaw && extKey && /^01[3-9]\d{8}$/.test(target11)) {
        try {
          const parsedUrl = new URL(extUrlRaw);
          const host = parsedUrl.hostname.toLowerCase();
          const isPrivateHost =
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host.startsWith('10.') ||
            host.startsWith('192.168.') ||
            host.startsWith('169.254.');
          if (parsedUrl.protocol === 'https:' && !isPrivateHost) {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 4000);
            try {
              const extRes = await fetch(parsedUrl.toString(), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${extKey}`,
                },
                body: JSON.stringify({ phone: target11 }),
                signal: ctrl.signal,
              });
              if (extRes.ok) {
                const extData = (await extRes.json().catch(() => null)) as Record<string, unknown> | null;
                if (extData) {
                  const extSuccess = Number(extData.success_ratio ?? extData.successRate);
                  if (!Number.isNaN(extSuccess) && extSuccess >= 0 && extSuccess <= 100) {
                    source = 'hybrid';
                    hasHistory = true;
                    successRate =
                      terminalCount > 0 || pathaoStats.processed > 0
                        ? Math.round((successRate + extSuccess) / 2)
                        : Math.round(extSuccess);
                    externalSummary = externalSummary
                      ? `${externalSummary} · External: ${Math.round(extSuccess)}%`
                      : `External courier score: ${Math.round(extSuccess)}%`;
                  }
                }
              }
            } finally {
              clearTimeout(timer);
            }
          }
        } catch {
          // Non-fatal fallback to internal history
        }
      }

      res.json({
        phone: target11 ? `+88${target11}` : parsed.data.phone,
        totalOrders,
        deliveredCount,
        returnedCount,
        fraudCount,
        inProgressCount,
        successRate,
        hasHistory,
        source,
        localStats,
        pathaoStats,
        ...(externalSummary ? { externalSummary } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Website Integrations (Storefront Order Sync)
  // =========================================================================

  router.post('/website-integrations/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = z
        .object({
          existingId: z.string().max(128).optional(),
          values: websiteIntegrationSchema,
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid website integration settings.' });
        return;
      }

      const { existingId, values } = parsed.data;
      const integrationId = existingId ? assertSafeId(existingId, 'integration ID') : generateServerId('web');
      const existing = existingId ? await getWebsiteIntegrationOwnedInDb(authed.uid, integrationId) : null;
      const now = new Date();

      let webhookSecretOnce: string | undefined;
      let webhookTokenHash = existing?.webhookTokenHash || '';
      let webhookTokenPreview = existing?.webhookTokenPreview || '';

      if (!existing) {
        webhookSecretOnce = `whsec_${crypto.randomBytes(24).toString('hex')}`;
        webhookTokenHash = crypto.createHash('sha256').update(webhookSecretOnce).digest('hex');
        webhookTokenPreview = `whsec_••••${webhookSecretOnce.slice(-6)}`;
      }

      const websiteIntegrations = await upsertWebsiteIntegrationInDb(
        {
          id: integrationId,
          userId: authed.uid,
          businessId: values.businessId.slice(0, 128),
          name: values.name.trim().slice(0, 120),
          platform: values.platform,
          websiteUrl: values.websiteUrl.trim().slice(0, 240),
          webhookTokenHash,
          webhookTokenPreview,
          autoApprove: values.autoApprove,
          isActive: values.isActive,
          orderCount: existing?.orderCount ?? 0,
          lastOrderAt: existing?.lastOrderAt ?? '',
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        Boolean(existing)
      );

      const integration =
        websiteIntegrations.find((w) => w.id === integrationId) || websiteIntegrations[0];

      res.json({
        integrationId,
        integration,
        ...(webhookSecretOnce ? { webhookSecretOnce } : {}),
        websiteIntegrations,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/website-integrations/:id/rotate-secret', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const integrationId = assertSafeId(req.params.id, 'integration ID');
      const existing = await getWebsiteIntegrationOwnedInDb(authed.uid, integrationId);
      if (!existing) {
        res.status(404).json({ error: 'Website integration not found.' });
        return;
      }

      const webhookSecretOnce = `whsec_${crypto.randomBytes(24).toString('hex')}`;
      const webhookTokenHash = crypto.createHash('sha256').update(webhookSecretOnce).digest('hex');
      const webhookTokenPreview = `whsec_••••${webhookSecretOnce.slice(-6)}`;

      const websiteIntegrations = await upsertWebsiteIntegrationInDb(
        {
          ...existing,
          webhookTokenHash,
          webhookTokenPreview,
          updatedAt: new Date(),
        },
        true
      );

      res.json({
        integrationId,
        webhookSecretOnce,
        websiteIntegrations,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/website-integrations/:id/simulate-order', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const integrationId = assertSafeId(req.params.id, 'integration ID');
      const integration = await getWebsiteIntegrationOwnedInDb(authed.uid, integrationId);
      if (!integration) {
        res.status(404).json({ error: 'Website integration not found.' });
        return;
      }

      const body = (req.body || {}) as {
        customerName?: string;
        phone?: string;
        productName?: string;
        quantity?: number;
        unitPrice?: number;
        deliveryCharge?: number;
        address?: string;
        district?: string;
      };
      const customerId = generateServerId('cst');
      const now = new Date();
      const todayDhaka = getTodayDhakaDate();
      const existingCustomers = await listCustomersInDb(authed.uid);
      const maxSerial = existingCustomers
        .filter((c) => (c.businessId || '') === (integration.businessId || ''))
        .reduce((m, c) => Math.max(m, Number(c.serialNumber) || 0), 0);

      const qty = Math.max(1, Math.round(Number(body.quantity) || 1));
      const unitPrice = clampMoney(body.unitPrice ?? 1250);
      const deliveryCharge = clampMoney(body.deliveryCharge ?? 70);
      const subtotal = Math.round(qty * unitPrice * 100) / 100;
      const amountToCollect = Math.round((subtotal + deliveryCharge) * 100) / 100;
      const productName = String(body.productName || 'Website Sample Item').trim().slice(0, 160);
      const customerName = String(body.customerName || 'Web Order Customer').trim().slice(0, 140);
      const phone = String(body.phone || '+8801711223344').trim();

      const nextCustomers = await upsertCustomerInDb(
        {
          id: customerId,
          userId: authed.uid,
          businessId: integration.businessId || '',
          serialNumber: maxSerial + 1,
          orderDate: todayDhaka,
          bookedDate: '',
          name: customerName,
          phone,
          numberOption: 'Call / Phone',
          email: '',
          address: String(body.address || 'Mirpur 10, Dhaka').slice(0, 240),
          district: String(body.district || 'Dhaka').slice(0, 80),
          zone: '',
          area: '',
          itemType: 'parcel',
          storeName: integration.name.slice(0, 120),
          merchantOrderId: `WEB-${Date.now().toString().slice(-6)}`,
          itemWeight: 0.5,
          productName,
          productSize: '',
          quantity: qty,
          unitPrice,
          items: [
            {
              id: 'web_1',
              productId: '',
              productName,
              productColor: '',
              productSize: '',
              quantity: qty,
              unitPrice,
            },
          ],
          deliveryCharge,
          amountToCollect,
          paidAmount: 0,
          dueAmount: amountToCollect,
          stockDeductedItems: [],
          orderDetails: `${productName} x${qty}`,
          orderStatus: 'pending',
          returnReason: '',
          source: 'website',
          approvalStatus: integration.autoApprove ? 'approved' : 'pending_approval',
          externalOrderId: `WEB-${Date.now().toString().slice(-6)}`,
          notes: `Synced from ${integration.name}`,
          totalOrders: 1,
          totalSpent: subtotal,
          lastOrderDate: todayDhaka,
          createdAt: now,
          updatedAt: now,
        },
        false
      );

      await bumpWebsiteIntegrationOrderCountInDb(integration.id, now.toISOString());
      const websiteIntegrations = await listWebsiteIntegrationsInDb(authed.uid);

      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: 'business',
        businessId: integration.businessId || '',
        action: 'website_order_received',
        summary: `Website order from ${integration.name}: ${customerName} (${phone})`,
        entityType: 'website',
        entityId: customerId,
        amount: subtotal,
        currency: 'BDT',
      });

      res.json({
        customerId,
        customers: nextCustomers,
        websiteIntegrations,
        activityLogs: logs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/website-integrations/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const integrationId = assertSafeId(req.params.id, 'integration ID');
      const websiteIntegrations = await deleteWebsiteIntegrationInDb(authed.uid, integrationId);
      res.json({ websiteIntegrations });
    } catch (err) {
      next(err);
    }
  });

  const templateSchema = z.object({
    businessName: z.string().trim().max(140).default(''),
    businessTagline: z.string().trim().max(160).default(''),
    businessPhone: z.string().trim().max(40).default(''),
    businessAddress: z.string().trim().max(240).default(''),
    memoTitle: z.string().trim().min(1).max(60),
    logoType: z.enum(['monogram', 'uploaded', 'minimal_text']),
    logoText: z.string().trim().max(8).default('BD'),
    logoDataUrl: z.string().max(90000).default(''),
    logoSize: z.string().trim().max(16).refine(isValidLogoSizeValue),
    logoPosition: z.enum(['left', 'center', 'right']),
    textStyle: z.enum([
      'modern_sans',
      'classic_serif',
      'mono_thermal',
      'editorial_display',
      'compact_grotesk',
      'bangla_clean',
    ]),
    fontSizeScale: z.string().trim().max(16).refine(isValidFontSizeValue),
    accentColor: z.string().max(16),
    headerBgColor: z.string().max(16),
    paperStyle: z.enum([
      'a4_clean',
      'a5_half',
      'pos_thermal',
      'thermal_58mm',
      'sticker_4x6',
      'sticker_3x2',
      'sticker_2x3',
      'dark_luxury',
    ]),
    footerNote: z.string().trim().max(400).default(''),
  });

  router.put('/receipt-template', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parsed = templateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid template data.' });
        return;
      }

      const v = parsed.data;
      const hexOr = (val: string, fallback: string) =>
        /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;
      const now = new Date();

      const hasLogo =
        (v.logoType === 'uploaded' && Boolean(v.logoDataUrl.trim())) ||
        (v.logoType === 'monogram' && Boolean(v.logoText.trim()));
      const cleanBizName = v.businessName.trim().slice(0, 140);
      if (!cleanBizName && !hasLogo) {
        res.status(400).json({ error: 'Business name is required unless a business logo is set.' });
        return;
      }

      const receiptTemplate = await saveReceiptTemplateInDb({
        id: authed.uid,
        userId: authed.uid,
        businessName: cleanBizName,
        businessTagline: v.businessTagline.trim().slice(0, 160),
        businessPhone: v.businessPhone.trim().slice(0, 40),
        businessAddress: v.businessAddress.trim().slice(0, 240),
        memoTitle: v.memoTitle.trim().slice(0, 60) || 'Invoice',
        logoType: v.logoType,
        logoText: (v.logoText || 'BD').trim().slice(0, 8),
        logoDataUrl: (v.logoDataUrl || '').slice(0, 80000),
        logoSize: v.logoSize,
        logoPosition: v.logoPosition,
        textStyle: v.textStyle,
        fontSizeScale: v.fontSizeScale,
        accentColor: hexOr(v.accentColor, '#16a34a'),
        headerBgColor: hexOr(v.headerBgColor, '#ffffff'),
        paperStyle: v.paperStyle,
        footerNote: v.footerNote.trim().slice(0, 400),
        createdAt: now,
        updatedAt: now,
      });

      res.json({ receiptTemplate });
    } catch (err) {
      next(err);
    }
  });

  router.post('/receipts/save', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const schema = z.object({
        existingId: z.string().max(128).optional(),
        activeMode: z.enum(['business', 'personal']).default('business'),
        businessId: z.string().max(128).optional(),
        values: templateSchema.extend({
          receiptNumber: z.string().trim().min(1).max(50),
          issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          issueTime: z.string().trim().max(30).default(''),
          status: z.enum(['paid', 'partial', 'cod', 'unpaid']),
          paymentMethod: z.enum([
            'Cash on Delivery',
            'bKash',
            'Nagad',
            'Rocket',
            'Bank Transfer',
            'Cash',
            'Card',
          ]),
          customerName: z.string().trim().min(1).max(140),
          customerPhone: z.string().trim().max(40).default(''),
          customerEmail: z.string().trim().max(140).default(''),
          customerAddress: z.string().trim().max(240).default(''),
          customerDistrict: z.string().trim().max(80).default('Dhaka'),
          deliveryZone: z.enum(['inside_dhaka', 'outside_dhaka', 'pickup']),
          courierName: z.string().trim().max(80).default(''),
          items: z
            .array(
              z.object({
                name: z.string().trim().min(1).max(160),
                sku: z.string().trim().max(60).default(''),
                qty: z.coerce.number().min(1).max(99999),
                unitPrice: z.coerce.number().min(0).max(999999999),
                total: z.coerce.number().min(0).max(999999999),
              })
            )
            .min(1)
            .max(30),
          currency: z.enum(['BDT', 'USD']),
          subtotal: z.coerce.number().min(0).max(999999999),
          deliveryCharge: z.coerce.number().min(0).max(999999999),
          discountAmount: z.coerce.number().min(0).max(999999999),
          vatPercent: z.coerce.number().min(0).max(100),
          vatAmount: z.coerce.number().min(0).max(999999999),
          grandTotal: z.coerce.number().min(0).max(999999999),
          paidAmount: z.coerce.number().min(0).max(999999999),
          dueAmount: z.coerce.number().min(0).max(999999999),
          isCourierSticker: z.boolean().optional().default(false),
          pathaoConsignmentId: z.string().trim().max(100).default(''),
          pathaoOrderId: z.string().trim().max(100).default(''),
          recipientZone: z.string().trim().max(80).default(''),
          recipientArea: z.string().trim().max(80).default(''),
          itemQuantity: z.coerce.number().int().min(1).max(99999).default(1),
          itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
        }),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid receipt data.' });
        return;
      }

      const { existingId, activeMode, businessId, values } = parsed.data;
      const receiptId = existingId
        ? assertSafeId(existingId, 'receipt ID')
        : generateServerId('rcp');
      const now = new Date();
      const existing = existingId ? await getCustomerReceiptByIdInDb(authed.uid, receiptId) : null;
      const hexOr = (val: string, fallback: string) =>
        /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;

      const resolvedBusinessId = (
        activeMode === 'business'
          ? businessId !== undefined && businessId !== 'personal_mode'
            ? businessId
            : existing?.businessId && existing.businessId !== 'personal_mode'
            ? existing.businessId
            : ''
          : 'personal_mode'
      ).slice(0, 128);

      const sanitizedItems = values.items.slice(0, 30).map((item) => {
        const qty = Math.max(1, Math.min(99999, Number(item.qty) || 1));
        const unitPrice = clampMoney(item.unitPrice);
        const total = clampMoney(qty * unitPrice);
        return {
          name: item.name.trim().slice(0, 160) || 'Item',
          sku: (item.sku || '').trim().slice(0, 60),
          qty,
          unitPrice,
          total,
        };
      });

      const cleanNumber =
        values.receiptNumber
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .slice(0, 50) || `INV-${Date.now()}`;

      const cleanMemoTitle = values.memoTitle.trim().slice(0, 60) || 'Invoice';
      const cleanCustomerName = values.customerName.trim().slice(0, 140);
      const grandTotal = clampMoney(values.grandTotal);

      const hasLogo =
        (values.logoType === 'uploaded' && Boolean(values.logoDataUrl.trim())) ||
        (values.logoType === 'monogram' && Boolean(values.logoText.trim()));
      const cleanBizName = values.businessName.trim().slice(0, 140);
      if (!cleanBizName && !hasLogo) {
        res.status(400).json({ error: 'Business name is required unless a business logo is set.' });
        return;
      }

      const nextReceipts = await upsertCustomerReceiptInDb(
        {
          id: receiptId,
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: resolvedBusinessId,
          receiptNumber: cleanNumber,
          issueDate: values.issueDate,
          issueTime: (values.issueTime || '').trim().slice(0, 30),
          memoTitle: cleanMemoTitle,
          status: values.status,
          paymentMethod: values.paymentMethod,
          businessName: cleanBizName,
          businessTagline: values.businessTagline.trim().slice(0, 160),
          businessPhone: values.businessPhone.trim().slice(0, 40),
          businessAddress: values.businessAddress.trim().slice(0, 240),
          logoType: values.logoType,
          logoText: (values.logoText || 'BD').trim().slice(0, 8),
          logoDataUrl: (values.logoDataUrl || '').slice(0, 80000),
          logoSize: values.logoSize,
          logoPosition: values.logoPosition,
          textStyle: values.textStyle,
          fontSizeScale: values.fontSizeScale,
          accentColor: hexOr(values.accentColor, '#16a34a'),
          headerBgColor: hexOr(values.headerBgColor, '#ffffff'),
          paperStyle: values.paperStyle,
          customerName: cleanCustomerName,
          customerPhone: values.customerPhone.trim().slice(0, 40),
          customerEmail: values.customerEmail.trim().slice(0, 140),
          customerAddress: values.customerAddress.trim().slice(0, 240),
          customerDistrict: values.customerDistrict.trim().slice(0, 80) || 'Dhaka',
          deliveryZone: values.deliveryZone,
          courierName: values.courierName.trim().slice(0, 80),
          items: sanitizedItems,
          currency: values.currency,
          subtotal: clampMoney(values.subtotal),
          deliveryCharge: clampMoney(values.deliveryCharge),
          discountAmount: clampMoney(values.discountAmount),
          vatPercent: Math.max(0, Math.min(100, Number(values.vatPercent) || 0)),
          vatAmount: clampMoney(values.vatAmount),
          grandTotal,
          paidAmount: clampMoney(values.paidAmount),
          dueAmount: clampMoney(values.dueAmount),
          footerNote: values.footerNote.trim().slice(0, 400),
          isCourierSticker: Boolean(values.isCourierSticker),
          pathaoConsignmentId: values.pathaoConsignmentId.trim().slice(0, 100),
          pathaoOrderId: values.pathaoOrderId.trim().slice(0, 100),
          recipientZone: values.recipientZone.trim().slice(0, 80),
          recipientArea: values.recipientArea.trim().slice(0, 80),
          itemQuantity: Math.max(1, Math.round(values.itemQuantity || 1)),
          itemWeight: Math.max(0.1, Math.min(500, Math.round((values.itemWeight || 0.5) * 100) / 100)),
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        Boolean(existing)
      );

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (!existing) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: activeMode,
          businessId: resolvedBusinessId,
          action: 'receipt_created',
          summary: `Generated ${cleanMemoTitle} ${cleanNumber} for ${cleanCustomerName}`,
          entityType: 'receipt',
          entityId: receiptId,
          amount: grandTotal,
          currency: values.currency,
        });
      }

      res.json({ receiptId, customerReceipts: nextReceipts, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/receipts/:id', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const receiptId = assertSafeId(req.params.id, 'receipt ID');
      const activeMode = req.query.mode === 'personal' ? 'personal' : 'business';
      const target = await getCustomerReceiptByIdInDb(authed.uid, receiptId);
      const nextReceipts = await deleteCustomerReceiptInDb(authed.uid, receiptId);

      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: activeMode,
          businessId: target.businessId || '',
          action: 'receipt_deleted',
          summary: `Deleted receipt ${target.receiptNumber} (${target.customerName})`,
          entityType: 'receipt',
          entityId: receiptId,
          amount: Number(target.grandTotal) || 0,
          currency: (target.currency as 'BDT' | 'USD') || 'BDT',
        });
      }

      res.json({ customerReceipts: nextReceipts, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Admin Portal
  // =========================================================================

  router.get('/admin/overview', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const overview = await getAdminOverviewInDb();
      res.json(overview);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
