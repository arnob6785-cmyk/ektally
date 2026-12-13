import { CustomerReceiptFormValues } from './validators/schemas';
import { encodeCode128Bars } from './barcode';
import {
  resolveFontScaleFactor,
  resolveLogoScaleFactor,
} from './receiptSizing';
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

function drawCanvasBarcode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  code: string
) {
  const encoded = encodeCode128Bars(code, 10);
  // Crisp white rounded card with subtle slate border matching ReceiptPreview BarcodeStrip
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 6);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerPadX = 8;
  const innerPadY = 4;
  const innerW = Math.max(20, width - innerPadX * 2);
  const innerH = Math.max(10, height - innerPadY * 2);
  const unitW = innerW / Math.max(1, encoded.totalWidth);

  ctx.fillStyle = '#09090b';
  for (const rect of encoded.rects) {
    const rx = x + innerPadX + rect.x * unitW;
    const rw = rect.w * unitW;
    ctx.fillRect(rx, y + innerPadY, Math.max(0.8, rw), innerH);
  }
  ctx.restore();
}

function measureBrandLogoBox(
  receipt: CustomerReceiptFormValues,
  logoImg: HTMLImageElement | null,
  targetHeightPx: number,
  maxWidthPx: number
): { width: number; height: number } {
  if (receipt.logoType === 'minimal_text') return { width: 0, height: 0 };
  if (receipt.logoType === 'uploaded' && logoImg) {
    const ratio = logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight);
    let drawH = targetHeightPx;
    let drawW = Math.round(drawH * ratio);
    if (drawW > maxWidthPx) {
      drawW = maxWidthPx;
      drawH = Math.max(16, Math.round(drawW / Math.max(0.1, ratio)));
    }
    return { width: Math.max(16, drawW), height: drawH };
  }
  if (receipt.logoType === 'monogram') {
    return { width: targetHeightPx, height: targetHeightPx };
  }
  return { width: 0, height: 0 };
}

function drawBrandLogoBox(
  ctx: CanvasRenderingContext2D,
  lx: number,
  ly: number,
  heightPx: number,
  widthPx: number,
  receipt: CustomerReceiptFormValues,
  logoImg: HTMLImageElement | null,
  accent: string,
  fontStack: string,
  skipRoundClip = false
) {
  if (receipt.logoType === 'uploaded' && logoImg && widthPx > 0 && heightPx > 0) {
    ctx.save();
    if (!skipRoundClip) {
      ctx.beginPath();
      ctx.roundRect(lx, ly, widthPx, heightPx, 8);
      ctx.clip();
    }
    ctx.drawImage(logoImg, lx, ly, widthPx, heightPx);
    ctx.restore();
  } else if (receipt.logoType === 'monogram') {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(lx, ly, heightPx, heightPx, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.max(11, Math.round(heightPx * 0.36))}px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const mono = (
      receipt.logoText ||
      receipt.businessName.slice(0, 2) ||
      'BD'
    ).toUpperCase();
    ctx.fillText(mono, lx + heightPx / 2, ly + heightPx / 2 + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}

function getTextOnlyCourierLabel(courierName: string): string {
  const raw = (courierName || 'Pathao Courier').trim();
  if (/pathao/i.test(raw)) return 'PATHAO';
  const cleaned = raw.replace(/\s*courier$/i, '').trim();
  return (cleaned || 'COURIER').toUpperCase();
}

// Text-only solid colored courier badge (e.g. PATHAO inside accent colored box)
function drawTextCourierBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  courierName: string,
  accent: string,
  monoStack: string,
  fontSizePx?: number
) {
  const label = getTextOnlyCourierLabel(courierName).slice(0, 14);
  ctx.save();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 6);
  ctx.fill();

  const fontSize = fontSizePx ?? Math.max(12, Math.round(height * 0.48));
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${fontSize}px ${monoStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + width / 2, y + height / 2 + 1);
  ctx.restore();
}

function drawInlinePrefixLines(
  ctx: CanvasRenderingContext2D,
  prefix: string,
  bodyText: string,
  x: number,
  firstBaselineY: number,
  maxWidth: number,
  lineHeight: number,
  prefixFont: string,
  prefixColor: string,
  bodyFont: string,
  bodyColor: string,
  maxLines = 2
): number {
  ctx.font = prefixFont;
  const prefixW = ctx.measureText(prefix).width;
  ctx.fillStyle = prefixColor;
  ctx.fillText(prefix, x, firstBaselineY);

  ctx.font = bodyFont;
  ctx.fillStyle = bodyColor;
  const words = (bodyText || 'Packed Goods').split(/\s+/).filter(Boolean);
  const firstLineAvail = Math.max(40, maxWidth - prefixW);

  let line1 = '';
  let idx = 0;
  while (idx < words.length) {
    const test = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (ctx.measureText(test).width > firstLineAvail && line1) break;
    line1 = test;
    idx++;
  }
  ctx.fillText(line1, x + prefixW, firstBaselineY);

  let renderedLines = 1;
  if (idx < words.length && maxLines > 1) {
    const remainingText = words.slice(idx).join(' ');
    const extraLines = wrapText(ctx, remainingText, maxWidth).slice(0, maxLines - 1);
    extraLines.forEach((line, i) => {
      ctx.fillText(line, x, firstBaselineY + (i + 1) * lineHeight);
    });
    renderedLines += extraLines.length;
  }
  return renderedLines;
}

async function renderStickerToCanvas(
  receipt: CustomerReceiptFormValues
): Promise<HTMLCanvasElement> {
  const is2x3 = receipt.paperStyle === 'sticker_2x3';
  const is3x2 = receipt.paperStyle === 'sticker_3x2';
  const isMini58 = receipt.paperStyle === 'thermal_58mm';
  const isDark = receipt.paperStyle === 'dark_luxury';

  const scaleFactor = resolveFontScaleFactor(receipt.fontSizeScale);
  const logoScale = resolveLogoScaleFactor(receipt.logoSize);
  const isDenseFont = scaleFactor > 1.15;
  const logoPos = receipt.logoPosition || 'left';

  const fontStack = resolveFontStack(receipt.textStyle);
  const monoStack = '"JetBrains Mono", ui-monospace, monospace';

  const bg = isDark ? '#09090b' : '#ffffff';
  const surface = isDark ? '#18181b' : '#f8fafc';
  const border = isDark ? '#52525b' : '#0f172a';
  const subtleBorder = isDark ? '#27272a' : '#e2e8f0';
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
  const headerMuted = headerIsDark ? '#d4d4d8' : '#334155';

  const resolvedLogoSrc = resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark);
  const logoImg =
    receipt.logoType === 'uploaded' ? await loadLogoImage(resolvedLogoSrc) : null;
  const hasVisibleLogo =
    (receipt.logoType === 'uploaded' && Boolean(logoImg)) ||
    receipt.logoType === 'monogram';
  const trimmedBizName = (receipt.businessName || '').trim();
  const trimmedBizPhone = (receipt.businessPhone || '').trim();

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
    .map((it) => `${it.name || 'Item'}×${it.qty}`)
    .join(', ');
  const itemSummarySpaced = receipt.items
    .map((it) => `${it.name || 'Item'} ×${it.qty}`)
    .join(', ');

  if (is2x3) {
    // Fixed 50x75mm / 2" x 3" Portrait Thermal Sticker (always 600 x 900 px = exact 1.875x of 320x480 preview)
    const width = 600;
    const height = 900;
    const S = 600 / 320; // 1.875
    const effFontScale = Math.min(1.38, 0.86 * scaleFactor);
    const padX = isDenseFont ? Math.round(8 * S) : Math.round(10 * S);
    const contentW = width - padX * 2 - 8;
    const innerLeft = 4 + padX;
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d')!;

    const baseLogoTargetH = Math.max(20, Math.round((isDenseFont ? 26 : 30) * logoScale * S));
    const maxLogoW = Math.max(40, Math.round(84 * logoScale * S));
    const logoBox = measureBrandLogoBox(receipt, logoImg, baseLogoTargetH, maxLogoW);
    const hasLogo = logoBox.width > 0;

    const courierText = getTextOnlyCourierLabel(receipt.courierName || 'Pathao Courier');

    const compute2x3Metrics = (scaleMul: number) => {
      const rootPx = 14 * effFontScale * S * scaleMul;
      const em = (m: number) => Math.max(8, Math.round(rootPx * m));

      const bizTitleSize = em(0.95);
      const bizPhoneSize = em(0.72);
      const showBizTitle = Boolean(trimmedBizName || !hasLogo);
      const textStackH =
        (showBizTitle ? Math.round(bizTitleSize * 1.18) : 0) +
        (trimmedBizPhone ? Math.round(bizPhoneSize * 1.2) : 0);

      const badgeFontSize = em(0.74);
      mCtx.font = `700 ${badgeFontSize}px ${monoStack}`;
      const badgeW = Math.max(108, Math.round(mCtx.measureText(courierText).width + 32));
      const badgeH = Math.max(28, Math.round(badgeFontSize * 1.35 + 10));
      const qtySize = em(0.68);
      const rightStackH = badgeH + 5 + qtySize;

      const headerPadY = isDenseFont ? Math.round(6 * S) : Math.round(8 * S);
      const headerContentH =
        logoPos === 'center'
          ? (hasLogo ? logoBox.height + (textStackH > 0 ? 8 : 0) : 0) +
            textStackH +
            10 +
            rightStackH
          : Math.max(hasLogo ? logoBox.height : 0, textStackH, rightStackH);
      const headerH = headerPadY * 2 + headerContentH;

      const codLabelSize = em(0.68);
      const codAmountSize = em(1.9);
      const codSubSize = em(0.68);
      const codPadY = isDenseFont ? Math.round(5 * S) : Math.round(7 * S);
      const codBoxH =
        codPadY * 2 + codLabelSize + 6 + codAmountSize + 6 + Math.round(codSubSize * 1.2);

      const shipPadY = isDenseFont ? Math.round(5 * S) : Math.round(7 * S);
      const addrSize = em(0.76);
      const addrLineH = Math.round(addrSize * 1.25);
      mCtx.font = `400 ${addrSize}px ${fontStack}`;
      const addrLines = wrapText(
        mCtx,
        receipt.customerAddress || receipt.customerDistrict || '',
        contentW - Math.round(16 * S)
      ).slice(0, 2);

      const shipHeaderSize = em(0.65);
      const shipDateSize = em(0.68);
      const nameSize = em(1.0);
      const phoneSize = em(0.92);
      const locSize = em(0.76);
      const shipBoxH =
        shipPadY * 2 +
        Math.max(shipHeaderSize, shipDateSize) +
        6 +
        Math.round(nameSize * 1.2) +
        4 +
        Math.round(phoneSize * 1.2) +
        (zoneLine ? 4 + Math.round(locSize * 1.22) : 0) +
        (addrLines.length > 0 ? 4 + addrLines.length * addrLineH : 0);

      const itemPrefixSize = em(0.72);
      const itemBodySize = em(0.76);
      const itemLineH = Math.round(itemBodySize * 1.25);
      mCtx.font = `700 ${itemPrefixSize}px ${monoStack}`;
      const prefixW = mCtx.measureText('ITEMS: ').width;
      mCtx.font = `400 ${itemBodySize}px ${fontStack}`;
      const itemWords = (itemSummary || 'Item×1').split(/\s+/).filter(Boolean);
      let firstLine = '';
      let wIdx = 0;
      while (wIdx < itemWords.length) {
        const test = firstLine ? `${firstLine} ${itemWords[wIdx]}` : itemWords[wIdx];
        if (mCtx.measureText(test).width > Math.max(40, contentW - 8 - prefixW) && firstLine) break;
        firstLine = test;
        wIdx++;
      }
      const hasSecondItemLine = wIdx < itemWords.length;
      const itemsBlockH = (hasSecondItemLine ? 2 : 1) * itemLineH + 4;

      const barH = Math.round((isDenseFont ? 40 : 48) * S) + 8;
      const cnSize = em(1.22);
      const orderSubSize = em(0.7);
      const showOrderSub = Boolean(orderIdLabel && orderIdLabel !== consignmentLabel);
      const barcodeBlockH =
        10 +
        barH +
        8 +
        Math.round(cnSize * 1.18) +
        (showOrderSub ? 4 + orderSubSize : 0) +
        6;

      const topStripeH = Math.round(6 * S);
      const fixedUsedH =
        4 +
        topStripeH +
        headerH +
        2 +
        padX +
        codBoxH +
        shipBoxH +
        itemsBlockH +
        barcodeBlockH +
        padX +
        4;

      return {
        em,
        topStripeH,
        headerPadY,
        headerH,
        bizTitleSize,
        bizPhoneSize,
        showBizTitle,
        textStackH,
        badgeFontSize,
        badgeW,
        badgeH,
        qtySize,
        codLabelSize,
        codAmountSize,
        codSubSize,
        codPadY,
        codBoxH,
        shipBoxH,
        shipPadY,
        shipHeaderSize,
        shipDateSize,
        nameSize,
        phoneSize,
        locSize,
        addrSize,
        addrLineH,
        addrLines,
        itemPrefixSize,
        itemBodySize,
        itemLineH,
        itemsBlockH,
        barH,
        cnSize,
        orderSubSize,
        showOrderSub,
        barcodeBlockH,
        fixedUsedH,
      };
    };

    let m = compute2x3Metrics(1);
    const minGapsTotal = 24;
    if (m.fixedUsedH + minGapsTotal > height) {
      const shrink = Math.max(0.72, (height - minGapsTotal - 160) / Math.max(200, m.fixedUsedH - 160));
      m = compute2x3Metrics(shrink);
    }

    const slack = Math.max(12, height - m.fixedUsedH);
    const bodyGap = slack / 3;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Outer 4px border with 15px rounded corners
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(2, 2, width - 4, height - 4, 14);
    ctx.clip();

    // Top accent bar
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, width, m.topStripeH + 2);

    // Header background
    const headerTop = m.topStripeH + 2;
    ctx.fillStyle = headerBg;
    ctx.fillRect(0, headerTop, width, m.headerH);

    if (logoPos === 'center') {
      let cy = headerTop + m.headerPadY;
      if (hasLogo) {
        drawBrandLogoBox(
          ctx,
          width / 2 - logoBox.width / 2,
          cy,
          logoBox.height,
          logoBox.width,
          receipt,
          logoImg,
          accent,
          fontStack,
          true
        );
        cy += logoBox.height + (m.textStackH > 0 ? 8 : 0);
      }
      ctx.textAlign = 'center';
      if (m.showBizTitle) {
        ctx.fillStyle = headerInk;
        ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
        ctx.fillText((trimmedBizName || 'Your Store').slice(0, 26), width / 2, cy + m.bizTitleSize * 0.85);
        cy += Math.round(m.bizTitleSize * 1.18);
      }
      if (trimmedBizPhone) {
        ctx.fillStyle = headerMuted;
        ctx.font = `500 ${m.bizPhoneSize}px ${monoStack}`;
        ctx.fillText(trimmedBizPhone, width / 2, cy + m.bizPhoneSize * 0.85);
        cy += Math.round(m.bizPhoneSize * 1.2);
      }
      cy += 6;
      drawTextCourierBadge(
        ctx,
        width / 2 - m.badgeW / 2,
        cy,
        m.badgeW,
        m.badgeH,
        receipt.courierName || 'Pathao Courier',
        accent,
        monoStack,
        m.badgeFontSize
      );
      ctx.fillStyle = headerMuted;
      ctx.font = `600 ${m.qtySize}px ${monoStack}`;
      ctx.fillText(`${totalQty} pcs · ${weightVal} kg`, width / 2, cy + m.badgeH + 5 + m.qtySize * 0.8);
      ctx.textAlign = 'left';
    } else {
      // Right courier box + qty/weight stacked neatly
      const badgeX = width - innerLeft - m.badgeW;
      const rightMidY = headerTop + m.headerPadY;
      drawTextCourierBadge(
        ctx,
        badgeX,
        rightMidY,
        m.badgeW,
        m.badgeH,
        receipt.courierName || 'Pathao Courier',
        accent,
        monoStack,
        m.badgeFontSize
      );
      ctx.fillStyle = headerMuted;
      ctx.font = `600 ${m.qtySize}px ${monoStack}`;
      ctx.textAlign = 'right';
      ctx.fillText(
        `${totalQty} pcs · ${weightVal} kg`,
        width - innerLeft,
        rightMidY + m.badgeH + 5 + m.qtySize * 0.85
      );
      ctx.textAlign = 'left';

      const storeAreaMaxW = contentW - m.badgeW - 16;
      const contentMidY = headerTop + m.headerH / 2;
      if (logoPos === 'right') {
        let rx = innerLeft + storeAreaMaxW;
        if (hasLogo) {
          drawBrandLogoBox(
            ctx,
            rx - logoBox.width,
            Math.round(contentMidY - logoBox.height / 2),
            logoBox.height,
            logoBox.width,
            receipt,
            logoImg,
            accent,
            fontStack,
            true
          );
          rx -= logoBox.width + 12;
        }
        if (m.textStackH > 0) {
          let ty = Math.round(contentMidY - m.textStackH / 2);
          ctx.textAlign = 'right';
          if (m.showBizTitle) {
            ctx.fillStyle = headerInk;
            ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
            ctx.fillText((trimmedBizName || 'Your Store').slice(0, 20), rx, ty + m.bizTitleSize * 0.88);
            ty += Math.round(m.bizTitleSize * 1.18);
          }
          if (trimmedBizPhone) {
            ctx.fillStyle = headerMuted;
            ctx.font = `500 ${m.bizPhoneSize}px ${monoStack}`;
            ctx.fillText(trimmedBizPhone, rx, ty + m.bizPhoneSize * 0.85);
          }
          ctx.textAlign = 'left';
        }
      } else {
        let hx = innerLeft;
        if (hasLogo) {
          drawBrandLogoBox(
            ctx,
            hx,
            Math.round(contentMidY - logoBox.height / 2),
            logoBox.height,
            logoBox.width,
            receipt,
            logoImg,
            accent,
            fontStack,
            true
          );
          hx += logoBox.width + 12;
        }
        if (m.textStackH > 0) {
          let ty = Math.round(contentMidY - m.textStackH / 2);
          if (m.showBizTitle) {
            ctx.fillStyle = headerInk;
            ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
            const maxChars = Math.max(8, Math.floor((storeAreaMaxW - (hasLogo ? logoBox.width + 12 : 0)) / Math.max(7, m.bizTitleSize * 0.56)));
            ctx.fillText((trimmedBizName || 'Your Store').slice(0, maxChars), hx, ty + m.bizTitleSize * 0.88);
            ty += Math.round(m.bizTitleSize * 1.18);
          }
          if (trimmedBizPhone) {
            ctx.fillStyle = headerMuted;
            ctx.font = `500 ${m.bizPhoneSize}px ${monoStack}`;
            ctx.fillText(trimmedBizPhone, hx, ty + m.bizPhoneSize * 0.85);
          }
        }
      }
    }

    let y = headerTop + m.headerH;
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();

    // COD Box
    y += 2 + padX;
    const displayAmount = codAmount > 0 ? codAmount : receipt.grandTotal;
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.roundRect(innerLeft, y, contentW, m.codBoxH, 14);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = `700 ${m.codLabelSize}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      codAmount > 0 ? 'COD / TOTAL COLLECT' : 'PREPAID (COD ৳0)',
      width / 2,
      y + m.codPadY + m.codLabelSize * 0.85
    );

    ctx.fillStyle = ink;
    ctx.font = `800 ${m.codAmountSize}px ${monoStack}`;
    ctx.fillText(
      formatMoney(displayAmount, receipt.currency),
      width / 2,
      y + m.codPadY + m.codLabelSize + 6 + m.codAmountSize * 0.82
    );

    ctx.fillStyle = muted;
    ctx.font = `500 ${m.codSubSize}px ${monoStack}`;
    ctx.fillText(
      `Total: ${formatMoney(receipt.grandTotal, receipt.currency)}${
        receipt.deliveryCharge > 0
          ? ` (Del: ${formatMoney(receipt.deliveryCharge, receipt.currency)})`
          : ''
      }`,
      width / 2,
      y + m.codBoxH - m.codPadY
    );
    ctx.textAlign = 'left';

    y += m.codBoxH + bodyGap;

    // Ship To Card
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.roundRect(innerLeft, y, contentW, m.shipBoxH, 10);
    ctx.fill();
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    const shipInnerX = innerLeft + Math.round(8 * S);
    let ry = y + m.shipPadY + m.shipHeaderSize * 0.85;
    ctx.fillStyle = accent;
    ctx.font = `700 ${m.shipHeaderSize}px ${monoStack}`;
    ctx.fillText('SHIP TO', shipInnerX, ry);

    ctx.fillStyle = muted;
    ctx.font = `400 ${m.shipDateSize}px ${monoStack}`;
    ctx.textAlign = 'right';
    ctx.fillText(receipt.issueDate, innerLeft + contentW - Math.round(8 * S), ry);
    ctx.textAlign = 'left';

    ry += Math.max(m.shipHeaderSize, m.shipDateSize) * 0.15 + 6 + m.nameSize * 0.88;
    ctx.fillStyle = ink;
    ctx.font = `700 ${m.nameSize}px ${fontStack}`;
    ctx.fillText((receipt.customerName || 'Customer Name').slice(0, 28), shipInnerX, ry);
    ry += Math.round(m.nameSize * 0.32) + 4 + m.phoneSize * 0.85;

    ctx.fillStyle = ink;
    ctx.font = `700 ${m.phoneSize}px ${monoStack}`;
    ctx.fillText(receipt.customerPhone || 'No Phone', shipInnerX, ry);

    if (zoneLine) {
      ry += Math.round(m.phoneSize * 0.35) + 4 + m.locSize * 0.85;
      ctx.fillStyle = accent;
      ctx.font = `600 ${m.locSize}px ${fontStack}`;
      ctx.fillText(zoneLine.slice(0, 44), shipInnerX, ry);
    }

    if (m.addrLines.length > 0) {
      ry += (zoneLine ? Math.round(m.locSize * 0.37) : Math.round(m.phoneSize * 0.35)) + 4 + m.addrSize * 0.85;
      ctx.fillStyle = muted;
      ctx.font = `400 ${m.addrSize}px ${fontStack}`;
      m.addrLines.forEach((line, idx) => {
        ctx.fillText(line, shipInnerX, ry + idx * m.addrLineH);
      });
    }

    y += m.shipBoxH + bodyGap;

    // Inline Items Row matching Preview ("ITEMS: ...")
    drawInlinePrefixLines(
      ctx,
      'ITEMS: ',
      itemSummary || 'Item×1',
      innerLeft + 4,
      y + m.itemLineH * 0.82,
      contentW - 8,
      m.itemLineH,
      `700 ${m.itemPrefixSize}px ${monoStack}`,
      accent,
      `400 ${m.itemBodySize}px ${fontStack}`,
      ink,
      2
    );

    // Barcode Footer pinned to bottom with balanced justify-between gap above
    const barcodeSectionTop = height - m.barcodeBlockH - padX - 2;
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(innerLeft, barcodeSectionTop);
    ctx.lineTo(width - innerLeft, barcodeSectionTop);
    ctx.stroke();

    drawCanvasBarcode(ctx, innerLeft, barcodeSectionTop + 10, contentW, m.barH, consignmentLabel);

    ctx.fillStyle = ink;
    ctx.font = `800 ${m.cnSize}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      consignmentLabel.slice(0, 22),
      width / 2,
      barcodeSectionTop + 10 + m.barH + 8 + m.cnSize * 0.82
    );

    if (m.showOrderSub) {
      ctx.fillStyle = muted;
      ctx.font = `500 ${m.orderSubSize}px ${monoStack}`;
      ctx.fillText(
        `Order: ${orderIdLabel.slice(0, 28)}`,
        width / 2,
        barcodeSectionTop + 10 + m.barH + 8 + Math.round(m.cnSize * 1.18) + 4 + m.orderSubSize * 0.8
      );
    }
    ctx.textAlign = 'left';
    ctx.restore();

    // Draw outer crisp border on top
    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, width - 4, height - 4, 14);
    ctx.stroke();

    return canvas;
  }

  if (is3x2) {
    // Fixed 3" x 2" landscape shipping sticker (always 900 x 600 px = exact 1.875x of 480x320 preview)
    const width = 900;
    const height = 600;
    const S = 900 / 480; // 1.875
    const effFontScale = Math.min(1.42, 0.92 * scaleFactor);
    const padX = isDenseFont ? Math.round(10 * S) : Math.round(12 * S);
    const innerLeft = 4 + padX;
    const contentW = width - innerLeft * 2;
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d')!;

    const baseLogoTargetH = Math.max(20, Math.round((isDenseFont ? 28 : 34) * logoScale * S));
    const maxLogoW = Math.max(40, Math.round(110 * logoScale * S));
    const logoBox = measureBrandLogoBox(receipt, logoImg, baseLogoTargetH, maxLogoW);
    const hasLogo = logoBox.width > 0;
    const courierText = getTextOnlyCourierLabel(receipt.courierName || 'Pathao Courier');

    const compute3x2Metrics = (scaleMul: number) => {
      const rootPx = 14 * effFontScale * S * scaleMul;
      const em = (m: number) => Math.max(8, Math.round(rootPx * m));

      const bizTitleSize = em(1.0);
      const bizMetaSize = em(0.74);
      const showBizTitle = Boolean(trimmedBizName || !hasLogo);
      const textStackH =
        (showBizTitle ? Math.round(bizTitleSize * 1.18) : 0) +
        Math.round(bizMetaSize * 1.2);

      const badgeFontSize = em(0.78);
      mCtx.font = `700 ${badgeFontSize}px ${monoStack}`;
      const badgeW = Math.max(120, Math.round(mCtx.measureText(courierText).width + 38));
      const badgeH = Math.max(32, Math.round(badgeFontSize * 1.2 + 14));
      const headerPadY = isDenseFont ? Math.round(6 * S) : Math.round(8 * S);
      const headerH =
        headerPadY * 2 +
        (logoPos === 'center'
          ? (hasLogo ? logoBox.height + 6 : 0) + textStackH + 8 + badgeH
          : Math.max(hasLogo ? logoBox.height : 0, textStackH, badgeH));

      const leftW = Math.round(contentW * 0.56);
      const addrSize = em(0.8);
      const addrLineH = Math.round(addrSize * 1.25);
      mCtx.font = `400 ${addrSize}px ${fontStack}`;
      const addrLines = wrapText(
        mCtx,
        receipt.customerAddress || receipt.customerDistrict || '',
        leftW - Math.round(16 * S)
      ).slice(0, 2);

      const shipPadY = isDenseFont ? Math.round(8 * S) : Math.round(10 * S);
      const shipBoxH =
        shipPadY * 2 +
        em(0.7) +
        6 +
        Math.round(em(1.06) * 1.2) +
        4 +
        Math.round(em(0.95) * 1.2) +
        (zoneLine ? 4 + Math.round(em(0.8) * 1.2) : 0) +
        (addrLines.length > 0 ? 4 + addrLines.length * addrLineH : 0);

      const itemLineH = Math.round(em(0.8) * 1.25);
      const itemsBlockH = 12 + itemLineH * 2;
      const leftBodyH = shipBoxH + 14 + itemsBlockH;

      const codBoxH = Math.round(14 + em(0.7) + 6 + em(1.75) + 6 + em(0.7) + 14);
      const metaBlockH = (em(0.74) + em(0.76) + 8) * 2 + em(0.74) + 12;
      const rightBodyH = codBoxH + 14 + metaBlockH;

      const barH = Math.round((isDenseFont ? 36 : 44) * S) + 8;
      const cnSize = em(1.1);
      const orderSubSize = em(0.7);
      const showOrderSub = Boolean(orderIdLabel && orderIdLabel !== consignmentLabel);
      const barcodeAreaH = 12 + barH + 8 + Math.round(cnSize * 1.18) + (showOrderSub ? 4 + orderSubSize : 0) + 4;

      const fixedUsedH = 4 + Math.round(6 * S) + headerH + 2 + padX * 2 + Math.max(leftBodyH, rightBodyH) + 14 + barcodeAreaH + 4;

      return {
        em,
        headerPadY,
        headerH,
        bizTitleSize,
        bizMetaSize,
        showBizTitle,
        textStackH,
        badgeFontSize,
        badgeW,
        badgeH,
        leftW,
        addrSize,
        addrLineH,
        addrLines,
        shipPadY,
        shipBoxH,
        itemLineH,
        codBoxH,
        barH,
        cnSize,
        orderSubSize,
        showOrderSub,
        barcodeAreaH,
        fixedUsedH,
      };
    };

    let m = compute3x2Metrics(1);
    if (m.fixedUsedH > height) {
      const shrink = Math.max(0.68, (height - 140) / Math.max(180, m.fixedUsedH - 140));
      m = compute3x2Metrics(shrink);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(2, 2, width - 4, height - 4, 14);
    ctx.clip();

    const topStripeH = Math.round(6 * S);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, width, topStripeH + 2);

    const headerTop = topStripeH + 2;
    ctx.fillStyle = headerBg;
    ctx.fillRect(0, headerTop, width, m.headerH);

    const metaStr = [trimmedBizPhone, `${totalQty} pcs · ${weightVal} kg`].filter(Boolean).join(' · ');
    const badgeY = headerTop + Math.round((m.headerH - m.badgeH) / 2);

    if (logoPos === 'center') {
      let cy = headerTop + m.headerPadY;
      if (hasLogo) {
        drawBrandLogoBox(ctx, width / 2 - logoBox.width / 2, cy, logoBox.height, logoBox.width, receipt, logoImg, accent, fontStack, true);
        cy += logoBox.height + 6;
      }
      ctx.textAlign = 'center';
      if (m.showBizTitle) {
        ctx.fillStyle = headerInk;
        ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
        ctx.fillText((trimmedBizName || 'Your Store').slice(0, 26), width / 2, cy + m.bizTitleSize * 0.85);
        cy += Math.round(m.bizTitleSize * 1.18);
      }
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${m.bizMetaSize}px ${monoStack}`;
      ctx.fillText(metaStr, width / 2, cy + m.bizMetaSize * 0.85);
      cy += Math.round(m.bizMetaSize * 1.2) + 8;
      ctx.textAlign = 'left';
      drawTextCourierBadge(ctx, width / 2 - m.badgeW / 2, cy, m.badgeW, m.badgeH, receipt.courierName || 'Pathao Courier', accent, monoStack, m.badgeFontSize);
    } else {
      const contentMidY = headerTop + m.headerH / 2;
      drawTextCourierBadge(ctx, width - innerLeft - m.badgeW, badgeY, m.badgeW, m.badgeH, receipt.courierName || 'Pathao Courier', accent, monoStack, m.badgeFontSize);

      if (logoPos === 'right') {
        let rx = width - innerLeft - m.badgeW - 20;
        if (hasLogo) {
          drawBrandLogoBox(ctx, rx - logoBox.width, Math.round(contentMidY - logoBox.height / 2), logoBox.height, logoBox.width, receipt, logoImg, accent, fontStack, true);
          rx -= logoBox.width + 14;
        }
        let ty = Math.round(contentMidY - m.textStackH / 2);
        ctx.textAlign = 'right';
        if (m.showBizTitle) {
          ctx.fillStyle = headerInk;
          ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
          ctx.fillText((trimmedBizName || 'Your Store').slice(0, 24), rx, ty + m.bizTitleSize * 0.88);
          ty += Math.round(m.bizTitleSize * 1.18);
        }
        ctx.fillStyle = headerMuted;
        ctx.font = `400 ${m.bizMetaSize}px ${monoStack}`;
        ctx.fillText(metaStr, rx, ty + m.bizMetaSize * 0.85);
        ctx.textAlign = 'left';
      } else {
        let hx = innerLeft;
        if (hasLogo) {
          drawBrandLogoBox(ctx, hx, Math.round(contentMidY - logoBox.height / 2), logoBox.height, logoBox.width, receipt, logoImg, accent, fontStack, true);
          hx += logoBox.width + 14;
        }
        let ty = Math.round(contentMidY - m.textStackH / 2);
        if (m.showBizTitle) {
          ctx.fillStyle = headerInk;
          ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
          ctx.fillText((trimmedBizName || 'Your Store').slice(0, 24), hx, ty + m.bizTitleSize * 0.88);
          ty += Math.round(m.bizTitleSize * 1.18);
        }
        ctx.fillStyle = headerMuted;
        ctx.font = `400 ${m.bizMetaSize}px ${monoStack}`;
        ctx.fillText(metaStr, hx, ty + m.bizMetaSize * 0.85);
      }
    }

    const bodyTop = headerTop + m.headerH;
    const barcodeTop = height - m.barcodeAreaH - padX - 2;
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, bodyTop);
    ctx.lineTo(width, bodyTop);
    ctx.stroke();

    // Left Column: Ship To Card + Bottom Items
    const colTop = bodyTop + padX;
    const colBottom = barcodeTop - 14;
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.roundRect(innerLeft, colTop, m.leftW, m.shipBoxH, 12);
    ctx.fill();
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    const sInnerX = innerLeft + Math.round(10 * S);
    let ry = colTop + m.shipPadY + m.em(0.7) * 0.85;
    ctx.fillStyle = accent;
    ctx.font = `700 ${m.em(0.7)}px ${monoStack}`;
    ctx.fillText('SHIP TO / RECIPIENT', sInnerX, ry);

    ry += 6 + m.em(1.06) * 0.88;
    ctx.fillStyle = ink;
    ctx.font = `700 ${m.em(1.06)}px ${fontStack}`;
    ctx.fillText((receipt.customerName || 'Customer Name').slice(0, 26), sInnerX, ry);

    ry += Math.round(m.em(1.06) * 0.3) + 4 + m.em(0.95) * 0.85;
    ctx.fillStyle = ink;
    ctx.font = `700 ${m.em(0.95)}px ${monoStack}`;
    ctx.fillText(receipt.customerPhone || 'No Phone Provided', sInnerX, ry);

    if (zoneLine) {
      ry += Math.round(m.em(0.95) * 0.35) + 4 + m.em(0.8) * 0.85;
      ctx.fillStyle = accent;
      ctx.font = `600 ${m.em(0.8)}px ${fontStack}`;
      ctx.fillText(zoneLine.slice(0, 40), sInnerX, ry);
    }

    if (m.addrLines.length > 0) {
      ry += (zoneLine ? Math.round(m.em(0.8) * 0.35) : Math.round(m.em(0.95) * 0.35)) + 4 + m.addrSize * 0.85;
      ctx.fillStyle = muted;
      ctx.font = `400 ${m.addrSize}px ${fontStack}`;
      m.addrLines.forEach((line, idx) => {
        ctx.fillText(line, sInnerX, ry + idx * m.addrLineH);
      });
    }

    const itemsTop = Math.max(colTop + m.shipBoxH + 14, colBottom - m.itemLineH * 2 - 12);
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(innerLeft, itemsTop);
    ctx.lineTo(innerLeft + m.leftW, itemsTop);
    ctx.stroke();

    drawInlinePrefixLines(
      ctx,
      `ITEMS (${totalQty} PCS · ${weightVal} KG): `,
      itemSummarySpaced || 'Item ×1',
      innerLeft,
      itemsTop + 10 + m.itemLineH * 0.8,
      m.leftW,
      m.itemLineH,
      `700 ${m.em(0.72)}px ${monoStack}`,
      accent,
      `500 ${m.em(0.8)}px ${fontStack}`,
      ink,
      2
    );

    // Vertical divider
    const splitX = innerLeft + m.leftW + 18;
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(splitX, bodyTop + padX);
    ctx.lineTo(splitX, barcodeTop - 10);
    ctx.stroke();

    // Right Column: COD Card + Consignment/Order Metadata
    const rightX = splitX + 18;
    const rightW = width - innerLeft - rightX;
    const codDisplay = codAmount > 0 ? codAmount : receipt.grandTotal;
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.roundRect(rightX, colTop, rightW, m.codBoxH, 12);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = `700 ${m.em(0.7)}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(codAmount > 0 ? 'COD COLLECT' : 'PREPAID', rightX + rightW / 2, colTop + 14 + m.em(0.7) * 0.85);

    ctx.fillStyle = ink;
    ctx.font = `800 ${m.em(1.75)}px ${monoStack}`;
    ctx.fillText(formatMoney(codDisplay, receipt.currency), rightX + rightW / 2, colTop + 14 + m.em(0.7) + 6 + m.em(1.75) * 0.82);

    ctx.fillStyle = muted;
    ctx.font = `500 ${m.em(0.7)}px ${monoStack}`;
    ctx.fillText(`Total: ${formatMoney(receipt.grandTotal, receipt.currency)}`, rightX + rightW / 2, colTop + m.codBoxH - 12);
    ctx.textAlign = 'left';

    let metaY = colTop + m.codBoxH + 18;
    ctx.fillStyle = muted;
    ctx.font = `500 ${m.em(0.74)}px ${monoStack}`;
    ctx.fillText('CONSIGNMENT', rightX, metaY + m.em(0.74) * 0.85);
    metaY += Math.round(m.em(0.74) * 1.2) + 2;
    ctx.fillStyle = ink;
    ctx.font = `800 ${m.em(0.76)}px ${monoStack}`;
    ctx.fillText(consignmentLabel.slice(0, 22), rightX, metaY + m.em(0.76) * 0.85);

    metaY += Math.round(m.em(0.76) * 1.2) + 10;
    ctx.fillStyle = muted;
    ctx.font = `500 ${m.em(0.74)}px ${monoStack}`;
    ctx.fillText('PATHAO ORDER ID', rightX, metaY + m.em(0.74) * 0.85);
    metaY += Math.round(m.em(0.74) * 1.2) + 2;
    ctx.fillStyle = ink;
    ctx.font = `700 ${m.em(0.74)}px ${monoStack}`;
    ctx.fillText(orderIdLabel.slice(0, 22), rightX, metaY + m.em(0.74) * 0.85);

    metaY += Math.round(m.em(0.74) * 1.2) + 10;
    ctx.fillStyle = muted;
    ctx.font = `500 ${m.em(0.74)}px ${monoStack}`;
    ctx.fillText(receipt.issueDate, rightX, metaY + m.em(0.74) * 0.85);

    // Bottom Full-Width Barcode
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(innerLeft, barcodeTop);
    ctx.lineTo(width - innerLeft, barcodeTop);
    ctx.stroke();

    drawCanvasBarcode(ctx, innerLeft, barcodeTop + 10, contentW, m.barH, consignmentLabel);
    ctx.fillStyle = ink;
    ctx.font = `800 ${m.cnSize}px ${monoStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(consignmentLabel.slice(0, 26), width / 2, barcodeTop + 10 + m.barH + 8 + m.cnSize * 0.82);

    if (m.showOrderSub) {
      ctx.fillStyle = muted;
      ctx.font = `500 ${m.orderSubSize}px ${monoStack}`;
      ctx.fillText(
        `Order: ${orderIdLabel.slice(0, 28)}`,
        width / 2,
        barcodeTop + 10 + m.barH + 8 + Math.round(m.cnSize * 1.18) + 4 + m.orderSubSize * 0.8
      );
    }
    ctx.textAlign = 'left';
    ctx.restore();

    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, width - 4, height - 4, 14);
    ctx.stroke();

    return canvas;
  }

  // Fixed Portrait 4" x 6" (800 x 1200) / 58mm (560 x 820) Shipping Sticker matching ReceiptPreview
  const width = isMini58 ? 560 : 800;
  const totalHeight = isMini58 ? 820 : 1200;
  const S = (width / 430);
  const effFontScale = Math.min(1.42, 0.92 * scaleFactor);
  const padX = isDenseFont ? Math.round(10 * S) : Math.round(12 * S);
  const innerLeft = 4 + padX;
  const contentWidth = width - innerLeft * 2;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;

  const baseLogoTargetH = Math.max(22, Math.round((isDenseFont ? 28 : 34) * logoScale * S));
  const maxLogoW = Math.max(40, Math.round(110 * logoScale * S));
  const logoBox = measureBrandLogoBox(receipt, logoImg, baseLogoTargetH, maxLogoW);
  const hasLogo = logoBox.width > 0;
  const courierText = getTextOnlyCourierLabel(receipt.courierName || 'Pathao Courier');

  const compute4x6Metrics = (scaleMul: number) => {
    const rootPx = 14 * effFontScale * S * scaleMul;
    const em = (m: number) => Math.max(8, Math.round(rootPx * m));

    const bizTitleSize = em(1.0);
    const bizMetaSize = em(0.74);
    const showBizTitle = Boolean(trimmedBizName || !hasLogo);
    const textStackH =
      (showBizTitle ? Math.round(bizTitleSize * 1.18) : 0) +
      Math.round(bizMetaSize * 1.2);

    const badgeFontSize = em(0.78);
    mCtx.font = `700 ${badgeFontSize}px ${monoStack}`;
    const badgeW = Math.max(120, Math.round(mCtx.measureText(courierText).width + 38));
    const badgeH = Math.max(32, Math.round(badgeFontSize * 1.2 + 14));
    const headerPadY = isDenseFont ? Math.round(6 * S) : Math.round(8 * S);
    const headerH =
      headerPadY * 2 +
      (logoPos === 'center'
        ? (hasLogo ? logoBox.height + 6 : 0) + textStackH + 8 + badgeH
        : Math.max(hasLogo ? logoBox.height : 0, textStackH, badgeH));

    const barH = Math.round((isDenseFont ? 40 : 48) * S) + 8;
    const cnSize = em(1.2);
    const orderLineSize = em(0.74);
    const barCardPad = Math.round(8 * S);
    const barcodeCardH = barCardPad * 2 + barH + 8 + Math.round(cnSize * 1.18) + 6 + orderLineSize;

    const codPad = isDenseFont ? Math.round(8 * S) : Math.round(10 * S);
    const codBoxH = codPad * 2 + em(0.74) + 6 + em(2.05) + 8 + em(0.74);

    const addrSize = em(0.8);
    const addrLineH = Math.round(addrSize * 1.25);
    mCtx.font = `400 ${addrSize}px ${fontStack}`;
    const addressLines = wrapText(
      mCtx,
      receipt.customerAddress || receipt.customerDistrict || '',
      contentWidth - Math.round(20 * S)
    ).slice(0, 2);

    const shipPad = isDenseFont ? Math.round(8 * S) : Math.round(10 * S);
    const recipientH =
      shipPad * 2 +
      em(0.7) +
      6 +
      Math.round(em(1.06) * 1.2) +
      4 +
      Math.round(em(0.95) * 1.2) +
      (zoneLine ? 4 + Math.round(em(0.8) * 1.2) : 0) +
      (addressLines.length > 0 ? 4 + addressLines.length * addrLineH : 0);

    const itemLineH = Math.round(em(0.8) * 1.25);
    const itemsH = 14 + itemLineH * 2;
    const topStripeH = Math.round(6 * S);
    const fixedUsedH =
      4 + topStripeH + headerH + 2 + padX * 2 + barcodeCardH + codBoxH + recipientH + itemsH + 4;

    return {
      em,
      topStripeH,
      headerPadY,
      headerH,
      bizTitleSize,
      bizMetaSize,
      showBizTitle,
      textStackH,
      badgeFontSize,
      badgeW,
      badgeH,
      barCardPad,
      barH,
      cnSize,
      orderLineSize,
      barcodeCardH,
      codPad,
      codBoxH,
      addrSize,
      addrLineH,
      addressLines,
      shipPad,
      recipientH,
      itemLineH,
      itemsH,
      fixedUsedH,
    };
  };

  let m = compute4x6Metrics(1);
  if (m.fixedUsedH + 24 > totalHeight) {
    const shrink = Math.max(0.68, (totalHeight - 160) / Math.max(200, m.fixedUsedH - 160));
    m = compute4x6Metrics(shrink);
  }
  const slack = Math.max(16, totalHeight - m.fixedUsedH);
  const bodyGap = slack / 3;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(2, 2, width - 4, totalHeight - 4, 14);
  ctx.clip();

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, m.topStripeH + 2);

  const headerTop = m.topStripeH + 2;
  ctx.fillStyle = headerBg;
  ctx.fillRect(0, headerTop, width, m.headerH);

  const metaStr = [trimmedBizPhone, `${totalQty} pcs · ${weightVal} kg`].filter(Boolean).join(' · ');
  const badgeY = headerTop + Math.round((m.headerH - m.badgeH) / 2);

  if (logoPos === 'center') {
    let cy = headerTop + m.headerPadY;
    if (hasLogo) {
      drawBrandLogoBox(ctx, width / 2 - logoBox.width / 2, cy, logoBox.height, logoBox.width, receipt, logoImg, accent, fontStack, true);
      cy += logoBox.height + 6;
    }
    ctx.textAlign = 'center';
    if (m.showBizTitle) {
      ctx.fillStyle = headerInk;
      ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
      ctx.fillText((trimmedBizName || 'Your Store').slice(0, 26), width / 2, cy + m.bizTitleSize * 0.85);
      cy += Math.round(m.bizTitleSize * 1.18);
    }
    ctx.fillStyle = headerMuted;
    ctx.font = `400 ${m.bizMetaSize}px ${monoStack}`;
    ctx.fillText(metaStr, width / 2, cy + m.bizMetaSize * 0.85);
    cy += Math.round(m.bizMetaSize * 1.2) + 8;
    ctx.textAlign = 'left';
    drawTextCourierBadge(ctx, width / 2 - m.badgeW / 2, cy, m.badgeW, m.badgeH, receipt.courierName || 'Pathao Courier', accent, monoStack, m.badgeFontSize);
  } else {
    const contentMidY = headerTop + m.headerH / 2;
    drawTextCourierBadge(ctx, width - innerLeft - m.badgeW, badgeY, m.badgeW, m.badgeH, receipt.courierName || 'Pathao Courier', accent, monoStack, m.badgeFontSize);

    if (logoPos === 'right') {
      let rx = width - innerLeft - m.badgeW - 20;
      if (hasLogo) {
        drawBrandLogoBox(ctx, rx - logoBox.width, Math.round(contentMidY - logoBox.height / 2), logoBox.height, logoBox.width, receipt, logoImg, accent, fontStack, true);
        rx -= logoBox.width + 14;
      }
      let ty = Math.round(contentMidY - m.textStackH / 2);
      ctx.textAlign = 'right';
      if (m.showBizTitle) {
        ctx.fillStyle = headerInk;
        ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
        ctx.fillText((trimmedBizName || 'Your Store').slice(0, 24), rx, ty + m.bizTitleSize * 0.88);
        ty += Math.round(m.bizTitleSize * 1.18);
      }
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${m.bizMetaSize}px ${monoStack}`;
      ctx.fillText(metaStr, rx, ty + m.bizMetaSize * 0.85);
      ctx.textAlign = 'left';
    } else {
      let hx = innerLeft;
      if (hasLogo) {
        drawBrandLogoBox(ctx, hx, Math.round(contentMidY - logoBox.height / 2), logoBox.height, logoBox.width, receipt, logoImg, accent, fontStack, true);
        hx += logoBox.width + 14;
      }
      let ty = Math.round(contentMidY - m.textStackH / 2);
      if (m.showBizTitle) {
        ctx.fillStyle = headerInk;
        ctx.font = `700 ${m.bizTitleSize}px ${fontStack}`;
        ctx.fillText((trimmedBizName || 'Your Store').slice(0, 24), hx, ty + m.bizTitleSize * 0.88);
        ty += Math.round(m.bizTitleSize * 1.18);
      }
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${m.bizMetaSize}px ${monoStack}`;
      ctx.fillText(metaStr, hx, ty + m.bizMetaSize * 0.85);
    }
  }

  let y = headerTop + m.headerH;
  ctx.strokeStyle = border;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(width, y);
  ctx.stroke();

  // 1. Barcode Card
  y += 2 + padX;
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(innerLeft, y, contentWidth, m.barcodeCardH, 10);
  ctx.fill();
  ctx.strokeStyle = subtleBorder;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  drawCanvasBarcode(ctx, innerLeft + m.barCardPad, y + m.barCardPad, contentWidth - m.barCardPad * 2, m.barH, consignmentLabel);

  ctx.fillStyle = ink;
  ctx.font = `800 ${m.cnSize}px ${monoStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(consignmentLabel, width / 2, y + m.barCardPad + m.barH + 8 + m.cnSize * 0.82);

  ctx.fillStyle = muted;
  ctx.font = `500 ${m.orderLineSize}px ${monoStack}`;
  ctx.fillText(`Order ID: ${orderIdLabel} · ${receipt.issueDate}`, width / 2, y + m.barcodeCardH - m.barCardPad);
  ctx.textAlign = 'left';

  y += m.barcodeCardH + bodyGap;

  // 2. COD Card
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(innerLeft, y, contentWidth, m.codBoxH, 14);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = `700 ${m.em(0.74)}px ${monoStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    codAmount > 0 ? 'COD / AMOUNT TO COLLECT' : 'PREPAID / COLLECT ৳0',
    width / 2,
    y + m.codPad + m.em(0.74) * 0.85
  );

  ctx.fillStyle = ink;
  ctx.font = `800 ${m.em(2.05)}px ${monoStack}`;
  ctx.fillText(
    formatMoney(codAmount, receipt.currency),
    width / 2,
    y + m.codPad + m.em(0.74) + 6 + m.em(2.05) * 0.82
  );

  ctx.fillStyle = muted;
  ctx.font = `500 ${m.em(0.74)}px ${monoStack}`;
  ctx.fillText(
    `Order Total: ${formatMoney(receipt.grandTotal, receipt.currency)} · Paid: ${formatMoney(receipt.paidAmount, receipt.currency)}`,
    width / 2,
    y + m.codBoxH - m.codPad
  );
  ctx.textAlign = 'left';

  y += m.codBoxH + bodyGap;

  // 3. Ship To Card
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(innerLeft, y, contentWidth, m.recipientH, 14);
  ctx.fill();
  ctx.strokeStyle = subtleBorder;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const shipInnerX = innerLeft + Math.round(10 * S);
  let ry = y + m.shipPad + m.em(0.7) * 0.85;
  ctx.fillStyle = accent;
  ctx.font = `700 ${m.em(0.7)}px ${monoStack}`;
  ctx.fillText('SHIP TO / RECIPIENT', shipInnerX, ry);

  ry += 6 + m.em(1.06) * 0.88;
  ctx.fillStyle = ink;
  ctx.font = `700 ${m.em(1.06)}px ${fontStack}`;
  ctx.fillText((receipt.customerName || 'Customer Name').slice(0, 32), shipInnerX, ry);

  ry += Math.round(m.em(1.06) * 0.3) + 4 + m.em(0.95) * 0.85;
  ctx.fillStyle = ink;
  ctx.font = `700 ${m.em(0.95)}px ${monoStack}`;
  ctx.fillText(receipt.customerPhone || 'No Phone Provided', shipInnerX, ry);

  if (zoneLine) {
    ry += Math.round(m.em(0.95) * 0.35) + 4 + m.em(0.8) * 0.85;
    ctx.fillStyle = accent;
    ctx.font = `600 ${m.em(0.8)}px ${fontStack}`;
    ctx.fillText(zoneLine.slice(0, 48), shipInnerX, ry);
  }

  if (m.addressLines.length > 0) {
    ry += (zoneLine ? Math.round(m.em(0.8) * 0.35) : Math.round(m.em(0.95) * 0.35)) + 4 + m.addrSize * 0.85;
    ctx.fillStyle = muted;
    ctx.font = `400 ${m.addrSize}px ${fontStack}`;
    m.addressLines.forEach((line, idx) => {
      ctx.fillText(line, shipInnerX, ry + idx * m.addrLineH);
    });
  }

  y += m.recipientH + bodyGap;

  // 4. Packed Items Summary
  ctx.strokeStyle = subtleBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerLeft, y);
  ctx.lineTo(width - innerLeft, y);
  ctx.stroke();

  drawInlinePrefixLines(
    ctx,
    `ITEMS (${totalQty} PCS · ${weightVal} KG): `,
    itemSummarySpaced || 'Item ×1',
    innerLeft,
    y + 12 + m.itemLineH * 0.8,
    contentWidth,
    m.itemLineH,
    `700 ${m.em(0.72)}px ${monoStack}`,
    accent,
    `500 ${m.em(0.8)}px ${fontStack}`,
    ink,
    2
  );

  ctx.restore();

  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(2, 2, width - 4, totalHeight - 4, 14);
  ctx.stroke();

  return canvas;
}

async function renderReceiptToCanvas(
  receipt: CustomerReceiptFormValues
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font wait errors
    }
  }

  const isStickerMode =
    Boolean(receipt.isCourierSticker) ||
    receipt.paperStyle === 'sticker_4x6' ||
    receipt.paperStyle === 'sticker_3x2' ||
    receipt.paperStyle === 'sticker_2x3';
  if (isStickerMode) {
    return renderStickerToCanvas(receipt);
  }

  const isThermal =
    receipt.paperStyle === 'pos_thermal' || receipt.paperStyle === 'thermal_58mm';
  const isMini58 = receipt.paperStyle === 'thermal_58mm';
  const isA5 = receipt.paperStyle === 'a5_half';
  const isDark = receipt.paperStyle === 'dark_luxury';

  const scaleFactor = resolveFontScaleFactor(receipt.fontSizeScale);
  const logoScale = resolveLogoScaleFactor(receipt.logoSize);
  const sz = (n: number) => Math.max(8, Math.round(n * scaleFactor));
  const logoPos = receipt.logoPosition || 'left';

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

  const logoSizePx = Math.max(34, Math.round(68 * logoScale));

  const resolvedLogoSrc = resolveReceiptLogoUrl(receipt.logoDataUrl, headerIsDark);
  const logoImg =
    receipt.logoType === 'uploaded' ? await loadLogoImage(resolvedLogoSrc) : null;
  const trimmedBizName = (receipt.businessName || '').trim();
  const hasVisibleLogo =
    (receipt.logoType === 'uploaded' && Boolean(logoImg)) ||
    receipt.logoType === 'monogram';
  const showBizTitle = Boolean(trimmedBizName || !hasVisibleLogo);
  const displayBizTitle = trimmedBizName || 'Your Business Name';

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

  const isCenteredHeader = logoPos === 'center';
  const titleOffset = showBizTitle ? sz(30) : 0;
  const headerHeight = isCenteredHeader
    ? (hasVisibleLogo ? logoSizePx + 22 : 0) + titleOffset + sz(15) + sz(13) + 95
    : isThermal
    ? (hasVisibleLogo ? logoSizePx + 20 : 0) + titleOffset + sz(14) + sz(13) + 110
    : Math.max(185, logoSizePx + 110);
  const hasPathaoIds = Boolean(receipt.pathaoConsignmentId || receipt.pathaoOrderId);
  const addrLineStep = Math.round(sz(14) * 1.45);
  const customerHeight = isThermal
    ? 235 + addressLines.length * addrLineStep + (hasPathaoIds ? 28 : 0)
    : Math.max(
        hasPathaoIds ? 180 : 155,
        118 + addressLines.length * addrLineStep
      );
  const tableHeaderHeight = 46;
  const rowHeight = Math.max(54, Math.round(sz(15) * 3.5));
  const itemsHeight = receipt.items.length * rowHeight;
  const totalsHeight = Math.max(240, Math.round(240 * Math.max(1, scaleFactor * 0.92)));
  const footerLineStep = Math.round(sz(14) * 1.55);
  const footerHeight = 96 + footerLines.length * footerLineStep;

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

  const logoBox = measureBrandLogoBox(
    receipt,
    logoImg,
    logoSizePx,
    Math.round(logoSizePx * 2.8)
  );
  const uploadedLogoWidth = logoBox.width;
  const uploadedLogoHeight = logoBox.height;

  const memoTitle = (receipt.memoTitle || 'OFFICIAL RECEIPT').toUpperCase();
  const dateTimeStr = [receipt.issueDate, receipt.issueTime].filter(Boolean).join(' · ');

  if (logoPos === 'center') {
    let cy = y;
    if (hasVisibleLogo && uploadedLogoWidth > 0) {
      drawBrandLogoBox(
        ctx,
        width / 2 - uploadedLogoWidth / 2,
        cy,
        uploadedLogoHeight,
        uploadedLogoWidth,
        receipt,
        logoImg,
        accent,
        fontStack
      );
      cy += uploadedLogoHeight + 18;
    }
    ctx.textAlign = 'center';
    if (showBizTitle) {
      ctx.fillStyle = headerInk;
      ctx.font = `700 ${sz(isMini58 ? 22 : 28)}px ${fontStack}`;
      ctx.fillText(displayBizTitle, width / 2, cy + sz(20));
      cy += sz(30);
    }

    if (receipt.businessTagline) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(15)}px ${fontStack}`;
      ctx.fillText(receipt.businessTagline, width / 2, cy + sz(16));
      cy += sz(22);
    }

    const bizContact = [receipt.businessPhone, receipt.businessAddress].filter(Boolean).join(' · ');
    if (bizContact) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(13)}px ${fontStack}`;
      ctx.fillText(bizContact, width / 2, cy + sz(16));
      cy += sz(22);
    }

    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(13)}px ${monoStack}`;
    ctx.fillText(
      `${memoTitle} · #${receipt.receiptNumber} · ${dateTimeStr}`,
      width / 2,
      cy + sz(20)
    );
    ctx.textAlign = 'left';
  } else if (isThermal) {
    // Thermal Left or Right Logo Alignment
    if (hasVisibleLogo && uploadedLogoWidth > 0) {
      const lx = logoPos === 'right' ? width - pad - uploadedLogoWidth : pad;
      drawBrandLogoBox(ctx, lx, y, uploadedLogoHeight, uploadedLogoWidth, receipt, logoImg, accent, fontStack);
    }

    let ty = y + (hasVisibleLogo ? uploadedLogoHeight + 18 : 0);
    const tx = logoPos === 'right' ? width - pad : pad;
    ctx.textAlign = logoPos === 'right' ? 'right' : 'left';

    if (showBizTitle) {
      ctx.fillStyle = headerInk;
      ctx.font = `700 ${sz(isMini58 ? 21 : 25)}px ${fontStack}`;
      ctx.fillText(displayBizTitle, tx, ty + 24);
      ty += 30;
    }

    if (receipt.businessTagline) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(14)}px ${fontStack}`;
      ctx.fillText(receipt.businessTagline, tx, ty + 20);
      ty += 24;
    }

    const bizContact = [receipt.businessPhone, receipt.businessAddress].filter(Boolean).join(' · ');
    if (bizContact) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(13)}px ${fontStack}`;
      ctx.fillText(bizContact, tx, ty + 20);
      ty += 26;
    }

    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(13)}px ${monoStack}`;
    ctx.fillText(`${memoTitle} # ${receipt.receiptNumber}`, tx, ty + 22);
    ctx.fillStyle = headerMuted;
    ctx.font = `400 ${sz(12)}px ${monoStack}`;
    ctx.fillText(`${dateTimeStr} · ${receipt.paymentMethod}`, tx, ty + 44);
    ctx.textAlign = 'left';
  } else {
    // A4 / A5 Left or Right Logo Alignment
    let textStartX = pad;
    if (logoPos === 'right') {
      if (hasVisibleLogo && uploadedLogoWidth > 0) {
        const bizLogoX = Math.round(width * 0.52) - uploadedLogoWidth;
        drawBrandLogoBox(
          ctx,
          bizLogoX,
          y,
          uploadedLogoHeight,
          uploadedLogoWidth,
          receipt,
          logoImg,
          accent,
          fontStack
        );
      }
    } else {
      if (hasVisibleLogo && uploadedLogoWidth > 0) {
        drawBrandLogoBox(ctx, pad, y, uploadedLogoHeight, uploadedLogoWidth, receipt, logoImg, accent, fontStack);
        textStartX = pad + uploadedLogoWidth + 18;
      }
    }

    let ty = y;
    if (showBizTitle) {
      ctx.fillStyle = headerInk;
      ctx.font = `700 ${sz(29)}px ${fontStack}`;
      ctx.fillText(displayBizTitle, textStartX, ty + 24);
      ty += 34;
    }

    if (receipt.businessTagline) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(14)}px ${fontStack}`;
      ctx.fillText(receipt.businessTagline, textStartX, ty + 18);
      ty += 24;
    }

    const bizContact = [receipt.businessPhone, receipt.businessAddress].filter(Boolean).join(' · ');
    if (bizContact) {
      ctx.fillStyle = headerMuted;
      ctx.font = `400 ${sz(13)}px ${fontStack}`;
      ctx.fillText(bizContact, textStartX, ty + 18);
    }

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
    ctx.fillText(line, pad + 20, innerY + 76 + idx * addrLineStep);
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

    let extraY = innerY + 52;
    ctx.fillStyle = muted;
    ctx.font = `400 ${sz(14)}px ${fontStack}`;
    ctx.fillText(`Method: ${receipt.paymentMethod}`, rightX, extraY);
    extraY += 24;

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
  } else {
    let thermalExtraY = innerY + 80 + addressLines.length * addrLineStep;
    const zoneLabel =
      receipt.deliveryZone === 'inside_dhaka'
        ? 'Inside Dhaka'
        : receipt.deliveryZone === 'outside_dhaka'
        ? 'Outside Dhaka'
        : 'Store Pickup';
    ctx.fillStyle = accent;
    ctx.font = `700 ${sz(11)}px ${monoStack}`;
    ctx.fillText('DELIVERY & PAYMENT', pad + 20, thermalExtraY);
    thermalExtraY += 20;
    ctx.fillStyle = ink;
    ctx.font = `600 ${sz(14)}px ${fontStack}`;
    ctx.fillText(
      `${zoneLabel}${receipt.courierName ? ` · ${receipt.courierName}` : ''} (${receipt.status.toUpperCase()})`,
      pad + 20,
      thermalExtraY
    );
    thermalExtraY += 22;
    if (hasPathaoIds) {
      ctx.fillStyle = muted;
      ctx.font = `600 ${sz(12)}px ${monoStack}`;
      ctx.fillText(
        [
          receipt.pathaoConsignmentId ? `CN: ${receipt.pathaoConsignmentId}` : '',
          receipt.pathaoOrderId ? `Order: ${receipt.pathaoOrderId}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        pad + 20,
        thermalExtraY
      );
    }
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
    y += bold ? Math.max(32, sz(26)) : Math.max(26, sz(20));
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
    y += footerLineStep;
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

type PdfPageSpec = {
  orientation: 'portrait' | 'landscape';
  format: 'a4' | 'a5' | [number, number];
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
};

function getPdfPageSpec(
  receipt: CustomerReceiptFormValues,
  canvas: HTMLCanvasElement
): PdfPageSpec {
  if (receipt.paperStyle === 'pos_thermal' || receipt.paperStyle === 'thermal_58mm') {
    const mmWidth = receipt.paperStyle === 'thermal_58mm' ? 58 : 80;
    const mmHeight = Math.max(95, Math.round(mmWidth * (canvas.height / canvas.width)));
    return {
      orientation: 'portrait',
      format: [mmWidth, mmHeight],
      drawX: 0,
      drawY: 0,
      drawW: mmWidth,
      drawH: mmHeight,
    };
  }

  if (receipt.paperStyle === 'sticker_4x6') {
    const mmWidth = 101.6;
    const mmHeight = 152.4;
    return {
      orientation: 'portrait',
      format: [mmWidth, mmHeight],
      drawX: 0,
      drawY: 0,
      drawW: mmWidth,
      drawH: mmHeight,
    };
  }

  if (receipt.paperStyle === 'sticker_2x3') {
    const ratio = canvas.width / canvas.height;
    let drawW = 50.8;
    let drawH = drawW / ratio;
    if (drawH > 76.2) {
      drawH = 76.2;
      drawW = drawH * ratio;
    }
    return {
      orientation: 'portrait',
      format: [50.8, 76.2],
      drawX: (50.8 - drawW) / 2,
      drawY: 0,
      drawW,
      drawH,
    };
  }

  if (receipt.paperStyle === 'sticker_3x2') {
    const ratio = canvas.width / canvas.height;
    let drawW = 76.2;
    let drawH = drawW / ratio;
    if (drawH > 50.8) {
      drawH = 50.8;
      drawW = drawH * ratio;
    }
    return {
      orientation: 'landscape',
      format: [76.2, 50.8],
      drawX: (76.2 - drawW) / 2,
      drawY: 0,
      drawW,
      drawH,
    };
  }

  const format = receipt.paperStyle === 'a5_half' ? 'a5' : 'a4';
  const pageWidth = format === 'a5' ? 148 : 210;
  const pageHeight = format === 'a5' ? 210 : 297;
  const margin = format === 'a5' ? 5 : 8;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;
  const imgRatio = canvas.width / canvas.height;
  let renderW = maxW;
  let renderH = renderW / imgRatio;
  if (renderH > maxH) {
    renderH = maxH;
    renderW = renderH * imgRatio;
  }
  return {
    orientation: 'portrait',
    format,
    drawX: (pageWidth - renderW) / 2,
    drawY: margin,
    drawW: renderW,
    drawH: renderH,
  };
}

export async function downloadReceiptAsPdf(
  receipt: CustomerReceiptFormValues
): Promise<void> {
  const [{ jsPDF }, canvas] = await Promise.all([
    import('jspdf'),
    renderReceiptToCanvas(receipt),
  ]);
  const dataUrl = canvas.toDataURL('image/png');
  const spec = getPdfPageSpec(receipt, canvas);

  const pdf = new jsPDF({
    orientation: spec.orientation,
    unit: 'mm',
    format: spec.format,
  });
  pdf.addImage(
    dataUrl,
    'PNG',
    spec.drawX,
    spec.drawY,
    spec.drawW,
    spec.drawH,
    undefined,
    'FAST'
  );
  triggerBlobDownload(pdf.output('blob'), `${receipt.receiptNumber}.pdf`);
}

export async function downloadBulkReceiptsAsPdf(
  receipts: CustomerReceiptFormValues[],
  options?: {
    layout?: 'per_page' | 'a4_grid';
    filename?: string;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<void> {
  if (receipts.length === 0) return;
  const { jsPDF } = await import('jspdf');
  const layout = options?.layout ?? 'per_page';
  const filename =
    options?.filename ||
    `ektally-bulk-stickers-${receipts.length}-${new Date().toISOString().slice(0, 10)}.pdf`;

  const rendered: Array<{
    receipt: CustomerReceiptFormValues;
    canvas: HTMLCanvasElement;
    dataUrl: string;
  }> = [];

  for (let i = 0; i < receipts.length; i++) {
    const receipt = receipts[i];
    const canvas = await renderReceiptToCanvas(receipt);
    const dataUrl = canvas.toDataURL('image/png');
    rendered.push({ receipt, canvas, dataUrl });
    options?.onProgress?.(i + 1, receipts.length);
  }

  const primaryStyle = rendered[0].receipt.paperStyle;
  const canGridPack =
    layout === 'a4_grid' &&
    primaryStyle !== 'a4_clean' &&
    primaryStyle !== 'dark_luxury';

  if (canGridPack) {
    const isLandscape = primaryStyle === 'sticker_4x6' || primaryStyle === 'a5_half';
    const pdf = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 6;
    const gap = 4;

    let cols = 2;
    let rows = 3;
    let cellW = 76.2;
    let cellH = 50.8;

    if (primaryStyle === 'sticker_2x3') {
      cols = 3;
      rows = 3;
      cellW = 50.8;
      cellH = 76.2;
    } else if (primaryStyle === 'sticker_3x2') {
      cols = 2;
      rows = 5;
      cellW = 76.2;
      cellH = 50.8;
    } else if (primaryStyle === 'sticker_4x6') {
      cols = 2;
      rows = 1;
      cellW = 101.6;
      cellH = 152.4;
    } else if (primaryStyle === 'thermal_58mm') {
      cols = 3;
      rows = 2;
      cellW = 58;
      cellH = 135;
    } else if (primaryStyle === 'pos_thermal') {
      cols = 2;
      rows = 2;
      cellW = 80;
      cellH = 135;
    } else if (primaryStyle === 'a5_half') {
      cols = 2;
      rows = 1;
      cellW = 138;
      cellH = 196;
    }

    const totalGridW = cols * cellW + (cols - 1) * gap;
    const totalGridH = rows * cellH + (rows - 1) * gap;
    const startX = Math.max(margin, (pageW - totalGridW) / 2);
    const startY = Math.max(margin, (pageH - totalGridH) / 2);
    const perPage = cols * rows;

    rendered.forEach((item, idx) => {
      const slot = idx % perPage;
      if (idx > 0 && slot === 0) {
        pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
      }
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const boxX = startX + col * (cellW + gap);
      const boxY = startY + row * (cellH + gap);

      const ratio = item.canvas.width / item.canvas.height;
      let drawW = cellW;
      let drawH = drawW / ratio;
      if (drawH > cellH) {
        drawH = cellH;
        drawW = drawH * ratio;
      }
      const drawX = boxX + (cellW - drawW) / 2;
      const drawY = boxY + (cellH - drawH) / 2;

      pdf.setDrawColor(212, 212, 216);
      pdf.setLineWidth(0.2);
      pdf.rect(boxX, boxY, cellW, cellH);
      pdf.addImage(item.dataUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');
    });

    triggerBlobDownload(pdf.output('blob'), filename);
    return;
  }

  const firstSpec = getPdfPageSpec(rendered[0].receipt, rendered[0].canvas);
  const pdf = new jsPDF({
    orientation: firstSpec.orientation,
    unit: 'mm',
    format: firstSpec.format,
  });

  rendered.forEach((item, idx) => {
    const spec = getPdfPageSpec(item.receipt, item.canvas);
    if (idx > 0) {
      pdf.addPage(spec.format, spec.orientation);
    }
    pdf.addImage(
      item.dataUrl,
      'PNG',
      spec.drawX,
      spec.drawY,
      spec.drawW,
      spec.drawH,
      undefined,
      'FAST'
    );
  });

  triggerBlobDownload(pdf.output('blob'), filename);
}

