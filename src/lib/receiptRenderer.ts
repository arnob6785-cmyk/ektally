import { CustomerReceiptFormValues } from './validators/schemas';
import { formatMoney, resolveReceiptLogoUrl, triggerBlobDownload } from './utils';

function loadLogoImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.52;
}

function resolveFontStack(textStyle: CustomerReceiptFormValues['textStyle']): string {
  switch (textStyle) {
    case 'classic_serif':
      return 'Georgia, "Times New Roman", serif';
    case 'mono_thermal':
      return '"JetBrains Mono", "Courier New", monospace';
    case 'editorial_display':
      return '"Playfair Display", Georgia, "Times New Roman", serif';
    case 'compact_grotesk':
      return '"Space Grotesk", "Plus Jakarta Sans", system-ui, sans-serif';
    case 'bangla_clean':
      return '"Noto Sans Bengali", "DM Sans", system-ui, sans-serif';
    case 'modern_sans':
    default:
      return '"Plus Jakarta Sans", "DM Sans", system-ui, sans-serif';
  }
}

function computeBarcodePattern(code: string): number[] {
  const safe = (code || 'EKTALLY-PARCEL').trim();
  const bars: number[] = [3, 1, 2, 1, 4];
  for (let i = 0; i < safe.length; i++) {
    const ch = safe.charCodeAt(i);
    bars.push(((ch * 7 + i * 3) % 4) + 1);
    bars.push(((ch * 3 + i * 5) % 3) + 1);
    bars.push(((ch + i * 7) % 3) + 1);
  }
  bars.push(2, 1, 3, 1, 4);
  return bars;
}

function drawCanvasBarcode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  code: string,
  barColor: string
) {
  const pattern = computeBarcodePattern(code);
  const totalUnits = pattern.reduce((a, b) => a + b, 0);
  const unitW = width / Math.max(1, totalUnits);
  let cursor = x;
  ctx.fillStyle = barColor;
  for (let i = 0; i < pattern.length; i++) {
    const w = pattern[i] * unitW;
    if (i % 2 === 0) {
      ctx.fillRect(cursor, y, Math.max(1, w), height);
    }
    cursor += w;
  }
}

async function renderStickerToCanvas(
  receipt: CustomerReceiptFormValues
): Promise<HTMLCanvasElement> {
  const is3x2 = receipt.paperStyle === 'sticker_3x2';
  const isMini58 = receipt.paperStyle === 'thermal_58mm';
  const isDark = receipt.paperStyle === 'dark_luxury';

  const scaleFactor =
    receipt.fontSizeScale === 'sm' ? 0.92 : receipt.fontSizeScale === 'lg' ? 1.1 : 1;
  const sz = (n: number) => Math.round(n * scaleFactor);

  const fontStack = resolveFontStack(receipt.textStyle);
  const monoStack = '"JetBrains Mono", ui-monospace, monospace';

  const bg = isDark ? '#09090b' : '#ffffff';
  const surface = isDark ? '#18181b' : '#f8fafc';
  const border = isDark ? '#3f3f46' : '#0f172a';
  const subtleBorder = isDark ? '#27272a' : '#cbd5e1';
  const ink = isDark ? '#f4f4f5' : '#0f172a';
  const muted = isDark ? '#a1a1aa' : '#475569';
  const accent = /^#[0-9a-fA-F]{6}$/.test(receipt.accentColor)
    ? receipt.accentColor
    : '#16a34a';
  const headerBg = /^#[0-9a-fA-F]{6}$/.test(receipt.headerBgColor)
    ? receipt.headerBgColor
    : isDark
    ? '#121214'
    : '#f8fafc';
  const headerIsDark = isDarkHex(headerBg);
  const headerInk = headerIsDark ? '#f4f4f5' : '#0f172a';
  const headerMuted = headerIsDark ? '#a1a1aa' : '#475569';

  const resolvedLogoSrc = resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark);
  const logoImg =
    receipt.logoType === 'uploaded' ? await loadLogoImage(resolvedLogoSrc) : null;

  const orderIdLabel = receipt.pathaoOrderId?.trim() || receipt.receiptNumber;
  const consignmentLabel = receipt.pathaoConsignmentId?.trim() || receipt.receiptNumber;
  const codAmount =
    receipt.status === 'paid'
      ? 0
      : receipt.dueAmount > 0
      ? receipt.dueAmount
      : receipt.grandTotal;
  const totalQty =
    receipt.itemQuantity ||
    Math.max(
      1,
      receipt.items.reduce((sum, it) => sum + (Number(it.qty) || 1), 0)
    );
  const weightVal = receipt.itemWeight || 0.5;
  const zoneLine = [receipt.recipientZone, receipt.recipientArea, receipt.customerDistrict]
    .filter(Boolean)
    .join(' · ');
  const itemSummary = receipt.items
    .map((it) => `${it.name || 'Item'} ×${it.qty}`)
    .join(', ');

  if (is3x2) {
    // Crisp 3" x 2" compact landscape shipping sticker (900 x 600)
    const width = 900;
    const height = 600;
    const pad = 28;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Outer thick shipping frame
    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, width - 20, height - 20);

    // Header band
    ctx.fillStyle = headerBg;
    ctx.fillRect(12, 12, width - 24, 96);
    ctx.fillStyle = accent;
    ctx.fillRect(12, 12, width - 24, 8);

    // Business Logo + Name
    let headerX = pad;
    if (receipt.logoType === 'uploaded' && logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, 30, 56, 56, 8);
      ctx.clip();
      ctx.drawImage(logoImg, pad, 30, 56, 56);
      ctx.restore();
      headerX += 68;
    } else if (receipt.logoType === 'monogram') {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(pad, 30, 52, 52, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${sz(19)}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        (receipt.logoText || receipt.businessName.slice(0, 2) || 'ET').toUpperCase(),
        pad + 26,
        56
      );
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      headerX += 64;
    }

    ctx.fillStyle = headerInk;
    ctx.font = `700 ${sz(22)}px ${fontStack}`;
    ctx.fillText((receipt.businessName || 'EkTally').slice(0, 28), headerX, 55);
    ctx.fillStyle = headerMuted;
    ctx.font = `500 ${sz(13)}px ${monoStack}`;
    ctx.fillText(
      [receipt.businessPhone, `${totalQty} pcs · ${weightVal} kg`].filter(Boolean).join(' · '),
      headerX,
      80
    );

    // Courier pill on top right
    const courierLabel = (receipt.courierName || 'PATHAO COURIER').toUpperCase();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(width - pad - 240, 32, 240, 48, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${sz(14)}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(courierLabel.slice(0, 22), width - pad - 120, 62);
    ctx.textAlign = 'left';

    // Divider below header
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, 108);
    ctx.lineTo(width - 12, 108);
    ctx.stroke();

    // Left Column: Recipient Info (520px)
    const leftX = pad;
    const leftW = 505;
    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(12)}px ${monoStack}`;
    ctx.fillText('SHIP TO / RECIPIENT', leftX, 140);

    ctx.fillStyle = ink;
    ctx.font = `700 ${sz(25)}px ${fontStack}`;
    ctx.fillText((receipt.customerName || 'Customer Name').slice(0, 28), leftX, 174);

    ctx.fillStyle = ink;
    ctx.font = `700 ${sz(19)}px ${monoStack}`;
    ctx.fillText(receipt.customerPhone || 'No Phone Provided', leftX, 204);

    if (zoneLine) {
      ctx.fillStyle = accent;
      ctx.font = `700 ${sz(14)}px ${fontStack}`;
      ctx.fillText(zoneLine.slice(0, 48), leftX, 232);
    }

    ctx.fillStyle = muted;
    ctx.font = `500 ${sz(14)}px ${fontStack}`;
    const addrLines = wrapText(
      ctx,
      receipt.customerAddress || receipt.customerDistrict || 'Dhaka, Bangladesh',
      leftW
    ).slice(0, 4);
    addrLines.forEach((line, idx) => {
      ctx.fillText(line, leftX, 260 + idx * 22);
    });

    // Items line near bottom left
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(leftX, 378);
    ctx.lineTo(leftX + leftW, 378);
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = `700 ${sz(11)}px ${monoStack}`;
    ctx.fillText('ORDER ITEMS & NOTE', leftX, 402);

    ctx.fillStyle = ink;
    ctx.font = `500 ${sz(14)}px ${fontStack}`;
    const itemLines = wrapText(ctx, itemSummary || 'Packed Goods', leftW).slice(0, 2);
    itemLines.forEach((line, idx) => {
      ctx.fillText(line, leftX, 426 + idx * 20);
    });

    // Vertical Separator
    const splitX = 562;
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(splitX, 108);
    ctx.lineTo(splitX, 476);
    ctx.stroke();

    // Right Column: COD Box + Consignment/Order IDs
    const rightX = splitX + 20;
    const rightW = width - rightX - pad;

    // COD Box
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.roundRect(rightX, 128, rightW, 134, 10);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(12)}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      codAmount > 0 ? 'COD / COLLECT AMOUNT' : 'PREPAID / COD ৳0',
      rightX + rightW / 2,
      154
    );

    ctx.fillStyle = ink;
    ctx.font = `700 ${sz(32)}px ${monoStack}`;
    ctx.fillText(
      formatMoney(codAmount, receipt.currency),
      rightX + rightW / 2,
      200
    );

    ctx.fillStyle = muted;
    ctx.font = `500 ${sz(12)}px ${monoStack}`;
    ctx.fillText(
      `Total: ${formatMoney(receipt.grandTotal, receipt.currency)}`,
      rightX + rightW / 2,
      236
    );
    ctx.textAlign = 'left';

    // Pathao Order & Consignment IDs
    ctx.fillStyle = muted;
    ctx.font = `700 ${sz(11)}px ${monoStack}`;
    ctx.fillText('CONSIGNMENT ID', rightX, 294);
    ctx.fillStyle = ink;
    ctx.font = `700 ${sz(16)}px ${monoStack}`;
    ctx.fillText(consignmentLabel.slice(0, 22), rightX, 318);

    ctx.fillStyle = muted;
    ctx.font = `700 ${sz(11)}px ${monoStack}`;
    ctx.fillText('ORDER / INVOICE ID', rightX, 354);
    ctx.fillStyle = ink;
    ctx.font = `700 ${sz(15)}px ${monoStack}`;
    ctx.fillText(orderIdLabel.slice(0, 22), rightX, 378);

    ctx.fillStyle = muted;
    ctx.font = `500 ${sz(12)}px ${monoStack}`;
    ctx.fillText(`${receipt.issueDate} · ${receipt.paymentMethod}`, rightX, 412);

    // Barcode Footer Strip
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, 476);
    ctx.lineTo(width - 12, 476);
    ctx.stroke();

    drawCanvasBarcode(ctx, pad, 492, width - pad * 2, 54, consignmentLabel, ink);
    ctx.fillStyle = ink;
    ctx.font = `700 ${sz(13)}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${consignmentLabel}  ·  ${orderIdLabel}`, width / 2, 570);
    ctx.textAlign = 'left';

    return canvas;
  }

  // Portrait 4" x 6" / Any-Size Box Shipping Sticker
  const width = isMini58 ? 560 : 800;
  const pad = isMini58 ? 26 : 36;
  const contentWidth = width - pad * 2;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = `500 ${sz(isMini58 ? 14 : 17)}px ${fontStack}`;
  const addressLines = wrapText(
    mCtx,
    [receipt.customerAddress, zoneLine].filter(Boolean).join(', ') || 'Dhaka, Bangladesh',
    contentWidth - 32
  );
  const itemLines = wrapText(mCtx, itemSummary || 'Packed Order Items', contentWidth - 32);

  const headerH = isMini58 ? 115 : 134;
  const barcodeH = 148;
  const codBoxH = 128;
  const recipientH = 148 + addressLines.length * (isMini58 ? 22 : 26);
  const itemsH = 86 + Math.max(1, itemLines.length) * (isMini58 ? 20 : 24);
  const footerH = 72;
  const totalHeight = Math.max(
    isMini58 ? 820 : 1200,
    pad * 2 + headerH + barcodeH + codBoxH + recipientH + itemsH + footerH
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Outer Label Border
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, width - 24, totalHeight - 24);

  // Header Band
  ctx.fillStyle = headerBg;
  ctx.fillRect(14, 14, width - 28, headerH);
  ctx.fillStyle = accent;
  ctx.fillRect(14, 14, width - 28, 10);

  let hx = pad;
  if (receipt.logoType === 'uploaded' && logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, 38, 60, 60, 8);
    ctx.clip();
    ctx.drawImage(logoImg, pad, 38, 60, 60);
    ctx.restore();
    hx += 72;
  } else if (receipt.logoType === 'monogram') {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(pad, 38, 56, 56, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${sz(20)}px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      (receipt.logoText || receipt.businessName.slice(0, 2) || 'ET').toUpperCase(),
      pad + 28,
      66
    );
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    hx += 68;
  }

  ctx.fillStyle = headerInk;
  ctx.font = `700 ${sz(isMini58 ? 20 : 25)}px ${fontStack}`;
  ctx.fillText((receipt.businessName || 'EkTally').slice(0, 24), hx, 62);

  ctx.fillStyle = headerMuted;
  ctx.font = `500 ${sz(isMini58 ? 12 : 14)}px ${monoStack}`;
  ctx.fillText(
    [receipt.businessPhone, receipt.issueDate].filter(Boolean).join(' · '),
    hx,
    88
  );

  ctx.fillStyle = accent;
  ctx.font = `700 ${sz(isMini58 ? 11 : 13)}px ${monoStack}`;
  ctx.fillText(
    `${(receipt.courierName || 'PATHAO COURIER').toUpperCase()} · ${totalQty} PCS · ${weightVal} KG`,
    hx,
    114
  );

  let y = 14 + headerH;
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(14, y);
  ctx.lineTo(width - 14, y);
  ctx.stroke();

  // Barcode + Pathao IDs section
  y += 20;
  drawCanvasBarcode(ctx, pad, y, contentWidth, 62, consignmentLabel, ink);
  y += 82;

  ctx.fillStyle = ink;
  ctx.font = `700 ${sz(isMini58 ? 14 : 18)}px ${monoStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(`CN: ${consignmentLabel}`, width / 2, y);
  y += 24;
  ctx.fillStyle = muted;
  ctx.font = `600 ${sz(isMini58 ? 12 : 14)}px ${monoStack}`;
  ctx.fillText(`Order ID: ${orderIdLabel}`, width / 2, y);
  ctx.textAlign = 'left';

  y += 20;

  // Prominent COD / Total Amount Card
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(pad, y, contentWidth, codBoxH, 10);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = `700 ${sz(isMini58 ? 12 : 13)}px ${monoStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    codAmount > 0 ? 'COLLECT AMOUNT (COD)' : 'PAID IN FULL (COD ৳0)',
    width / 2,
    y + 30
  );

  ctx.fillStyle = ink;
  ctx.font = `700 ${sz(isMini58 ? 32 : 40)}px ${monoStack}`;
  ctx.fillText(formatMoney(codAmount, receipt.currency), width / 2, y + 78);

  ctx.fillStyle = muted;
  ctx.font = `500 ${sz(isMini58 ? 12 : 14)}px ${monoStack}`;
  ctx.fillText(
    `Order Total: ${formatMoney(receipt.grandTotal, receipt.currency)}  ·  Paid: ${formatMoney(receipt.paidAmount, receipt.currency)}`,
    width / 2,
    y + 108
  );
  ctx.textAlign = 'left';

  y += codBoxH + 22;

  // Ship To / Customer Block
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(pad, y, contentWidth, recipientH - 12, 10);
  ctx.fill();
  ctx.strokeStyle = subtleBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let ry = y + 28;
  ctx.fillStyle = accent;
  ctx.font = `700 ${sz(12)}px ${monoStack}`;
  ctx.fillText('SHIP TO / RECIPIENT', pad + 18, ry);
  ry += 32;

  ctx.fillStyle = ink;
  ctx.font = `700 ${sz(isMini58 ? 21 : 26)}px ${fontStack}`;
  ctx.fillText((receipt.customerName || 'Customer Name').slice(0, 32), pad + 18, ry);
  ry += 30;

  ctx.fillStyle = ink;
  ctx.font = `700 ${sz(isMini58 ? 17 : 21)}px ${monoStack}`;
  ctx.fillText(receipt.customerPhone || 'No Phone', pad + 18, ry);
  ry += 28;

  ctx.fillStyle = muted;
  ctx.font = `500 ${sz(isMini58 ? 14 : 17)}px ${fontStack}`;
  addressLines.forEach((line) => {
    ctx.fillText(line, pad + 18, ry);
    ry += isMini58 ? 22 : 26;
  });

  y += recipientH + 12;

  // Packed Items Summary
  ctx.strokeStyle = subtleBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();

  y += 26;
  ctx.fillStyle = accent;
  ctx.font = `700 ${sz(12)}px ${monoStack}`;
  ctx.fillText(`PACKED ITEMS (${totalQty} PCS · ${weightVal} KG)`, pad, y);
  y += 26;

  ctx.fillStyle = ink;
  ctx.font = `500 ${sz(isMini58 ? 13 : 16)}px ${fontStack}`;
  itemLines.forEach((line) => {
    ctx.fillText(line, pad, y);
    y += isMini58 ? 20 : 24;
  });

  // Footer
  ctx.fillStyle = muted;
  ctx.font = `400 ${sz(isMini58 ? 11 : 13)}px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    (receipt.businessAddress || receipt.footerNote || 'Thank you for shopping with us!').slice(0, 68),
    width / 2,
    totalHeight - 32
  );
  ctx.textAlign = 'left';

  return canvas;
}

async function renderReceiptToCanvas(
  receipt: CustomerReceiptFormValues
): Promise<HTMLCanvasElement> {
  const isStickerMode =
    Boolean(receipt.isCourierSticker) ||
    receipt.paperStyle === 'sticker_4x6' ||
    receipt.paperStyle === 'sticker_3x2';
  if (isStickerMode) {
    return renderStickerToCanvas(receipt);
  }

  const isThermal =
    receipt.paperStyle === 'pos_thermal' || receipt.paperStyle === 'thermal_58mm';
  const isMini58 = receipt.paperStyle === 'thermal_58mm';
  const isA5 = receipt.paperStyle === 'a5_half';
  const isDark = receipt.paperStyle === 'dark_luxury';

  const scaleFactor =
    receipt.fontSizeScale === 'sm' ? 0.92 : receipt.fontSizeScale === 'lg' ? 1.12 : 1;
  const sz = (n: number) => Math.round(n * scaleFactor);

  const width = isMini58 ? 560 : isThermal ? 720 : isA5 ? 900 : 1120;
  const pad = isMini58 ? 30 : isThermal ? 44 : isA5 ? 52 : 68;
  const contentWidth = width - pad * 2;

  const fontStack = resolveFontStack(receipt.textStyle);
  const monoStack = '"JetBrains Mono", ui-monospace, monospace';

  const bg = isDark ? '#09090b' : '#ffffff';
  const surface = isDark ? '#18181b' : '#f8fafc';
  const border = isDark ? '#27272a' : '#e2e8f0';
  const ink = isDark ? '#f4f4f5' : '#0f172a';
  const muted = isDark ? '#a1a1aa' : '#64748b';
  const accent = /^#[0-9a-fA-F]{6}$/.test(receipt.accentColor)
    ? receipt.accentColor
    : '#16a34a';
  const headerBg = /^#[0-9a-fA-F]{6}$/.test(receipt.headerBgColor)
    ? receipt.headerBgColor
    : isDark
    ? '#121214'
    : '#f8fafc';

  const headerIsDark = isDarkHex(headerBg);
  const headerInk = headerIsDark ? '#f4f4f5' : '#0f172a';
  const headerMuted = headerIsDark ? '#a1a1aa' : '#475569';

  const logoSizePx =
    receipt.logoSize === 'sm' ? 52 : receipt.logoSize === 'lg' ? 88 : 68;

  const resolvedLogoSrc = resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark);
  const logoImg =
    receipt.logoType === 'uploaded' ? await loadLogoImage(resolvedLogoSrc) : null;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = `${sz(15)}px ${fontStack}`;

  const footerLines = wrapText(mCtx, receipt.footerNote, contentWidth);
  const addressLines = wrapText(
    mCtx,
    [receipt.customerAddress, receipt.recipientArea, receipt.recipientZone, receipt.customerDistrict]
      .filter(Boolean)
      .join(', '),
    isThermal ? contentWidth - 40 : contentWidth * 0.46
  );

  const isCenteredHeader = receipt.logoPosition === 'center' || isThermal;
  const headerHeight = isCenteredHeader
    ? (receipt.logoType !== 'minimal_text' ? logoSizePx + 18 : 0) + 195
    : Math.max(185, logoSizePx + 110);
  const hasPathaoIds = Boolean(receipt.pathaoConsignmentId || receipt.pathaoOrderId);
  const customerHeight = isThermal
    ? 190 + addressLines.length * 24 + (hasPathaoIds ? 38 : 0)
    : Math.max(hasPathaoIds ? 185 : 155, 118 + addressLines.length * 24);
  const tableHeaderHeight = 46;
  const rowHeight = isThermal ? 58 : 54;
  const itemsHeight = receipt.items.length * rowHeight;
  const totalsHeight = 240;
  const footerHeight = 96 + footerLines.length * 24;

  const totalHeight =
    pad * 2 +
    headerHeight +
    customerHeight +
    tableHeaderHeight +
    itemsHeight +
    totalsHeight +
    footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  ctx.fillStyle = headerBg;
  ctx.fillRect(0, 0, width, headerHeight + 18);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, 10);

  let y = 34;

  const uploadedLogoWidth =
    receipt.logoType === 'uploaded' && logoImg
      ? Math.min(
          Math.round(logoSizePx * 2.4),
          Math.max(
            logoSizePx,
            Math.round(logoSizePx * (logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight)))
          )
        )
      : logoSizePx;

  const drawLogoAt = (lx: number, ly: number) => {
    if (receipt.logoType === 'uploaded' && logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(lx, ly, uploadedLogoWidth, logoSizePx, 10);
      ctx.clip();
      ctx.drawImage(logoImg, lx, ly, uploadedLogoWidth, logoSizePx);
      ctx.restore();
    } else if (receipt.logoType === 'monogram') {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(lx, ly, logoSizePx, logoSizePx, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(logoSizePx * 0.36)}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const mono = (receipt.logoText || receipt.businessName.slice(0, 2) || 'BD').toUpperCase();
      ctx.fillText(mono, lx + logoSizePx / 2, ly + logoSizePx / 2 + 1);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  };

  const memoTitle = (receipt.memoTitle || 'OFFICIAL RECEIPT').toUpperCase();
  const dateTimeStr = [receipt.issueDate, receipt.issueTime].filter(Boolean).join(' · ');

  if (receipt.logoPosition === 'center' && !isThermal) {
    let cy = y;
    if (receipt.logoType !== 'minimal_text') {
      drawLogoAt(width / 2 - uploadedLogoWidth / 2, cy);
      cy += logoSizePx + 18;
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = headerInk;
    ctx.font = `700 ${sz(28)}px ${fontStack}`;
    ctx.fillText(receipt.businessName, width / 2, cy + 20);

    if (receipt.businessTagline) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(15)}px ${fontStack}`;
      ctx.fillText(receipt.businessTagline, width / 2, cy + 44);
    }

    const bizContact = [receipt.businessPhone, receipt.businessAddress].filter(Boolean).join(' · ');
    if (bizContact) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(13)}px ${fontStack}`;
      ctx.fillText(bizContact, width / 2, cy + 66);
    }

    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(13)}px ${monoStack}`;
    ctx.fillText(
      `${memoTitle} · #${receipt.receiptNumber} · ${dateTimeStr}`,
      width / 2,
      cy + 94
    );
    ctx.textAlign = 'left';
  } else {
    let textStartX = pad;
    if (receipt.logoType !== 'minimal_text') {
      drawLogoAt(pad, y);
      if (!isThermal) {
        textStartX = pad + uploadedLogoWidth + 18;
      }
    }

    const textYOffset = isThermal && receipt.logoType !== 'minimal_text' ? logoSizePx + 16 : 0;

    ctx.fillStyle = headerInk;
    ctx.font = `700 ${sz(isMini58 ? 21 : isThermal ? 25 : 29)}px ${fontStack}`;
    ctx.fillText(receipt.businessName, textStartX, y + textYOffset + 24);

    if (receipt.businessTagline) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(14)}px ${fontStack}`;
      ctx.fillText(receipt.businessTagline, textStartX, y + textYOffset + 48);
    }

    const bizContact = [receipt.businessPhone, receipt.businessAddress].filter(Boolean).join(' · ');
    if (bizContact) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(13)}px ${fontStack}`;
      ctx.fillText(bizContact, textStartX, y + textYOffset + 70);
    }

    if (!isThermal) {
      ctx.textAlign = 'right';
      ctx.fillStyle = accent;
      ctx.font = `700 ${sz(13)}px ${monoStack}`;
      ctx.fillText(memoTitle, width - pad, y + 18);

      ctx.fillStyle = headerInk;
      ctx.font = `600 ${sz(19)}px ${monoStack}`;
      ctx.fillText(receipt.receiptNumber, width - pad, y + 46);

      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(13)}px ${monoStack}`;
      ctx.fillText(`Issued: ${dateTimeStr}`, width - pad, y + 70);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = accent;
      ctx.font = `700 ${sz(13)}px ${monoStack}`;
      ctx.fillText(`${memoTitle} # ${receipt.receiptNumber}`, pad, y + textYOffset + 102);
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(12)}px ${monoStack}`;
      ctx.fillText(`${dateTimeStr} · ${receipt.paymentMethod}`, pad, y + textYOffset + 124);
    }
  }

  y = headerHeight + 18;

  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(width, y);
  ctx.stroke();

  y += 28;

  // Customer & Delivery Block
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(pad, y, contentWidth, customerHeight - 28, 10);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.stroke();

  const innerY = y + 26;
  ctx.fillStyle = accent;
  ctx.font = `700 ${sz(12)}px ${monoStack}`;
  ctx.fillText('BILLED TO / CUSTOMER', pad + 20, innerY);

  ctx.fillStyle = ink;
  ctx.font = `600 ${sz(18)}px ${fontStack}`;
  ctx.fillText(receipt.customerName, pad + 20, innerY + 28);

  ctx.fillStyle = muted;
  ctx.font = `400 ${sz(14)}px ${fontStack}`;
  const custMeta = [receipt.customerPhone, receipt.customerEmail].filter(Boolean).join(' · ');
  if (custMeta) {
    ctx.fillText(custMeta, pad + 20, innerY + 52);
  }

  addressLines.forEach((line, idx) => {
    ctx.fillText(line, pad + 20, innerY + 76 + idx * 22);
  });

  if (!isThermal) {
    const rightX = width - pad - 20;
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(12)}px ${monoStack}`;
    ctx.fillText('DELIVERY & PAYMENT', rightX, innerY);

    ctx.fillStyle = ink;
    ctx.font = `600 ${sz(16)}px ${fontStack}`;
    const zoneLabel =
      receipt.deliveryZone === 'inside_dhaka'
        ? 'Inside Dhaka'
        : receipt.deliveryZone === 'outside_dhaka'
        ? 'Outside Dhaka'
        : 'Store Pickup';
    ctx.fillText(
      `${zoneLabel}${receipt.courierName ? ` · ${receipt.courierName}` : ''}`,
      rightX,
      innerY + 28
    );

    ctx.fillStyle = muted;
    ctx.font = `400 ${sz(14)}px ${fontStack}`;
    ctx.fillText(`Method: ${receipt.paymentMethod}`, rightX, innerY + 52);

    let extraY = innerY + 76;
    if (receipt.pathaoConsignmentId || receipt.pathaoOrderId) {
      ctx.fillStyle = muted;
      ctx.font = `500 ${sz(12)}px ${monoStack}`;
      ctx.fillText(
        [
          receipt.pathaoConsignmentId ? `CN: ${receipt.pathaoConsignmentId}` : '',
          receipt.pathaoOrderId ? `Order: ${receipt.pathaoOrderId}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        rightX,
        extraY
      );
      extraY += 22;
    }

    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(14)}px ${monoStack}`;
    ctx.fillText(`STATUS: ${receipt.status.toUpperCase()}`, rightX, extraY);
    ctx.textAlign = 'left';
  } else if (hasPathaoIds) {
    ctx.fillStyle = accent;
    ctx.font = `600 ${sz(12)}px ${monoStack}`;
    ctx.fillText(
      [
        receipt.pathaoConsignmentId ? `CN: ${receipt.pathaoConsignmentId}` : '',
        receipt.pathaoOrderId ? `Order: ${receipt.pathaoOrderId}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      pad + 20,
      innerY + 86 + addressLines.length * 22
    );
  }

  y += customerHeight;

  // Items Table Header
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(pad, y, contentWidth, tableHeaderHeight, 8);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${sz(13)}px ${monoStack}`;
  ctx.fillText('ITEM / DESCRIPTION', pad + 16, y + 28);
  if (!isThermal) {
    ctx.textAlign = 'right';
    ctx.fillText('QTY', width - pad - (isA5 ? 220 : 280), y + 28);
    ctx.fillText('UNIT PRICE', width - pad - (isA5 ? 115 : 150), y + 28);
    ctx.fillText('TOTAL', width - pad - 16, y + 28);
    ctx.textAlign = 'left';
  } else {
    ctx.textAlign = 'right';
    ctx.fillText('QTY × PRICE', width - pad - (isMini58 ? 95 : 135), y + 28);
    ctx.fillText('TOTAL', width - pad - 16, y + 28);
    ctx.textAlign = 'left';
  }

  y += tableHeaderHeight;

  receipt.items.forEach((item, idx) => {
    const rowTop = y + idx * rowHeight;
    if (idx > 0) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, rowTop);
      ctx.lineTo(width - pad, rowTop);
      ctx.stroke();
    }

    ctx.fillStyle = ink;
    ctx.font = `600 ${sz(15)}px ${fontStack}`;
    ctx.fillText(
      item.name.slice(0, isMini58 ? 20 : isThermal ? 28 : 44),
      pad + 16,
      rowTop + 24
    );
    if (item.sku) {
      ctx.fillStyle = muted;
      ctx.font = `400 ${sz(12)}px ${monoStack}`;
      ctx.fillText(`SKU: ${item.sku}`, pad + 16, rowTop + 43);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = muted;
    ctx.font = `400 ${sz(14)}px ${monoStack}`;
    if (!isThermal) {
      ctx.fillText(String(item.qty), width - pad - (isA5 ? 220 : 280), rowTop + 31);
      ctx.fillText(
        formatMoney(item.unitPrice, receipt.currency),
        width - pad - (isA5 ? 115 : 150),
        rowTop + 31
      );
    } else {
      ctx.fillText(
        `${item.qty} × ${formatMoney(item.unitPrice, receipt.currency)}`,
        width - pad - (isMini58 ? 95 : 135),
        rowTop + 31
      );
    }

    ctx.fillStyle = ink;
    ctx.font = `600 ${sz(15)}px ${monoStack}`;
    ctx.fillText(formatMoney(item.total, receipt.currency), width - pad - 16, rowTop + 31);
    ctx.textAlign = 'left';
  });

  y += itemsHeight + 24;

  const totalsWidth = isThermal ? contentWidth : 380;
  const totalsX = width - pad - totalsWidth;

  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(totalsX, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();

  y += 26;
  const drawTotalRow = (label: string, val: string, bold = false, highlight = false) => {
    ctx.fillStyle = highlight ? accent : bold ? ink : muted;
    ctx.font = `${bold ? '700' : '400'} ${sz(bold ? 18 : 14)}px ${fontStack}`;
    ctx.fillText(label, totalsX, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = highlight ? accent : ink;
    ctx.font = `${bold ? '700' : '500'} ${sz(bold ? 20 : 15)}px ${monoStack}`;
    ctx.fillText(val, width - pad, y);
    ctx.textAlign = 'left';
    y += bold ? 32 : 26;
  };

  drawTotalRow('Subtotal', formatMoney(receipt.subtotal, receipt.currency));
  if (receipt.deliveryCharge > 0) {
    drawTotalRow('Delivery Charge', formatMoney(receipt.deliveryCharge, receipt.currency));
  }
  if (receipt.discountAmount > 0) {
    drawTotalRow('Discount', `-${formatMoney(receipt.discountAmount, receipt.currency)}`);
  }
  if (receipt.vatPercent > 0) {
    drawTotalRow(
      `VAT (${receipt.vatPercent}%)`,
      formatMoney(receipt.vatAmount, receipt.currency)
    );
  }

  y += 4;
  drawTotalRow('Grand Total', formatMoney(receipt.grandTotal, receipt.currency), true, true);
  drawTotalRow('Paid Amount', formatMoney(receipt.paidAmount, receipt.currency));
  drawTotalRow('Balance Due', formatMoney(receipt.dueAmount, receipt.currency), true, false);

  y += 28;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();

  y += 28;
  ctx.fillStyle = muted;
  ctx.font = `400 ${sz(14)}px ${fontStack}`;
  footerLines.forEach((line) => {
    ctx.fillText(line, pad, y);
    y += 22;
  });

  return canvas;
}

export async function downloadReceiptAsPng(
  receipt: CustomerReceiptFormValues
): Promise<void> {
  const canvas = await renderReceiptToCanvas(receipt);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (blob) {
    triggerBlobDownload(blob, `${receipt.receiptNumber}.png`);
    return;
  }
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${receipt.receiptNumber}.png`;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }, 15000);
}

export async function downloadReceiptAsPdf(
  receipt: CustomerReceiptFormValues
): Promise<void> {
  const [{ jsPDF }, canvas] = await Promise.all([
    import('jspdf'),
    renderReceiptToCanvas(receipt),
  ]);
  const dataUrl = canvas.toDataURL('image/png');

  if (receipt.paperStyle === 'pos_thermal' || receipt.paperStyle === 'thermal_58mm') {
    const mmWidth = receipt.paperStyle === 'thermal_58mm' ? 58 : 80;
    const mmHeight = Math.max(95, Math.round(mmWidth * (canvas.height / canvas.width)));
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [mmWidth, mmHeight],
    });
    pdf.addImage(dataUrl, 'PNG', 0, 0, mmWidth, mmHeight, undefined, 'FAST');
    triggerBlobDownload(pdf.output('blob'), `${receipt.receiptNumber}.pdf`);
    return;
  }

  if (receipt.paperStyle === 'sticker_4x6') {
    const mmWidth = 101.6;
    const mmHeight = Math.max(152.4, Math.round(mmWidth * (canvas.height / canvas.width)));
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [mmWidth, mmHeight],
    });
    pdf.addImage(dataUrl, 'PNG', 0, 0, mmWidth, mmHeight, undefined, 'FAST');
    triggerBlobDownload(pdf.output('blob'), `${receipt.receiptNumber}.pdf`);
    return;
  }

  if (receipt.paperStyle === 'sticker_3x2') {
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [76.2, 50.8],
    });
    pdf.addImage(dataUrl, 'PNG', 0, 0, 76.2, 50.8, undefined, 'FAST');
    triggerBlobDownload(pdf.output('blob'), `${receipt.receiptNumber}.pdf`);
    return;
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: receipt.paperStyle === 'a5_half' ? 'a5' : 'a4',
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = receipt.paperStyle === 'a5_half' ? 5 : 8;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;

  const imgRatio = canvas.width / canvas.height;
  let renderW = maxW;
  let renderH = renderW / imgRatio;
  if (renderH > maxH) {
    renderH = maxH;
    renderW = renderH * imgRatio;
  }
  const offsetX = (pageWidth - renderW) / 2;
  pdf.addImage(dataUrl, 'PNG', offsetX, margin, renderW, renderH, undefined, 'FAST');
  triggerBlobDownload(pdf.output('blob'), `${receipt.receiptNumber}.pdf`);
}
