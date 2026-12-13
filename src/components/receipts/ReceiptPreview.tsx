import React, { useMemo } from 'react';
import { CustomerReceiptFormValues } from '../../lib/validators/schemas';
import { encodeCode128Bars } from '../../lib/barcode';
import {
  resolveFontScaleFactor,
  resolveLogoScaleFactor,
} from '../../lib/receiptSizing';
import { cn, formatMoney, isEkTallyLogo, resolveReceiptLogoUrl } from '../../lib/utils';

interface ReceiptPreviewProps {
  receipt: CustomerReceiptFormValues;
  domId?: string | null;
  className?: string;
}

const ZONE_LABELS = {
  inside_dhaka: 'Inside Dhaka',
  outside_dhaka: 'Outside Dhaka',
  pickup: 'Store Pickup',
} as const;

const STATUS_LABELS = {
  paid: 'PAID',
  partial: 'PARTIAL',
  cod: 'COD DUE',
  unpaid: 'UNPAID',
} as const;

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.52;
}

const BarcodeStrip: React.FC<{
  code: string;
  heightClass?: string;
}> = ({ code, heightClass = 'h-12' }) => {
  const bars = useMemo(() => {
    const safe = (code || 'EKTALLY-PARCEL').trim();
    return encodeCode128Bars(safe, 10);
  }, [code]);

  return (
    <div className="w-full bg-white rounded px-1.5 py-0.5 border border-slate-300">
      <svg
        viewBox={`0 0 ${bars.totalWidth} 48`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        className={cn('w-full block', heightClass)}
        aria-label={`Code 128 barcode for ${bars.text}`}
      >
        <rect x={0} y={0} width={bars.totalWidth} height={48} fill="#ffffff" />
        {bars.rects.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={0}
            width={bar.w}
            height={48}
            fill="#09090b"
          />
        ))}
      </svg>
    </div>
  );
};

function getTextOnlyCourierLabel(courierName: string): string {
  const raw = (courierName || 'Pathao Courier').trim();
  if (/pathao/i.test(raw)) return 'PATHAO';
  const cleaned = raw.replace(/\s*courier$/i, '').trim();
  return (cleaned || 'COURIER').toUpperCase();
}

export const ReceiptPreview: React.FC<ReceiptPreviewProps> = ({
  receipt,
  domId = 'printable-receipt',
  className,
}) => {
  const isMini58 = receipt.paperStyle === 'thermal_58mm';
  const isThermal = receipt.paperStyle === 'pos_thermal' || isMini58;
  const isSticker2x3 = receipt.paperStyle === 'sticker_2x3';
  const isSticker3x2 = receipt.paperStyle === 'sticker_3x2';
  const isStickerPaper =
    receipt.paperStyle === 'sticker_4x6' || isSticker3x2 || isSticker2x3;
  const isStickerMode = Boolean(receipt.isCourierSticker) || isStickerPaper;
  const isDark = receipt.paperStyle === 'dark_luxury';

  const accent = /^#[0-9a-fA-F]{6}$/.test(receipt.accentColor)
    ? receipt.accentColor
    : '#16a34a';
  const headerBg = /^#[0-9a-fA-F]{6}$/.test(receipt.headerBgColor)
    ? receipt.headerBgColor
    : isDark
    ? '#121214'
    : '#f8fafc';
  const headerIsDark = isDarkHex(headerBg);

  const fontClass =
    receipt.textStyle === 'classic_serif'
      ? 'font-serif'
      : receipt.textStyle === 'mono_thermal'
      ? 'font-mono'
      : receipt.textStyle === 'editorial_display'
      ? 'font-["Playfair_Display",Georgia,serif]'
      : receipt.textStyle === 'compact_grotesk'
      ? 'font-["Space_Grotesk","Plus_Jakarta_Sans",sans-serif] tracking-tight'
      : receipt.textStyle === 'bangla_clean'
      ? 'font-["Noto_Sans_Bengali","DM_Sans",sans-serif]'
      : 'font-sans';

  const fontScale = resolveFontScaleFactor(receipt.fontSizeScale);
  const logoScale = resolveLogoScaleFactor(receipt.logoSize);
  // Keep sticker paper compact so bigger font scales fill internal whitespace without expanding paper size
  const effectiveStickerFontScale =
    isSticker2x3
      ? Math.min(1.38, 0.86 * fontScale)
      : isSticker3x2 || isStickerPaper
      ? Math.min(1.42, 0.92 * fontScale)
      : fontScale;
  const rootFontPx = Math.round(
    14 * (isStickerPaper ? effectiveStickerFontScale : fontScale) * 10
  ) / 10;
  const isDenseFont = fontScale > 1.15;

  const containerWidthClass =
    receipt.paperStyle === 'thermal_58mm'
      ? 'max-w-[300px]'
      : receipt.paperStyle === 'sticker_2x3'
      ? 'max-w-[320px]'
      : receipt.paperStyle === 'pos_thermal'
      ? 'max-w-[390px]'
      : receipt.paperStyle === 'sticker_3x2'
      ? 'max-w-[480px]'
      : receipt.paperStyle === 'sticker_4x6'
      ? 'max-w-[430px]'
      : receipt.paperStyle === 'a5_half'
      ? 'max-w-[540px]'
      : 'max-w-[720px]';

  const logoPos = receipt.logoPosition || 'left';
  const isCentered = logoPos === 'center';
  const isRightAlignedLogo = logoPos === 'right';

  const monogram = (
    receipt.logoText.trim() ||
    receipt.businessName.trim().slice(0, 2) ||
    'BD'
  ).toUpperCase();

  const hasVisibleLogo =
    (receipt.logoType === 'uploaded' && Boolean(receipt.logoDataUrl?.trim())) ||
    receipt.logoType === 'monogram';
  const trimmedBizName = (receipt.businessName || '').trim();
  const trimmedBizPhone = (receipt.businessPhone || '').trim();

  const renderBrandLogo = (basePx: number, maxImgWidthPx: number) => {
    const heightPx = Math.max(20, Math.round(basePx * logoScale));
    const maxW = Math.max(40, Math.round(maxImgWidthPx * logoScale));

    if (receipt.logoType === 'uploaded' && receipt.logoDataUrl) {
      return (
        <img
          src={resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark)}
          alt={trimmedBizName || 'Business Logo'}
          style={{ height: `${heightPx}px`, maxWidth: `${maxW}px` }}
          className={cn(
            'w-auto object-contain shrink-0',
            isEkTallyLogo(receipt.logoDataUrl) || isStickerMode
              ? ''
              : cn('rounded-lg border', headerIsDark ? 'border-zinc-700' : 'border-slate-200')
          )}
        />
      );
    }

    if (receipt.logoType === 'monogram') {
      return (
        <div
          style={{
            width: `${heightPx}px`,
            height: `${heightPx}px`,
            fontSize: `${Math.max(10, Math.round(heightPx * 0.36))}px`,
            backgroundColor: accent,
          }}
          className="rounded-lg flex items-center justify-center font-bold text-white shrink-0 tracking-tight"
        >
          {monogram}
        </div>
      );
    }

    return null;
  };

  const dateTimeStr = [receipt.issueDate, receipt.issueTime].filter(Boolean).join(' · ');

  const consignmentLabel = receipt.pathaoConsignmentId?.trim() || receipt.receiptNumber;
  const pathaoOrderLabel = receipt.pathaoOrderId?.trim() || receipt.receiptNumber;
  const totalQty =
    receipt.itemQuantity ||
    Math.max(
      1,
      receipt.items.reduce((sum, it) => sum + (Number(it.qty) || 1), 0)
    );
  const weightVal = receipt.itemWeight || 0.5;
  const codAmount =
    receipt.status === 'paid'
      ? 0
      : receipt.dueAmount > 0
      ? receipt.dueAmount
      : receipt.grandTotal;

  if (isStickerMode) {
    const locationStr = [receipt.recipientZone, receipt.recipientArea, receipt.customerDistrict]
      .filter(Boolean)
      .join(' · ');
    const courierBoxText = getTextOnlyCourierLabel(receipt.courierName || 'Pathao Courier');

    if (isSticker2x3) {
      return (
        <div
          id={domId || undefined}
          style={{ fontSize: `${rootFontPx}px` }}
          className={cn(
            'printable-receipt-surface w-full mx-auto min-h-[480px] max-h-[495px] flex flex-col justify-between rounded-lg overflow-hidden border-2 transition-all shadow-2xl',
            fontClass,
            containerWidthClass,
            isDark
              ? 'bg-[#09090b] text-zinc-100 border-zinc-600'
              : 'bg-white text-slate-900 border-slate-900',
            className
          )}
        >
          <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: accent }} />

          {/* 50x75mm Compact Single-Row Header + Text-Only Colored Pathao Box */}
          <div
            className={cn(
              'px-2.5 border-b-2 shrink-0',
              isDenseFont ? 'py-1.5' : 'py-2',
              isDark ? 'border-zinc-700' : 'border-slate-900'
            )}
            style={{ backgroundColor: headerBg }}
          >
            <div
              className={cn(
                'flex items-center justify-between gap-2 min-w-0',
                isCentered && 'flex-col text-center'
              )}
            >
              <div
                className={cn(
                  'flex items-center gap-2 min-w-0',
                  isCentered
                    ? 'flex-col text-center'
                    : isRightAlignedLogo
                    ? 'flex-row-reverse text-left flex-1'
                    : 'flex-row text-left flex-1'
                )}
              >
                {renderBrandLogo(isDenseFont ? 26 : 30, 84)}
                {(trimmedBizName || trimmedBizPhone || !hasVisibleLogo) && (
                  <div className="min-w-0 flex-1">
                    {(trimmedBizName || !hasVisibleLogo) && (
                      <p
                        className={cn(
                          'font-bold text-[0.95em] leading-tight truncate',
                          headerIsDark ? 'text-zinc-100' : 'text-slate-900'
                        )}
                      >
                        {trimmedBizName || 'Your Store'}
                      </p>
                    )}
                    {trimmedBizPhone && (
                      <p
                        className={cn(
                          'text-[0.72em] font-mono leading-tight truncate',
                          headerIsDark ? 'text-zinc-300' : 'text-slate-700'
                        )}
                      >
                        {trimmedBizPhone}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className={cn('shrink-0 flex flex-col gap-0.5', isCentered ? 'items-center' : 'items-end')}>
                <span
                  className="px-2 py-0.5 rounded text-[0.74em] font-mono font-bold uppercase tracking-wider text-white leading-tight"
                  style={{ backgroundColor: accent }}
                >
                  {courierBoxText}
                </span>
                <span
                  className={cn(
                    'font-mono font-semibold text-[0.68em] tabular-nums leading-none',
                    headerIsDark ? 'text-zinc-300' : 'text-slate-700'
                  )}
                >
                  {totalQty} pcs · {weightVal} kg
                </span>
              </div>
            </div>
          </div>

          {/* 50x75mm Compact Body */}
          <div className={cn('flex-1 flex flex-col justify-between min-h-0', isDenseFont ? 'p-2 gap-1.5' : 'p-2.5 gap-2')}>
            {/* Prominent Total / COD Amount Box */}
            <div
              className={cn(
                'rounded-lg border-2 px-2 text-center',
                isDenseFont ? 'py-1' : 'py-1.5',
                isDark ? 'bg-[#18181b]' : 'bg-slate-50'
              )}
              style={{ borderColor: accent }}
            >
              <p
                className="text-[0.68em] font-mono font-bold uppercase tracking-wider leading-none"
                style={{ color: accent }}
              >
                {codAmount > 0 ? 'COD / Total Collect' : 'Prepaid (COD ৳0)'}
              </p>
              <p className="font-mono text-[1.9em] font-extrabold tracking-tight tabular-nums leading-none mt-0.5">
                {formatMoney(codAmount > 0 ? codAmount : receipt.grandTotal, receipt.currency)}
              </p>
              <p
                className={cn(
                  'text-[0.68em] font-mono tabular-nums leading-tight mt-0.5',
                  isDark ? 'text-zinc-400' : 'text-slate-600'
                )}
              >
                Total: {formatMoney(receipt.grandTotal, receipt.currency)}
                {receipt.deliveryCharge > 0
                  ? ` (Del: ${formatMoney(receipt.deliveryCharge, receipt.currency)})`
                  : ''}
              </p>
            </div>

            {/* Ship To Recipient */}
            <div
              className={cn(
                'rounded-md border px-2 space-y-0.5',
                isDenseFont ? 'py-1' : 'py-1.5',
                isDark ? 'bg-[#18181b] border-zinc-800' : 'bg-slate-50 border-slate-200'
              )}
            >
              <div className="flex items-center justify-between gap-1 leading-none">
                <span
                  className="text-[0.65em] font-mono font-bold uppercase tracking-wider"
                  style={{ color: accent }}
                >
                  Ship To
                </span>
                <span
                  className={cn(
                    'text-[0.68em] font-mono',
                    isDark ? 'text-zinc-400' : 'text-slate-500'
                  )}
                >
                  {receipt.issueDate}
                </span>
              </div>
              <p className="text-[1em] font-bold leading-tight truncate">
                {receipt.customerName || 'Customer Name'}
              </p>
              <p className="text-[0.92em] font-mono font-bold tabular-nums leading-tight">
                {receipt.customerPhone || 'No Phone'}
              </p>
              {locationStr && (
                <p className="text-[0.76em] font-semibold leading-tight truncate" style={{ color: accent }}>
                  {locationStr}
                </p>
              )}
              {(receipt.customerAddress || receipt.customerDistrict) && (
                <p
                  className={cn(
                    'text-[0.76em] leading-tight line-clamp-2 break-words',
                    isDark ? 'text-zinc-300' : 'text-slate-700'
                  )}
                >
                  {receipt.customerAddress || receipt.customerDistrict}
                </p>
              )}
            </div>

            {/* Compact Items */}
            <div
              className={cn(
                'text-[0.76em] leading-tight px-0.5 line-clamp-2',
                isDark ? 'text-zinc-300' : 'text-slate-700'
              )}
            >
              <span className="font-mono font-bold uppercase text-[0.72em] mr-1" style={{ color: accent }}>
                Items:
              </span>
              {receipt.items.map((it) => `${it.name || 'Item'}×${it.qty}`).join(', ')}
            </div>

            {/* Scannable Barcode & Big Consignment ID */}
            <div
              className={cn(
                'pt-1.5 border-t-2 text-center space-y-0.5 shrink-0',
                isDark ? 'border-zinc-700' : 'border-slate-900'
              )}
            >
              <BarcodeStrip code={consignmentLabel} heightClass={isDenseFont ? 'h-10' : 'h-12'} />
              <p className="font-mono text-[1.22em] font-extrabold tracking-wider leading-tight break-all">
                {consignmentLabel}
              </p>
              {pathaoOrderLabel && pathaoOrderLabel !== consignmentLabel && (
                <p
                  className={cn(
                    'font-mono text-[0.7em] leading-none',
                    isDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  Order: {pathaoOrderLabel}
                </p>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        id={domId || undefined}
        style={{ fontSize: `${rootFontPx}px` }}
        className={cn(
          'printable-receipt-surface w-full mx-auto rounded-lg overflow-hidden border-2 transition-all shadow-2xl',
          isSticker3x2 ? 'min-h-[320px] max-h-[340px] flex flex-col justify-between' : 'min-h-[630px] max-h-[655px] flex flex-col justify-between',
          fontClass,
          containerWidthClass,
          isDark
            ? 'bg-[#09090b] text-zinc-100 border-zinc-600'
            : 'bg-white text-slate-900 border-slate-900',
          className
        )}
      >
        <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: accent }} />

        {/* Sticker Header respecting logoSize & logoPosition + Text-Only Colored Pathao Box */}
        <div
          className={cn(
            'px-3 border-b-2 flex gap-2 shrink-0',
            isDenseFont ? 'py-1.5' : 'py-2',
            isCentered
              ? 'flex-col items-center text-center'
              : 'items-center justify-between',
            isDark ? 'border-zinc-700' : 'border-slate-900'
          )}
          style={{ backgroundColor: headerBg }}
        >
          <div
            className={cn(
              'flex items-center gap-2 min-w-0',
              isCentered
                ? 'flex-col text-center'
                : isRightAlignedLogo
                ? 'flex-row-reverse text-left'
                : 'flex-row text-left'
            )}
          >
            {renderBrandLogo(isDenseFont ? 28 : 34, 110)}
            <div className="min-w-0">
              {(trimmedBizName || !hasVisibleLogo) && (
                <p
                  className={cn(
                    'font-bold text-[1em] leading-tight truncate',
                    headerIsDark ? 'text-zinc-100' : 'text-slate-900'
                  )}
                >
                  {trimmedBizName || 'Your Store'}
                </p>
              )}
              <p
                className={cn(
                  'text-[0.74em] font-mono leading-tight truncate',
                  headerIsDark ? 'text-zinc-400' : 'text-slate-600'
                )}
              >
                {[trimmedBizPhone, `${totalQty} pcs · ${weightVal} kg`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <span
            className="px-2.5 py-1 rounded text-[0.78em] font-mono font-bold uppercase tracking-wider text-white shrink-0 leading-none"
            style={{ backgroundColor: accent }}
          >
            {courierBoxText}
          </span>
        </div>

        {/* Sticker Body */}
        <div
          className={cn(
            'flex-1 min-h-0',
            isDenseFont ? 'p-2.5' : 'p-3',
            isSticker3x2
              ? 'grid grid-cols-12 gap-2.5 items-stretch'
              : 'flex flex-col justify-between gap-2'
          )}
        >
          {/* Main Ship-To Column */}
          <div className={cn(isSticker3x2 ? 'col-span-7 flex flex-col justify-between gap-1.5 min-w-0' : 'flex flex-col justify-between gap-2 flex-1')}>
            {!isSticker3x2 && (
              <div
                className={cn(
                  'p-2 rounded border text-center space-y-1',
                  isDark ? 'bg-[#18181b] border-zinc-800' : 'bg-slate-50 border-slate-200'
                )}
              >
                <BarcodeStrip code={consignmentLabel} heightClass={isDenseFont ? 'h-10' : 'h-12'} />
                <p className="font-mono text-[1.2em] font-extrabold tracking-wider leading-tight">
                  {consignmentLabel}
                </p>
                <p
                  className={cn(
                    'font-mono text-[0.74em] leading-none',
                    isDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  Order ID: {pathaoOrderLabel} · {receipt.issueDate}
                </p>
              </div>
            )}

            {!isSticker3x2 && (
              <div
                className={cn(
                  'rounded-lg border-2 text-center',
                  isDenseFont ? 'p-2' : 'p-2.5',
                  isDark ? 'bg-[#18181b]' : 'bg-slate-50'
                )}
                style={{ borderColor: accent }}
              >
                <p
                  className="text-[0.74em] font-mono font-bold uppercase tracking-wider leading-none"
                  style={{ color: accent }}
                >
                  {codAmount > 0 ? 'COD / Amount to Collect' : 'Prepaid / Collect ৳0'}
                </p>
                <p className="font-mono text-[2.05em] font-extrabold mt-0.5 tabular-nums leading-none">
                  {formatMoney(codAmount, receipt.currency)}
                </p>
                <p
                  className={cn(
                    'text-[0.74em] font-mono mt-1 tabular-nums leading-none',
                    isDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  Order Total: {formatMoney(receipt.grandTotal, receipt.currency)} · Paid:{' '}
                  {formatMoney(receipt.paidAmount, receipt.currency)}
                </p>
              </div>
            )}

            {/* Ship To Recipient Box */}
            <div
              className={cn(
                'rounded-lg border',
                isDenseFont ? 'p-2' : 'p-2.5',
                isDark ? 'bg-[#18181b] border-zinc-800' : 'bg-slate-50 border-slate-200'
              )}
            >
              <p
                className="text-[0.7em] font-mono font-bold uppercase tracking-wider leading-none"
                style={{ color: accent }}
              >
                Ship To / Recipient
              </p>
              <p className="text-[1.06em] font-bold mt-0.5 leading-tight truncate">
                {receipt.customerName || 'Customer Name'}
              </p>
              <p className="text-[0.95em] font-mono font-bold mt-0.5 tabular-nums leading-tight">
                {receipt.customerPhone || 'No Phone Provided'}
              </p>
              {locationStr && (
                <p className="text-[0.8em] font-semibold mt-0.5 leading-tight truncate" style={{ color: accent }}>
                  {locationStr}
                </p>
              )}
              {(receipt.customerAddress || receipt.customerDistrict) && (
                <p
                  className={cn(
                    'text-[0.8em] mt-0.5 leading-tight line-clamp-2 break-words',
                    isDark ? 'text-zinc-300' : 'text-slate-700'
                  )}
                >
                  {receipt.customerAddress || receipt.customerDistrict}
                </p>
              )}
            </div>

            {/* Packed Items Summary */}
            <div
              className={cn(
                'pt-1.5 border-t text-[0.8em] leading-tight',
                isDark ? 'border-zinc-800' : 'border-slate-200'
              )}
            >
              <span
                className="text-[0.72em] font-mono font-bold uppercase tracking-wider mr-1.5"
                style={{ color: accent }}
              >
                Items ({totalQty} pcs · {weightVal} kg):
              </span>
              <span className="font-medium line-clamp-2 break-words">
                {receipt.items.map((it) => `${it.name || 'Item'} ×${it.qty}`).join(', ')}
              </span>
            </div>
          </div>

          {/* 3x2 Right Column */}
          {isSticker3x2 && (
            <div
              className={cn(
                'col-span-5 pl-2.5 border-l-2 flex flex-col justify-between gap-1.5 min-w-0',
                isDark ? 'border-zinc-700' : 'border-slate-900'
              )}
            >
              <div
                className={cn(
                  'rounded-lg border-2 p-2 text-center',
                  isDark ? 'bg-[#18181b]' : 'bg-slate-50'
                )}
                style={{ borderColor: accent }}
              >
                <p
                  className="text-[0.7em] font-mono font-bold uppercase tracking-wider leading-none"
                  style={{ color: accent }}
                >
                  {codAmount > 0 ? 'COD Collect' : 'Prepaid'}
                </p>
                <p className="font-mono text-[1.75em] font-extrabold tabular-nums mt-0.5 leading-none">
                  {formatMoney(codAmount > 0 ? codAmount : receipt.grandTotal, receipt.currency)}
                </p>
                <p
                  className={cn(
                    'text-[0.7em] font-mono mt-0.5 tabular-nums leading-none',
                    isDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  Total: {formatMoney(receipt.grandTotal, receipt.currency)}
                </p>
              </div>

              <div className="space-y-1 text-[0.74em] font-mono leading-tight">
                <div>
                  <p className={isDark ? 'text-zinc-400' : 'text-slate-500'}>CONSIGNMENT</p>
                  <p className="font-extrabold text-[1.02em] truncate">{consignmentLabel}</p>
                </div>
                <div>
                  <p className={isDark ? 'text-zinc-400' : 'text-slate-500'}>PATHAO ORDER ID</p>
                  <p className="font-bold truncate">{pathaoOrderLabel}</p>
                </div>
                <p className={isDark ? 'text-zinc-400' : 'text-slate-500'}>
                  {receipt.issueDate}
                </p>
              </div>
            </div>
          )}

          {isSticker3x2 && (
            <div
              className={cn(
                'col-span-12 pt-1.5 border-t-2 text-center space-y-0.5 shrink-0',
                isDark ? 'border-zinc-700' : 'border-slate-900'
              )}
            >
              <BarcodeStrip code={consignmentLabel} heightClass={isDenseFont ? 'h-9' : 'h-11'} />
              <p className="font-mono text-[1.1em] font-extrabold tracking-wider leading-tight">
                {consignmentLabel}
              </p>
              {pathaoOrderLabel && pathaoOrderLabel !== consignmentLabel && (
                <p
                  className={cn(
                    'font-mono text-[0.7em] leading-none',
                    isDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  Order: {pathaoOrderLabel}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      id={domId || undefined}
      style={{ fontSize: `${rootFontPx}px` }}
      className={cn(
        'printable-receipt-surface w-full mx-auto rounded-xl overflow-hidden border transition-all shadow-2xl',
        fontClass,
        containerWidthClass,
        isDark
          ? 'bg-[#09090b] text-zinc-100 border-[#27272a]'
          : 'bg-white text-slate-900 border-slate-200',
        className
      )}
    >
      {/* Top brand accent stripe */}
      <div className="h-2 w-full" style={{ backgroundColor: accent }} />

      {/* Header Band with customizable background, logoSize & logoPosition */}
      <div
        className={cn(
          'border-b',
          isThermal ? 'px-4 py-4 sm:px-5' : 'px-4 py-4 sm:px-9 sm:py-6',
          isDark ? 'border-zinc-800' : 'border-slate-200',
          isThermal && 'border-dashed'
        )}
        style={{ backgroundColor: headerBg }}
      >
        <div
          className={cn(
            'flex gap-4',
            isCentered
              ? 'flex-col items-center text-center'
              : isThermal
              ? 'flex-col'
              : isRightAlignedLogo
              ? 'flex-col sm:flex-row sm:items-start sm:justify-between'
              : 'flex-col sm:flex-row sm:items-start sm:justify-between'
          )}
        >
          <div
            className={cn(
              'flex gap-3.5 min-w-0',
              isCentered
                ? 'flex-col items-center text-center'
                : isRightAlignedLogo
                ? 'flex-row-reverse items-start justify-between w-full sm:w-auto sm:justify-start'
                : 'items-start'
            )}
          >
            {renderBrandLogo(52, 165)}

            <div className="min-w-0">
              {(trimmedBizName || !hasVisibleLogo) && (
                <h2
                  className={cn(
                    'font-bold tracking-tight leading-snug break-words text-[1.45em]',
                    headerIsDark ? 'text-zinc-100' : 'text-slate-900'
                  )}
                >
                  {trimmedBizName || 'Your Business Name'}
                </h2>
              )}
              {receipt.businessTagline && (
                <p
                  className={cn(
                    'text-[0.85em] mt-0.5',
                    headerIsDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  {receipt.businessTagline}
                </p>
              )}
              {(receipt.businessPhone || receipt.businessAddress) && (
                <p
                  className={cn(
                    'text-[0.85em] mt-1.5 leading-relaxed',
                    headerIsDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  {[receipt.businessPhone, receipt.businessAddress]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>

          <div
            className={cn(
              isCentered
                ? 'text-center pt-1'
                : isThermal
                ? isRightAlignedLogo
                  ? 'text-right'
                  : 'text-left'
                : 'sm:text-right shrink-0'
            )}
          >
            <p
              className="text-[0.78em] font-mono font-bold tracking-wider uppercase"
              style={{ color: accent }}
            >
              {receipt.memoTitle || 'Official Receipt'}
            </p>
            <p
              className={cn(
                'text-[1em] font-mono font-semibold mt-0.5 tabular-nums',
                headerIsDark ? 'text-zinc-100' : 'text-slate-900'
              )}
            >
              {receipt.receiptNumber || 'INV-BD-0001'}
            </p>
            <p
              className={cn(
                'text-[0.82em] font-mono mt-0.5 tabular-nums',
                headerIsDark ? 'text-zinc-400' : 'text-slate-600'
              )}
            >
              {dateTimeStr}
            </p>
          </div>
        </div>
      </div>

      <div className={cn(isThermal ? 'p-4 space-y-4 sm:p-5' : 'p-4 space-y-4 sm:p-9 sm:space-y-6')}>
        {/* Customer & Delivery Panel */}
        <div
          className={cn(
            'rounded-lg border p-4 grid gap-4',
            isThermal ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2',
            isDark
              ? 'bg-[#18181b] border-zinc-800'
              : 'bg-slate-50 border-slate-200'
          )}
        >
          <div className="min-w-0">
            <p
              className="text-[0.78em] font-mono font-bold uppercase tracking-wider"
              style={{ color: accent }}
            >
              Billed To / Customer
            </p>
            <p className="text-[1em] font-semibold mt-1 break-words">
              {receipt.customerName || 'Customer Name'}
            </p>
            {(receipt.customerPhone || receipt.customerEmail) && (
              <p
                className={cn(
                  'text-[0.85em] mt-1 break-words tabular-nums',
                  isDark ? 'text-zinc-400' : 'text-slate-600'
                )}
              >
                {[receipt.customerPhone, receipt.customerEmail]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {(receipt.customerAddress ||
              receipt.recipientArea ||
              receipt.recipientZone ||
              receipt.customerDistrict) && (
              <p
                className={cn(
                  'text-[0.85em] mt-1 leading-relaxed break-words',
                  isDark ? 'text-zinc-400' : 'text-slate-600'
                )}
              >
                {[
                  receipt.customerAddress,
                  receipt.recipientArea,
                  receipt.recipientZone,
                  receipt.customerDistrict,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            )}
          </div>

          <div
            className={cn(
              isThermal ? 'text-left pt-3 border-t border-dashed' : 'sm:text-right',
              isDark ? 'border-zinc-800' : 'border-slate-200'
            )}
          >
            <p
              className="text-[0.78em] font-mono font-bold uppercase tracking-wider"
              style={{ color: accent }}
            >
              Delivery &amp; Payment
            </p>
            <p className="text-[1em] font-semibold mt-1">
              {ZONE_LABELS[receipt.deliveryZone]}
              {receipt.courierName ? ` · ${receipt.courierName}` : ''}
            </p>
            <p
              className={cn(
                'text-[0.85em] mt-1',
                isDark ? 'text-zinc-400' : 'text-slate-600'
              )}
            >
              Method: {receipt.paymentMethod}
            </p>
            {(receipt.pathaoConsignmentId || receipt.pathaoOrderId) && (
              <p
                className={cn(
                  'text-[0.78em] font-mono mt-1',
                  isDark ? 'text-zinc-400' : 'text-slate-600'
                )}
              >
                {[
                  receipt.pathaoConsignmentId ? `CN: ${receipt.pathaoConsignmentId}` : '',
                  receipt.pathaoOrderId ? `Order: ${receipt.pathaoOrderId}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <p
              className="text-[0.85em] font-mono font-bold mt-1.5 tracking-wide"
              style={{ color: accent }}
            >
              STATUS: {STATUS_LABELS[receipt.status]}
            </p>
          </div>
        </div>

        {/* Line Items Table */}
        <div>
          <div
            className="rounded-md px-2 sm:px-3.5 py-2 text-[0.75em] font-mono font-semibold uppercase tracking-wider text-white grid grid-cols-12 gap-1 sm:gap-2 items-center"
            style={{ backgroundColor: accent }}
          >
            <div className={cn(isThermal ? 'col-span-6' : 'col-span-5 sm:col-span-6')}>Item</div>
            {!isThermal && <div className="col-span-2 text-right">Qty</div>}
            <div className={cn(isThermal ? 'col-span-3 text-right' : 'col-span-2 text-right')}>
              {isThermal ? 'Rate' : 'Unit'}
            </div>
            <div
              className={cn(
                isThermal ? 'col-span-3 text-right' : 'col-span-3 sm:col-span-2 text-right'
              )}
            >
              Total
            </div>
          </div>

          <div
            className={cn(
              'divide-y',
              isDark ? 'divide-zinc-800' : 'divide-slate-200',
              isThermal && 'divide-dashed'
            )}
          >
            {receipt.items.map((item, idx) => (
              <div
                key={idx}
                className="px-2 sm:px-3.5 py-2.5 grid grid-cols-12 gap-1 sm:gap-2 items-center text-[0.85em]"
              >
                <div className={cn(isThermal ? 'col-span-6' : 'col-span-5 sm:col-span-6', 'min-w-0')}>
                  <p className="font-medium break-words">
                    {item.name || 'Product Item'}
                  </p>
                  <p
                    className={cn(
                      'text-[0.85em] font-mono mt-0.5',
                      isDark ? 'text-zinc-500' : 'text-slate-500'
                    )}
                  >
                    {isThermal
                      ? `${item.qty} × ${formatMoney(item.unitPrice, receipt.currency)}${item.sku ? ` · ${item.sku}` : ''}`
                      : item.sku
                      ? `SKU: ${item.sku}`
                      : ''}
                  </p>
                </div>

                {!isThermal && (
                  <div
                    className={cn(
                      'col-span-2 text-right font-mono tabular-nums',
                      isDark ? 'text-zinc-300' : 'text-slate-600'
                    )}
                  >
                    {item.qty}
                  </div>
                )}

                <div
                  className={cn(
                    isThermal ? 'col-span-3' : 'col-span-2',
                    'text-right font-mono tabular-nums',
                    isDark ? 'text-zinc-300' : 'text-slate-600'
                  )}
                >
                  {formatMoney(item.unitPrice, receipt.currency)}
                </div>

                <div
                  className={cn(
                    isThermal ? 'col-span-3' : 'col-span-3 sm:col-span-2',
                    'text-right font-mono font-semibold tabular-nums'
                  )}
                >
                  {formatMoney(item.total, receipt.currency)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Totals */}
        <div
          className={cn(
            'pt-4 border-t flex justify-end',
            isDark ? 'border-zinc-800' : 'border-slate-200',
            isThermal && 'border-dashed'
          )}
        >
          <div className={cn('space-y-1.5 text-[0.85em]', isThermal ? 'w-full' : 'w-full sm:w-72')}>
            <div className="flex items-center justify-between">
              <span className={isDark ? 'text-zinc-400' : 'text-slate-500'}>Subtotal</span>
              <span className="font-mono font-medium tabular-nums">
                {formatMoney(receipt.subtotal, receipt.currency)}
              </span>
            </div>

            {receipt.deliveryCharge > 0 && (
              <div className="flex items-center justify-between">
                <span className={isDark ? 'text-zinc-400' : 'text-slate-500'}>
                  Delivery Charge
                </span>
                <span className="font-mono font-medium tabular-nums">
                  {formatMoney(receipt.deliveryCharge, receipt.currency)}
                </span>
              </div>
            )}

            {receipt.discountAmount > 0 && (
              <div className="flex items-center justify-between">
                <span className={isDark ? 'text-zinc-400' : 'text-slate-500'}>Discount</span>
                <span className="font-mono font-medium tabular-nums">
                  -{formatMoney(receipt.discountAmount, receipt.currency)}
                </span>
              </div>
            )}

            {receipt.vatPercent > 0 && (
              <div className="flex items-center justify-between">
                <span className={isDark ? 'text-zinc-400' : 'text-slate-500'}>
                  VAT ({receipt.vatPercent}%)
                </span>
                <span className="font-mono font-medium tabular-nums">
                  {formatMoney(receipt.vatAmount, receipt.currency)}
                </span>
              </div>
            )}

            <div
              className={cn(
                'pt-2 mt-2 border-t flex items-center justify-between text-[1.15em] font-bold',
                isDark ? 'border-zinc-800' : 'border-slate-200'
              )}
            >
              <span style={{ color: accent }}>Grand Total</span>
              <span className="font-mono text-[1.15em] tabular-nums" style={{ color: accent }}>
                {formatMoney(receipt.grandTotal, receipt.currency)}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className={isDark ? 'text-zinc-400' : 'text-slate-500'}>Paid Amount</span>
              <span className="font-mono font-medium tabular-nums">
                {formatMoney(receipt.paidAmount, receipt.currency)}
              </span>
            </div>

            <div className="flex items-center justify-between font-semibold">
              <span>Balance Due</span>
              <span className="font-mono tabular-nums">
                {formatMoney(receipt.dueAmount, receipt.currency)}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        {receipt.footerNote && (
          <div
            className={cn(
              'pt-4 border-t text-[0.82em] leading-relaxed',
              isDark ? 'border-zinc-800 text-zinc-400' : 'border-slate-200 text-slate-500',
              isThermal && 'border-dashed text-center'
            )}
          >
            {receipt.footerNote}
          </div>
        )}
      </div>
    </div>
  );
};
