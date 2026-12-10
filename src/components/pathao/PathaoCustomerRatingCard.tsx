import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  ShieldAlert,
  ShieldCheck,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { PhoneFraudCheckResult } from '../../types';

interface PathaoCustomerRatingCardProps {
  result: PhoneFraudCheckResult;
  threshold?: number;
  onClose?: () => void;
  compact?: boolean;
}

function getSafetyBadge(
  result: PhoneFraudCheckResult,
  threshold: number
): {
  label: string;
  className: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  const pathao = result.pathaoStats;
  const belowThreshold = result.hasHistory && result.successRate < threshold;

  if (belowThreshold || pathao?.riskLevel === 'risky') {
    return {
      label: `Risky (${result.successRate}% Success)`,
      className:
        'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
      Icon: ShieldAlert,
    };
  }

  if (pathao?.available) {
    if (pathao.riskLevel === 'safe') {
      return {
        label: pathao.customerRating || 'Safe Customer',
        className:
          'bg-emerald-50 dark:bg-[#22c55e]/15 text-emerald-700 dark:text-[#4ade80] border-emerald-200 dark:border-[#22c55e]/30',
        Icon: ShieldCheck,
      };
    }
    if (pathao.riskLevel === 'moderate') {
      return {
        label: pathao.customerRating || 'Moderate Risk',
        className:
          'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
        Icon: AlertCircle,
      };
    }
    if (pathao.riskLevel === 'new') {
      return {
        label: pathao.customerRating || 'New Customer',
        className:
          'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
        Icon: Info,
      };
    }
  }

  if (result.hasHistory) {
    return {
      label: `Safe (${result.successRate}% Success)`,
      className:
        'bg-emerald-50 dark:bg-[#22c55e]/15 text-emerald-700 dark:text-[#4ade80] border-emerald-200 dark:border-[#22c55e]/30',
      Icon: ShieldCheck,
    };
  }

  return {
    label: 'No Prior Issues',
    className:
      'bg-emerald-50 dark:bg-[#22c55e]/15 text-emerald-700 dark:text-[#4ade80] border-emerald-200 dark:border-[#22c55e]/30',
    Icon: CheckCircle2,
  };
}

function getRatingTextColor(
  riskLevel: NonNullable<PhoneFraudCheckResult['pathaoStats']>['riskLevel'],
  successRate: number | null,
  threshold: number
): string {
  if (successRate !== null && successRate < threshold) {
    return 'text-red-600 dark:text-red-400';
  }
  switch (riskLevel) {
    case 'safe':
      return 'text-emerald-600 dark:text-[#4ade80]';
    case 'moderate':
      return 'text-amber-600 dark:text-amber-400';
    case 'risky':
      return 'text-red-600 dark:text-red-400';
    case 'new':
      return 'text-sky-600 dark:text-sky-400';
    default:
      return 'text-zinc-700 dark:text-zinc-300';
  }
}

function getBarColor(
  riskLevel: NonNullable<PhoneFraudCheckResult['pathaoStats']>['riskLevel'],
  successRate: number | null,
  threshold: number
): string {
  if (successRate !== null && successRate < threshold) {
    return 'bg-red-500';
  }
  switch (riskLevel) {
    case 'safe':
      return 'bg-[#22c55e]';
    case 'moderate':
      return 'bg-amber-500';
    case 'risky':
      return 'bg-red-500';
    case 'new':
      return 'bg-sky-500';
    default:
      return 'bg-zinc-400';
  }
}

export const PathaoCustomerRatingCard: React.FC<PathaoCustomerRatingCardProps> = ({
  result,
  threshold = 50,
  onClose,
  compact = false,
}) => {
  const pathao = result.pathaoStats;
  const local =
    result.localStats ??
    (result.source === 'internal'
      ? {
          totalOrders: result.totalOrders,
          deliveredCount: result.deliveredCount,
          returnedCount: result.returnedCount,
          fraudCount: result.fraudCount,
          inProgressCount: result.inProgressCount,
          successRate: result.successRate,
          hasHistory: result.hasHistory,
        }
      : undefined);

  const badge = getSafetyBadge(result, threshold);
  const BadgeIcon = badge.Icon;

  const isLowPathaoScore =
    Boolean(pathao?.available) &&
    pathao?.successRate !== null &&
    pathao?.successRate !== undefined &&
    pathao.successRate < threshold;

  const filledSegments =
    pathao?.available && pathao.successRate !== null
      ? pathao.successRate === 0
        ? 0
        : Math.max(1, Math.min(4, Math.round((pathao.successRate / 100) * 4)))
      : 0;

  return (
    <div
      className={`rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#09090b] text-xs shadow-sm ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
            {result.phone}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${badge.className}`}
          >
            <BadgeIcon className="w-3 h-3 shrink-0" />
            <span>{badge.label}</span>
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer safety result"
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Pathao Network Section */}
      {pathao?.available && (
        <div className="rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50/70 dark:bg-[#18181b]/70 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
              <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>Pathao Courier Network</span>
            </span>
            {pathao.successRate !== null && (
              <span
                className={`font-mono font-semibold text-[11px] ${
                  pathao.successRate < threshold
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-[#4ade80]'
                }`}
              >
                {pathao.successRate}% Delivered
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-[#27272a] px-2.5 py-2 flex items-center justify-between">
              <span className="text-[11px] text-zinc-600 dark:text-zinc-400">Processed</span>
              <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-100 tabular-nums">
                {pathao.processed}
              </span>
            </div>
            <div className="rounded-lg bg-emerald-50 dark:bg-[#22c55e]/10 border border-emerald-200/80 dark:border-[#22c55e]/25 px-2.5 py-2 flex items-center justify-between">
              <span className="text-[11px] text-emerald-800 dark:text-emerald-300">Delivered</span>
              <span className="font-mono font-bold text-sm text-emerald-900 dark:text-[#4ade80] tabular-nums">
                {pathao.delivered}
              </span>
            </div>
            <div className="rounded-lg bg-orange-50 dark:bg-orange-500/10 border border-orange-200/80 dark:border-orange-500/25 px-2.5 py-2 flex items-center justify-between">
              <span className="text-[11px] text-orange-800 dark:text-orange-300">Returned</span>
              <span className="font-mono font-bold text-sm text-orange-900 dark:text-orange-300 tabular-nums">
                {pathao.returned}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-zinc-600 dark:text-zinc-400">
                Customer Rating:{' '}
                <strong
                  className={getRatingTextColor(
                    pathao.riskLevel,
                    pathao.successRate,
                    threshold
                  )}
                >
                  {pathao.customerRating}
                </strong>
              </span>
              {isLowPathaoScore && (
                <span className="text-[10px] font-semibold text-red-600 dark:text-red-400">
                  Below {threshold}% gate
                </span>
              )}
            </div>

            {pathao.successRate !== null && (
              <div className="grid grid-cols-4 gap-1.5" aria-label={`Delivery ratio ${pathao.successRate}%`}>
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={`h-1.5 rounded-full transition-colors ${
                      idx < filledSegments
                        ? getBarColor(pathao.riskLevel, pathao.successRate, threshold)
                        : 'bg-zinc-200 dark:bg-zinc-800'
                    }`}
                  />
                ))}
              </div>
            )}

            {(pathao.note || isLowPathaoScore) && (
              <div
                className={`rounded-md px-2.5 py-1.5 flex items-start gap-1.5 text-[11px] ${
                  isLowPathaoScore || pathao.riskLevel === 'risky'
                    ? 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border border-red-200/80 dark:border-red-500/25'
                    : pathao.riskLevel === 'new'
                    ? 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-500/25'
                    : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200/80 dark:border-[#27272a]'
                }`}
              >
                {isLowPathaoScore || pathao.riskLevel === 'risky' ? (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : pathao.riskLevel === 'new' ? (
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-[#4ade80]" />
                )}
                <span>
                  {isLowPathaoScore
                    ? `High return ratio on Pathao (${pathao.delivered} delivered, ${pathao.returned} returned out of ${pathao.processed}). Verify by phone or take advance delivery charge.`
                    : pathao.note}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pathao Lookup Unavailable Notice */}
      {pathao && !pathao.available && pathao.error && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>Pathao live check: {pathao.error}</span>
        </div>
      )}

      {/* Local EkTally Store Records */}
      {local && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-zinc-600 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
            <Store className="w-3.5 h-3.5 text-zinc-500" />
            <span>Your EkTally Store:</span>
          </span>
          {local.totalOrders > 0 ? (
            <span className="font-mono tabular-nums">
              {local.totalOrders} orders ·{' '}
              <span className="text-emerald-700 dark:text-[#4ade80]">
                {local.deliveredCount} delivered
              </span>{' '}
              ·{' '}
              <span className="text-amber-700 dark:text-amber-300">
                {local.returnedCount} returned
              </span>
              {local.fraudCount > 0 && (
                <>
                  {' '}
                  · <span className="text-red-600 dark:text-red-400">{local.fraudCount} no-call/fraud</span>
                </>
              )}
            </span>
          ) : (
            <span>No past orders in your EkTally store yet</span>
          )}
        </div>
      )}
    </div>
  );
};
