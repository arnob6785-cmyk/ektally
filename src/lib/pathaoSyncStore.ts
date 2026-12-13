import { useSyncExternalStore } from 'react';
import { AppUser, Customer, PathaoParcel } from '../types';
import { dbService, PathaoSyncSuggestion } from './api/db';
import { isCustomerStatusTrackable } from './pathaoStatus';

export interface PathaoSyncStoreState {
  businessId: string;
  configured: boolean;
  suggestions: PathaoSyncSuggestion[];
  checkedCount: number;
  lastSyncedAt: number | null;
  syncing: boolean;
  error: string | null;
  rateLimited: boolean;
  modalOpen: boolean;
  dismissedToastKey: string | null;
}

const AUTO_SYNC_TTL_MS = 3 * 60 * 1000;

let state: PathaoSyncStoreState = {
  businessId: '',
  configured: true,
  suggestions: [],
  checkedCount: 0,
  lastSyncedAt: null,
  syncing: false,
  error: null,
  rateLimited: false,
  modalOpen: false,
  dismissedToastKey: null,
};

const listeners = new Set<() => void>();
let inFlightSync: Promise<void> | null = null;

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(patch: Partial<PathaoSyncStoreState>) {
  state = { ...state, ...patch };
  emit();
}

export function usePathaoSyncStore(): PathaoSyncStoreState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state
  );
}

export function openPathaoSyncModal(): void {
  setState({ modalOpen: true });
}

export function closePathaoSyncModal(): void {
  setState({ modalOpen: false });
}

export function dismissPathaoToast(toastKey: string): void {
  setState({ dismissedToastKey: toastKey });
}

export function removeAppliedPathaoSuggestions(customerIds: string[]): void {
  if (customerIds.length === 0) return;
  const idSet = new Set(customerIds);
  const nextSuggestions = state.suggestions.filter((s) => !idSet.has(s.customerId));
  setState({ suggestions: nextSuggestions });
}

export function resetPathaoSyncStoreForBusiness(businessId: string): void {
  if (state.businessId === businessId) return;
  setState({
    businessId,
    suggestions: [],
    checkedCount: 0,
    lastSyncedAt: null,
    error: null,
    rateLimited: false,
    dismissedToastKey: null,
  });
}

export function hasTrackablePathaoOrders(
  businessId: string,
  parcels: PathaoParcel[],
  customers: Customer[],
  includeFinal = false
): boolean {
  const customerById = new Map(customers.map((c) => [c.id, c]));
  return parcels.some((p) => {
    if (!p.consignmentId || !p.consignmentId.trim()) return false;
    if ((p.courierProvider || 'pathao').toLowerCase() !== 'pathao') return false;
    if (businessId && p.businessId && p.businessId !== businessId) return false;
    if (includeFinal) return true;
    const cust = p.customerId ? customerById.get(p.customerId) : undefined;
    return cust ? isCustomerStatusTrackable(cust.orderStatus) : true;
  });
}

export async function syncTrackableForBusiness(
  user: AppUser,
  businessId: string,
  parcels: PathaoParcel[],
  customers: Customer[],
  options?: { forceRefresh?: boolean; maxUncached?: number }
): Promise<void> {
  const forceRefresh = Boolean(options?.forceRefresh);
  if (state.businessId !== businessId) {
    resetPathaoSyncStoreForBusiness(businessId);
  }

  if (!hasTrackablePathaoOrders(businessId, parcels, customers, forceRefresh)) {
    return;
  }

  if (
    !forceRefresh &&
    state.lastSyncedAt &&
    Date.now() - state.lastSyncedAt < AUTO_SYNC_TTL_MS
  ) {
    return;
  }

  if (inFlightSync) {
    return inFlightSync;
  }

  setState({ syncing: true, error: null });

  const run = (async () => {
    try {
      const res = await dbService.syncTrackablePathaoOrders(user, {
        businessId,
        forceRefresh,
        maxUncached: options?.maxUncached ?? (forceRefresh ? 25 : 15),
      });
      setState({
        businessId,
        configured: res.configured,
        suggestions: Array.isArray(res.suggestions) ? res.suggestions : [],
        checkedCount: Number(res.checkedCount) || 0,
        lastSyncedAt: Date.now(),
        rateLimited: Boolean(res.rateLimited),
        syncing: false,
        error: null,
      });
    } catch (err) {
      setState({
        syncing: false,
        error:
          err instanceof Error ? err.message : 'Unable to sync trackable Pathao orders.',
      });
    } finally {
      inFlightSync = null;
    }
  })();

  inFlightSync = run;
  return run;
}
