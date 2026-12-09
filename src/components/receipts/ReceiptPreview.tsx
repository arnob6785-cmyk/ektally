import React, { useMemo } from 'react';
import { CustomerReceiptFormValues } from '../../lib/validators/schemas';
import { cn, formatMoney, isEkTallyLogo, resolveReceiptLogoUrl } from '../../lib/utils';

interface ReceiptPreviewProps {
  receipt: CustomerReceiptFormValues;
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

const BarcodeStrip: React.FC<{ code: string; barColor: string }> = ({ code, barColor }) => {
  const bars = useMemo(() => {
    const safe = (code || 'EKTALLY-PARCEL').trim();
    const widths: number[] = [3, 1, 2, 1, 4];
    for (let i = 0; i < safe.length; i++) {
      const ch = safe.charCodeAt(i);
      widths.push(((ch * 7 + i * 3) % 4) + 1);
      widths.push(((ch * 3 + i * 5) % 3) + 1);
      widths.push(((ch + i * 7) % 3) + 1);
    }
    widths.push(2, 1, 3, 1, 4);

    const rects: Array<{ x: number; w: number }> = [];
    let cursor = 0;
    for (let i = 0; i < widths.length; i++) {
      const w = widths[i];
      if (i % 2 === 0) {
        rects.push({ x: cursor, w });
      }
      cursor += w;
    }
    return { rects, totalWidth: Math.max(1, cursor) };
  }, [code]);

  return (
    <svg
      viewBox={`0 0 ${bars.totalWidth} 38`}
      preserveAspectRatio="none"
      className="w-full h-11 block"
      aria-label={`Shipping barcode ${code}`}
    >
      {bars.rects.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={0} width={bar.w} height={38} fill={barColor} />
      ))}
    </svg>
  );
};

export const ReceiptPreview: React.FC<ReceiptPreviewProps> = ({ receipt }) => {
  const isMini58 = receipt.paperStyle === 'thermal_58mm';
  const isThermal = receipt.paperStyle === 'pos_thermal' || isMini58;
  const isStickerPaper =
    receipt.paperStyle === 'sticker_4x6' || receipt.paperStyle === 'sticker_3x2';
  const isSticker3x2 = receipt.paperStyle === 'sticker_3x2';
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

  const scaleClass =
    receipt.fontSizeScale === 'sm'
      ? 'text-[13px]'
      : receipt.fontSizeScale === 'lg'
      ? 'text-[15px]'
      : 'text-sm';

  const containerWidthClass =
    receipt.paperStyle === 'thermal_58mm'
      ? 'max-w-[300px]'
      : receipt.paperStyle === 'pos_thermal'
      ? 'max-w-[390px]'
      : receipt.paperStyle === 'sticker_3x2'
      ? 'max-w-[460px]'
      : receipt.paperStyle === 'sticker_4x6'
      ? 'max-w-[420px]'
      : receipt.paperStyle === 'a5_half'
      ? 'max-w-[540px]'
      : 'max-w-[720px]';

  const logoDimClass =
    receipt.logoSize === 'sm'
      ? 'w-10 h-10 text-sm'
      : receipt.logoSize === 'lg'
      ? 'w-18 h-18 text-xl'
      : 'w-14 h-14 text-base';

  const uploadedLogoClass =
    receipt.logoSize === 'sm'
      ? 'h-10 max-w-[130px]'
      : receipt.logoSize === 'lg'
      ? 'h-16 max-w-[200px]'
      : 'h-12 max-w-[160px]';

  const isCentered = receipt.logoPosition === 'center' && !isThermal && !isSticker3x2;

  const monogram = (
    receipt.logoText.trim() ||
    receipt.businessName.trim().slice(0, 2) ||
    'BD'
  ).toUpperCase();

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

    return (
      <div
        id="printable-receipt"
        className={cn(
          'w-full mx-auto rounded-lg overflow-hidden border-2 transition-all shadow-2xl',
          fontClass,
          scaleClass,
          containerWidthClass,
          isDark
            ? 'bg-[#09090b] text-zinc-100 border-zinc-600'
            : 'bg-white text-slate-900 border-slate-900'
        )}
      >
        <div className="h-2 w-full" style={{ backgroundColor: accent }} />

        {/* Sticker Header */}
        <div
          className={cn(
            'px-4 py-3 border-b-2 flex items-center justify-between gap-3',
            isDark ? 'border-zinc-700' : 'border-slate-900'
          )}
          style={{ backgroundColor: headerBg }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {receipt.logoType === 'uploaded' && receipt.logoDataUrl ? (
              <img
                src={resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark)}
                alt={receipt.businessName || 'Logo'}
                className="h-9 w-auto max-w-[110px] object-contain shrink-0"
              />
            ) : receipt.logoType === 'monogram' ? (
              <div
                className="w-9 h-9 rounded-md flex items-center justify-center font-bold text-white shrink-0 text-xs"
                style={{ backgroundColor: accent }}
              >
                {monogram}
              </div>
            ) : null}
            <div className="min-w-0">
              <p
                className={cn(
                  'font-bold text-sm truncate',
                  headerIsDark ? 'text-zinc-100' : 'text-slate-900'
                )}
              >
                {receipt.businessName || 'Your Store'}
              </p>
              <p
                className={cn(
                  'text-[11px] font-mono truncate',
                  headerIsDark ? 'text-zinc-400' : 'text-slate-600'
                )}
              >
                {[receipt.businessPhone, `${totalQty} pcs · ${weightVal} kg`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <span
            className="px-2.5 py-1 rounded text-[11px] font-mono font-bold uppercase text-white shrink-0"
            style={{ backgroundColor: accent }}
          >
            {receipt.courierName || 'Pathao Courier'}
          </span>
        </div>

        {/* Sticker Body */}
        <div
          className={cn(
            'p-4 space-y-3',
            isSticker3x2 && 'grid grid-cols-12 gap-3 space-y-0 items-stretch'
          )}
        >
          {/* Main Ship-To Column */}
          <div className={cn(isSticker3x2 ? 'col-span-7 flex flex-col justify-between gap-2' : 'space-y-3')}>
            {!isSticker3x2 && (
              <div
                className={cn(
                  'p-2.5 rounded border text-center space-y-1',
                  isDark ? 'bg-[#18181b] border-zinc-800' : 'bg-slate-50 border-slate-200'
                )}
              >
                <BarcodeStrip
                  code={consignmentLabel}
                  barColor={isDark ? '#f4f4f5' : '#0f172a'}
                />
                <p className="font-mono text-xs font-bold tracking-wide">
                  CN: {consignmentLabel}
                </p>
                <p
                  className={cn(
                    'font-mono text-[11px]',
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
                  'rounded-lg border-2 p-3 text-center',
                  isDark ? 'bg-[#18181b]' : 'bg-slate-50'
                )}
                style={{ borderColor: accent }}
              >
                <p
                  className="text-[11px] font-mono font-bold uppercase tracking-wider"
                  style={{ color: accent }}
                >
                  {codAmount > 0 ? 'COD / Amount to Collect' : 'Prepaid / Collect ৳0'}
                </p>
                <p className="font-mono text-2xl sm:text-3xl font-bold mt-0.5 tabular-nums">
                  {formatMoney(codAmount, receipt.currency)}
                </p>
                <p
                  className={cn(
                    'text-[11px] font-mono mt-1 tabular-nums',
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
                'rounded-lg border p-3',
                isDark ? 'bg-[#18181b] border-zinc-800' : 'bg-slate-50 border-slate-200'
              )}
            >
              <p
                className="text-[10px] font-mono font-bold uppercase tracking-wider"
                style={{ color: accent }}
              >
                Ship To / Recipient
              </p>
              <p className="text-base font-bold mt-0.5 break-words">
                {receipt.customerName || 'Customer Name'}
              </p>
              <p className="text-sm font-mono font-bold mt-0.5 tabular-nums">
                {receipt.customerPhone || 'No Phone Provided'}
              </p>
              {locationStr && (
                <p className="text-xs font-semibold mt-1" style={{ color: accent }}>
                  {locationStr}
                </p>
              )}
              {(receipt.customerAddress || receipt.customerDistrict) && (
                <p
                  className={cn(
                    'text-xs mt-1 leading-snug break-words',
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
                'pt-2 border-t text-xs',
                isDark ? 'border-zinc-800' : 'border-slate-200'
              )}
            >
              <p
                className="text-[10px] font-mono font-bold uppercase tracking-wider"
                style={{ color: accent }}
              >
                Items ({totalQty} pcs · {weightVal} kg)
              </p>
              <p className="mt-0.5 font-medium break-words">
                {receipt.items.map((it) => `${it.name || 'Item'} ×${it.qty}`).join(', ')}
              </p>
            </div>
          </div>

          {/* 3x2 Right Column */}
          {isSticker3x2 && (
            <div
              className={cn(
                'col-span-5 pl-3 border-l-2 flex flex-col justify-between gap-2.5',
                isDark ? 'border-zinc-700' : 'border-slate-900'
              )}
            >
              <div
                className={cn(
                  'rounded-lg border-2 p-2.5 text-center',
                  isDark ? 'bg-[#18181b]' : 'bg-slate-50'
                )}
                style={{ borderColor: accent }}
              >
                <p
                  className="text-[10px] font-mono font-bold uppercase tracking-wider"
                  style={{ color: accent }}
                >
                  {codAmount > 0 ? 'COD Collect' : 'Prepaid'}
                </p>
                <p className="font-mono text-xl font-bold tabular-nums mt-0.5">
                  {formatMoney(codAmount, receipt.currency)}
                </p>
                <p
                  className={cn(
                    'text-[10px] font-mono mt-0.5 tabular-nums',
                    isDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  Total: {formatMoney(receipt.grandTotal, receipt.currency)}
                </p>
              </div>

              <div className="space-y-1.5 text-[11px] font-mono">
                <div>
                  <p className={isDark ? 'text-zinc-400' : 'text-slate-500'}>CONSIGNMENT</p>
                  <p className="font-bold break-all">{consignmentLabel}</p>
                </div>
                <div>
                  <p className={isDark ? 'text-zinc-400' : 'text-slate-500'}>PATHAO ORDER ID</p>
                  <p className="font-bold break-all">{pathaoOrderLabel}</p>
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
                'col-span-12 pt-2.5 mt-1 border-t-2 text-center',
                isDark ? 'border-zinc-700' : 'border-slate-900'
              )}
            >
              <BarcodeStrip
                code={consignmentLabel}
                barColor={isDark ? '#f4f4f5' : '#0f172a'}
              />
              <p className="font-mono text-[11px] font-bold mt-1">
                {consignmentLabel} · {pathaoOrderLabel}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      id="printable-receipt"
      className={cn(
        'w-full mx-auto rounded-xl overflow-hidden border transition-all shadow-2xl',
        fontClass,
        scaleClass,
        containerWidthClass,
        isDark
          ? 'bg-[#09090b] text-zinc-100 border-[#27272a]'
          : 'bg-white text-slate-900 border-slate-200'
      )}
    >
      {/* Top brand accent stripe */}
      <div className="h-2 w-full" style={{ backgroundColor: accent }} />

      {/* Header Band with customizable background */}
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
              : 'flex-col sm:flex-row sm:items-start sm:justify-between'
          )}
        >
          <div
            className={cn(
              'flex gap-3.5 min-w-0',
              isCentered ? 'flex-col items-center text-center' : 'items-start'
            )}
          >
            {receipt.logoType === 'uploaded' && receipt.logoDataUrl ? (
              <img
                src={resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark)}
                alt={receipt.businessName || 'Business Logo'}
                className={cn(
                  'w-auto object-contain shrink-0',
                  uploadedLogoClass,
                  isEkTallyLogo(receipt.logoDataUrl)
                    ? ''
                    : cn('rounded-lg border', headerIsDark ? 'border-zinc-700' : 'border-slate-200')
                )}
              />
            ) : receipt.logoType === 'monogram' ? (
              <div
                className={cn(
                  'rounded-lg flex items-center justify-center font-bold text-white shrink-0 tracking-tight',
                  logoDimClass
                )}
                style={{ backgroundColor: accent }}
              >
                {monogram}
              </div>
            ) : null}

            <div className="min-w-0">
              <h2
                className={cn(
                  'font-bold tracking-tight leading-snug break-words',
                  receipt.fontSizeScale === 'lg'
                    ? 'text-2xl'
                    : receipt.fontSizeScale === 'sm'
                    ? 'text-lg'
                    : 'text-xl',
                  headerIsDark ? 'text-zinc-100' : 'text-slate-900'
                )}
              >
                {receipt.businessName || 'Your Business Name'}
              </h2>
              {receipt.businessTagline && (
                <p
                  className={cn(
                    'text-xs mt-0.5',
                    headerIsDark ? 'text-zinc-400' : 'text-slate-600'
                  )}
                >
                  {receipt.businessTagline}
                </p>
              )}
              {(receipt.businessPhone || receipt.businessAddress) && (
                <p
                  className={cn(
                    'text-xs mt-1.5 leading-relaxed',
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
                ? 'text-left'
                : 'sm:text-right shrink-0'
            )}
          >
            <p
              className="text-[11px] font-mono font-bold tracking-wider uppercase"
              style={{ color: accent }}
            >
              {receipt.memoTitle || 'Official Receipt'}
            </p>
            <p
              className={cn(
                'text-sm font-mono font-semibold mt-0.5 tabular-nums',
                headerIsDark ? 'text-zinc-100' : 'text-slate-900'
              )}
            >
              {receipt.receiptNumber || 'INV-BD-0001'}
            </p>
            <p
              className={cn(
                'text-xs font-mono mt-0.5 tabular-nums',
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
              className="text-[11px] font-mono font-bold uppercase tracking-wider"
              style={{ color: accent }}
            >
              Billed To / Customer
            </p>
            <p className="text-sm font-semibold mt-1 break-words">
              {receipt.customerName || 'Customer Name'}
            </p>
            {(receipt.customerPhone || receipt.customerEmail) && (
              <p
                className={cn(
                  'text-xs mt-1 break-words tabular-nums',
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
                  'text-xs mt-1 leading-relaxed break-words',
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
              className="text-[11px] font-mono font-bold uppercase tracking-wider"
              style={{ color: accent }}
            >
              Delivery &amp; Payment
            </p>
            <p className="text-sm font-semibold mt-1">
              {ZONE_LABELS[receipt.deliveryZone]}
              {receipt.courierName ? ` · ${receipt.courierName}` : ''}
            </p>
            <p
              className={cn(
                'text-xs mt-1',
                isDark ? 'text-zinc-400' : 'text-slate-600'
              )}
            >
              Method: {receipt.paymentMethod}
            </p>
            {(receipt.pathaoConsignmentId || receipt.pathaoOrderId) && (
              <p
                className={cn(
                  'text-[11px] font-mono mt-1',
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
              className="text-xs font-mono font-bold mt-1.5 tracking-wide"
              style={{ color: accent }}
            >
              STATUS: {STATUS_LABELS[receipt.status]}
            </p>
          </div>
        </div>

        {/* Line Items Table */}
        <div>
          <div
            className="rounded-md px-2 sm:px-3.5 py-2 text-[10px] sm:text-[11px] font-mono font-semibold uppercase tracking-wider text-white grid grid-cols-12 gap-1 sm:gap-2 items-center"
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
                className="px-2 sm:px-3.5 py-2.5 grid grid-cols-12 gap-1 sm:gap-2 items-center text-[11px] sm:text-xs"
              >
                <div className={cn(isThermal ? 'col-span-6' : 'col-span-5 sm:col-span-6', 'min-w-0')}>
                  <p className="font-medium break-words">
                    {item.name || 'Product Item'}
                  </p>
                  <p
                    className={cn(
                      'text-[11px] font-mono mt-0.5',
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
          <div className={cn('space-y-1.5 text-xs', isThermal ? 'w-full' : 'w-full sm:w-72')}>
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
                'pt-2 mt-2 border-t flex items-center justify-between text-sm font-bold',
                isDark ? 'border-zinc-800' : 'border-slate-200'
              )}
            >
              <span style={{ color: accent }}>Grand Total</span>
              <span className="font-mono text-base tabular-nums" style={{ color: accent }}>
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
              'pt-4 border-t text-xs leading-relaxed',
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
