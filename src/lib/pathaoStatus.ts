import type { CustomerOrderStatus } from '../types/index.ts';

export interface ParsedPathaoOrderBilling {
  consignmentId: string;
  orderStatus: string;
  orderStatusSlug: string;
  deliveryFee: number;
  codFee: number;
  returnFee: number;
  additionalCharge: number;
  discount: number;
  totalFee: number;
  amountToCollect: number;
  collectedAmount: number;
  updatedAt: string;
  hasBillingBreakdown: boolean;
}

export interface ParsedPathaoPricePlan {
  price: number;
  basePrice: number;
  discount: number;
  promoDiscount: number;
  additionalCharge: number;
  deliveryFee: number;
  codEnabled: boolean;
  codPercentage: number;
  codFee: number;
  totalFee: number;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function toNum(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function firstPositive(...vals: unknown[]): number {
  for (const v of vals) {
    const n = toNum(v);
    if (n > 0) return round2(n);
  }
  return 0;
}

function firstNonNegative(...vals: unknown[]): number {
  for (const v of vals) {
    if (v === null || v === undefined || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return round2(n);
  }
  return 0;
}

const FINAL_CUSTOMER_STATUSES = new Set<string>([
  'paid_delivered',
  'paid_return',
  'unpaid_return',
  'no_call',
  'received',
  'rejected',
]);

export function isCustomerStatusTrackable(orderStatus?: string | null): boolean {
  const norm = String(orderStatus || 'pending').trim().toLowerCase();
  if (!norm) return true;
  return !FINAL_CUSTOMER_STATUSES.has(norm);
}

export function mapPathaoStatusToCustomerStatus(
  rawStatus?: string | null,
  options?: { currentStatus?: string; paidAmount?: number }
): CustomerOrderStatus | null {
  const raw = String(rawStatus || '').trim();
  if (!raw) return null;

  const slug = raw
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_');

  const currentStatus = String(options?.currentStatus || '').trim().toLowerCase();
  const paidAmount = Math.max(0, Number(options?.paidAmount) || 0);

  if (
    slug === 'delivered' ||
    slug === 'delivered_approval_pending' ||
    slug === 'payment_invoice_created' ||
    slug === 'paid'
  ) {
    return 'paid_delivered';
  }

  if (
    slug === 'partial_delivery' ||
    slug === 'partial_delivered' ||
    slug === 'partial_delivery_approval_pending'
  ) {
    return 'due';
  }

  if (slug === 'paid_return' || slug === 'paid_returned') {
    return 'paid_return';
  }

  if (
    slug === 'return' ||
    slug === 'returned' ||
    slug === 'return_ongoing' ||
    slug === 'return_at_sorting' ||
    slug === 'return_in_transit' ||
    slug === 'delivery_failed' ||
    slug === 'exchange'
  ) {
    if (currentStatus === 'paid_return' || paidAmount > 0.001) {
      return 'paid_return';
    }
    return 'unpaid_return';
  }

  if (
    slug === 'pickup_cancelled' ||
    slug === 'cancelled' ||
    slug === 'order_cancelled' ||
    slug === 'canceled'
  ) {
    return 'rejected';
  }

  if (
    slug === 'at_the_sorting_hub' ||
    slug === 'in_transit' ||
    slug === 'received_at_last_mile_hub' ||
    slug === 'assigned_for_delivery' ||
    slug === 'out_for_delivery' ||
    slug === 'transit'
  ) {
    return 'sent_to_hub';
  }

  if (
    slug === 'pending' ||
    slug === 'pickup_requested' ||
    slug === 'assigned_for_pickup' ||
    slug === 'picked' ||
    slug === 'hold' ||
    slug === 'on_hold' ||
    slug === 'pickup_failed'
  ) {
    return 'booked';
  }

  return null;
}

export function parsePathaoOrderBillingPayload(
  raw: unknown,
  fallbackConsignmentId = ''
): ParsedPathaoOrderBilling {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawData = obj.data;
  const dataLevel: Record<string, unknown> = Array.isArray(rawData)
    ? ((rawData[0] as Record<string, unknown>) || obj)
    : rawData && typeof rawData === 'object'
    ? Array.isArray((rawData as Record<string, unknown>).data)
      ? (((rawData as Record<string, unknown>).data as unknown[])[0] as Record<string, unknown>) ||
        (rawData as Record<string, unknown>)
      : (rawData as Record<string, unknown>)
    : obj;
  const nestedOrder =
    dataLevel.order && typeof dataLevel.order === 'object'
      ? (dataLevel.order as Record<string, unknown>)
      : dataLevel;
  const billingObj =
    nestedOrder.billing && typeof nestedOrder.billing === 'object'
      ? (nestedOrder.billing as Record<string, unknown>)
      : dataLevel.billing && typeof dataLevel.billing === 'object'
      ? (dataLevel.billing as Record<string, unknown>)
      : nestedOrder.fee_details && typeof nestedOrder.fee_details === 'object'
      ? (nestedOrder.fee_details as Record<string, unknown>)
      : nestedOrder.charges && typeof nestedOrder.charges === 'object'
      ? (nestedOrder.charges as Record<string, unknown>)
      : nestedOrder;
  const invoiceObj =
    nestedOrder.invoice && typeof nestedOrder.invoice === 'object'
      ? (nestedOrder.invoice as Record<string, unknown>)
      : {};

  const consignmentId = String(
    nestedOrder.consignment_id ??
      dataLevel.consignment_id ??
      obj.consignment_id ??
      fallbackConsignmentId
  ).trim();

  const orderStatus = String(
    nestedOrder.order_status ??
      nestedOrder.status ??
      nestedOrder.order_status_text ??
      dataLevel.order_status ??
      dataLevel.status ??
      'Pending'
  ).trim();

  const orderStatusSlug = String(
    nestedOrder.order_status_slug ??
      nestedOrder.status_slug ??
      dataLevel.order_status_slug ??
      ''
  ).trim();

  const deliveryFee = firstPositive(
    billingObj.delivery_fee,
    billingObj.delivery_charge,
    billingObj.order_delivery_fee,
    billingObj.shipping_fee,
    billingObj.base_fee,
    billingObj.price,
    nestedOrder.delivery_fee,
    nestedOrder.delivery_charge,
    nestedOrder.order_delivery_fee,
    nestedOrder.shipping_fee,
    invoiceObj.delivery_fee,
    dataLevel.delivery_fee
  );

  const codFee = firstPositive(
    billingObj.cod_fee,
    billingObj.cod_charge,
    billingObj.cash_on_delivery_fee,
    nestedOrder.cod_fee,
    nestedOrder.cod_charge,
    nestedOrder.cash_on_delivery_fee,
    invoiceObj.cod_fee,
    dataLevel.cod_fee
  );

  const returnFee = firstPositive(
    billingObj.return_fee,
    billingObj.return_charge,
    billingObj.return_delivery_fee,
    billingObj.reverse_delivery_fee,
    nestedOrder.return_fee,
    nestedOrder.return_charge,
    nestedOrder.return_delivery_fee,
    nestedOrder.reverse_delivery_fee,
    invoiceObj.return_fee,
    dataLevel.return_fee
  );

  const additionalCharge = firstPositive(
    billingObj.additional_charge,
    billingObj.extra_charge,
    billingObj.weight_charge,
    billingObj.extra_weight_charge,
    nestedOrder.additional_charge,
    nestedOrder.extra_charge,
    invoiceObj.additional_charge,
    dataLevel.additional_charge
  );

  const discount = firstPositive(
    billingObj.discount,
    billingObj.promo_discount,
    nestedOrder.discount,
    nestedOrder.promo_discount,
    invoiceObj.discount,
    dataLevel.discount
  );

  const explicitTotalFee = firstPositive(
    billingObj.total_fee,
    billingObj.total_charge,
    billingObj.total_delivery_fee,
    billingObj.total_price,
    billingObj.billing_amount,
    billingObj.net_payable,
    nestedOrder.total_fee,
    nestedOrder.total_charge,
    nestedOrder.total_delivery_fee,
    nestedOrder.total_price,
    invoiceObj.total_fee,
    dataLevel.total_fee,
    dataLevel.total_charge
  );

  const forwardWithoutReturn = Math.max(
    0,
    round2(deliveryFee + codFee + additionalCharge - discount)
  );
  const computedTotalFee = Math.max(
    0,
    round2(deliveryFee + codFee + returnFee + additionalCharge - discount)
  );
  const totalFee =
    explicitTotalFee > 0
      ? returnFee > 0 &&
        computedTotalFee > explicitTotalFee + 0.5 &&
        Math.abs(explicitTotalFee - forwardWithoutReturn) <= 0.5
        ? computedTotalFee
        : explicitTotalFee
      : computedTotalFee;

  const amountToCollect = firstNonNegative(
    nestedOrder.amount_to_collect,
    nestedOrder.cod_amount,
    dataLevel.amount_to_collect
  );

  const collectedAmount = firstNonNegative(
    nestedOrder.collected_amount,
    nestedOrder.cash_collected,
    billingObj.collected_amount,
    dataLevel.collected_amount
  );

  const updatedAt = String(
    nestedOrder.updated_at ??
      nestedOrder.updated_date ??
      dataLevel.updated_at ??
      ''
  ).trim();

  const hasBillingBreakdown =
    deliveryFee > 0 || codFee > 0 || returnFee > 0 || additionalCharge > 0 || totalFee > 0;

  return {
    consignmentId,
    orderStatus: orderStatus || 'Pending',
    orderStatusSlug,
    deliveryFee,
    codFee,
    returnFee,
    additionalCharge,
    discount,
    totalFee,
    amountToCollect,
    collectedAmount,
    updatedAt,
    hasBillingBreakdown,
  };
}

export function parsePathaoPricePlanPayload(
  raw: unknown,
  amountToCollect = 0
): ParsedPathaoPricePlan {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const data =
    obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : obj;

  const basePrice = round2(
    firstNonNegative(data.price, data.base_price, data.delivery_fee, data.final_price)
  );
  const discount = round2(firstNonNegative(data.discount));
  const promoDiscount = round2(firstNonNegative(data.promo_discount));
  const additionalCharge = round2(firstNonNegative(data.additional_charge));
  const finalPrice = round2(firstNonNegative(data.final_price));

  const deliveryFee =
    finalPrice > 0
      ? finalPrice
      : Math.max(0, round2(basePrice - discount - promoDiscount + additionalCharge));
  const price = deliveryFee > 0 ? deliveryFee : basePrice;

  const codPercentage = Math.max(0, toNum(data.cod_percentage));
  const codEnabled =
    data.cod_enabled === undefined ? codPercentage > 0 : Boolean(data.cod_enabled);
  const explicitCodFee = firstNonNegative(data.cod_fee, data.cod_charge);
  const safeCollect = Math.max(0, Number(amountToCollect) || 0);
  const codFee =
    explicitCodFee > 0
      ? explicitCodFee
      : codEnabled && codPercentage > 0 && safeCollect > 0
      ? round2((safeCollect * codPercentage) / 100)
      : 0;

  const totalFee = round2(deliveryFee + codFee);

  return {
    price,
    basePrice,
    discount,
    promoDiscount,
    additionalCharge,
    deliveryFee,
    codEnabled,
    codPercentage,
    codFee,
    totalFee,
  };
}
