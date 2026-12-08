import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AuthedRequest, enforceCsrfHeader, requireAuth } from './server/auth.ts';
import { createApiRouter } from './server/routes.ts';
import {
  getPathaoParcelByIdInDb,
  listCourierIntegrationsInDb,
  resolveActiveCourierIntegrationInDb,
} from './src/db/ledger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rawPort = process.env.PORT?.trim();
const isSocketPipe = Boolean(rawPort && Number.isNaN(Number(rawPort)));
const PORT: number | string = rawPort ? (isSocketPipe ? rawPort : Number(rawPort)) : 3000;
const distDirPath = path.resolve(__dirname, 'dist');
const hasBuiltDist = fs.existsSync(path.join(distDirPath, 'index.html'));
const isDevLifecycle = process.env.npm_lifecycle_event === 'dev';
const isProduction =
  process.env.NODE_ENV === 'production' ||
  path.basename(__filename) === 'server.js' ||
  (!isDevLifecycle && hasBuiltDist);
const DEFAULT_PATHAO_BASE_URL = (
  process.env.PATHAO_BASE_URL || 'https://api-hermes.pathao.com'
).replace(/\/+$/, '');

interface CachedPathaoToken {
  accessToken: string;
  expiresAt: number;
}

interface PathaoMerchantConfig {
  configured: boolean;
  environment: 'production' | 'sandbox';
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  defaultStoreId: number | null;
  merchantId: string;
  merchantLabel: string;
  accountScope: 'user' | 'business' | 'default' | 'unconfigured';
  integrationId?: string;
}

interface RawMerchantOverride {
  baseUrl?: string;
  clientId?: string;
  clientSecret?: string;
  username?: string;
  password?: string;
  defaultStoreId?: number | string | null;
  merchantId?: string | number;
  label?: string;
}

const tokenCache = new Map<string, CachedPathaoToken>();

function parseMerchantOverrides(): Record<string, RawMerchantOverride> {
  const raw = (process.env.PATHAO_MERCHANTS_JSON || '').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const normalized: Record<string, RawMerchantOverride> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        normalized[k.trim().toLowerCase()] = v as RawMerchantOverride;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

function buildPathaoConfig(
  source: RawMerchantOverride,
  accountScope: PathaoMerchantConfig['accountScope'],
  integrationId?: string
): PathaoMerchantConfig {
  const baseUrl = String(source.baseUrl || DEFAULT_PATHAO_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const clientId = String(source.clientId || '').trim();
  const clientSecret = String(source.clientSecret || '').trim();
  const username = String(source.username || '').trim();
  const password = String(source.password || '').trim();
  const storeRaw =
    source.defaultStoreId !== undefined && source.defaultStoreId !== null
      ? String(source.defaultStoreId).trim()
      : '';
  const defaultStoreId =
    storeRaw && Number.isFinite(Number(storeRaw)) && Number(storeRaw) > 0
      ? Number(storeRaw)
      : null;
  const configured = Boolean(clientId && clientSecret && username && password);
  const environment = baseUrl.includes('sandbox') ? 'sandbox' : 'production';

  return {
    configured,
    environment,
    baseUrl,
    clientId,
    clientSecret,
    username,
    password,
    defaultStoreId,
    merchantId: String(source.merchantId || '').trim(),
    merchantLabel: String(source.label || '').trim(),
    accountScope: configured ? accountScope : 'unconfigured',
    integrationId,
  };
}

function getHeaderString(req: express.Request, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return String(val || '').trim();
}

function resolveEnvPathaoConfig(req: express.Request): PathaoMerchantConfig {
  const overrides = parseMerchantOverrides();
  const authed = (req as AuthedRequest).authUser;
  const businessId = getHeaderString(req, 'x-ektally-business-id').toLowerCase();
  const userId = (authed?.uid || '').toLowerCase();
  const userEmail = (authed?.email || '').toLowerCase();

  if (businessId && overrides[businessId]) {
    return buildPathaoConfig(overrides[businessId], 'business');
  }
  if (userId && overrides[userId]) {
    return buildPathaoConfig(overrides[userId], 'user');
  }
  if (userEmail && overrides[userEmail]) {
    return buildPathaoConfig(overrides[userEmail], 'user');
  }

  const isolate = String(process.env.PATHAO_ISOLATE_BY_MERCHANT || '').toLowerCase() === 'true';
  if (isolate) {
    return buildPathaoConfig({}, 'unconfigured');
  }

  return buildPathaoConfig(
    {
      baseUrl: DEFAULT_PATHAO_BASE_URL,
      clientId: process.env.PATHAO_CLIENT_ID,
      clientSecret: process.env.PATHAO_CLIENT_SECRET,
      username: process.env.PATHAO_USERNAME,
      password: process.env.PATHAO_PASSWORD,
      defaultStoreId: process.env.PATHAO_DEFAULT_STORE_ID,
      merchantId: process.env.PATHAO_MERCHANT_ID,
      label: process.env.PATHAO_MERCHANT_LABEL,
    },
    'default'
  );
}

async function resolvePathaoConfig(
  req: express.Request,
  requestedIntegrationId?: string
): Promise<PathaoMerchantConfig> {
  const authed = (req as AuthedRequest).authUser;
  const businessId = getHeaderString(req, 'x-ektally-business-id');
  const integrationId =
    requestedIntegrationId ||
    String(req.query.integrationId || '').trim() ||
    getHeaderString(req, 'x-ektally-courier-id');

  if (authed?.uid) {
    const dbRecord = await resolveActiveCourierIntegrationInDb(authed.uid, {
      integrationId: integrationId || undefined,
      provider: 'pathao',
      businessId: businessId || undefined,
    });
    if (
      dbRecord &&
      dbRecord.clientId &&
      dbRecord.clientSecret &&
      dbRecord.username &&
      dbRecord.password
    ) {
      return buildPathaoConfig(
        {
          baseUrl:
            dbRecord.environment === 'sandbox'
              ? 'https://courier-api-sandbox.pathao.com'
              : 'https://api-hermes.pathao.com',
          clientId: dbRecord.clientId,
          clientSecret: dbRecord.clientSecret,
          username: dbRecord.username,
          password: dbRecord.password,
          defaultStoreId: dbRecord.storeId > 0 ? dbRecord.storeId : null,
          merchantId: dbRecord.merchantId,
          label: dbRecord.label,
        },
        dbRecord.businessId ? 'business' : 'user',
        dbRecord.id
      );
    }
  }

  return resolveEnvPathaoConfig(req);
}

function normalizePathaoPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.startsWith('01') && digits.length === 11) {
    return digits;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  return String(raw || '').trim();
}

async function getPathaoAccessToken(
  cfg: PathaoMerchantConfig,
  forceRefresh = false
): Promise<string> {
  if (!cfg.configured) {
    throw new Error(
      'Pathao Merchant API credentials are not configured for this account.'
    );
  }

  const cacheKey = `${cfg.baseUrl}::${cfg.clientId}::${cfg.username}`;
  const cached = tokenCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.accessToken;
  }

  const res = await fetch(`${cfg.baseUrl}/aladdin/api/v1/issue-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      username: cfg.username,
      password: cfg.password,
      grant_type: 'password',
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    message?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      data.message || `Pathao authentication failed (HTTP ${res.status}).`
    );
  }

  const expiresInMs = Math.max(60, (data.expires_in || 3600) - 120) * 1000;
  tokenCache.set(cacheKey, {
    accessToken: data.access_token,
    expiresAt: Date.now() + expiresInMs,
  });

  return data.access_token;
}

async function pathaoFetch(
  cfg: PathaoMerchantConfig,
  endpoint: string,
  init: RequestInit = {},
  retryOnAuth = true
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const token = await getPathaoAccessToken(cfg, false);

  const res = await fetch(`${cfg.baseUrl}${endpoint}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401 && retryOnAuth) {
    const freshToken = await getPathaoAccessToken(cfg, true);
    const retryRes = await fetch(`${cfg.baseUrl}${endpoint}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${freshToken}`,
      },
    });
    const retryData = (await retryRes.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { ok: retryRes.ok, status: retryRes.status, data: retryData };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

function getCourierBaseUrlForProvider(provider: string, environment: string): string {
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
  return '';
}

async function resolvePathaoCityIdByDistrict(
  cfg: PathaoMerchantConfig,
  districtName: string
): Promise<number | null> {
  if (!districtName.trim()) return null;
  try {
    const res = await pathaoFetch(cfg, '/aladdin/api/v1/city-list', { method: 'GET' });
    if (!res.ok) return null;
    const list =
      ((res.data.data as { data?: Array<{ city_id?: number; city_name?: string }> } | undefined)
        ?.data as Array<{ city_id?: number; city_name?: string }> | undefined) || [];
    const target = districtName.trim().toLowerCase();
    const match = list.find(
      (c) =>
        String(c.city_name || '').trim().toLowerCase() === target ||
        String(c.city_name || '').trim().toLowerCase().includes(target) ||
        target.includes(String(c.city_name || '').trim().toLowerCase())
    );
    return match?.city_id ? Number(match.city_id) : null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
    });
  });

  app.use('/api', createApiRouter());

  // =========================================================================
  // Multi-Courier Unified Status / Test / Dispatch / Tracking
  // =========================================================================

  app.get('/api/courier/status', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const [integrations, pathaoCfg] = await Promise.all([
        listCourierIntegrationsInDb(authed.uid),
        resolvePathaoConfig(req),
      ]);
      res.json({
        integrations,
        pathao: {
          configured: pathaoCfg.configured,
          environment: pathaoCfg.environment,
          defaultStoreId: pathaoCfg.defaultStoreId,
          merchantId: pathaoCfg.merchantId,
          merchantLabel: pathaoCfg.merchantLabel,
          accountScope: pathaoCfg.accountScope,
          integrationId: pathaoCfg.integrationId || '',
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/courier/test', enforceCsrfHeader, requireAuth, async (req, res) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const body = (req.body || {}) as {
        integrationId?: string;
        provider?: string;
        environment?: string;
        clientId?: string;
        clientSecret?: string;
        username?: string;
        password?: string;
        apiKey?: string;
        apiSecret?: string;
      };

      const saved = body.integrationId
        ? await resolveActiveCourierIntegrationInDb(authed.uid, {
            integrationId: body.integrationId,
          })
        : null;

      const provider = String(saved?.provider || body.provider || 'pathao').toLowerCase();
      const environment = String(saved?.environment || body.environment || 'production').toLowerCase();

      if (provider === 'pathao') {
        const cfg = buildPathaoConfig(
          {
            baseUrl: getCourierBaseUrlForProvider('pathao', environment),
            clientId: body.clientId || saved?.clientId || '',
            clientSecret: body.clientSecret || saved?.clientSecret || '',
            username: body.username || saved?.username || '',
            password: body.password || saved?.password || '',
            defaultStoreId: saved?.storeId || null,
            merchantId: saved?.merchantId || '',
            label: saved?.label || '',
          },
          'user',
          saved?.id
        );
        if (!cfg.configured) {
          res.status(400).json({ error: 'Fill Pathao Client ID, Client Secret, Username, and Password to test.' });
          return;
        }
        await getPathaoAccessToken(cfg, true);
        const storesRes = await pathaoFetch(cfg, '/aladdin/api/v1/stores', { method: 'GET' });
        const stores =
          ((storesRes.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) ||
          [];
        res.json({
          ok: true,
          message: `Pathao connected successfully (${stores.length} pickup store${stores.length === 1 ? '' : 's'} found).`,
          storesCount: stores.length,
        });
        return;
      }

      if (provider === 'steadfast') {
        const apiKey = String(body.apiKey || saved?.apiKey || '').trim();
        const apiSecret = String(body.apiSecret || saved?.apiSecret || '').trim();
        if (!apiKey || !apiSecret) {
          res.status(400).json({ error: 'Steadfast API Key and Secret Key are required.' });
          return;
        }
        const sfRes = await fetch('https://portal.packzy.com/api/v1/get_balance', {
          method: 'GET',
          headers: {
            'Api-Key': apiKey,
            'Secret-Key': apiSecret,
            Accept: 'application/json',
          },
        });
        const sfData = (await sfRes.json().catch(() => ({}))) as {
          status?: number;
          current_balance?: number;
          message?: string;
        };
        if (!sfRes.ok) {
          res.status(sfRes.status).json({
            error: sfData.message || 'Steadfast authentication failed.',
          });
          return;
        }
        res.json({
          ok: true,
          message: `Steadfast connected (Current balance: ৳${sfData.current_balance ?? 0}).`,
        });
        return;
      }

      if (provider === 'redx') {
        const apiKey = String(body.apiKey || saved?.apiKey || '').trim();
        if (!apiKey) {
          res.status(400).json({ error: 'RedX Access Token is required.' });
          return;
        }
        const redxBase = getCourierBaseUrlForProvider('redx', environment);
        const rxRes = await fetch(`${redxBase}/areas`, {
          method: 'GET',
          headers: {
            'API-ACCESS-TOKEN': `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
        });
        if (!rxRes.ok) {
          res.status(rxRes.status).json({ error: `RedX returned HTTP ${rxRes.status}. Check token.` });
          return;
        }
        res.json({ ok: true, message: 'RedX API token verified successfully.' });
        return;
      }

      res.json({ ok: true, message: 'Custom courier saved for manual tracking & CSV export.' });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Courier connection test failed.',
      });
    }
  });

  app.post('/api/courier/orders', enforceCsrfHeader, requireAuth, async (req, res) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const body = (req.body || {}) as {
        courierIntegrationId?: string;
        integrationId?: string;
        courierProvider?: string;
        provider?: string;
        store_id?: number;
        merchant_order_id?: string;
        recipient_name?: string;
        recipient_phone?: string;
        recipient_address?: string;
        recipient_district?: string;
        recipient_city?: number;
        recipient_zone?: number;
        recipient_area?: number;
        delivery_type?: number;
        item_type?: number;
        special_instruction?: string;
        item_quantity?: number;
        item_weight?: number | string;
        item_description?: string;
        amount_to_collect?: number;
      };

      const businessId = getHeaderString(req, 'x-ektally-business-id');
      const requestedIntegrationId =
        body.courierIntegrationId ||
        body.integrationId ||
        getHeaderString(req, 'x-ektally-courier-id') ||
        undefined;
      const requestedProvider = body.courierProvider || body.provider || undefined;
      const integration = await resolveActiveCourierIntegrationInDb(authed.uid, {
        integrationId: requestedIntegrationId,
        provider: requestedProvider,
        businessId: businessId || undefined,
      });

      const provider = String(
        requestedProvider || integration?.provider || 'pathao'
      ).toLowerCase();

      const recipientName = String(body.recipient_name || '').trim();
      const recipientPhone = normalizePathaoPhone(String(body.recipient_phone || ''));
      const recipientAddress = String(body.recipient_address || '').trim();
      const recipientDistrict = String(body.recipient_district || 'Dhaka').trim();
      const merchantOrderId = String(body.merchant_order_id || `ORD-${Date.now()}`).slice(0, 64);
      const codAmount = Math.max(0, Math.round(Number(body.amount_to_collect) || 0));

      if (!recipientName || !recipientPhone || recipientAddress.length < 10) {
        res.status(400).json({
          error:
            'Recipient name, 11-digit BD phone (01XXXXXXXXX), and full address (at least 10 characters) are required.',
        });
        return;
      }

      if (provider === 'steadfast') {
        if (!integration || !integration.apiKey || !integration.apiSecret) {
          res.status(503).json({
            error: 'Steadfast API Key and Secret Key are not configured for this account.',
          });
          return;
        }
        const sfRes = await fetch('https://portal.packzy.com/api/v1/create_order', {
          method: 'POST',
          headers: {
            'Api-Key': integration.apiKey,
            'Secret-Key': integration.apiSecret,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            invoice: merchantOrderId,
            recipient_name: recipientName.slice(0, 140),
            recipient_phone: recipientPhone,
            recipient_address: recipientAddress.slice(0, 250),
            cod_amount: codAmount,
            note: String(body.special_instruction || body.item_description || '').slice(0, 300),
          }),
        });
        const sfData = (await sfRes.json().catch(() => ({}))) as {
          status?: number;
          message?: string;
          consignment?: {
            consignment_id?: number | string;
            tracking_code?: string;
            invoice?: string;
            status?: string;
          };
        };
        if (!sfRes.ok || sfData.status !== 200 || !sfData.consignment) {
          res.status(sfRes.ok ? 400 : sfRes.status).json({
            error: sfData.message || 'Steadfast rejected the parcel order.',
            details: sfData,
          });
          return;
        }
        res.json({
          courierProvider: 'steadfast',
          consignment_id: String(
            sfData.consignment.consignment_id || sfData.consignment.tracking_code || ''
          ),
          merchant_order_id: sfData.consignment.invoice || merchantOrderId,
          order_status: sfData.consignment.status || 'in_review',
          delivery_fee: 0,
        });
        return;
      }

      if (provider === 'redx') {
        if (!integration || !integration.apiKey) {
          res.status(503).json({
            error: 'RedX Access Token is not configured for this account.',
          });
          return;
        }
        const redxBase = getCourierBaseUrlForProvider('redx', integration.environment || 'production');
        const rxRes = await fetch(`${redxBase}/parcel`, {
          method: 'POST',
          headers: {
            'API-ACCESS-TOKEN': `Bearer ${integration.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            customer_name: recipientName.slice(0, 140),
            customer_phone: recipientPhone,
            delivery_area: recipientDistrict,
            delivery_area_id: Number(body.recipient_area) || Number(body.recipient_zone) || 1,
            customer_address: recipientAddress.slice(0, 300),
            merchant_invoice_id: merchantOrderId,
            cash_collection_amount: codAmount,
            parcel_weight: Math.max(100, Math.round((Number(body.item_weight) || 0.5) * 1000)),
            instruction: String(body.special_instruction || '').slice(0, 300),
            value: codAmount,
          }),
        });
        const rxData = (await rxRes.json().catch(() => ({}))) as {
          tracking_id?: string;
          message?: string;
        };
        if (!rxRes.ok || !rxData.tracking_id) {
          res.status(rxRes.ok ? 400 : rxRes.status).json({
            error: rxData.message || 'RedX rejected the parcel order.',
            details: rxData,
          });
          return;
        }
        res.json({
          courierProvider: 'redx',
          consignment_id: rxData.tracking_id,
          merchant_order_id: merchantOrderId,
          order_status: 'Pickup Requested',
          delivery_fee: 0,
        });
        return;
      }

      if (provider === 'custom') {
        res.status(400).json({
          error:
            'Custom / Manual courier does not support direct API booking. Use Save to Courier Queue or export CSV.',
        });
        return;
      }

      // Default: Pathao
      const cfg = await resolvePathaoConfig(req, requestedIntegrationId);
      if (!cfg.configured) {
        res.status(503).json({
          error:
            'Pathao Merchant API credentials are not configured for this account. Open Settings → Courier API Integrations to attach yours.',
        });
        return;
      }

      const storeId = Number(body.store_id || cfg.defaultStoreId || 0);
      if (!Number.isFinite(storeId) || storeId <= 0) {
        res.status(400).json({
          error: 'A valid Pathao Store ID is required to create a Pathao delivery order.',
        });
        return;
      }

      let cityId = Number(body.recipient_city) || 0;
      const zoneId = Number(body.recipient_zone) || 0;
      const areaId = Number(body.recipient_area) || 0;
      if (!cityId && recipientDistrict) {
        cityId = (await resolvePathaoCityIdByDistrict(cfg, recipientDistrict)) || 0;
      }

      const payload: Record<string, unknown> = {
        store_id: storeId,
        merchant_order_id: merchantOrderId,
        recipient_name: recipientName.slice(0, 140),
        recipient_phone: recipientPhone,
        recipient_address: recipientAddress.slice(0, 300),
        delivery_type: Number(body.delivery_type) === 12 ? 12 : 48,
        item_type: Number(body.item_type) === 1 ? 1 : 2,
        special_instruction: String(body.special_instruction || '').slice(0, 300),
        item_quantity: Math.max(1, Math.round(Number(body.item_quantity) || 1)),
        item_weight: String(Math.max(0.1, Number(body.item_weight) || 0.5)),
        item_description: String(body.item_description || '').slice(0, 300),
        amount_to_collect: codAmount,
      };
      if (cityId > 0) payload.recipient_city = cityId;
      if (zoneId > 0) payload.recipient_zone = zoneId;
      if (areaId > 0) payload.recipient_area = areaId;

      const result = await pathaoFetch(cfg, '/aladdin/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: (result.data.message as string) || 'Pathao rejected the parcel request.',
          details: result.data,
        });
        return;
      }

      const orderData = (result.data.data || {}) as {
        consignment_id?: string;
        merchant_order_id?: string;
        order_status?: string;
        delivery_fee?: number;
      };

      res.json({
        courierProvider: 'pathao',
        consignment_id: orderData.consignment_id || '',
        merchant_order_id: orderData.merchant_order_id || merchantOrderId,
        order_status: orderData.order_status || 'Pending',
        delivery_fee: Number(orderData.delivery_fee || 0),
        raw: result.data,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to dispatch parcel to courier.',
      });
    }
  });

  app.get('/api/courier/track/:parcelId', requireAuth, async (req, res) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const parcelId = String(req.params.parcelId || '').trim();
      const parcel = await getPathaoParcelByIdInDb(authed.uid, parcelId);
      if (!parcel || !parcel.consignmentId) {
        res.status(404).json({ error: 'Dispatched parcel or consignment ID not found.' });
        return;
      }

      const provider = String(parcel.courierProvider || 'pathao').toLowerCase();
      const integration = await resolveActiveCourierIntegrationInDb(authed.uid, {
        integrationId: parcel.courierIntegrationId || undefined,
        provider,
        businessId: parcel.businessId || undefined,
      });

      if (provider === 'steadfast') {
        if (!integration?.apiKey || !integration?.apiSecret) {
          res.status(503).json({ error: 'Steadfast credentials not found for tracking.' });
          return;
        }
        const sfRes = await fetch(
          `https://portal.packzy.com/api/v1/status_by_cid/${encodeURIComponent(parcel.consignmentId)}`,
          {
            headers: {
              'Api-Key': integration.apiKey,
              'Secret-Key': integration.apiSecret,
              Accept: 'application/json',
            },
          }
        );
        const sfData = (await sfRes.json().catch(() => ({}))) as {
          delivery_status?: string;
          message?: string;
        };
        if (!sfRes.ok) {
          res.status(sfRes.status).json({ error: sfData.message || 'Unable to track Steadfast parcel.' });
          return;
        }
        res.json({
          consignment_id: parcel.consignmentId,
          order_status: sfData.delivery_status || parcel.orderStatus,
        });
        return;
      }

      if (provider === 'redx') {
        if (!integration?.apiKey) {
          res.status(503).json({ error: 'RedX token not found for tracking.' });
          return;
        }
        const redxBase = getCourierBaseUrlForProvider('redx', integration.environment || 'production');
        const rxRes = await fetch(
          `${redxBase}/parcel/info/${encodeURIComponent(parcel.consignmentId)}`,
          {
            headers: {
              'API-ACCESS-TOKEN': `Bearer ${integration.apiKey}`,
              Accept: 'application/json',
            },
          }
        );
        const rxData = (await rxRes.json().catch(() => ({}))) as {
          parcel?: { status?: string };
          message?: string;
        };
        if (!rxRes.ok) {
          res.status(rxRes.status).json({ error: rxData.message || 'Unable to track RedX parcel.' });
          return;
        }
        res.json({
          consignment_id: parcel.consignmentId,
          order_status: rxData.parcel?.status || parcel.orderStatus,
        });
        return;
      }

      const cfg = await resolvePathaoConfig(req, parcel.courierIntegrationId || undefined);
      if (!cfg.configured) {
        res.status(503).json({ error: 'Pathao credentials not configured for tracking.' });
        return;
      }
      const result = await pathaoFetch(
        cfg,
        `/aladdin/api/v1/orders/${encodeURIComponent(parcel.consignmentId)}/info`,
        { method: 'GET' }
      );
      if (!result.ok) {
        res.status(result.status).json({
          error: (result.data.message as string) || 'Unable to fetch Pathao parcel info.',
        });
        return;
      }
      const info = (result.data.data || {}) as {
        consignment_id?: string;
        order_status?: string;
        order_status_slug?: string;
      };
      res.json({
        consignment_id: info.consignment_id || parcel.consignmentId,
        order_status: info.order_status || info.order_status_slug || parcel.orderStatus,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to track parcel.',
      });
    }
  });

  // =========================================================================
  // Legacy / Direct Pathao Routes (Now Account-Aware from DB + .env fallback)
  // =========================================================================

  app.get('/api/pathao/status', requireAuth, async (req, res, next) => {
    try {
      const cfg = await resolvePathaoConfig(req);
      res.json({
        configured: cfg.configured,
        environment: cfg.environment,
        defaultStoreId: cfg.defaultStoreId,
        merchantId: cfg.merchantId,
        merchantLabel: cfg.merchantLabel,
        accountScope: cfg.accountScope,
        integrationId: cfg.integrationId || '',
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/pathao/stores', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'Pathao Merchant API credentials are not configured. Attach your own Pathao API in Settings → Courier API Integrations.',
      });
      return;
    }

    try {
      const result = await pathaoFetch(cfg, '/aladdin/api/v1/stores', {
        method: 'GET',
      });
      if (!result.ok) {
        res.status(result.status).json({
          error:
            (result.data.message as string) ||
            'Unable to load Pathao pickup stores.',
          details: result.data,
        });
        return;
      }

      const stores =
        ((result.data.data as { data?: unknown[] } | undefined)?.data as
          | unknown[]
          | undefined) || [];
      res.json({ stores });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to connect to Pathao Courier API.',
      });
    }
  });

  app.get('/api/pathao/cities', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.json({ cities: [] });
      return;
    }
    try {
      const result = await pathaoFetch(cfg, '/aladdin/api/v1/city-list', { method: 'GET' });
      const cities =
        ((result.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) ||
        [];
      res.json({ cities });
    } catch {
      res.json({ cities: [] });
    }
  });

  app.get('/api/pathao/cities/:cityId/zones', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    const cityId = Number(req.params.cityId);
    if (!cfg.configured || !Number.isFinite(cityId) || cityId <= 0) {
      res.json({ zones: [] });
      return;
    }
    try {
      const result = await pathaoFetch(cfg, `/aladdin/api/v1/cities/${cityId}/zone-list`, {
        method: 'GET',
      });
      const zones =
        ((result.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) ||
        [];
      res.json({ zones });
    } catch {
      res.json({ zones: [] });
    }
  });

  app.get('/api/pathao/zones/:zoneId/areas', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    const zoneId = Number(req.params.zoneId);
    if (!cfg.configured || !Number.isFinite(zoneId) || zoneId <= 0) {
      res.json({ areas: [] });
      return;
    }
    try {
      const result = await pathaoFetch(cfg, `/aladdin/api/v1/zones/${zoneId}/area-list`, {
        method: 'GET',
      });
      const areas =
        ((result.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) ||
        [];
      res.json({ areas });
    } catch {
      res.json({ areas: [] });
    }
  });

  app.post('/api/pathao/orders', enforceCsrfHeader, requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'Pathao Merchant API credentials are not configured for this account.',
      });
      return;
    }

    try {
      const body = (req.body || {}) as {
        store_id?: number;
        merchant_order_id?: string;
        recipient_name?: string;
        recipient_phone?: string;
        recipient_address?: string;
        recipient_district?: string;
        recipient_city?: number;
        recipient_zone?: number;
        recipient_area?: number;
        delivery_type?: number;
        item_type?: number;
        special_instruction?: string;
        item_quantity?: number;
        item_weight?: number | string;
        item_description?: string;
        amount_to_collect?: number;
      };

      const storeId = Number(body.store_id || cfg.defaultStoreId || 0);
      if (!Number.isFinite(storeId) || storeId <= 0) {
        res.status(400).json({
          error:
            'A valid Pathao Store ID is required to create a Pathao delivery order.',
        });
        return;
      }

      const recipientName = String(body.recipient_name || '').trim();
      const recipientPhone = normalizePathaoPhone(
        String(body.recipient_phone || '')
      );
      const recipientAddress = String(body.recipient_address || '').trim();

      if (!recipientName || !recipientPhone || recipientAddress.length < 10) {
        res.status(400).json({
          error:
            'Recipient name, 11-digit BD phone (01XXXXXXXXX), and full address (at least 10 characters) are required.',
        });
        return;
      }

      let cityId = Number(body.recipient_city) || 0;
      const zoneId = Number(body.recipient_zone) || 0;
      const areaId = Number(body.recipient_area) || 0;
      if (!cityId && body.recipient_district) {
        cityId = (await resolvePathaoCityIdByDistrict(cfg, String(body.recipient_district))) || 0;
      }

      const payload: Record<string, unknown> = {
        store_id: storeId,
        merchant_order_id: String(
          body.merchant_order_id || `ORD-${Date.now()}`
        ).slice(0, 64),
        recipient_name: recipientName.slice(0, 140),
        recipient_phone: recipientPhone,
        recipient_address: recipientAddress.slice(0, 300),
        delivery_type: Number(body.delivery_type) === 12 ? 12 : 48,
        item_type: Number(body.item_type) === 1 ? 1 : 2,
        special_instruction: String(body.special_instruction || '').slice(
          0,
          300
        ),
        item_quantity: Math.max(1, Math.round(Number(body.item_quantity) || 1)),
        item_weight: String(
          Math.max(0.1, Number(body.item_weight) || 0.5)
        ),
        item_description: String(body.item_description || '').slice(0, 300),
        amount_to_collect: Math.max(
          0,
          Math.round(Number(body.amount_to_collect) || 0)
        ),
      };
      if (cityId > 0) payload.recipient_city = cityId;
      if (zoneId > 0) payload.recipient_zone = zoneId;
      if (areaId > 0) payload.recipient_area = areaId;

      const result = await pathaoFetch(cfg, '/aladdin/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (!result.ok) {
        res.status(result.status).json({
          error:
            (result.data.message as string) ||
            'Pathao rejected the parcel request.',
          details: result.data,
        });
        return;
      }

      const orderData = (result.data.data || {}) as {
        consignment_id?: string;
        merchant_order_id?: string;
        order_status?: string;
        delivery_fee?: number;
      };

      res.json({
        consignment_id: orderData.consignment_id || '',
        merchant_order_id:
          orderData.merchant_order_id || String(payload.merchant_order_id || ''),
        order_status: orderData.order_status || 'Pending',
        delivery_fee: Number(orderData.delivery_fee || 0),
        raw: result.data,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to send parcel to Pathao.',
      });
    }
  });

  app.get('/api/pathao/orders/:consignmentId', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'Pathao Merchant API credentials are not configured on the server.',
      });
      return;
    }

    const consignmentId = String(req.params.consignmentId || '').trim();
    if (!consignmentId) {
      res.status(400).json({ error: 'Consignment ID is required.' });
      return;
    }

    try {
      const result = await pathaoFetch(
        cfg,
        `/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`,
        { method: 'GET' }
      );
      if (!result.ok) {
        res.status(result.status).json({
          error:
            (result.data.message as string) ||
            'Unable to fetch Pathao parcel info.',
          details: result.data,
        });
        return;
      }

      const info = (result.data.data || {}) as {
        consignment_id?: string;
        order_status?: string;
        order_status_slug?: string;
        updated_at?: string;
      };

      res.json({
        consignment_id: info.consignment_id || consignmentId,
        order_status: info.order_status || info.order_status_slug || 'Pending',
        updated_at: info.updated_at || '',
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to fetch parcel tracking from Pathao.',
      });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const msg = err instanceof Error ? err.message : 'Internal server error.';
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (status >= 500) {
        console.error('[api error]', err);
      }
      res.status(status).json({
        error: status >= 500 ? 'Internal server error. Please try again.' : msg,
      });
    }
  );

  const server = http.createServer(app);

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      app.use(
        '/assets',
        express.static(assetsDir, {
          maxAge: '1y',
          immutable: true,
        })
      );
      app.use('/assets', (_req, res) => {
        res.status(404).end();
      });
    }

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'manifest.webmanifest') {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          } else if (base === 'sw.js' || base === 'registerSW.js') {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            if (base === 'sw.js') {
              res.setHeader('Service-Worker-Allowed', '/');
            }
          }
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );

    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  if (typeof PORT === 'string') {
    server.listen(PORT, () => {
      console.log(`Server running on socket ${PORT}`);
    });
  } else {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on http://0.0.0.0:${PORT}`);
    });
  }

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
