import {
  COURIER_PROVIDER_LABELS,
  EKTALLY_LOGO_URL,
  generateReceiptNumber,
  getCustomerOrderItems,
  getNowDhakaDateTime,
  isValidBdPhone,
  normalizeBdPhone,
  normalizeCustomerOrderStatus,
  toLocalBdPhone11,
} from './utils';
import { parseBdAddressDetails } from './bdLocations';
import { CustomerReceiptFormValues } from './validators/schemas';
import {
  CurrencyCode,
  Customer,
  DeliveryZone,
  PathaoParcel,
  ReceiptLineItem,
  ReceiptPaperStyle,
  ReceiptPaymentMethod,
  ReceiptTemplate,
  UserSettings,
} from '../types';

export const DEFAULT_RECEIPT_FOOTER =
  'Thank you for shopping with us! For returns or exchanges within 3 days, keep this receipt intact.';

export function computeReceiptTotals(
  items: ReceiptLineItem[],
  deliveryCharge: number,
  discountAmount: number,
  vatPercent: number,
  paidAmount: number
) {
  const subtotal = Math.max(
    0,
    Math.round(items.reduce((sum, it) => sum + (Number(it.total) || 0), 0) * 100) / 100
  );
  const taxable = Math.max(0, subtotal - Math.max(0, discountAmount));
  const vatAmount = Math.max(
    0,
    Math.round(((taxable * Math.max(0, vatPercent)) / 100) * 100) / 100
  );
  const grandTotal = Math.max(
    0,
    Math.round((taxable + vatAmount + Math.max(0, deliveryCharge)) * 100) / 100
  );
  const dueAmount = Math.max(
    0,
    Math.round((grandTotal - Math.max(0, paidAmount)) * 100) / 100
  );
  return { subtotal, vatAmount, grandTotal, dueAmount };
}

export function buildInitialReceiptDraft(
  businessName: string,
  businessPhone: string,
  businessAddress: string,
  currency: CurrencyCode
): CustomerReceiptFormValues {
  const items: ReceiptLineItem[] = [
    { name: 'Signature Product', sku: 'BD-ITEM-01', qty: 1, unitPrice: 1250, total: 1250 },
  ];
  const deliveryCharge = 0;
  const totals = computeReceiptTotals(items, deliveryCharge, 0, 0, 0);
  const { date, time } = getNowDhakaDateTime();

  return {
    receiptNumber: generateReceiptNumber(),
    issueDate: date,
    issueTime: time,
    memoTitle: 'Money Receipt',
    status: 'cod',
    paymentMethod: 'Cash on Delivery',
    businessName: businessName || 'EkTally',
    businessTagline: 'Dhaka Retail & E-Commerce',
    businessPhone: businessPhone || '',
    businessAddress: businessAddress || 'Dhaka, Bangladesh',
    logoType: 'uploaded',
    logoText: (businessName || 'ET').slice(0, 2).toUpperCase(),
    logoDataUrl: EKTALLY_LOGO_URL,
    logoSize: 'md',
    logoPosition: 'left',
    textStyle: 'modern_sans',
    fontSizeScale: 'md',
    accentColor: '#16a34a',
    headerBgColor: '#f8fafc',
    paperStyle: 'a4_clean',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerAddress: '',
    customerDistrict: 'Dhaka',
    deliveryZone: 'inside_dhaka',
    courierName: 'Pathao Courier',
    items,
    currency,
    subtotal: totals.subtotal,
    deliveryCharge,
    discountAmount: 0,
    vatPercent: 0,
    vatAmount: totals.vatAmount,
    grandTotal: totals.grandTotal,
    paidAmount: 0,
    dueAmount: totals.dueAmount,
    footerNote: DEFAULT_RECEIPT_FOOTER,
    isCourierSticker: false,
    pathaoConsignmentId: '',
    pathaoOrderId: '',
    recipientZone: '',
    recipientArea: '',
    itemQuantity: 1,
    itemWeight: 0.5,
  };
}

export function applyTemplateAndSettingsToDraft(
  base: CustomerReceiptFormValues,
  template?: ReceiptTemplate | null,
  settings?: UserSettings | null,
  activeBusinessName?: string
): CustomerReceiptFormValues {
  if (template) {
    return {
      ...base,
      businessName: template.businessName,
      businessTagline: template.businessTagline,
      businessPhone: template.businessPhone,
      businessAddress: template.businessAddress,
      memoTitle: template.memoTitle || base.memoTitle,
      logoType: template.logoType,
      logoText: template.logoText,
      logoDataUrl: template.logoDataUrl,
      logoSize: template.logoSize || base.logoSize,
      logoPosition: template.logoPosition || base.logoPosition,
      textStyle: template.textStyle,
      fontSizeScale: template.fontSizeScale || base.fontSizeScale,
      accentColor: template.accentColor,
      headerBgColor: template.headerBgColor || base.headerBgColor,
      paperStyle: template.paperStyle,
      footerNote: template.footerNote,
      currency: settings?.currencyCode || base.currency,
    };
  }
  if (settings) {
    const resolvedBiz = activeBusinessName || settings.businessName || base.businessName;
    return {
      ...base,
      businessName: resolvedBiz,
      businessPhone: settings.phone || base.businessPhone,
      businessAddress: settings.address || base.businessAddress,
      logoText: (resolvedBiz || 'BD').slice(0, 2).toUpperCase(),
      currency: settings.currencyCode || base.currency,
    };
  }
  if (activeBusinessName) {
    return {
      ...base,
      businessName: activeBusinessName,
      logoText: activeBusinessName.slice(0, 2).toUpperCase(),
    };
  }
  return base;
}

export function findMatchingParcelForCustomer(
  customer: Customer,
  parcels: PathaoParcel[]
): PathaoParcel | null {
  const custPhone11 = toLocalBdPhone11(customer.phone);
  return (
    parcels.find((p) => p.customerId === customer.id && Boolean(p.consignmentId)) ||
    (custPhone11
      ? parcels.find(
          (p) =>
            toLocalBdPhone11(p.recipientPhone) === custPhone11 && Boolean(p.consignmentId)
        )
      : undefined) ||
    parcels.find((p) => p.customerId === customer.id) ||
    (custPhone11
      ? parcels.find((p) => toLocalBdPhone11(p.recipientPhone) === custPhone11)
      : undefined) ||
    null
  );
}

export function isStickerPaperStyle(paperStyle: ReceiptPaperStyle): boolean {
  return (
    paperStyle === 'sticker_2x3' ||
    paperStyle === 'sticker_3x2' ||
    paperStyle === 'sticker_4x6'
  );
}

export function buildReceiptDraftFromCustomerOrder(
  customer: Customer,
  parcel: PathaoParcel | null | undefined,
  baseDraft: CustomerReceiptFormValues,
  options?: {
    paperStyle?: ReceiptPaperStyle;
    isCourierSticker?: boolean;
    preserveDiscountAndVat?: boolean;
  }
): CustomerReceiptFormValues {
  const parsedAddr = parseBdAddressDetails(customer.address || '');
  const orderItems = getCustomerOrderItems(customer);

  const nextDeliveryCharge =
    customer.deliveryCharge !== undefined
      ? Math.max(0, Number(customer.deliveryCharge) || 0)
      : parcel?.deliveryFee !== undefined
      ? Math.max(0, Number(parcel.deliveryFee) || 0)
      : baseDraft.deliveryCharge;

  let nextItems: ReceiptLineItem[];
  if (orderItems.length > 0) {
    nextItems = orderItems.map((it) => {
      const baseName = it.productName?.trim() || 'Product';
      const detailParts = [it.productColor?.trim(), it.productSize?.trim()]
        .filter(Boolean)
        .join('/');
      const label = detailParts ? `${baseName} (${detailParts})` : baseName;
      const qty = Math.max(1, Number(it.quantity) || 1);
      const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
      return {
        name: label.slice(0, 160),
        sku: '',
        qty,
        unitPrice,
        total: Math.round(qty * unitPrice * 100) / 100,
      };
    });
  } else {
    const qty = Math.max(1, Number(customer.quantity) || 1);
    const rawGross =
      Number(customer.amountToCollect) || Number(customer.totalSpent) || 0;
    const netTotal = Math.max(
      0,
      Number(customer.unitPrice) > 0
        ? Math.round(Number(customer.unitPrice) * qty * 100) / 100
        : Math.max(0, Math.round((rawGross - nextDeliveryCharge) * 100) / 100)
    );
    const unitPrice = Math.round((netTotal / qty) * 100) / 100;
    const fallbackName =
      customer.orderDetails?.trim() ||
      customer.productName?.trim() ||
      (customer.serialNumber ? `Order #${customer.serialNumber}` : 'Customer Order');
    nextItems = [
      {
        name: fallbackName.slice(0, 160),
        sku: customer.merchantOrderId || '',
        qty,
        unitPrice,
        total: Math.round(qty * unitPrice * 100) / 100,
      },
    ];
  }

  const discount = options?.preserveDiscountAndVat ? baseDraft.discountAmount : 0;
  const vatPct = options?.preserveDiscountAndVat ? baseDraft.vatPercent : 0;

  const subtotalGuess = nextItems.reduce((sum, it) => sum + it.total, 0);
  const roughTotal = Math.max(0, subtotalGuess + nextDeliveryCharge - discount);
  const normalizedStatus = normalizeCustomerOrderStatus(customer.orderStatus);
  const hasPaidOrDueMeta =
    customer.paidAmount !== undefined ||
    customer.dueAmount !== undefined ||
    normalizedStatus === 'paid_delivered' ||
    normalizedStatus === 'due';
  const resolvedPaid = hasPaidOrDueMeta
    ? customer.paidAmount !== undefined
      ? Math.max(0, Number(customer.paidAmount) || 0)
      : normalizedStatus === 'paid_delivered'
      ? roughTotal
      : 0
    : 0;

  const totals = computeReceiptTotals(
    nextItems,
    nextDeliveryCharge,
    discount,
    vatPct,
    resolvedPaid
  );

  const mappedPayment: ReceiptPaymentMethod =
    customer.numberOption === 'bKash' ||
    customer.numberOption === 'Nagad' ||
    customer.numberOption === 'Rocket'
      ? customer.numberOption
      : resolvedPaid >= totals.grandTotal && totals.grandTotal > 0
      ? 'Cash'
      : 'Cash on Delivery';

  const district =
    (customer.district || parsedAddr.district || 'Dhaka').trim() || 'Dhaka';
  const isDhaka =
    district.toLowerCase() === 'dhaka' || district.toLowerCase() === 'savar';
  const deliveryZone: DeliveryZone = isDhaka ? 'inside_dhaka' : 'outside_dhaka';

  const totalQty =
    parcel?.itemQuantity ||
    nextItems.reduce((sum, it) => sum + (Number(it.qty) || 1), 0) ||
    1;

  const courierLabel = parcel
    ? COURIER_PROVIDER_LABELS[parcel.courierProvider || 'pathao'] || 'Pathao Courier'
    : baseDraft.courierName || 'Pathao Courier';

  const cleanPhone = customer.phone
    ? isValidBdPhone(customer.phone)
      ? normalizeBdPhone(customer.phone)
      : customer.phone.trim()
    : '';

  const paperStyle = options?.paperStyle || baseDraft.paperStyle;
  const isCourierSticker =
    options?.isCourierSticker !== undefined
      ? options.isCourierSticker
      : isStickerPaperStyle(paperStyle)
      ? true
      : baseDraft.isCourierSticker;

  return {
    ...baseDraft,
    paperStyle,
    isCourierSticker,
    receiptNumber: customer.serialNumber
      ? `SL-${String(customer.serialNumber).padStart(4, '0')}`
      : generateReceiptNumber(),
    customerName: customer.name || 'Customer',
    customerPhone: cleanPhone,
    customerEmail: customer.email || '',
    customerDistrict: district,
    customerAddress: customer.address || '',
    deliveryZone,
    courierName: courierLabel || 'Pathao Courier',
    paymentMethod: mappedPayment,
    deliveryCharge: nextDeliveryCharge,
    discountAmount: discount,
    vatPercent: vatPct,
    paidAmount: resolvedPaid,
    items: nextItems,
    subtotal: totals.subtotal,
    vatAmount: totals.vatAmount,
    grandTotal: totals.grandTotal,
    dueAmount: totals.dueAmount,
    status:
      totals.dueAmount <= 0.001 && totals.grandTotal > 0
        ? 'paid'
        : resolvedPaid > 0
        ? 'partial'
        : 'cod',
    pathaoConsignmentId: parcel?.consignmentId || '',
    pathaoOrderId:
      parcel?.merchantOrderId ||
      customer.merchantOrderId ||
      (customer.serialNumber ? `SL-${customer.serialNumber}` : ''),
    recipientZone:
      customer.zone ||
      parsedAddr.zone ||
      (parcel?.zoneId ? `Zone ${parcel.zoneId}` : ''),
    recipientArea:
      customer.area ||
      parsedAddr.area ||
      (parcel?.areaId ? `Area ${parcel.areaId}` : ''),
    itemQuantity: totalQty,
    itemWeight: parcel?.itemWeight || customer.itemWeight || baseDraft.itemWeight || 0.5,
  };
}

export function expandReceiptCopies(
  entries: Array<{ receipt: CustomerReceiptFormValues; copies: number }>
): CustomerReceiptFormValues[] {
  const expanded: CustomerReceiptFormValues[] = [];
  for (const entry of entries) {
    const safeCopies = Math.max(1, Math.min(50, Math.round(Number(entry.copies) || 1)));
    for (let i = 0; i < safeCopies; i++) {
      expanded.push(entry.receipt);
    }
  }
  return expanded;
}

export type BulkPrintLayout = 'per_page' | 'a4_grid';

export function getPrintPageRuleForPaperStyle(
  paperStyle: ReceiptPaperStyle,
  bulkLayout: BulkPrintLayout = 'per_page'
): string {
  if (bulkLayout === 'a4_grid') {
    if (paperStyle === 'sticker_4x6' || paperStyle === 'a5_half') {
      return '@page { size: A4 landscape; margin: 6mm; }';
    }
    return '@page { size: A4 portrait; margin: 6mm; }';
  }
  switch (paperStyle) {
    case 'sticker_2x3':
      return '@page { size: 50.8mm 76.2mm; margin: 0; }';
    case 'sticker_3x2':
      return '@page { size: 76.2mm 50.8mm; margin: 0; }';
    case 'sticker_4x6':
      return '@page { size: 101.6mm 152.4mm; margin: 0; }';
    case 'pos_thermal':
      return '@page { size: 80mm auto; margin: 2mm; }';
    case 'thermal_58mm':
      return '@page { size: 58mm auto; margin: 2mm; }';
    case 'a5_half':
      return '@page { size: A5 portrait; margin: 6mm; }';
    default:
      return '@page { size: A4 portrait; margin: 8mm; }';
  }
}
