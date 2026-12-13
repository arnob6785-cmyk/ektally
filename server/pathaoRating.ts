export interface PathaoCustomerStats {
  available: boolean;
  processed: number;
  delivered: number;
  returned: number;
  successRate: number | null;
  customerRating: string;
  riskLevel: 'safe' | 'moderate' | 'risky' | 'new' | 'unknown';
  note?: string;
  error?: string;
  rateLimited?: boolean;
  cached?: boolean;
}

export interface PathaoRatingCredentials {
  username: string;
  password: string;
  clientId?: string;
  clientSecret?: string;
  environment?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
  kind: 'merchant_panel' | 'hermes_oauth';
}

interface CachedStatsEntry {
  stats: PathaoCustomerStats;
  expiresAt: number;
}

const PATHAO_STATS_CACHE_TTL_MS = 15 * 60 * 1000;
const PATHAO_STATS_CACHE_MAX = 1000;
const PATHAO_MIN_REQUEST_GAP_MS = 850;

const pathaoPanelTokenCache = new Map<string, CachedToken>();
const inFlightTokenRequests = new Map<
  string,
  Promise<{ accessToken: string; kind: 'merchant_panel' | 'hermes_oauth' }>
>();
const pathaoStatsCache = new Map<string, CachedStatsEntry>();
const inFlightPhoneStatsRequests = new Map<string, Promise<PathaoCustomerStats>>();
const accountLookupQueues = new Map<string, Promise<void>>();
const accountLastRequestAt = new Map<string, number>();
const accountCooldownUntil = new Map<string, number>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCachedPathaoStats(cacheKey: string): PathaoCustomerStats | null {
  const entry = pathaoStatsCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    pathaoStatsCache.delete(cacheKey);
    return null;
  }
  return { ...entry.stats, cached: true };
}

function setCachedPathaoStats(cacheKey: string, stats: PathaoCustomerStats): void {
  if (!stats.available) return;
  if (pathaoStatsCache.size >= PATHAO_STATS_CACHE_MAX) {
    const oldestKey = pathaoStatsCache.keys().next().value;
    if (oldestKey) pathaoStatsCache.delete(oldestKey);
  }
  pathaoStatsCache.set(cacheKey, {
    stats: { ...stats },
    expiresAt: Date.now() + PATHAO_STATS_CACHE_TTL_MS,
  });
}

async function enqueueAccountLookup<T>(
  accountKey: string,
  task: () => Promise<T>
): Promise<T> {
  const prev = accountLookupQueues.get(accountKey) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  accountLookupQueues.set(accountKey, chained);

  await prev;
  try {
    const now = Date.now();
    const cooldown = accountCooldownUntil.get(accountKey) || 0;
    const lastReq = accountLastRequestAt.get(accountKey) || 0;
    const earliestNext = Math.max(cooldown, lastReq + PATHAO_MIN_REQUEST_GAP_MS);
    if (earliestNext > now) {
      await sleep(earliestNext - now);
    }
    accountLastRequestAt.set(accountKey, Date.now());
    return await task();
  } finally {
    release();
    if (accountLookupQueues.get(accountKey) === chained) {
      accountLookupQueues.delete(accountKey);
    }
  }
}

function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function formatPathaoRatingLabel(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (lower === 'excellent_customer' || lower === 'excellent') return 'Excellent';
  if (lower === 'good_customer' || lower === 'good') return 'Good';
  if (lower === 'moderate_customer' || lower === 'moderate') return 'Moderate';
  if (lower === 'average_customer' || lower === 'average') return 'Average';
  if (lower === 'risky_customer' || lower === 'risky' || lower === 'high_risk') return 'Risky';
  if (lower === 'new_customer' || lower === 'new') return 'New Customer';
  return s
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function derivePathaoRiskLevel(
  processed: number,
  delivered: number,
  returned: number,
  successRate: number | null,
  customerRating: string
): PathaoCustomerStats['riskLevel'] {
  const ratingLower = customerRating.toLowerCase();
  if (processed > 0 && successRate !== null) {
    if (successRate < 50 || (processed >= 3 && returned > delivered)) {
      return 'risky';
    }
    if (successRate < 75) {
      return 'moderate';
    }
    return 'safe';
  }
  if (ratingLower.includes('risk') || ratingLower.includes('bad') || ratingLower.includes('fraud')) {
    return 'risky';
  }
  if (ratingLower.includes('moderate') || ratingLower.includes('average')) {
    return 'moderate';
  }
  if (ratingLower.includes('excellent') || ratingLower.includes('good')) {
    return 'safe';
  }
  if (ratingLower.includes('new')) {
    return 'new';
  }
  return 'unknown';
}

export function parsePathaoUserSuccessPayload(rawJson: unknown): PathaoCustomerStats {
  const obj =
    rawJson && typeof rawJson === 'object' ? (rawJson as Record<string, unknown>) : {};
  const root =
    obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : obj;
  const customerObj =
    root.customer && typeof root.customer === 'object'
      ? (root.customer as Record<string, unknown>)
      : root;

  const processedRaw =
    toNumberOrNull(customerObj.total_delivery) ??
    toNumberOrNull(customerObj.processed) ??
    toNumberOrNull(customerObj.total_orders) ??
    toNumberOrNull(customerObj.total) ??
    toNumberOrNull(root.total_delivery) ??
    toNumberOrNull(root.processed) ??
    0;

  const deliveredRaw =
    toNumberOrNull(customerObj.successful_delivery) ??
    toNumberOrNull(customerObj.delivered) ??
    toNumberOrNull(customerObj.success_delivery) ??
    toNumberOrNull(customerObj.success) ??
    toNumberOrNull(root.successful_delivery) ??
    toNumberOrNull(root.delivered) ??
    0;

  const returnedExplicit =
    toNumberOrNull(customerObj.cancelled_delivery) ??
    toNumberOrNull(customerObj.returned) ??
    toNumberOrNull(customerObj.return_delivery) ??
    toNumberOrNull(customerObj.failed_delivery) ??
    toNumberOrNull(root.cancelled_delivery) ??
    toNumberOrNull(root.returned);

  const processed = Math.max(0, Math.round(processedRaw));
  const delivered = Math.max(0, Math.round(deliveredRaw));
  const returned =
    returnedExplicit !== null
      ? Math.max(0, Math.round(returnedExplicit))
      : processed > delivered
      ? processed - delivered
      : 0;

  const effectiveProcessed = Math.max(processed, delivered + returned);

  const rawRating =
    root.customer_rating ??
    customerObj.customer_rating ??
    root.rating ??
    customerObj.rating ??
    (typeof root.data_type === 'string' && root.data_type !== 'rating' ? root.data_type : '');

  const customerRating = formatPathaoRatingLabel(rawRating) || (
    effectiveProcessed === 0
      ? 'New Customer'
      : delivered / effectiveProcessed >= 0.85
      ? 'Excellent'
      : delivered / effectiveProcessed >= 0.7
      ? 'Good'
      : delivered / effectiveProcessed >= 0.5
      ? 'Moderate'
      : 'Risky'
  );

  const explicitRate =
    toNumberOrNull(root.success_rate) ??
    toNumberOrNull(customerObj.success_rate) ??
    toNumberOrNull(root.fraud_score);

  const successRate =
    effectiveProcessed > 0
      ? Math.round((delivered / effectiveProcessed) * 100)
      : explicitRate !== null && explicitRate >= 0 && explicitRate <= 100
      ? Math.round(explicitRate)
      : null;

  const riskLevel = derivePathaoRiskLevel(
    effectiveProcessed,
    delivered,
    returned,
    successRate,
    customerRating
  );

  const rawMsg = String(
    root.message ?? customerObj.message ?? root.description ?? ''
  ).trim();
  const isGenericMsg =
    !rawMsg || /^success(ful)?$/i.test(rawMsg) || /^ok$/i.test(rawMsg);

  let note = isGenericMsg ? undefined : rawMsg;
  if (!note) {
    if (riskLevel === 'risky' && effectiveProcessed > 0) {
      note = `High return risk on Pathao (${delivered} delivered vs ${returned} returned). Call and confirm or take advance delivery charge.`;
    } else if (riskLevel === 'safe' && effectiveProcessed > 0) {
      note = 'This customer has a clean delivery track record on Pathao.';
    } else if (effectiveProcessed === 0) {
      note = 'No prior deliveries found in Pathao network yet.';
    } else if (riskLevel === 'moderate') {
      note = 'Mixed delivery history on Pathao. Confirm order by phone before dispatching.';
    }
  }

  return {
    available: true,
    processed: effectiveProcessed,
    delivered,
    returned,
    successRate,
    customerRating,
    riskLevel,
    ...(note ? { note } : {}),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 7000
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getPathaoPanelToken(
  creds: PathaoRatingCredentials,
  preferredKind: 'merchant_panel' | 'hermes_oauth' = 'merchant_panel',
  forceRefresh = false
): Promise<{ accessToken: string; kind: 'merchant_panel' | 'hermes_oauth' }> {
  const cacheKey = `${preferredKind}::${creds.username.toLowerCase()}::${creds.clientId || ''}`;
  const cached = pathaoPanelTokenCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return { accessToken: cached.accessToken, kind: cached.kind };
  }

  const existingInFlight = !forceRefresh ? inFlightTokenRequests.get(cacheKey) : undefined;
  if (existingInFlight) {
    return existingInFlight;
  }

  const work = (async (): Promise<{
    accessToken: string;
    kind: 'merchant_panel' | 'hermes_oauth';
  }> => {

  if (preferredKind === 'merchant_panel') {
    const res = await fetchWithTimeout('https://merchant.pathao.com/api/v1/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: 'https://merchant.pathao.com',
        Referer: 'https://merchant.pathao.com/',
      },
      body: JSON.stringify({
        username: creds.username,
        password: creds.password,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const nested =
      json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : {};
    const token = String(
      json.access_token || nested.access_token || json.token || nested.token || ''
    ).trim();
    const expiresInSec = Number(json.expires_in || nested.expires_in || 3600);
    if (res.ok && token) {
      pathaoPanelTokenCache.set(cacheKey, {
        accessToken: token,
        kind: 'merchant_panel',
        expiresAt: Date.now() + Math.max(120, expiresInSec - 120) * 1000,
      });
      return { accessToken: token, kind: 'merchant_panel' };
    }
    throw new Error(String(json.message || `Pathao login failed (HTTP ${res.status}).`));
  }

  if (!creds.clientId || !creds.clientSecret) {
    throw new Error('Pathao Client ID and Client Secret are missing.');
  }

  const hermesRes = await fetchWithTimeout(
    'https://api-hermes.pathao.com/aladdin/api/v1/issue-token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        username: creds.username,
        password: creds.password,
        grant_type: 'password',
      }),
    }
  );
  const hermesJson = (await hermesRes.json().catch(() => ({}))) as Record<string, unknown>;
  const hermesToken = String(hermesJson.access_token || '').trim();
  const hermesExpires = Number(hermesJson.expires_in || 3600);
    if (hermesRes.ok && hermesToken) {
      pathaoPanelTokenCache.set(cacheKey, {
        accessToken: hermesToken,
        kind: 'hermes_oauth',
        expiresAt: Date.now() + Math.max(120, hermesExpires - 120) * 1000,
      });
      return { accessToken: hermesToken, kind: 'hermes_oauth' };
    }
    throw new Error(
      String(hermesJson.message || `Pathao OAuth token failed (HTTP ${hermesRes.status}).`)
    );
  })().finally(() => {
    if (inFlightTokenRequests.get(cacheKey) === work) {
      inFlightTokenRequests.delete(cacheKey);
    }
  });

  inFlightTokenRequests.set(cacheKey, work);
  return work;
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const asNum = Number(headerVal.trim());
  if (Number.isFinite(asNum) && asNum > 0) {
    return Math.min(12000, Math.round(asNum * 1000));
  }
  return null;
}

async function queryPathaoUserSuccess(
  phone11: string,
  accessToken: string
): Promise<{ ok: boolean; status: number; retryAfterMs: number | null; data: Record<string, unknown> }> {
  const res = await fetchWithTimeout('https://merchant.pathao.com/api/v1/user/success', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
      Origin: 'https://merchant.pathao.com',
      Referer: 'https://merchant.pathao.com/',
    },
    body: JSON.stringify({ phone: phone11 }),
  });
  const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, retryAfterMs, data };
}

export async function lookupPathaoCustomerStats(
  phone11: string,
  creds: PathaoRatingCredentials | null
): Promise<PathaoCustomerStats> {
  if (!/^01[3-9]\d{8}$/.test(phone11)) {
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: '',
      riskLevel: 'unknown',
      error: 'Enter a valid 11-digit BD mobile number (01XXXXXXXXX).',
    };
  }

  if (!creds || !creds.username || !creds.password) {
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: '',
      riskLevel: 'unknown',
      error: 'Connect your Pathao account (with merchant email & password) in Courier APIs to check Pathao network history.',
    };
  }

  if (creds.environment === 'sandbox') {
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: '',
      riskLevel: 'unknown',
      error: 'Pathao sandbox accounts do not provide live customer rating history. Switch to Production in Courier APIs.',
    };
  }

  const accountKey = creds.username.trim().toLowerCase();
  const statsCacheKey = `${accountKey}::${phone11}`;

  const cached = getCachedPathaoStats(statsCacheKey);
  if (cached) {
    return cached;
  }

  const existingInFlight = inFlightPhoneStatsRequests.get(statsCacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const work = enqueueAccountLookup(accountKey, async (): Promise<PathaoCustomerStats> => {
    const cachedAfterWait = getCachedPathaoStats(statsCacheKey);
    if (cachedAfterWait) {
      return cachedAfterWait;
    }

    const attempts: Array<'merchant_panel' | 'hermes_oauth'> =
      creds.clientId && creds.clientSecret
        ? ['merchant_panel', 'hermes_oauth']
        : ['merchant_panel'];

    let lastError = 'Unable to retrieve Pathao customer rating.';
    let wasRateLimited = false;

    for (const kind of attempts) {
      try {
        let auth = await getPathaoPanelToken(creds, kind, false);
        let resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
        if (resp.status === 401 || resp.status === 400) {
          auth = await getPathaoPanelToken(creds, kind, true);
          resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
        }

        // Backoff and retry if Pathao responds with HTTP 429 Too Many Requests
        let retryAttempt = 0;
        while (resp.status === 429 && retryAttempt < 2) {
          wasRateLimited = true;
          const waitMs = Math.min(8000, resp.retryAfterMs ?? 2500 * (retryAttempt + 1));
          accountCooldownUntil.set(accountKey, Date.now() + waitMs);
          await sleep(waitMs);
          accountLastRequestAt.set(accountKey, Date.now());
          resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
          retryAttempt += 1;
        }

        if (resp.ok) {
          const parsed = parsePathaoUserSuccessPayload(resp.data);
          setCachedPathaoStats(statsCacheKey, parsed);
          return parsed;
        }

        if (resp.status === 429) {
          wasRateLimited = true;
          accountCooldownUntil.set(accountKey, Date.now() + 4500);
          lastError = 'Pathao rate limit reached (Too Many Requests). Please wait a few seconds and retry.';
          break;
        }

        const msg = String(resp.data.message || `Pathao returned HTTP ${resp.status}`);
        lastError = msg;
      } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
      }
    }

    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: '',
      riskLevel: 'unknown',
      error: lastError,
      ...(wasRateLimited ? { rateLimited: true } : {}),
    };
  }).finally(() => {
    if (inFlightPhoneStatsRequests.get(statsCacheKey) === work) {
      inFlightPhoneStatsRequests.delete(statsCacheKey);
    }
  });

  inFlightPhoneStatsRequests.set(statsCacheKey, work);
  return work;
}

export async function lookupPathaoConsignmentPortalDetail(
  consignmentId: string,
  creds: PathaoRatingCredentials | null,
  options?: { forceRefresh?: boolean }
) {
  const cleanId = String(consignmentId || '').trim();
  if (!cleanId || !creds || !creds.username || !creds.password) {
    return null;
  }
  if (creds.environment === 'sandbox') {
    return null;
  }

  const { parsePathaoOrderBillingPayload } = await import('../src/lib/pathaoStatus.ts');
  const accountKey = creds.username.trim().toLowerCase();

  return enqueueAccountLookup(accountKey, async () => {
    try {
      let auth = await getPathaoPanelToken(
        creds,
        'merchant_panel',
        Boolean(options?.forceRefresh)
      );

      const queryPortalUrl = async (url: string, token: string) => {
        const res = await fetchWithTimeout(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            Origin: 'https://merchant.pathao.com',
            Referer: 'https://merchant.pathao.com/',
          },
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return { ok: res.ok, status: res.status, data };
      };

      const candidateUrls = [
        `https://merchant.pathao.com/api/v1/orders/${encodeURIComponent(cleanId)}`,
        `https://merchant.pathao.com/api/v1/orders/${encodeURIComponent(cleanId)}/details`,
        `https://merchant.pathao.com/api/v1/orders?search=${encodeURIComponent(cleanId)}`,
      ];

      let bestParsed: ReturnType<typeof parsePathaoOrderBillingPayload> | null = null;

      for (const url of candidateUrls) {
        let resp = await queryPortalUrl(url, auth.accessToken);
        if (resp.status === 401) {
          auth = await getPathaoPanelToken(creds, 'merchant_panel', true);
          resp = await queryPortalUrl(url, auth.accessToken);
        }
        if (!resp.ok) continue;

        let payloadForParse: unknown = resp.data;
        const innerData = (resp.data?.data as Record<string, unknown> | unknown[] | undefined);
        const searchRows = Array.isArray(innerData)
          ? innerData
          : innerData && typeof innerData === 'object' && Array.isArray(innerData.data)
          ? innerData.data
          : null;
        if (searchRows && searchRows.length > 0) {
          const matchedRow = searchRows.find((row) => {
            if (!row || typeof row !== 'object') return false;
            const cid = String((row as Record<string, unknown>).consignment_id || '').trim();
            return cid.toLowerCase() === cleanId.toLowerCase();
          });
          payloadForParse = matchedRow || searchRows[0];
        }

        const parsed = parsePathaoOrderBillingPayload(payloadForParse, cleanId);
        if (
          !bestParsed ||
          (parsed.hasBillingBreakdown && !bestParsed.hasBillingBreakdown) ||
          (parsed.totalFee > bestParsed.totalFee && parsed.hasBillingBreakdown)
        ) {
          bestParsed = parsed;
        }
        if (bestParsed.hasBillingBreakdown && bestParsed.deliveryFee > 0) {
          break;
        }
      }

      return bestParsed;
    } catch {
      return null;
    }
  });
}
