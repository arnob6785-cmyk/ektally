import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { AppUser, BusinessPartner, CurrencyCode, ExpensePaymentStatus } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useMode } from '../../context/ModeContext';
import { useSettings } from '../../hooks/useBusinessData';
import { dbService } from '../../lib/api/db';
import { computePartnerAutoShares, resolvePartnerPaymentClient } from '../../lib/businessCalc';
import {
  BusinessPartnerFormValues,
  businessPartnerSchema,
} from '../../lib/validators/schemas';
import { convertToBdt, formatMoney } from '../../lib/utils';
import { Button, Input, Modal, Select } from '../ui';

interface PartnerDraftRow {
  key: string;
  name: string;
  phone: string;
  sharePercent: string;
  investedAmount: string;
  paidAmount: string;
  dueAmount: string;
  paymentStatus: ExpensePaymentStatus;
  currency: CurrencyCode;
  notes: string;
}

function createEmptyRow(defaultCurrency: CurrencyCode): PartnerDraftRow {
  return {
    key: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    phone: '',
    sharePercent: '',
    investedAmount: '',
    paidAmount: '',
    dueAmount: '0',
    paymentStatus: 'paid',
    currency: defaultCurrency,
    notes: '',
  };
}

interface PartnerModalProps {
  open: boolean;
  user: AppUser;
  editingPartner: BusinessPartner | null;
  onClose: () => void;
}

export const PartnerModal: React.FC<PartnerModalProps> = ({
  open,
  user,
  editingPartner,
  onClose,
}) => {
  const { t } = useLanguage();
  const { activeBusinessId } = useMode();
  const { settings } = useSettings(user, open);

  const defaultCurrency: CurrencyCode = settings?.currencyCode || 'BDT';
  const usdRate = settings?.usdToBdtRate || 120;

  const [rows, setRows] = useState<PartnerDraftRow[]>([createEmptyRow('BDT')]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (editingPartner) {
      const payment = resolvePartnerPaymentClient(editingPartner);
      setRows([
        {
          key: editingPartner.id,
          name: editingPartner.name,
          phone: editingPartner.phone || '',
          sharePercent:
            editingPartner.sharePercent > 0 ? String(editingPartner.sharePercent) : '',
          investedAmount:
            payment.investedAmount > 0 ? String(payment.investedAmount) : '0',
          paidAmount: String(payment.paidAmount),
          dueAmount: String(payment.dueAmount),
          paymentStatus: payment.status,
          currency: editingPartner.currency || defaultCurrency,
          notes: editingPartner.notes || '',
        },
      ]);
    } else {
      setRows([createEmptyRow(defaultCurrency)]);
    }
  }, [open, editingPartner, defaultCurrency]);

  const updateRow = (index: number, patch: Partial<PartnerDraftRow>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const handleInvestChange = (index: number, nextInvestStr: string) => {
    const row = rows[index];
    if (!row) return;
    const inv = Math.max(0, Number(nextInvestStr) || 0);
    if (row.paymentStatus === 'paid') {
      updateRow(index, {
        investedAmount: nextInvestStr,
        paidAmount: nextInvestStr === '' ? '' : String(inv),
        dueAmount: '0',
      });
    } else if (row.paymentStatus === 'due') {
      updateRow(index, {
        investedAmount: nextInvestStr,
        paidAmount: '0',
        dueAmount: nextInvestStr === '' ? '0' : String(inv),
      });
    } else {
      const currentPaid = Math.min(inv, Math.max(0, Number(row.paidAmount) || 0));
      const nextDue = Math.max(0, Math.round((inv - currentPaid) * 100) / 100);
      updateRow(index, {
        investedAmount: nextInvestStr,
        paidAmount: String(currentPaid),
        dueAmount: String(nextDue),
      });
    }
  };

  const handlePaidChange = (index: number, nextPaidStr: string) => {
    const row = rows[index];
    if (!row) return;
    const inv = Math.max(0, Number(row.investedAmount) || 0);
    const rawPaid = Math.max(0, Number(nextPaidStr) || 0);
    const clampedPaid = inv > 0 ? Math.min(inv, rawPaid) : rawPaid;
    const nextDue = inv > 0 ? Math.max(0, Math.round((inv - clampedPaid) * 100) / 100) : 0;
    const status: ExpensePaymentStatus =
      nextDue <= 0.001 && (clampedPaid > 0 || inv === 0)
        ? 'paid'
        : clampedPaid > 0.001
        ? 'partial'
        : 'due';
    updateRow(index, {
      paidAmount: nextPaidStr,
      dueAmount: String(nextDue),
      paymentStatus: status,
    });
  };

  const handleDueChange = (index: number, nextDueStr: string) => {
    const row = rows[index];
    if (!row) return;
    const inv = Math.max(0, Number(row.investedAmount) || 0);
    const rawDue = Math.max(0, Number(nextDueStr) || 0);
    const clampedDue = inv > 0 ? Math.min(inv, rawDue) : rawDue;
    const nextPaid = inv > 0 ? Math.max(0, Math.round((inv - clampedDue) * 100) / 100) : 0;
    const status: ExpensePaymentStatus =
      clampedDue <= 0.001 && (nextPaid > 0 || inv === 0)
        ? 'paid'
        : nextPaid > 0.001
        ? 'partial'
        : 'due';
    updateRow(index, {
      dueAmount: nextDueStr,
      paidAmount: String(nextPaid),
      paymentStatus: status,
    });
  };

  const applyPaymentPreset = (index: number, preset: ExpensePaymentStatus) => {
    const row = rows[index];
    if (!row) return;
    const inv = Math.max(0, Number(row.investedAmount) || 0);
    if (preset === 'paid') {
      updateRow(index, {
        paymentStatus: 'paid',
        paidAmount: String(inv),
        dueAmount: '0',
      });
    } else if (preset === 'due') {
      updateRow(index, {
        paymentStatus: 'due',
        paidAmount: '0',
        dueAmount: String(inv),
      });
    } else {
      const half = Math.round((inv / 2) * 100) / 100;
      const rem = Math.max(0, Math.round((inv - half) * 100) / 100);
      updateRow(index, {
        paymentStatus: 'partial',
        paidAmount: String(half),
        dueAmount: String(rem),
      });
    }
  };

  const addAnotherRow = () => {
    setRows((prev) => [...prev, createEmptyRow(defaultCurrency)]);
  };

  const removeRow = (index: number) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const autoShareByKey = useMemo(() => {
    const shares = computePartnerAutoShares(
      rows.map((r) => ({
        id: r.key,
        userId: '',
        name: r.name || 'Partner',
        phone: r.phone || '',
        sharePercent: 0,
        investedAmount: Math.max(0, Number(r.investedAmount) || 0),
        paidAmount:
          r.paidAmount !== ''
            ? Math.max(0, Number(r.paidAmount) || 0)
            : Math.max(0, (Number(r.investedAmount) || 0) - (Number(r.dueAmount) || 0)),
        dueAmount: Math.max(0, Number(r.dueAmount) || 0),
        currency: r.currency,
        notes: '',
      })),
      usdRate
    );
    const map: Record<string, number> = {};
    for (const s of shares) {
      map[s.id] = s.sharePercent;
    }
    return map;
  }, [rows, usdRate]);

  const batchSummary = rows.reduce(
    (acc, r) => {
      const inv = Math.max(0, Number(r.investedAmount) || 0);
      const due = Math.max(0, Number(r.dueAmount) || 0);
      const paid =
        r.paidAmount !== ''
          ? Math.max(0, Number(r.paidAmount) || 0)
          : Math.max(0, inv - due);
      return {
        totalInvestBdt: acc.totalInvestBdt + convertToBdt(inv, r.currency, usdRate),
        totalPaidBdt: acc.totalPaidBdt + convertToBdt(paid, r.currency, usdRate),
        totalDueBdt: acc.totalDueBdt + convertToBdt(due, r.currency, usdRate),
      };
    },
    { totalInvestBdt: 0, totalPaidBdt: 0, totalDueBdt: 0 }
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const validated: BusinessPartnerFormValues[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const inv = Math.max(0, Number(row.investedAmount) || 0);
      const due = Math.max(0, Number(row.dueAmount) || 0);
      const paid =
        row.paidAmount === ''
          ? Math.max(0, Math.round((inv - due) * 100) / 100)
          : Math.max(0, Number(row.paidAmount) || 0);
      const autoShare = autoShareByKey[row.key] ?? 0;
      const parsed = businessPartnerSchema.safeParse({
        name: row.name,
        phone: row.phone,
        sharePercent: row.sharePercent === '' ? autoShare : row.sharePercent,
        investedAmount: inv,
        paidAmount: paid,
        dueAmount: due,
        currency: row.currency,
        notes: row.notes,
      });

      if (!parsed.success) {
        const prefix = rows.length > 1 ? `${t.partners.partnerRowPrefix} #${i + 1}: ` : '';
        setErrorMsg(`${prefix}${parsed.error.issues[0]?.message || 'Check partner fields.'}`);
        return;
      }
      validated.push(parsed.data);
    }

    setSaving(true);
    try {
      if (editingPartner) {
        await dbService.saveBusinessPartner(
          user,
          validated[0],
          editingPartner,
          editingPartner.businessId
        );
      } else {
        await dbService.saveMultipleBusinessPartners(user, validated, activeBusinessId);
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save business partner(s).');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingPartner ? t.partners.modalEditTitle : t.partners.modalAddTitle}
      subtitle={t.partners.modalSubtitle}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {errorMsg && (
          <div className="border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 rounded-lg p-3 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="space-y-4">
          {rows.map((row, idx) => {
            const autoShare = autoShareByKey[row.key] ?? 0;
            return (
              <div
                key={row.key}
                className="p-3.5 sm:p-4 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3"
              >
                {(!editingPartner && rows.length > 1) && (
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-[#27272a]">
                    <span className="text-xs font-semibold text-emerald-600 dark:text-[#4ade80] font-mono">
                      {t.partners.partnerRowPrefix} #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      className="inline-flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer py-1 px-2 rounded-md hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.partners.removeRow}</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t.partners.partnerNameLabel}
                    required
                    maxLength={140}
                    value={row.name}
                    onChange={(e) => updateRow(idx, { name: e.target.value })}
                    placeholder="e.g., Rafiqul Islam"
                  />
                  <Input
                    label={t.partners.partnerPhoneLabel}
                    maxLength={40}
                    value={row.phone}
                    onChange={(e) => updateRow(idx, { phone: e.target.value })}
                    placeholder="+88017XXXXXXXX"
                    className="font-mono"
                  />
                </div>

                {/* Payment Preset Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'paid', label: 'Full Paid' },
                        { id: 'partial', label: 'Partial Paid' },
                        { id: 'due', label: 'Full Due' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPaymentPreset(idx, preset.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          row.paymentStatus === preset.id
                            ? preset.id === 'paid'
                              ? 'bg-[#22c55e]/15 border-[#22c55e] text-emerald-700 dark:text-[#4ade80]'
                              : preset.id === 'partial'
                              ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                              : 'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300'
                            : 'bg-white dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    Auto Share (from Paid):{' '}
                    <strong className="text-emerald-600 dark:text-[#4ade80]">{autoShare}%</strong>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <Input
                    label={t.partners.investAmountLabel}
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.investedAmount}
                    onChange={(e) => handleInvestChange(idx, e.target.value)}
                    placeholder="0"
                    className="font-mono"
                  />
                  <Input
                    label="Paid Amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.paidAmount}
                    onChange={(e) => handlePaidChange(idx, e.target.value)}
                    placeholder="0"
                    className="font-mono"
                  />
                  <Input
                    label={t.partners.dueAmountLabel}
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.dueAmount}
                    onChange={(e) => handleDueChange(idx, e.target.value)}
                    placeholder="0"
                    className="font-mono"
                  />
                  <Input
                    label={t.partners.sharePercentLabel}
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={row.sharePercent}
                    onChange={(e) => updateRow(idx, { sharePercent: e.target.value })}
                    placeholder={`${autoShare}`}
                    className="font-mono"
                  />
                  <Select
                    label={t.partners.currencyLabel}
                    value={row.currency}
                    onChange={(e) => updateRow(idx, { currency: e.target.value as CurrencyCode })}
                  >
                    <option value="BDT">BDT (৳)</option>
                    <option value="USD">USD ($)</option>
                  </Select>
                </div>

                <Input
                  label={t.partners.notesLabel}
                  maxLength={1000}
                  value={row.notes}
                  onChange={(e) => updateRow(idx, { notes: e.target.value })}
                  placeholder="Installment terms, profit split, or payment remarks..."
                />
              </div>
            );
          })}
        </div>

        {!editingPartner && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full sm:w-auto min-h-[40px]"
              onClick={addAnotherRow}
              disabled={saving || rows.length >= 20}
            >
              <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>{t.partners.addAnotherRow}</span>
            </Button>

            {rows.length > 1 && (
              <div className="text-xs font-mono tabular-nums text-zinc-700 dark:text-zinc-300 flex flex-wrap items-center gap-3">
                <span>
                  {t.partners.batchTotalLabel}:{' '}
                  <strong className="text-zinc-900 dark:text-zinc-100">
                    {formatMoney(batchSummary.totalInvestBdt, 'BDT')}
                  </strong>
                </span>
                <span>
                  Paid:{' '}
                  <strong className="text-emerald-600 dark:text-[#4ade80]">
                    {formatMoney(batchSummary.totalPaidBdt, 'BDT')}
                  </strong>
                </span>
                {batchSummary.totalDueBdt > 0 && (
                  <span>
                    {t.partners.dueCol}:{' '}
                    <strong className="text-amber-600 dark:text-amber-400">
                      {formatMoney(batchSummary.totalDueBdt, 'BDT')}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <div className="pt-4 border-t border-zinc-200 dark:border-[#27272a] flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3">
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            onClick={onClose}
            disabled={saving}
          >
            {t.expenses.cancelEdit}
          </Button>
          <Button
            type="submit"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            disabled={saving}
          >
            {saving
              ? t.common.saving
              : editingPartner
              ? t.partners.updatePartner
              : rows.length > 1
              ? `${t.partners.saveAllPartners} (${rows.length})`
              : t.partners.savePartner}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
