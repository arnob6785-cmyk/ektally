import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  PackageCheck,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { AppUser, CustomerOrderStatus } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useMode } from '../../context/ModeContext';
import { useCustomers, usePathaoParcels } from '../../hooks/useBusinessData';
import { BulkPathaoStatusUpdateInput, dbService } from '../../lib/api/db';
import {
  removeAppliedPathaoSuggestions,
  syncTrackableForBusiness,
  usePathaoSyncStore,
} from '../../lib/pathaoSyncStore';
import {
  CUSTOMER_ORDER_STATUSES,
  formatMoney,
  isCustomerReturnedStatus,
  normalizeCustomerOrderStatus,
} from '../../lib/utils';
import { Button, Modal } from '../ui';

interface PathaoSyncModalProps {
  open: boolean;
  user: AppUser;
  onClose: () => void;
  onApplied?: (appliedCount: number) => void;
}

interface RowDraft {
  selected: boolean;
  targetStatus: CustomerOrderStatus;
  applyFee: boolean;
  returnReason: string;
}

export const PathaoSyncModal: React.FC<PathaoSyncModalProps> = ({
  open,
  user,
  onClose,
  onApplied,
}) => {
  const { t } = useLanguage();
  const { activeBusinessId } = useMode();
  const { customers } = useCustomers(user, open);
  const { parcels } = usePathaoParcels(user, open);
  const syncState = usePathaoSyncStore();

  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);

  const statusLabels = useMemo<Record<string, string>>(
    () => ({
      pending: t.customers.statusPending,
      packed: t.customers.statusPacked,
      sent_to_hub: t.customers.statusSentToHub,
      booked: t.customers.statusBooked,
      due: t.customers.statusDue,
      paid_delivered: t.customers.statusPaidDelivered,
      paid_return: t.customers.statusPaidReturn,
      unpaid_return: t.customers.statusUnpaidReturn,
      no_call: t.customers.statusNoCall,
      received: t.customers.statusPaidDelivered,
      rejected: t.customers.statusUnpaidReturn,
    }),
    [t]
  );

  const customerMap = useMemo(() => {
    const map: Record<string, (typeof customers)[number]> = {};
    for (const c of customers) map[c.id] = c;
    return map;
  }, [customers]);

  useEffect(() => {
    if (!open) {
      setApplyError(null);
      setSuccessNote(null);
      return;
    }
    if (!syncState.lastSyncedAt && !syncState.syncing) {
      void syncTrackableForBusiness(user, activeBusinessId, parcels, customers, {
        forceRefresh: false,
      });
    }
  }, [open, activeBusinessId, user, parcels, customers, syncState.lastSyncedAt, syncState.syncing]);

  useEffect(() => {
    if (!open) return;
    setDrafts((prev) => {
      const next: Record<string, RowDraft> = {};
      for (const s of syncState.suggestions) {
        const existing = prev[s.customerId];
        const cust = customerMap[s.customerId];
        const defaultStatus = normalizeCustomerOrderStatus(
          s.suggestedCustomerStatus || s.currentCustomerStatus
        );
        next[s.customerId] = existing
          ? existing
          : {
              selected: s.statusChanged || s.feeChanged,
              targetStatus: defaultStatus,
              applyFee: s.extractedTotalFee > 0,
              returnReason: cust?.returnReason || '',
            };
      }
      return next;
    });
  }, [open, syncState.suggestions, customerMap]);

  const suggestions = syncState.suggestions;
  const selectedRows = suggestions.filter((s) => drafts[s.customerId]?.selected);
  const allSelected = suggestions.length > 0 && selectedRows.length === suggestions.length;

  const toggleSelectAll = () => {
    const nextVal = !allSelected;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const s of suggestions) {
        const cur = next[s.customerId];
        if (cur) next[s.customerId] = { ...cur, selected: nextVal };
      }
      return next;
    });
  };

  const handleSetSelectedStatusPreset = (presetStatus: CustomerOrderStatus) => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const s of suggestions) {
        const cur = next[s.customerId];
        if (cur?.selected) {
          next[s.customerId] = { ...cur, targetStatus: presetStatus };
        }
      }
      return next;
    });
  };

  const handleRefreshLive = async () => {
    setApplyError(null);
    setSuccessNote(null);
    await syncTrackableForBusiness(user, activeBusinessId, parcels, customers, {
      forceRefresh: true,
      maxUncached: 25,
    });
  };

  const handleApplySelected = async () => {
    if (selectedRows.length === 0) return;
    setApplyError(null);
    setSuccessNote(null);
    setApplying(true);
    try {
      const updates: BulkPathaoStatusUpdateInput[] = selectedRows.map((s) => {
        const draft = drafts[s.customerId];
        const targetStatus = draft?.targetStatus || normalizeCustomerOrderStatus(s.suggestedCustomerStatus || s.currentCustomerStatus);
        const includeFee = Boolean(draft?.applyFee) && s.extractedTotalFee > 0;
        const payload: BulkPathaoStatusUpdateInput = {
          customerId: s.customerId,
          orderStatus: targetStatus,
          ...(includeFee ? { actualDeliveryCharge: s.extractedTotalFee } : {}),
          ...(isCustomerReturnedStatus(targetStatus) && draft?.returnReason?.trim()
            ? { returnReason: draft.returnReason.trim() }
            : {}),
        };
        return payload;
      });

      const res = await dbService.bulkApplyPathaoStatuses(user, updates);
      removeAppliedPathaoSuggestions(updates.map((u) => u.customerId));
      onApplied?.(res.appliedCount);
      if (updates.length === suggestions.length) {
        onClose();
      } else {
        setSuccessNote(
          `Updated ${res.appliedCount} order${res.appliedCount === 1 ? '' : 's'} with Pathao status and delivery cost.`
        );
      }
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Unable to apply Pathao order updates.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!applying) onClose();
      }}
      maxWidthClass="max-w-3xl"
      title="Pathao Live Status & Delivery Updates"
      subtitle="Select orders below to apply Delivered, Return, or other Pathao statuses along with extracted Pathao delivery fees."
    >
      <div className="p-4 sm:p-6 space-y-4 flex flex-col max-h-[82vh] text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              Checked {syncState.checkedCount} trackable consignment{syncState.checkedCount === 1 ? '' : 's'}
            </span>
            {syncState.rateLimited && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300">
                Pathao rate limit reached — click Refresh shortly
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={syncState.syncing || applying}
            onClick={() => void handleRefreshLive()}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] ${
                syncState.syncing ? 'animate-spin' : ''
              }`}
            />
            <span>{syncState.syncing ? 'Syncing Pathao...' : 'Refresh Live from Pathao'}</span>
          </Button>
        </div>

        {(syncState.error || applyError) && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 flex items-start gap-2 text-red-600 dark:text-red-300 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{applyError || syncState.error}</span>
          </div>
        )}

        {successNote && (
          <div className="rounded-xl border border-[#22c55e]/30 bg-[#22c55e]/10 p-3 flex items-center gap-2 text-emerald-700 dark:text-[#4ade80] shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successNote}</span>
          </div>
        )}

        {suggestions.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] shrink-0">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-zinc-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                className="w-4 h-4 rounded accent-[#22c55e]"
              />
              <span>
                Select All ({selectedRows.length} / {suggestions.length})
              </span>
            </label>
            {selectedRows.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Quick set selected:</span>
                <button
                  type="button"
                  onClick={() => handleSetSelectedStatusPreset('paid_delivered')}
                  className="px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-[#4ade80] font-semibold text-[11px] cursor-pointer hover:bg-emerald-500/25"
                >
                  Delivered
                </button>
                <button
                  type="button"
                  onClick={() => handleSetSelectedStatusPreset('unpaid_return')}
                  className="px-2 py-1 rounded-md bg-red-500/15 border border-red-500/30 text-red-700 dark:text-red-300 font-semibold text-[11px] cursor-pointer hover:bg-red-500/25"
                >
                  Unpaid Return
                </button>
                <button
                  type="button"
                  onClick={() => handleSetSelectedStatusPreset('paid_return')}
                  className="px-2 py-1 rounded-md bg-purple-500/15 border border-purple-500/30 text-purple-700 dark:text-purple-300 font-semibold text-[11px] cursor-pointer hover:bg-purple-500/25"
                >
                  Paid Return
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1">
          {syncState.syncing && suggestions.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-zinc-500 dark:text-zinc-400">
              <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
              <p>Checking trackable Pathao consignments...</p>
            </div>
          ) : suggestions.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-zinc-500 dark:text-zinc-400">
              <PackageCheck className="w-8 h-8 text-emerald-600 dark:text-[#4ade80] mx-auto" />
              <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                All trackable orders are up to date
              </p>
              <p className="text-[11px]">
                {syncState.configured
                  ? 'No pending Pathao status or delivery cost changes detected right now.'
                  : 'Connect Pathao API credentials in Settings to enable live parcel tracking.'}
              </p>
            </div>
          ) : (
            suggestions.map((s) => {
              const draft = drafts[s.customerId] || {
                selected: s.statusChanged || s.feeChanged,
                targetStatus: normalizeCustomerOrderStatus(
                  s.suggestedCustomerStatus || s.currentCustomerStatus
                ),
                applyFee: s.extractedTotalFee > 0,
                returnReason: '',
              };
              const currentLabel =
                statusLabels[normalizeCustomerOrderStatus(s.currentCustomerStatus)] ||
                s.currentCustomerStatus;

              return (
                <div
                  key={s.customerId}
                  className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                    draft.selected
                      ? 'border-[#22c55e]/50 bg-[#22c55e]/5'
                      : 'border-zinc-200 dark:border-[#27272a] bg-zinc-50/70 dark:bg-[#09090b]/70'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [s.customerId]: { ...draft, selected: e.target.checked },
                          }))
                        }
                        className="mt-0.5 w-4 h-4 rounded accent-[#22c55e] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {s.customerName}{' '}
                          <span className="font-mono font-normal text-zinc-500 dark:text-zinc-400">
                            · {s.customerPhone}
                          </span>
                        </p>
                        <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5">
                          CID: {s.consignmentId} · Pathao:{' '}
                          <strong className="text-emerald-700 dark:text-[#4ade80]">
                            {s.pathaoRawStatus}
                          </strong>
                        </p>
                      </div>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded bg-zinc-200/70 dark:bg-[#18181b] text-[10px] font-medium text-zinc-700 dark:text-zinc-300">
                        Current: {currentLabel}
                      </span>
                      <span className="text-zinc-400">→</span>
                      <select
                        aria-label={`Target status for ${s.customerName}`}
                        value={draft.targetStatus}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [s.customerId]: {
                              ...draft,
                              selected: true,
                              targetStatus: e.target.value as CustomerOrderStatus,
                            },
                          }))
                        }
                        className="px-2 py-1 text-[11px] font-medium rounded-lg bg-white dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-[#22c55e]/50 focus:outline-none focus:border-[#22c55e]"
                      >
                        {CUSTOMER_ORDER_STATUSES.map((st) => (
                          <option key={st.value} value={st.value}>
                            {statusLabels[st.value] || st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {s.extractedTotalFee > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200/70 dark:border-[#27272a]/70 text-[11px]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-zinc-600 dark:text-zinc-300">
                        <span>
                          Pathao Total Cost:{' '}
                          <strong className="text-emerald-700 dark:text-[#4ade80]">
                            {formatMoney(s.extractedTotalFee, 'BDT')}
                          </strong>
                        </span>
                        {s.deliveryFee > 0 && <span>Del: {formatMoney(s.deliveryFee, 'BDT')}</span>}
                        {s.codFee > 0 && <span>COD: {formatMoney(s.codFee, 'BDT')}</span>}
                        {s.returnFee > 0 && (
                          <span className="text-red-600 dark:text-red-400 font-semibold">
                            Return: {formatMoney(s.returnFee, 'BDT')}
                          </span>
                        )}
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-zinc-700 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          checked={draft.applyFee}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [s.customerId]: { ...draft, applyFee: e.target.checked },
                            }))
                          }
                          className="w-3.5 h-3.5 accent-[#22c55e]"
                        />
                        <span>Update actual delivery cost</span>
                      </label>
                    </div>
                  )}

                  {isCustomerReturnedStatus(draft.targetStatus) && (
                    <input
                      type="text"
                      maxLength={500}
                      value={draft.returnReason}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [s.customerId]: { ...draft, returnReason: e.target.value },
                        }))
                      }
                      placeholder="Optional return reason (e.g., Customer refused COD, phone off)..."
                      className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-red-300 dark:border-red-500/40 rounded-lg focus:outline-none focus:border-red-500"
                    />
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="pt-3 border-t border-zinc-200 dark:border-[#27272a] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Selected orders update EkTally status, payment due/paid amounts, stock &amp; Pathao delivery cost.
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={applying}
              onClick={onClose}
            >
              Close
            </Button>
            {suggestions.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={applying || selectedRows.length === 0}
                onClick={() => void handleApplySelected()}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {applying
                    ? 'Applying...'
                    : `Apply to Selected (${selectedRows.length})`}
                </span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
