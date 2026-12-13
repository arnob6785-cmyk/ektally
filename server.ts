import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AuthedRequest, enforceCsrfHeader, requireAuth } from './server/auth.ts';
import { lookupPathaoConsignmentPortalDetail } from './server/pathaoRating.ts';
import { createApiRouter } from './server/routes.ts';
import { ensureDatabaseSchema } from './src/db/ensureSchema.ts';
import {
  appendActivityLogInDb,
  bumpWebsiteIntegrationOrderCountInDb,
  findPathaoParcelForLookupInDb,
  generateServerId,
  getPathaoParcelByIdInDb,
  getWebsiteIntegrationByIdPublicInDb,
  listCourierIntegrationsInDb,
  listCustomersInDb,
  listPathaoParcelsInDb,
  reconcileCustomerOrderInventoryInDb,
  resolveActiveCourierIntegrationInDb,
  updatePathaoParcelStatusInDb,
  upsertCustomerInDb,
} from './src/db/ledger.ts';
import {
  isCustomerStatusTrackable,
  mapPathaoStatusToCustomerStatus,
  parsePathaoOrderBillingPayload,
  parsePathaoPricePlanPayload,
} from './src/lib/pathaoStatus.ts';
import { websiteOrderWebhookSchema } from './src/lib/validators/schemas.ts';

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

function resolveDistStatus(): {
  distDir: string;
  hasIndex: boolean;
  isUnbuiltIndex: boolean;
  hasAssets: boolean;
} {
  const candidateDirs = [
    path.resolve(__dirname, 'dist'),
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, 'dist', 'dist'),
    path.resolve(process.cwd(), 'dist', 'dist'),
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(process.cwd(), '..', 'dist'),
  ];

  const inspectDir = (dir: string) => {
    const indexFile = path.join(dir, 'index.html');
    const assetsDir = path.join(dir, 'assets');
    const hasIndex = fs.existsSync(indexFile);
    let isUnbuiltIndex = false;
    if (hasIndex) {
      try {
        const html = fs.readFileSync(indexFile, 'utf8');
        isUnbuiltIndex = html.includes('/src/main.tsx');
      } catch {
        isUnbuiltIndex = false;
      }
    }
    let hasAssets = false;
    if (fs.existsSync(assetsDir)) {
      try {
        hasAssets = fs.readdirSync(assetsDir).some((f) => f.endsWith('.js'));
      } catch {
        hasAssets = false;
      }
    }
    return { distDir: dir, hasIndex, isUnbuiltIndex, hasAssets };
  };

  const inspected = candidateDirs.map(inspectDir);
  return (
    inspected.find((s) => s.hasIndex && !s.isUnbuiltIndex && s.hasAssets) ||
    inspected.find((s) => s.hasIndex) ||
    inspected[0]
  );
}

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

interface PathaoCityItem {
  city_id: number;
  city_name: string;
}

interface PathaoZoneItem {
  zone_id: number;
  zone_name: string;
}

interface PathaoAreaItem {
  area_id: number;
  area_name: string;
}

const PATHAO_DIRECTORY_TTL_MS = 12 * 60 * 60 * 1000;
const pathaoCitiesCache = new Map<string, { expiresAt: number; data: PathaoCityItem[] }>();
const pathaoZonesCache = new Map<string, { expiresAt: number; data: PathaoZoneItem[] }>();
const pathaoAreasCache = new Map<string, { expiresAt: number; data: PathaoAreaItem[] }>();

function normalizeLocationToken(val: string): string {
  return String(val || '')
    .toLowerCase()
    .replace(/['"`’‘&/.,\-_()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExpLocation(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsLocationPhrase(normalizedHaystack: string, normalizedNeedle: string): boolean {
  if (!normalizedNeedle || normalizedNeedle.length < 2) return false;
  const escaped = escapeRegExpLocation(normalizedNeedle);
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i').test(normalizedHaystack);
}

async function getCachedPathaoCities(cfg: PathaoMerchantConfig): Promise<PathaoCityItem[]> {
  if (!cfg.configured) return [];
  const cacheKey = cfg.baseUrl;
  const cached = pathaoCitiesCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }
  try {
    const res = await pathaoFetch(cfg, '/aladdin/api/v1/city-list', { method: 'GET' });
    if (!res.ok) return cached?.data || [];
    const rawList =
      ((res.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) || [];
    const list: PathaoCityItem[] = rawList
      .map((item) => {
        const rec = item as Record<string, unknown>;
        return {
          city_id: Number(rec.city_id || 0),
          city_name: String(rec.city_name || '').trim(),
        };
      })
      .filter((c) => c.city_id > 0 && Boolean(c.city_name));
    if (list.length > 0) {
      pathaoCitiesCache.set(cacheKey, {
        expiresAt: Date.now() + PATHAO_DIRECTORY_TTL_MS,
        data: list,
      });
    }
    return list;
  } catch {
    return cached?.data || [];
  }
}

async function getCachedPathaoZones(
  cfg: PathaoMerchantConfig,
  cityId: number
): Promise<PathaoZoneItem[]> {
  if (!cfg.configured || !Number.isFinite(cityId) || cityId <= 0) return [];
  const cacheKey = `${cfg.baseUrl}::${cityId}`;
  const cached = pathaoZonesCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }
  try {
    const res = await pathaoFetch(cfg, `/aladdin/api/v1/cities/${cityId}/zone-list`, {
      method: 'GET',
    });
    if (!res.ok) return cached?.data || [];
    const rawList =
      ((res.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) || [];
    const list: PathaoZoneItem[] = rawList
      .map((item) => {
        const rec = item as Record<string, unknown>;
        return {
          zone_id: Number(rec.zone_id || 0),
          zone_name: String(rec.zone_name || '').trim(),
        };
      })
      .filter((z) => z.zone_id > 0 && Boolean(z.zone_name));
    if (list.length > 0) {
      pathaoZonesCache.set(cacheKey, {
        expiresAt: Date.now() + PATHAO_DIRECTORY_TTL_MS,
        data: list,
      });
    }
    return list;
  } catch {
    return cached?.data || [];
  }
}

async function getCachedPathaoAreas(
  cfg: PathaoMerchantConfig,
  zoneId: number
): Promise<PathaoAreaItem[]> {
  if (!cfg.configured || !Number.isFinite(zoneId) || zoneId <= 0) return [];
  const cacheKey = `${cfg.baseUrl}::${zoneId}`;
  const cached = pathaoAreasCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }
  try {
    const res = await pathaoFetch(cfg, `/aladdin/api/v1/zones/${zoneId}/area-list`, {
      method: 'GET',
    });
    if (!res.ok) return cached?.data || [];
    const rawList =
      ((res.data.data as { data?: unknown[] } | undefined)?.data as unknown[] | undefined) || [];
    const list: PathaoAreaItem[] = rawList
      .map((item) => {
        const rec = item as Record<string, unknown>;
        return {
          area_id: Number(rec.area_id || 0),
          area_name: String(rec.area_name || '').trim(),
        };
      })
      .filter((a) => a.area_id > 0 && Boolean(a.area_name));
    if (list.length > 0) {
      pathaoAreasCache.set(cacheKey, {
        expiresAt: Date.now() + PATHAO_DIRECTORY_TTL_MS,
        data: list,
      });
    }
    return list;
  } catch {
    return cached?.data || [];
  }
}

const PATHAO_CITY_SPELLING_MAP: Record<string, string[]> = {
  chattogram: ['chattogram', 'chittagong', 'ctg'],
  cumilla: ['cumilla', 'comilla'],
  bogura: ['bogura', 'bogra'],
  jashore: ['jashore', 'jessore'],
  barishal: ['barishal', 'barisal'],
  chapainawabganj: ['chapainawabganj', 'chapai nawabganj', 'nawabganj'],
  coxsbazar: ["cox's bazar", 'coxs bazar', 'coxsbazar'],
};

function findBestPathaoCity(
  cities: PathaoCityItem[],
  districtOrText: string
): PathaoCityItem | null {
  const norm = normalizeLocationToken(districtOrText);
  if (!norm || cities.length === 0) return null;

  const aliases = [norm];
  for (const [canon, alts] of Object.entries(PATHAO_CITY_SPELLING_MAP)) {
    if (alts.some((a) => normalizeLocationToken(a) === norm) || canon === norm) {
      for (const a of alts) aliases.push(normalizeLocationToken(a));
    }
  }

  for (const alias of aliases) {
    const exact = cities.find((c) => normalizeLocationToken(c.city_name) === alias);
    if (exact) return exact;
  }
  for (const alias of aliases) {
    const partial = cities.find((c) => {
      const cn = normalizeLocationToken(c.city_name);
      return cn.includes(alias) || alias.includes(cn);
    });
    if (partial) return partial;
  }
  return null;
}

function findBestPathaoZone(
  zones: PathaoZoneItem[],
  rawAddress: string,
  hintZone: string | null,
  hintArea: string | null,
  extraAliases: string[] = []
): PathaoZoneItem | null {
  if (zones.length === 0) return null;
  const normAddr = normalizeLocationToken(rawAddress);
  const normHintZone = normalizeLocationToken(hintZone || '');
  const normHintArea = normalizeLocationToken(hintArea || '');
  const normAliases = Array.from(
    new Set(extraAliases.map((a) => normalizeLocationToken(a)).filter((a) => a.length >= 2))
  );

  let best: PathaoZoneItem | null = null;
  let bestScore = 0;

  for (const z of zones) {
    const zn = normalizeLocationToken(z.zone_name);
    if (!zn) continue;
    let score = 0;

    // Direct match of full Pathao zone name in raw address
    if (containsLocationPhrase(normAddr, zn)) {
      score = Math.max(score, 300 + zn.length);
    }

    // Sub-tokens of Pathao zone name (e.g. "Badda & Aftabnagar" or "Uttara Sector 1-14")
    const parts = zn.split(' ').filter((w) => w.length >= 3 && !['zone', 'sadar', 'upazila', 'thana', 'city', 'and', 'road', 'sector'].includes(w));
    if (parts.length > 0 && parts.every((p) => containsLocationPhrase(normAddr, p))) {
      score = Math.max(score, 260 + zn.length);
    } else {
      for (const part of parts) {
        if (containsLocationPhrase(normAddr, part)) {
          score = Math.max(score, 170 + part.length);
        }
      }
    }

    // Match against local parsed zone or area hint (e.g. Shamsul Haque Khan -> Demra / Matuail)
    if (normHintZone) {
      if (zn === normHintZone) {
        score = Math.max(score, 280 + zn.length);
      } else {
        const hintParts = normHintZone.split(' ').filter((w) => w.length >= 3);
        for (const hp of hintParts) {
          if (containsLocationPhrase(zn, hp) || zn === hp) {
            score = Math.max(score, 220 + hp.length);
          }
        }
      }
    }
    if (normHintArea && (zn === normHintArea || containsLocationPhrase(zn, normHintArea))) {
      score = Math.max(score, 230 + normHintArea.length);
    }
    for (const alias of normAliases) {
      if (zn === alias) {
        score = Math.max(score, 250 + alias.length);
      } else if (containsLocationPhrase(zn, alias) || containsLocationPhrase(alias, zn)) {
        score = Math.max(score, 195 + alias.length);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = z;
    }
  }

  return bestScore > 0 ? best : null;
}

function findBestPathaoArea(
  areas: PathaoAreaItem[],
  rawAddress: string,
  hintArea: string | null
): PathaoAreaItem | null {
  if (areas.length === 0) return null;
  const normAddr = normalizeLocationToken(rawAddress);
  const normHintArea = normalizeLocationToken(hintArea || '');

  let best: PathaoAreaItem | null = null;
  let bestScore = 0;

  for (const a of areas) {
    const an = normalizeLocationToken(a.area_name);
    if (!an) continue;
    let score = 0;

    if (containsLocationPhrase(normAddr, an)) {
      score = Math.max(score, 300 + an.length);
    }
    if (normHintArea) {
      if (an === normHintArea) {
        score = Math.max(score, 280 + an.length);
      } else if (an.includes(normHintArea) || normHintArea.includes(an)) {
        score = Math.max(score, 200 + Math.min(an.length, normHintArea.length));
      }
    }
    const words = an.split(' ').filter((w) => w.length >= 4 && !['road', 'lane', 'block', 'sector', 'house', 'school', 'college', 'bazar'].includes(w));
    for (const w of words) {
      if (containsLocationPhrase(normAddr, w)) {
        score = Math.max(score, 120 + w.length);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }

  return bestScore > 0 ? best : null;
}

async function resolvePathaoCityIdByDistrict(
  cfg: PathaoMerchantConfig,
  districtName: string
): Promise<number | null> {
  if (!districtName.trim()) return null;
  const list = await getCachedPathaoCities(cfg);
  const match = findBestPathaoCity(list, districtName);
  return match?.city_id || null;
}

function extractValidationMessages(val: unknown, prefix = '', out: string[] = []): string[] {
  if (out.length >= 6 || val === null || val === undefined) return out;
  if (typeof val === 'string') {
    const clean = val.trim();
    if (clean) out.push(prefix ? `${prefix}: ${clean}` : clean);
    return out;
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      extractValidationMessages(item, prefix, out);
      if (out.length >= 6) break;
    }
    return out;
  }
  if (typeof val === 'object') {
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const label = k.replace(/_/g, ' ').trim();
      const nextPrefix = prefix ? `${prefix} ${label}` : label;
      extractValidationMessages(v, nextPrefix, out);
      if (out.length >= 6) break;
    }
  }
  return out;
}

function formatPathaoValidationError(data: Record<string, unknown>, fallback: string): string {
  const baseMessage = String(data.message || '').trim() || fallback;
  const fieldMsgs = extractValidationMessages(data.errors);
  if (fieldMsgs.length === 0) return baseMessage;
  return `${baseMessage} (${fieldMsgs.slice(0, 3).join('; ')})`;
}

const pathaoPricePlanCache = new Map<
  string,
  { expiresAt: number; payload: ReturnType<typeof parsePathaoPricePlanPayload> }
>();
const pathaoOrderSyncCache = new Map<
  string,
  {
    expiresAt: number;
    billing: ReturnType<typeof parsePathaoOrderBillingPayload>;
  }
>();

async function fetchMergedPathaoOrderDetail(
  cfg: PathaoMerchantConfig,
  consignmentId: string,
  options?: { forceRefresh?: boolean }
) {
  const cleanId = consignmentId.trim();
  const cacheKey = `${cfg.baseUrl}::${cfg.username.toLowerCase()}::${cleanId.toLowerCase()}`;
  if (!options?.forceRefresh) {
    const cached = pathaoOrderSyncCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return { ok: true as const, status: 200, billing: { ...cached.billing }, error: '' };
    }
  }

  const hermesRes = await pathaoFetch(
    cfg,
    `/aladdin/api/v1/orders/${encodeURIComponent(cleanId)}/info`,
    { method: 'GET' }
  );
  const hermesParsed = hermesRes.ok
    ? parsePathaoOrderBillingPayload(hermesRes.data, cleanId)
    : null;

  // Query Merchant Portal endpoint as well when we have username/password (production)
  // because Hermes /info often omits full delivery_fee / cod_fee / return_fee billing fields.
  let portalParsed: ReturnType<typeof parsePathaoOrderBillingPayload> | null = null;
  if (cfg.environment === 'production' && cfg.username && cfg.password) {
    portalParsed = await lookupPathaoConsignmentPortalDetail(
      cleanId,
      {
        username: cfg.username,
        password: cfg.password,
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        environment: cfg.environment,
      },
      { forceRefresh: options?.forceRefresh }
    );
  }

  if (!hermesParsed && !portalParsed) {
    return {
      ok: false as const,
      status: hermesRes.status || 404,
      billing: null,
      error:
        (hermesRes.data?.message as string) ||
        'Unable to fetch Pathao parcel status or billing.',
    };
  }

  const deliveryFee =
    portalParsed && portalParsed.deliveryFee > 0
      ? portalParsed.deliveryFee
      : hermesParsed?.deliveryFee || 0;
  const codFee =
    portalParsed && portalParsed.codFee > 0
      ? portalParsed.codFee
      : hermesParsed?.codFee || 0;
  const returnFee =
    portalParsed && portalParsed.returnFee > 0
      ? portalParsed.returnFee
      : hermesParsed?.returnFee || 0;
  const additionalCharge =
    portalParsed && portalParsed.additionalCharge > 0
      ? portalParsed.additionalCharge
      : hermesParsed?.additionalCharge || 0;
  const discount =
    portalParsed && portalParsed.discount > 0
      ? portalParsed.discount
      : hermesParsed?.discount || 0;
  const explicitTotalFee =
    portalParsed && portalParsed.totalFee > 0
      ? portalParsed.totalFee
      : hermesParsed?.totalFee || 0;
  const forwardWithoutReturn = Math.max(
    0,
    Math.round((deliveryFee + codFee + additionalCharge - discount) * 100) / 100
  );
  const computedTotalFee = Math.max(
    0,
    Math.round((deliveryFee + codFee + returnFee + additionalCharge - discount) * 100) / 100
  );
  const totalFee =
    explicitTotalFee > 0
      ? returnFee > 0 &&
        computedTotalFee > explicitTotalFee + 0.5 &&
        Math.abs(explicitTotalFee - forwardWithoutReturn) <= 0.5
        ? computedTotalFee
        : explicitTotalFee
      : computedTotalFee;

  const merged = {
    consignmentId:
      hermesParsed?.consignmentId || portalParsed?.consignmentId || cleanId,
    orderStatus:
      hermesParsed?.orderStatus && hermesParsed.orderStatus !== 'Pending'
        ? hermesParsed.orderStatus
        : portalParsed?.orderStatus || hermesParsed?.orderStatus || 'Pending',
    orderStatusSlug:
      hermesParsed?.orderStatusSlug || portalParsed?.orderStatusSlug || '',
    deliveryFee,
    codFee,
    returnFee,
    additionalCharge,
    discount,
    totalFee,
    amountToCollect:
      portalParsed?.amountToCollect || hermesParsed?.amountToCollect || 0,
    collectedAmount:
      portalParsed?.collectedAmount || hermesParsed?.collectedAmount || 0,
    updatedAt: hermesParsed?.updatedAt || portalParsed?.updatedAt || '',
    hasBillingBreakdown: Boolean(
      portalParsed?.hasBillingBreakdown || hermesParsed?.hasBillingBreakdown || totalFee > 0
    ),
  };

  if (pathaoOrderSyncCache.size >= 600) {
    const oldest = pathaoOrderSyncCache.keys().next().value;
    if (oldest) pathaoOrderSyncCache.delete(oldest);
  }
  pathaoOrderSyncCache.set(cacheKey, {
    expiresAt: Date.now() + 5 * 60 * 1000,
    billing: { ...merged },
  });

  return { ok: true as const, status: 200, billing: merged, error: '' };
}

function normalizeIncomingWebsitePayload(raw: Record<string, unknown>) {
  // Already in EkTally webhook format
  if (raw.customerName && raw.phone && Array.isArray(raw.items)) {
    return raw;
  }

  // Flat single-item custom website payload fallback
  if (raw.customerName && raw.phone && raw.productName && !Array.isArray(raw.items)) {
    return {
      ...raw,
      items: [
        {
          productId: String(raw.productId || '').slice(0, 128),
          productName: String(raw.productName || 'Website Product').slice(0, 160),
          productColor: String(raw.productColor || '').slice(0, 60),
          productSize: String(raw.productSize || '').slice(0, 40),
          quantity: Math.max(1, Number(raw.quantity) || 1),
          unitPrice: Math.max(0, Number(raw.unitPrice) || 0),
        },
      ],
    };
  }

  // WooCommerce Order Webhook format
  if (raw.billing && typeof raw.billing === 'object' && Array.isArray(raw.line_items)) {
    const billing = raw.billing as Record<string, unknown>;
    const shipping = (raw.shipping && typeof raw.shipping === 'object'
      ? raw.shipping
      : {}) as Record<string, unknown>;
    const fullName =
      [shipping.first_name || billing.first_name, shipping.last_name || billing.last_name]
        .filter(Boolean)
        .join(' ')
        .trim() || 'Website Customer';
    const addressParts = [
      shipping.address_1 || billing.address_1,
      shipping.address_2 || billing.address_2,
      shipping.city || billing.city,
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    const items = (raw.line_items as Array<Record<string, unknown>>).map((li) => {
      const qty = Math.max(1, Number(li.quantity) || 1);
      const total = Number(li.total) || Number(li.subtotal) || 0;
      const unitPrice = Number(li.price) || (qty > 0 ? Math.round((total / qty) * 100) / 100 : 0);
      return {
        productName: String(li.name || 'Website Product').slice(0, 160),
        productColor: '',
        productSize: '',
        quantity: qty,
        unitPrice,
      };
    });
    return {
      externalOrderId: String(raw.number || raw.id || '').slice(0, 120),
      customerName: fullName.slice(0, 140),
      phone: String(billing.phone || shipping.phone || '').trim(),
      email: String(billing.email || '').trim().slice(0, 140),
      address: addressParts.join(', ').slice(0, 240),
      district: String(shipping.city || shipping.state || billing.city || 'Dhaka').slice(0, 80),
      deliveryCharge: Math.max(0, Number(raw.shipping_total) || 0),
      paidAmount: String(raw.status || '').toLowerCase() === 'completed' || raw.date_paid ? Math.max(0, Number(raw.total) || 0) : 0,
      items,
      orderDetails: items.map((i) => `${i.productName} x${i.quantity}`).join(', ').slice(0, 500),
      notes: String(raw.customer_note || '').slice(0, 1000),
    };
  }

  // Shopify Order Webhook format
  if (Array.isArray(raw.line_items)) {
    const cust = (raw.customer && typeof raw.customer === 'object' ? raw.customer : {}) as Record<string, unknown>;
    const ship = (raw.shipping_address && typeof raw.shipping_address === 'object'
      ? raw.shipping_address
      : raw.billing_address && typeof raw.billing_address === 'object'
      ? raw.billing_address
      : {}) as Record<string, unknown>;
    const fullName =
      String(ship.name || '').trim() ||
      [cust.first_name, cust.last_name].filter(Boolean).join(' ').trim() ||
      'Shopify Customer';
    const items = (raw.line_items as Array<Record<string, unknown>>).map((li) => ({
      productName: String(li.title || li.name || 'Product').slice(0, 160),
      productColor: '',
      productSize: String(li.variant_title || '').slice(0, 40),
      quantity: Math.max(1, Number(li.quantity) || 1),
      unitPrice: Math.max(0, Number(li.price) || 0),
    }));
    const shippingLines = Array.isArray(raw.shipping_lines)
      ? (raw.shipping_lines as Array<Record<string, unknown>>)
      : [];
    const deliveryCharge = shippingLines.reduce((sum, l) => sum + (Number(l.price) || 0), 0);
    return {
      externalOrderId: String(raw.order_number || raw.name || raw.id || '').slice(0, 120),
      customerName: fullName.slice(0, 140),
      phone: String(ship.phone || cust.phone || raw.phone || '').trim(),
      email: String(raw.email || cust.email || '').trim().slice(0, 140),
      address: [ship.address1, ship.address2, ship.city].filter(Boolean).join(', ').slice(0, 240),
      district: String(ship.city || ship.province || 'Dhaka').slice(0, 80),
      deliveryCharge,
      paidAmount: String(raw.financial_status || '').toLowerCase() === 'paid' ? Math.max(0, Number(raw.total_price) || 0) : 0,
      items,
      orderDetails: items.map((i) => `${i.productName}${i.productSize ? ` (${i.productSize})` : ''} x${i.quantity}`).join(', ').slice(0, 500),
      notes: String(raw.note || '').slice(0, 1000),
    };
  }

  return raw;
}

async function startServer() {
  await ensureDatabaseSchema();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    const dist = resolveDistStatus();
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      mode: isProduction ? 'production' : 'development',
      hasDist: dist.hasIndex && !dist.isUnbuiltIndex,
      hasAssets: dist.hasAssets,
    });
  });

  // Public Website Order Sync Webhook (authenticates via per-integration SHA-256 secret token)
  app.post('/api/public/website-orders/:integrationId', async (req, res, next) => {
    try {
      const integrationId = String(req.params.integrationId || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,128}$/.test(integrationId)) {
        res.status(400).json({ error: 'Invalid integration ID.' });
        return;
      }

      const integration = await getWebsiteIntegrationByIdPublicInDb(integrationId);
      if (!integration || !integration.isActive) {
        res.status(404).json({ error: 'Website integration not found or disabled.' });
        return;
      }

      const authHeader = String(req.headers.authorization || '').trim();
      const headerSecret = String(
        req.headers['x-website-secret'] || req.headers['x-webhook-secret'] || ''
      ).trim();
      const providedToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : headerSecret;

      if (!providedToken) {
        res.status(401).json({
          error:
            'Webhook secret token required in X-Website-Secret, X-Webhook-Secret, or Authorization Bearer.',
        });
        return;
      }

      const providedHash = crypto.createHash('sha256').update(providedToken).digest('hex');
      const expectedBuf = Buffer.from(integration.webhookTokenHash, 'utf8');
      const providedBuf = Buffer.from(providedHash, 'utf8');
      if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        res.status(403).json({ error: 'Invalid webhook secret token.' });
        return;
      }

      const rawBody = (req.body || {}) as Record<string, unknown>;
      if (rawBody.webhook_id && !rawBody.billing && !rawBody.line_items && !rawBody.items) {
        res.json({ ok: true, ping: true });
        return;
      }

      const normalized = normalizeIncomingWebsitePayload(rawBody);
      const parsed = websiteOrderWebhookSchema.safeParse(normalized);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid website order payload.' });
        return;
      }

      const payload = parsed.data;
      const now = new Date();
      const dhakaNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
      const todayDhaka = `${dhakaNow.getFullYear()}-${String(dhakaNow.getMonth() + 1).padStart(2, '0')}-${String(dhakaNow.getDate()).padStart(2, '0')}`;
      const orderDate = (payload.orderDate || '').trim().slice(0, 10) || todayDhaka;
      const existingCustomers = await listCustomersInDb(integration.userId);
      const maxSerial = existingCustomers
        .filter((c) => (c.businessId || '') === (integration.businessId || ''))
        .reduce((m, c) => Math.max(m, Number(c.serialNumber) || 0), 0);

      const items = payload.items.map((it, idx) => ({
        id: `web_${idx + 1}`,
        productId: (it.productId || '').trim().slice(0, 128),
        productName: it.productName.trim().slice(0, 160),
        productColor: (it.productColor || '').trim().slice(0, 60),
        productSize: (it.productSize || '').trim().slice(0, 40),
        quantity: Math.max(1, Math.round(it.quantity)),
        unitPrice: Math.max(0, Math.round(it.unitPrice * 100) / 100),
      }));
      const totalQty = items.reduce((s, it) => s + it.quantity, 0);
      const productSubtotal = Math.round(items.reduce((s, it) => s + it.quantity * it.unitPrice, 0) * 100) / 100;
      const deliveryCharge = Math.max(0, Math.round((Number(payload.deliveryCharge) || 0) * 100) / 100);
      const amountToCollect = Math.round((productSubtotal + deliveryCharge) * 100) / 100;
      const paidAmount = Math.min(amountToCollect, Math.max(0, Math.round((Number(payload.paidAmount) || 0) * 100) / 100));
      const dueAmount = Math.max(0, Math.round((amountToCollect - paidAmount) * 100) / 100);
      const customerId = generateServerId('cst');
      const approvalStatus = integration.autoApprove ? 'approved' : 'pending_approval';
      const orderStatus = dueAmount <= 0.001 && paidAmount > 0 ? 'paid_delivered' : 'pending';

      let stockDeductedItems: Array<{ productId: string; productColor?: string; productSize?: string; quantity: number }> = [];
      if (approvalStatus === 'approved') {
        const inv = await reconcileCustomerOrderInventoryInDb({
          uid: integration.userId,
          businessId: integration.businessId || '',
          customerId,
          customerName: payload.customerName,
          orderStatus,
          orderDate,
          oldDeducted: [],
          orderItems: items,
        });
        stockDeductedItems = inv.nextDeductedItems;
      }

      await upsertCustomerInDb(
        {
          id: customerId,
          userId: integration.userId,
          businessId: integration.businessId || '',
          serialNumber: maxSerial + 1,
          orderDate,
          bookedDate: '',
          name: payload.customerName.trim().slice(0, 140),
          phone: payload.phone.trim().slice(0, 20),
          numberOption: 'Call / Phone',
          email: (payload.email || '').trim().slice(0, 140),
          address: (payload.address || '').trim().slice(0, 240),
          district: (payload.district || 'Dhaka').trim().slice(0, 80) || 'Dhaka',
          zone: (payload.zone || '').trim().slice(0, 80),
          area: (payload.area || '').trim().slice(0, 80),
          itemType: 'parcel',
          storeName: integration.name.slice(0, 120),
          merchantOrderId: (payload.externalOrderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
          itemWeight: 0.5,
          productName: items.map((i) => i.productName).join(', ').slice(0, 160),
          productSize: items.map((i) => i.productSize).filter(Boolean).join(', ').slice(0, 40),
          quantity: totalQty,
          unitPrice: totalQty > 0 ? Math.round((productSubtotal / totalQty) * 100) / 100 : 0,
          items,
          deliveryCharge,
          amountToCollect,
          paidAmount,
          dueAmount,
          stockDeductedItems,
          orderDetails:
            (payload.orderDetails || items.map((i) => `${i.productName} x${i.quantity}`).join(', ')).slice(0, 500),
          orderStatus,
          returnReason: '',
          source: 'website',
          approvalStatus,
          externalOrderId: (payload.externalOrderId || '').slice(0, 120),
          notes: (payload.notes || `Synced from ${integration.name}`).slice(0, 1000),
          totalOrders: 1,
          totalSpent: productSubtotal,
          lastOrderDate: orderDate,
          createdAt: now,
          updatedAt: now,
        },
        false
      );

      await bumpWebsiteIntegrationOrderCountInDb(integration.id, now.toISOString());
      await appendActivityLogInDb({
        userId: integration.userId,
        actorEmail: 'website-webhook@ektally.local',
        mode: 'business',
        businessId: integration.businessId || '',
        action: 'website_order_received',
        summary: `Website order from ${integration.name}: ${payload.customerName} (${payload.phone})`,
        entityType: 'website',
        entityId: customerId,
        amount: productSubtotal,
        currency: 'BDT',
      });

      res.status(201).json({
        ok: true,
        customerId,
        approvalStatus,
        merchantOrderId: payload.externalOrderId || customerId,
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', createApiRouter());

  app.get('/api/courier/parcel-lookup', requireAuth, async (req, res, next) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const consignmentId = String(req.query.consignmentId || '').trim();
      const merchantOrderId = String(req.query.merchantOrderId || '').trim();
      const customerId = String(req.query.customerId || '').trim();

      const localParcel = await findPathaoParcelForLookupInDb(authed.uid, {
        consignmentId: consignmentId || undefined,
        merchantOrderId: merchantOrderId || undefined,
        customerId: customerId || undefined,
      });

      const targetConsignment = consignmentId || localParcel?.consignmentId || '';
      let liveInfo: Record<string, unknown> | null = null;

      if (targetConsignment) {
        try {
          const cfg = await resolvePathaoConfig(req, localParcel?.courierIntegrationId || undefined);
          if (cfg.configured) {
            const result = await pathaoFetch(
              cfg,
              `/aladdin/api/v1/orders/${encodeURIComponent(targetConsignment)}/info`,
              { method: 'GET' }
            );
            if (result.ok && result.data?.data && typeof result.data.data === 'object') {
              liveInfo = result.data.data as Record<string, unknown>;
            }
          }
        } catch {
          // Non-fatal: still return local parcel match if Pathao API is unreachable
        }
      }

      if (!localParcel && !liveInfo) {
        res.status(404).json({ error: 'No matching Pathao parcel found.' });
        return;
      }

      res.json({
        consignmentId: String(liveInfo?.consignment_id || localParcel?.consignmentId || targetConsignment),
        merchantOrderId: String(liveInfo?.merchant_order_id || localParcel?.merchantOrderId || merchantOrderId),
        orderStatus: String(liveInfo?.order_status || liveInfo?.order_status_slug || localParcel?.orderStatus || 'Pending'),
        recipientName: String(liveInfo?.recipient_name || localParcel?.recipientName || ''),
        recipientPhone: String(liveInfo?.recipient_phone || localParcel?.recipientPhone || ''),
        recipientAddress: String(liveInfo?.recipient_address || localParcel?.recipientAddress || ''),
        recipientDistrict: String(localParcel?.recipientDistrict || 'Dhaka'),
        recipientZone: String(liveInfo?.recipient_zone || liveInfo?.zone_name || (localParcel?.zoneId ? `Zone ${localParcel.zoneId}` : '')),
        recipientArea: String(liveInfo?.recipient_area || liveInfo?.area_name || (localParcel?.areaId ? `Area ${localParcel.areaId}` : '')),
        amountToCollect: Number(liveInfo?.amount_to_collect ?? localParcel?.amountToCollect ?? 0),
        deliveryFee: Number(liveInfo?.delivery_fee ?? localParcel?.deliveryFee ?? 0),
        itemQuantity: Number(liveInfo?.item_quantity ?? localParcel?.itemQuantity ?? 1),
        itemWeight: Number(liveInfo?.item_weight ?? localParcel?.itemWeight ?? 0.5),
        courierName: localParcel?.courierProvider === 'steadfast'
          ? 'Steadfast Courier'
          : localParcel?.courierProvider === 'redx'
          ? 'RedX Courier'
          : 'Pathao Courier',
      });
    } catch (err) {
      next(err);
    }
  });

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
          error: formatPathaoValidationError(
            result.data,
            'Pathao rejected the parcel request.'
          ),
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
      const forceRefresh = String(req.query.refresh || '') === '1';
      const detail = await fetchMergedPathaoOrderDetail(cfg, parcel.consignmentId, {
        forceRefresh,
      });
      if (!detail.ok || !detail.billing) {
        res.status(detail.status).json({ error: detail.error });
        return;
      }
      const b = detail.billing;
      const nextParcels = await updatePathaoParcelStatusInDb(
        authed.uid,
        parcel.id,
        b.orderStatus || parcel.orderStatus,
        b.totalFee > 0 ? b.totalFee : undefined
      );
      res.json({
        consignment_id: b.consignmentId,
        order_status: b.orderStatus || parcel.orderStatus,
        order_status_slug: b.orderStatusSlug,
        delivery_fee: b.deliveryFee,
        cod_fee: b.codFee,
        return_fee: b.returnFee,
        total_fee: b.totalFee,
        has_billing_breakdown: b.hasBillingBreakdown,
        mapped_customer_status: mapPathaoStatusToCustomerStatus(
          b.orderStatusSlug || b.orderStatus
        ),
        updated_at: b.updatedAt,
        pathaoParcels: nextParcels,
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
    const cities = await getCachedPathaoCities(cfg);
    res.json({ cities });
  });

  app.get('/api/pathao/cities/:cityId/zones', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    const cityId = Number(req.params.cityId);
    if (!cfg.configured || !Number.isFinite(cityId) || cityId <= 0) {
      res.json({ zones: [] });
      return;
    }
    const zones = await getCachedPathaoZones(cfg, cityId);
    res.json({ zones });
  });

  app.get('/api/pathao/zones/:zoneId/areas', requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    const zoneId = Number(req.params.zoneId);
    if (!cfg.configured || !Number.isFinite(zoneId) || zoneId <= 0) {
      res.json({ areas: [] });
      return;
    }
    const areas = await getCachedPathaoAreas(cfg, zoneId);
    res.json({ areas });
  });

  app.post('/api/pathao/price-plan', requireAuth, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        integrationId?: unknown;
        store_id?: unknown;
        item_type?: unknown;
        delivery_type?: unknown;
        item_weight?: unknown;
        recipient_city?: unknown;
        recipient_zone?: unknown;
        amount_to_collect?: unknown;
      };
      const requestedIntegrationId = String(body.integrationId || '').trim() || undefined;
      const cfg = await resolvePathaoConfig(req, requestedIntegrationId);
      if (!cfg.configured) {
        res.status(503).json({
          error: 'Pathao Merchant API credentials are not configured for price estimation.',
        });
        return;
      }

      const storeId = Number(body.store_id || cfg.defaultStoreId || 0);
      const cityId = Number(body.recipient_city || 0);
      const zoneId = Number(body.recipient_zone || 0);
      const itemType = Number(body.item_type) === 1 ? 1 : 2;
      const deliveryType = Number(body.delivery_type) === 12 ? 12 : 48;
      const itemWeight = Math.max(0.1, Math.min(500, Number(body.item_weight) || 0.5));
      const amountToCollect = Math.max(0, Math.round(Number(body.amount_to_collect) || 0));

      if (!Number.isFinite(cityId) || cityId <= 0 || !Number.isFinite(zoneId) || zoneId <= 0) {
        res.status(400).json({ error: 'Valid Pathao City and Zone are required for delivery quote.' });
        return;
      }

      const cacheKey = `${cfg.baseUrl}::${storeId}::${cityId}::${zoneId}::${itemType}::${deliveryType}::${itemWeight}::${amountToCollect}`;
      const cached = pathaoPricePlanCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.payload);
        return;
      }

      const result = await pathaoFetch(cfg, '/aladdin/api/v1/merchant/price-plan', {
        method: 'POST',
        body: JSON.stringify({
          ...(storeId > 0 ? { store_id: storeId } : {}),
          item_type: itemType,
          delivery_type: deliveryType,
          item_weight: itemWeight,
          recipient_city: cityId,
          recipient_zone: zoneId,
        }),
      });

      if (!result.ok) {
        res.status(result.status).json({
          error: formatPathaoValidationError(
            result.data,
            'Unable to fetch delivery quote from Pathao.'
          ),
        });
        return;
      }

      const parsed = parsePathaoPricePlanPayload(result.data, amountToCollect);
      if (pathaoPricePlanCache.size >= 400) {
        const oldest = pathaoPricePlanCache.keys().next().value;
        if (oldest) pathaoPricePlanCache.delete(oldest);
      }
      pathaoPricePlanCache.set(cacheKey, {
        expiresAt: Date.now() + 2 * 60 * 1000,
        payload: parsed,
      });

      res.json(parsed);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to estimate Pathao delivery charge.',
      });
    }
  });

  app.post('/api/pathao/parse-address', requireAuth, async (req, res) => {
    const body = (req.body || {}) as { address?: unknown; integrationId?: unknown };
    const rawAddress = String(body.address || '').trim();
    const requestedIntegrationId = String(body.integrationId || '').trim() || undefined;

    if (rawAddress.length < 3) {
      res.json({
        district: null,
        zone: null,
        area: null,
        cityId: 0,
        zoneId: 0,
        areaId: 0,
        matched: false,
        source: 'local',
      });
      return;
    }

    const { parseBdAddressDetails, BD_DISTRICT_ALIASES, BD_ZONES_BY_DISTRICT } = await import(
      './src/lib/bdLocations.ts'
    );
    const localParsed = parseBdAddressDetails(rawAddress);
    let district = localParsed.district;
    let zone = localParsed.zone;
    let area = localParsed.area;
    let cityId = 0;
    let zoneId = 0;
    let areaId = 0;
    let source: 'pathao' | 'local' = 'local';

    const cfg = await resolvePathaoConfig(req, requestedIntegrationId);
    if (cfg.configured) {
      // 1. Try Pathao address-parser endpoint if supported by this Pathao account
      try {
        const result = await pathaoFetch(cfg, '/aladdin/api/v1/address-parser', {
          method: 'POST',
          body: JSON.stringify({ address: rawAddress }),
        });
        if (result.ok) {
          const rawRoot = (result.data?.data as Record<string, unknown> | undefined) ||
            (result.data as Record<string, unknown> | undefined) ||
            {};
          const payload =
            (rawRoot.address as Record<string, unknown> | undefined) || rawRoot;
          const pCityId = Number(payload.city_id || payload.district_id || 0);
          const pZoneId = Number(payload.zone_id || 0);
          const pAreaId = Number(payload.area_id || 0);
          const pCityName = String(
            payload.city_name || payload.district_name || payload.city || ''
          ).trim();
          const pZoneName = String(payload.zone_name || payload.zone || '').trim();
          const pAreaName = String(payload.area_name || payload.area || '').trim();

          if (pCityId > 0) {
            cityId = pCityId;
            source = 'pathao';
          }
          if (pZoneId > 0) {
            zoneId = pZoneId;
            source = 'pathao';
          }
          if (pAreaId > 0) {
            areaId = pAreaId;
            source = 'pathao';
          }
          if (pCityName) {
            district = BD_DISTRICT_ALIASES[pCityName.toLowerCase()] || pCityName;
            source = 'pathao';
          }
          if (pZoneName) {
            zone = pZoneName;
            source = 'pathao';
          }
          if (pAreaName) {
            area = pAreaName;
            source = 'pathao';
          }
        }
      } catch {
        // Proceed to Pathao City/Zone/Area live directory matching below
      }

      // 2. Match & canonicalize against Pathao's cached City -> Zone -> Area hierarchy
      try {
        const cities = await getCachedPathaoCities(cfg);
        if (cities.length > 0) {
          let matchedCity: PathaoCityItem | null =
            cityId > 0 ? cities.find((c) => c.city_id === cityId) || null : null;

          if (!matchedCity && (district || localParsed.district)) {
            matchedCity = findBestPathaoCity(cities, String(district || localParsed.district));
          }
          if (!matchedCity) {
            const normAddr = normalizeLocationToken(rawAddress);
            matchedCity =
              cities.find((c) => containsLocationPhrase(normAddr, normalizeLocationToken(c.city_name))) ||
              null;
          }

          if (matchedCity) {
            cityId = matchedCity.city_id;
            district =
              BD_DISTRICT_ALIASES[matchedCity.city_name.toLowerCase()] || matchedCity.city_name;
            source = 'pathao';

            const zones = await getCachedPathaoZones(cfg, matchedCity.city_id);
            if (zones.length > 0) {
              let matchedZone: PathaoZoneItem | null =
                zoneId > 0 ? zones.find((z) => z.zone_id === zoneId) || null : null;

              if (!matchedZone) {
                const catalogEntry = (BD_ZONES_BY_DISTRICT[district || ''] || []).find(
                  (entry) =>
                    entry.zone.toLowerCase() === String(zone || localParsed.zone || '').toLowerCase()
                );
                matchedZone = findBestPathaoZone(
                  zones,
                  rawAddress,
                  zone || localParsed.zone,
                  area || localParsed.area,
                  catalogEntry ? [catalogEntry.zone, ...catalogEntry.aliases] : []
                );
              }

              if (matchedZone) {
                zoneId = matchedZone.zone_id;
                zone = matchedZone.zone_name;
                source = 'pathao';

                const areas = await getCachedPathaoAreas(cfg, matchedZone.zone_id);
                if (areas.length > 0) {
                  let matchedArea: PathaoAreaItem | null =
                    areaId > 0 ? areas.find((a) => a.area_id === areaId) || null : null;
                  if (!matchedArea) {
                    matchedArea = findBestPathaoArea(
                      areas,
                      rawAddress,
                      area || localParsed.area
                    );
                  }
                  if (matchedArea) {
                    areaId = matchedArea.area_id;
                    area = matchedArea.area_name;
                  }
                }
              }
            }
          }
        }
      } catch {
        // Keep best available values
      }
    }

    res.json({
      district,
      zone,
      area,
      cityId,
      zoneId,
      areaId,
      matched: Boolean(district || zone || area || cityId || zoneId || areaId),
      source,
    });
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
          error: formatPathaoValidationError(
            result.data,
            'Pathao rejected the parcel request.'
          ),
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
      const authed = (req as AuthedRequest).authUser!;
      const forceRefresh = String(req.query.refresh || '') === '1';
      const detail = await fetchMergedPathaoOrderDetail(cfg, consignmentId, { forceRefresh });
      if (!detail.ok || !detail.billing) {
        res.status(detail.status).json({
          error: detail.error || 'Unable to fetch Pathao parcel info.',
        });
        return;
      }

      const b = detail.billing;
      const matchedParcel = await findPathaoParcelForLookupInDb(authed.uid, {
        consignmentId: b.consignmentId,
      });
      let updatedParcels: Awaited<ReturnType<typeof listPathaoParcelsInDb>> | undefined;
      if (matchedParcel) {
        updatedParcels = await updatePathaoParcelStatusInDb(
          authed.uid,
          matchedParcel.id,
          b.orderStatus || matchedParcel.orderStatus,
          b.totalFee > 0 ? b.totalFee : undefined
        );
      }

      res.json({
        consignment_id: b.consignmentId,
        order_status: b.orderStatus || 'Pending',
        order_status_slug: b.orderStatusSlug,
        delivery_fee: b.deliveryFee,
        cod_fee: b.codFee,
        return_fee: b.returnFee,
        additional_charge: b.additionalCharge,
        discount: b.discount,
        total_fee: b.totalFee,
        amount_to_collect: b.amountToCollect,
        collected_amount: b.collectedAmount,
        has_billing_breakdown: b.hasBillingBreakdown,
        mapped_customer_status: mapPathaoStatusToCustomerStatus(
          b.orderStatusSlug || b.orderStatus
        ),
        updated_at: b.updatedAt,
        ...(updatedParcels ? { pathaoParcels: updatedParcels } : {}),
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

  app.post('/api/pathao/sync-trackable', requireAuth, async (req, res) => {
    try {
      const authed = (req as AuthedRequest).authUser!;
      const body = (req.body || {}) as {
        businessId?: unknown;
        customerIds?: unknown;
        forceRefresh?: unknown;
        maxUncached?: unknown;
      };
      const businessIdFilter = String(body.businessId || '').trim();
      const forceRefresh = Boolean(body.forceRefresh);
      const maxUncached = Math.max(
        1,
        Math.min(25, Number(body.maxUncached) || 20)
      );
      const customerIdFilter = Array.isArray(body.customerIds)
        ? new Set(body.customerIds.map((id) => String(id).trim()).filter(Boolean))
        : null;

      const [allParcels, allCustomers] = await Promise.all([
        listPathaoParcelsInDb(authed.uid),
        listCustomersInDb(authed.uid),
      ]);

      const customerById = new Map(allCustomers.map((c) => [c.id, c]));
      const parcelsWithConsignment = allParcels
        .filter((p) => {
          if (!p.consignmentId || !p.consignmentId.trim()) return false;
          if ((p.courierProvider || 'pathao').toLowerCase() !== 'pathao') return false;
          if (businessIdFilter && (p.businessId || '') !== businessIdFilter) return false;
          if (customerIdFilter && (!p.customerId || !customerIdFilter.has(p.customerId))) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const ca = a.customerId ? customerById.get(a.customerId) : undefined;
          const cb = b.customerId ? customerById.get(b.customerId) : undefined;
          const ta = ca && isCustomerStatusTrackable(ca.orderStatus) ? 1 : 0;
          const tb = cb && isCustomerStatusTrackable(cb.orderStatus) ? 1 : 0;
          if (ta !== tb) return tb - ta;
          const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
          const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
          return timeB - timeA;
        });

      const cfg = await resolvePathaoConfig(req);
      if (!cfg.configured) {
        res.json({
          configured: false,
          checkedCount: 0,
          updatedParcelsCount: 0,
          rateLimited: false,
          suggestions: [],
        });
        return;
      }

      let uncachedCount = 0;
      let checkedCount = 0;
      let updatedParcelsCount = 0;
      let rateLimited = false;
      let latestParcels = allParcels;

      const suggestions: Array<{
        customerId: string;
        parcelId: string;
        consignmentId: string;
        customerName: string;
        customerPhone: string;
        currentCustomerStatus: string;
        suggestedCustomerStatus: string | null;
        pathaoRawStatus: string;
        currentActualDeliveryCharge: number | null;
        customerDeliveryCharge: number;
        extractedTotalFee: number;
        deliveryFee: number;
        codFee: number;
        returnFee: number;
        hasBillingBreakdown: boolean;
        statusChanged: boolean;
        feeChanged: boolean;
        isTrackable: boolean;
        updatedAt: string;
      }> = [];

      const seenConsignments = new Set<string>();
      for (const parcel of parcelsWithConsignment) {
        const cid = parcel.consignmentId.trim();
        if (seenConsignments.has(cid.toLowerCase())) continue;
        seenConsignments.add(cid.toLowerCase());

        const linkedCustomer = parcel.customerId ? customerById.get(parcel.customerId) : undefined;
        const isTrackable = linkedCustomer
          ? isCustomerStatusTrackable(linkedCustomer.orderStatus)
          : true;

        // Skip querying finalized orders during auto-sync unless explicitly requested via customerIds/forceRefresh
        if (!forceRefresh && !customerIdFilter && linkedCustomer && !isTrackable) {
          continue;
        }

        const cfgForParcel =
          parcel.courierIntegrationId && parcel.courierIntegrationId !== cfg.integrationId
            ? await resolvePathaoConfig(req, parcel.courierIntegrationId)
            : cfg;
        if (!cfgForParcel.configured) continue;

        const cacheKey = `${cfgForParcel.baseUrl}::${cfgForParcel.username.toLowerCase()}::${cid.toLowerCase()}`;
        const hasCache = !forceRefresh && pathaoOrderSyncCache.has(cacheKey);
        if (!hasCache) {
          if (uncachedCount >= maxUncached) break;
          uncachedCount += 1;
        }

        const detail = await fetchMergedPathaoOrderDetail(cfgForParcel, cid, {
          forceRefresh,
        });
        if (!detail.ok || !detail.billing) {
          if (detail.status === 429) {
            rateLimited = true;
            break;
          }
          continue;
        }

        checkedCount += 1;
        const b = detail.billing;
        const nextParcelFee = b.totalFee > 0 ? b.totalFee : Number(parcel.deliveryFee) || 0;
        if (
          b.orderStatus !== parcel.orderStatus ||
          Math.abs(nextParcelFee - (Number(parcel.deliveryFee) || 0)) > 0.01
        ) {
          latestParcels = await updatePathaoParcelStatusInDb(
            authed.uid,
            parcel.id,
            b.orderStatus || parcel.orderStatus,
            nextParcelFee > 0 ? nextParcelFee : undefined
          );
          updatedParcelsCount += 1;
        }

        if (!linkedCustomer) continue;

        const currentStatus = String(linkedCustomer.orderStatus || 'pending').trim().toLowerCase();
        const mappedStatus = mapPathaoStatusToCustomerStatus(
          b.orderStatusSlug || b.orderStatus,
          {
            currentStatus,
            paidAmount: Number(linkedCustomer.paidAmount) || 0,
          }
        );
        const statusChanged = Boolean(mappedStatus && mappedStatus !== currentStatus);
        const currentActual =
          linkedCustomer.actualDeliveryCharge !== undefined &&
          linkedCustomer.actualDeliveryCharge !== null
            ? Number(linkedCustomer.actualDeliveryCharge)
            : null;
        const extractedFee = b.totalFee > 0 ? b.totalFee : nextParcelFee;
        const feeChanged =
          extractedFee > 0 &&
          (currentActual === null || Math.abs(currentActual - extractedFee) > 0.01);

        if (statusChanged || feeChanged) {
          suggestions.push({
            customerId: linkedCustomer.id,
            parcelId: parcel.id,
            consignmentId: cid,
            customerName: linkedCustomer.name,
            customerPhone: linkedCustomer.phone,
            currentCustomerStatus: currentStatus,
            suggestedCustomerStatus: mappedStatus,
            pathaoRawStatus: b.orderStatus || 'Pending',
            currentActualDeliveryCharge: currentActual,
            customerDeliveryCharge: Math.max(0, Number(linkedCustomer.deliveryCharge) || 0),
            extractedTotalFee: extractedFee,
            deliveryFee: b.deliveryFee,
            codFee: b.codFee,
            returnFee: b.returnFee,
            hasBillingBreakdown: b.hasBillingBreakdown,
            statusChanged,
            feeChanged,
            isTrackable,
            updatedAt: b.updatedAt || '',
          });
        }
      }

      res.json({
        configured: true,
        checkedCount,
        updatedParcelsCount,
        rateLimited,
        suggestions,
        pathaoParcels: latestParcels,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to sync trackable Pathao orders.',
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
    const distStatus = resolveDistStatus();
    const distDir = distStatus.distDir;
    const assetsDir = path.join(distDir, 'assets');

    if (fs.existsSync(assetsDir)) {
      app.use(
        '/assets',
        express.static(assetsDir, {
          maxAge: '1y',
          immutable: true,
        })
      );
    }
    app.use('/assets', (_req, res) => {
      res.status(404).end();
    });
    app.use('/src', (_req, res) => {
      res.status(404).end();
    });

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

    app.get('*', (req, res) => {
      if (/\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff2?|json|webmanifest)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }

      const currentDist = resolveDistStatus();
      const indexFile = path.join(currentDist.distDir, 'index.html');
      if (currentDist.hasIndex && !currentDist.isUnbuiltIndex && currentDist.hasAssets) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexFile);
      } else {
        const reason = !currentDist.hasIndex
          ? 'The <code>dist/index.html</code> file was not found in your application root.'
          : currentDist.isUnbuiltIndex
          ? 'The <code>dist/index.html</code> file is the unbuilt source template (references <code>/src/main.tsx</code>) instead of the compiled Vite build.'
          : 'The <code>dist/assets</code> folder (JS &amp; CSS bundles) is missing or empty inside <code>dist/</code>.';
        res.status(200).send(
          `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EkTally Setup</title><style>body{font-family:system-ui,sans-serif;background:#09090b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}main{max-width:520px;background:#18181b;border:1px solid #27272a;border-radius:12px;padding:24px}h2{margin:0 0 12px;color:#4ade80}p{line-height:1.6;color:#d4d4d8;font-size:14px}code{background:#09090b;padding:2px 6px;border-radius:4px;color:#86efac}</style></head><body><main><h2>EkTally Server is Running</h2><p>${reason}</p><p>Compress the built <code>dist</code> folder into <code>dist.zip</code>, upload it into your cPanel application root, extract it so <code>dist/index.html</code> and <code>dist/assets/</code> exist, and restart the Node.js app.</p></main></body></html>`
        );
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
