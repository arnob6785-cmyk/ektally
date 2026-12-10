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

const pathaoPanelTokenCache = new Map<string, CachedToken>();
const inFlightTokenRequests = new Map<
  string,
  Promise<{ accessToken: string; kind: 'merchant_panel' | 'hermes_oauth' }>
>();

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
  timeoutMs = 6000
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

async function queryPathaoUserSuccess(
  phone11: string,
  accessToken: string
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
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
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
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

  const attempts: Array<'merchant_panel' | 'hermes_oauth'> =
    creds.clientId && creds.clientSecret
      ? ['merchant_panel', 'hermes_oauth']
      : ['merchant_panel'];

  let lastError = 'Unable to retrieve Pathao customer rating.';

  for (const kind of attempts) {
    try {
      let auth = await getPathaoPanelToken(creds, kind, false);
      let resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
      if (resp.status === 401 || resp.status === 400) {
        auth = await getPathaoPanelToken(creds, kind, true);
        resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
      }
      if (resp.ok) {
        return parsePathaoUserSuccessPayload(resp.data);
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
  };
}
