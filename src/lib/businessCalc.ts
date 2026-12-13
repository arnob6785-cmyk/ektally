import {
  AppMode,
  BusinessPartner,
  CurrencyCode,
  Customer,
  Expense,
  ExpenseCategoryItem,
  PaymentMethod,
  Product,
} from '../types';
import {
  BUSINESS_EXPENSE_CATEGORIES,
  convertToBdt,
  EXPENSE_CATEGORY_LABELS,
  getCustomerEffectiveDeliveryCost,
  getCustomerOrderItems,
  getCustomerOrderTotals,
  getCustomerPaidProductRevenue,
  isCustomerReturnedStatus,
  isValidBdPhone,
  normalizeBdPhone,
  normalizeCustomerOrderStatus,
  normalizeImportedOrderStatus,
  PERSONAL_EXPENSE_CATEGORIES,
  parseCsvText,
  resolveCategoryLabel,
  resolveCustomerPayment,
  resolveExpensePayment,
} from './utils';
import type { CustomerImportRowInput, ExpenseImportRowInput } from './validators/schemas';

export type CalcIncomePool =
  | 'revenue_plus_invest'
  | 'revenue_only'
  | 'invest_only'
  | 'invest_minus_revenue'
  | 'revenue_minus_invest';
export type CalcDeliveryMode = 'add' | 'exclude' | 'subtract';

export interface ItemProfitInput {
  sellingPrice: number;
  purchaseCost: number;
  quantity: number;
  deliveryChargePerOrder: number;
  adCostPerOrder: number;
  packagingCostPerUnit?: number;
  returnRatePercent?: number;
  additionalFixedCost?: number;
}

export interface ItemProfitResult {
  quantity: number;
  deliveredUnits: number;
  returnedUnits: number;
  grossRevenue: number;
  effectiveRevenue: number;
  cogsTotal: number;
  deliveryTotal: number;
  adSpendTotal: number;
  fixedCostTotal: number;
  totalCost: number;
  netProfit: number;
  unitMargin: number;
  profitMarginPercent: number;
  roiPercent: number;
  breakEvenUnits: number | null;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function calculateItemProfitAnalysis(input: ItemProfitInput): ItemProfitResult {
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);
  const purchaseCost = Math.max(0, Number(input.purchaseCost) || 0);
  const quantity = Math.max(0, Math.round(Number(input.quantity) || 0));
  const deliveryPerOrder = Math.max(0, Number(input.deliveryChargePerOrder) || 0);
  const adPerOrder = Math.max(0, Number(input.adCostPerOrder) || 0);
  const packagingPerUnit = Math.max(0, Number(input.packagingCostPerUnit) || 0);
  const returnRate = Math.max(0, Math.min(100, Number(input.returnRatePercent) || 0));
  const fixedCost = Math.max(0, Number(input.additionalFixedCost) || 0);

  const deliveredUnits = round2(quantity * (1 - returnRate / 100));
  const returnedUnits = round2(quantity - deliveredUnits);
  const grossRevenue = round2(sellingPrice * quantity);
  const effectiveRevenue = round2(sellingPrice * deliveredUnits);

  const cogsTotal = round2((purchaseCost + packagingPerUnit) * quantity);
  const deliveryTotal = round2(deliveryPerOrder * quantity);
  const adSpendTotal = round2(adPerOrder * quantity);
  const totalCost = round2(cogsTotal + deliveryTotal + adSpendTotal + fixedCost);

  const netProfit = round2(effectiveRevenue - totalCost);
  const unitMargin = quantity > 0 ? round2(netProfit / quantity) : 0;
  const profitMarginPercent = effectiveRevenue > 0 ? round2((netProfit / effectiveRevenue) * 100) : 0;
  const roiPercent = totalCost > 0 ? round2((netProfit / totalCost) * 100) : 0;

  const perUnitContribution =
    sellingPrice * (1 - returnRate / 100) - (purchaseCost + packagingPerUnit + deliveryPerOrder + adPerOrder);
  const breakEvenUnits =
    fixedCost <= 0
      ? perUnitContribution > 0
        ? 0
        : null
      : perUnitContribution > 0
      ? Math.ceil(fixedCost / perUnitContribution)
      : null;

  return {
    quantity,
    deliveredUnits,
    returnedUnits,
    grossRevenue,
    effectiveRevenue,
    cogsTotal,
    deliveryTotal,
    adSpendTotal,
    fixedCostTotal: round2(fixedCost),
    totalCost,
    netProfit,
    unitMargin,
    profitMarginPercent,
    roiPercent,
    breakEvenUnits,
  };
}

export interface BusinessSimulationInput {
  customers: Customer[];
  expenses: Expense[];
  partners: BusinessPartner[];
  usdToBdtRate?: number;
  incomeSource: CalcIncomePool;
  deliveryMode: CalcDeliveryMode;
  excludedCategoryKeys?: Iterable<string>;
  excludedExpenseIds?: Iterable<string>;
  usePaidExpensesOnly?: boolean;
}

export interface CalcCategoryBreakdown {
  category: string;
  count: number;
  totalAmount: number;
  paidAmount: number;
  isExcluded: boolean;
}

export interface BusinessSimulationResult {
  orderCount: number;
  productRevenueNet: number;
  returnDeliveryLoss: number;
  activeDeliveryFees: number;
  deliveryAdjustment: number;
  adjustedRevenue: number;
  investedTotal: number;
  investedPaidTotal: number;
  investedDueTotal: number;
  investMinusRevenue: number;
  revenueMinusInvest: number;
  incomePoolTotal: number;
  allExpensesTotal: number;
  activeExpenseTotal: number;
  excludedExpenseTotal: number;
  activeExpenseCount: number;
  excludedExpenseCount: number;
  netResult: number;
  operatingProfitLoss: number;
  roiOnInvestPercent: number;
  categoryBreakdown: CalcCategoryBreakdown[];
}

export function resolvePartnerPaymentClient(
  partner: Pick<BusinessPartner, 'investedAmount' | 'paidAmount' | 'dueAmount'>
): {
  investedAmount: number;
  paidAmount: number;
  dueAmount: number;
  status: 'paid' | 'partial' | 'due';
} {
  const invested = Math.max(0, round2(Number(partner.investedAmount) || 0));
  const hasExplicitPaid =
    partner.paidAmount !== undefined && !Number.isNaN(Number(partner.paidAmount));
  let paid: number;
  let due: number;

  if (hasExplicitPaid) {
    paid = Math.min(invested, Math.max(0, round2(Number(partner.paidAmount) || 0)));
    due = Math.max(0, round2(invested - paid));
  } else {
    due = Math.min(invested, Math.max(0, round2(Number(partner.dueAmount) || 0)));
    paid = Math.max(0, round2(invested - due));
  }

  const status: 'paid' | 'partial' | 'due' =
    due <= 0.001 && (paid > 0 || invested === 0)
      ? 'paid'
      : paid <= 0.001
      ? 'due'
      : 'partial';

  return {
    investedAmount: invested,
    paidAmount: paid,
    dueAmount: due,
    status,
  };
}

export function computePartnerAutoShares(
  partners: BusinessPartner[],
  usdToBdtRate = 120
): Array<{ id: string; paidBdt: number; sharePercent: number }> {
  const paidRows = partners.map((p) => {
    const pay = resolvePartnerPaymentClient(p);
    return {
      id: p.id,
      paidBdt: convertToBdt(pay.paidAmount, p.currency, usdToBdtRate),
    };
  });
  const totalPaidBdt = paidRows.reduce((s, r) => s + r.paidBdt, 0);
  return paidRows.map((r) => ({
    id: r.id,
    paidBdt: round2(r.paidBdt),
    sharePercent: totalPaidBdt > 0 ? round2((r.paidBdt / totalPaidBdt) * 100) : 0,
  }));
}

export function calculateBusinessSimulation(
  input: BusinessSimulationInput
): BusinessSimulationResult {
  const rate = Math.max(1, Number(input.usdToBdtRate) || 120);
  const excludedCategories = new Set(input.excludedCategoryKeys || []);
  const excludedIds = new Set(input.excludedExpenseIds || []);
  const usePaidOnly = Boolean(input.usePaidExpensesOnly);

  const approvedCustomers = input.customers.filter((c) => c.approvalStatus !== 'rejected' && c.approvalStatus !== 'pending_approval');

  let productRevenueNet = 0;
  let returnDeliveryLoss = 0;
  let activeDeliveryFees = 0;

  for (const c of approvedCustomers) {
    const effectiveDeliveryCost = getCustomerEffectiveDeliveryCost(c);
    const normStatus = normalizeCustomerOrderStatus(c.orderStatus);
    const paidNet = getCustomerPaidProductRevenue(c);

    if (normStatus === 'unpaid_return' || normStatus === 'no_call') {
      returnDeliveryLoss += effectiveDeliveryCost;
      productRevenueNet += paidNet; // paidNet is -effectiveDeliveryCost
    } else if (normStatus === 'paid_return') {
      const loss = Math.max(0, round2(-paidNet));
      returnDeliveryLoss += loss;
      productRevenueNet += paidNet; // -loss when delivery fee exceeds paid amount, or surplus
    } else if (!isCustomerReturnedStatus(normStatus)) {
      const safePaidNet = Math.max(0, paidNet);
      productRevenueNet += safePaidNet;
      if (effectiveDeliveryCost > 0) {
        activeDeliveryFees += effectiveDeliveryCost;
      }
    }
  }

  productRevenueNet = round2(productRevenueNet);
  returnDeliveryLoss = round2(returnDeliveryLoss);
  activeDeliveryFees = round2(activeDeliveryFees);

  const deliveryAdjustment =
    input.deliveryMode === 'add'
      ? activeDeliveryFees
      : input.deliveryMode === 'subtract'
      ? -activeDeliveryFees
      : 0;

  const adjustedRevenue = round2(productRevenueNet + deliveryAdjustment);

  let investedTotal = 0;
  let investedPaidTotal = 0;
  let investedDueTotal = 0;

  for (const p of input.partners) {
    const pay = resolvePartnerPaymentClient(p);
    investedTotal += convertToBdt(pay.investedAmount, p.currency, rate);
    investedPaidTotal += convertToBdt(pay.paidAmount, p.currency, rate);
    investedDueTotal += convertToBdt(pay.dueAmount, p.currency, rate);
  }

  investedTotal = round2(investedTotal);
  investedPaidTotal = round2(investedPaidTotal);
  investedDueTotal = round2(investedDueTotal);

  const investMinusRevenue = round2(investedPaidTotal - adjustedRevenue);
  const revenueMinusInvest = round2(adjustedRevenue - investedPaidTotal);

  const incomePoolTotal = round2(
    input.incomeSource === 'revenue_plus_invest'
      ? adjustedRevenue + investedPaidTotal
      : input.incomeSource === 'invest_only'
      ? investedPaidTotal
      : input.incomeSource === 'invest_minus_revenue'
      ? investMinusRevenue
      : input.incomeSource === 'revenue_minus_invest'
      ? revenueMinusInvest
      : adjustedRevenue
  );

  let allExpensesTotal = 0;
  let activeExpenseTotal = 0;
  let excludedExpenseTotal = 0;
  let activeExpenseCount = 0;
  let excludedExpenseCount = 0;
  const catMap = new Map<string, { count: number; totalAmount: number; paidAmount: number }>();

  for (const exp of input.expenses) {
    const payment = resolveExpensePayment(exp);
    const rawVal = usePaidOnly ? payment.paidAmount : Number(exp.amount) || 0;
    const valBdt = convertToBdt(rawVal, exp.currency, rate);
    const paidBdt = convertToBdt(payment.paidAmount, exp.currency, rate);
    allExpensesTotal += valBdt;

    const prevCat = catMap.get(exp.category) || { count: 0, totalAmount: 0, paidAmount: 0 };
    prevCat.count += 1;
    prevCat.totalAmount = round2(prevCat.totalAmount + valBdt);
    prevCat.paidAmount = round2(prevCat.paidAmount + paidBdt);
    catMap.set(exp.category, prevCat);

    const isExcluded = excludedCategories.has(exp.category) || excludedIds.has(exp.id);
    if (isExcluded) {
      excludedExpenseTotal += valBdt;
      excludedExpenseCount += 1;
    } else {
      activeExpenseTotal += valBdt;
      activeExpenseCount += 1;
    }
  }

  allExpensesTotal = round2(allExpensesTotal);
  activeExpenseTotal = round2(activeExpenseTotal);
  excludedExpenseTotal = round2(excludedExpenseTotal);

  const netResult = round2(incomePoolTotal - activeExpenseTotal);
  const operatingProfitLoss = round2(adjustedRevenue - activeExpenseTotal);
  const roiOnInvestPercent =
    investedPaidTotal > 0 ? round2((operatingProfitLoss / investedPaidTotal) * 100) : 0;

  const categoryBreakdown: CalcCategoryBreakdown[] = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      count: info.count,
      totalAmount: info.totalAmount,
      paidAmount: info.paidAmount,
      isExcluded: excludedCategories.has(category),
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  return {
    orderCount: approvedCustomers.length,
    productRevenueNet,
    returnDeliveryLoss,
    activeDeliveryFees,
    deliveryAdjustment: round2(deliveryAdjustment),
    adjustedRevenue,
    investedTotal,
    investedPaidTotal,
    investedDueTotal,
    investMinusRevenue,
    revenueMinusInvest,
    incomePoolTotal,
    allExpensesTotal,
    activeExpenseTotal,
    excludedExpenseTotal,
    activeExpenseCount,
    excludedExpenseCount,
    netResult,
    operatingProfitLoss,
    roiOnInvestPercent,
    categoryBreakdown,
  };
}

export type SingleItemInvestBasis = 'product_stock' | 'partner_capital' | 'custom';
export type SingleItemCogsScope = 'paid_units' | 'active_units';

export interface CalcSelectableProduct {
  id: string;
  name: string;
  sku: string;
  purchaseCost: number;
  sellingPrice: number;
  stockQty: number;
  isInventoryProduct: boolean;
  orderCount: number;
}

export function buildCalcSelectableProducts(
  products: Product[],
  customers: Customer[]
): CalcSelectableProduct[] {
  const knownIds = new Set(products.map((p) => p.id));
  const approvedCustomers = customers.filter(
    (c) => c.approvalStatus !== 'rejected' && c.approvalStatus !== 'pending_approval'
  );

  const countByInvId = new Map<string, number>();
  const invByNameLower = new Map<string, Product>();
  const invBySkuLower = new Map<string, Product>();
  for (const p of products) {
    const nl = p.name.trim().toLowerCase();
    if (nl && !invByNameLower.has(nl)) invByNameLower.set(nl, p);
    const sl = (p.sku || '').trim().toLowerCase();
    if (sl && !invBySkuLower.has(sl)) invBySkuLower.set(sl, p);
  }

  const virtualByNameLower = new Map<
    string,
    { name: string; orderCount: number; priceSum: number; priceCount: number }
  >();

  for (const c of approvedCustomers) {
    const items = getCustomerOrderItems(c);
    const seenInvForOrder = new Set<string>();
    const seenVirtForOrder = new Set<string>();

    for (const it of items) {
      const pid = (it.productId || '').trim();
      const nl = (it.productName || '').trim().toLowerCase();
      let matchedInv: Product | undefined;

      if (pid && knownIds.has(pid)) {
        matchedInv = products.find((p) => p.id === pid);
      } else if (nl) {
        matchedInv = invByNameLower.get(nl) || invBySkuLower.get(nl);
      }

      if (matchedInv) {
        if (!seenInvForOrder.has(matchedInv.id)) {
          seenInvForOrder.add(matchedInv.id);
          countByInvId.set(matchedInv.id, (countByInvId.get(matchedInv.id) || 0) + 1);
        }
      } else if (nl) {
        const existingVirt = virtualByNameLower.get(nl) || {
          name: it.productName.trim(),
          orderCount: 0,
          priceSum: 0,
          priceCount: 0,
        };
        if (!seenVirtForOrder.has(nl)) {
          seenVirtForOrder.add(nl);
          existingVirt.orderCount += 1;
        }
        if ((Number(it.unitPrice) || 0) > 0) {
          existingVirt.priceSum += Number(it.unitPrice) || 0;
          existingVirt.priceCount += 1;
        }
        virtualByNameLower.set(nl, existingVirt);
      }
    }
  }

  const invRows: CalcSelectableProduct[] = products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku || '',
    purchaseCost: Math.max(0, Number(p.purchaseCost) || 0),
    sellingPrice: Math.max(0, Number(p.sellingPrice) || 0),
    stockQty: Math.max(0, Number(p.stockQty) || 0),
    isInventoryProduct: true,
    orderCount: countByInvId.get(p.id) || 0,
  }));

  const virtRows: CalcSelectableProduct[] = Array.from(virtualByNameLower.entries()).map(
    ([nl, info]) => ({
      id: `__order_name__:${nl}`,
      name: info.name,
      sku: 'ORDER-ITEM',
      purchaseCost: 0,
      sellingPrice:
        info.priceCount > 0 ? round2(info.priceSum / info.priceCount) : 0,
      stockQty: 0,
      isInventoryProduct: false,
      orderCount: info.orderCount,
    })
  );

  return [...invRows, ...virtRows].sort((a, b) => {
    if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
    return a.name.localeCompare(b.name);
  });
}

export interface SingleItemOrderRow {
  customerId: string;
  serialNumber: number;
  customerName: string;
  orderDate: string;
  orderStatus: string;
  matchedQty: number;
  variantSummary: string;
  itemOrderValue: number;
  itemPaidRevenue: number;
  allocatedDelivery: number;
  returnDeliveryLoss: number;
  isPaidCompleted: boolean;
  isReturned: boolean;
}

export interface SingleItemLedgerInput {
  product: Pick<Product, 'id' | 'name' | 'sku' | 'purchaseCost' | 'sellingPrice'> & {
    stockQty?: number;
  };
  allInventoryProductIds?: Iterable<string>;
  customers: Customer[];
  expenses: Expense[];
  partners?: BusinessPartner[];
  incomeSource?: CalcIncomePool;
  investBasis?: SingleItemInvestBasis;
  customInvestAmount?: number;
  customExtraCost?: number;
  cogsScope?: SingleItemCogsScope;
  deliveryMode: CalcDeliveryMode;
  includeProductPurchaseCogs?: boolean;
  excludedCategoryKeys?: Iterable<string>;
  excludedExpenseIds?: Iterable<string>;
  usePaidExpensesOnly?: boolean;
  usdToBdtRate?: number;
}

export interface SingleItemLedgerResult {
  ordersCount: number;
  paidOrderCount: number;
  pendingOrderCount: number;
  returnedOrderCount: number;
  unitsOrdered: number;
  unitsSold: number;
  unitsPendingDue: number;
  unitsReturned: number;
  grossItemSales: number;
  pendingDueValue: number;
  avgSellingPrice: number;
  productRevenueNet: number;
  returnDeliveryLoss: number;
  activeDeliveryFees: number;
  deliveryAdjustment: number;
  adjustedRevenue: number;
  itemCogsCost: number;
  linkedProductExpensesTotal: number;
  productStockInvestValue: number;
  partnerCapitalPaidTotal: number;
  selectedInvestTotal: number;
  investMinusRevenue: number;
  revenueMinusInvest: number;
  incomePoolTotal: number;
  customExtraCost: number;
  allExpensesTotal: number;
  activeExpenseTotal: number;
  excludedExpenseTotal: number;
  activeExpenseCount: number;
  excludedExpenseCount: number;
  operatingProfitLoss: number;
  netProfitLoss: number;
  profitMarginPercent: number;
  roiOnInvestPercent: number;
  categoryBreakdown: CalcCategoryBreakdown[];
  matchedOrderRows: SingleItemOrderRow[];
}

export function calculateSingleItemLedgerSimulation(
  input: SingleItemLedgerInput
): SingleItemLedgerResult {
  const rate = Math.max(1, Number(input.usdToBdtRate) || 120);
  const excludedCategories = new Set(input.excludedCategoryKeys || []);
  const excludedIds = new Set(input.excludedExpenseIds || []);
  const knownProductIds = new Set(input.allInventoryProductIds || []);
  const usePaidOnly = Boolean(input.usePaidExpensesOnly);
  const includeCogs = input.includeProductPurchaseCogs !== false;
  const cogsScope: SingleItemCogsScope = input.cogsScope || 'paid_units';
  const incomeSource: CalcIncomePool = input.incomeSource || 'revenue_only';
  const investBasis: SingleItemInvestBasis = input.investBasis || 'product_stock';
  const customExtraCost = Math.max(0, round2(Number(input.customExtraCost) || 0));

  const isVirtualNameProduct = input.product.id.startsWith('__order_name__:');
  const targetNameLower = input.product.name.trim().toLowerCase();
  const targetSkuLower = (input.product.sku || '').trim().toLowerCase();
  const hasRealSku = targetSkuLower !== '' && targetSkuLower !== 'order-item';

  const approvedCustomers = input.customers.filter(
    (c) => c.approvalStatus !== 'rejected' && c.approvalStatus !== 'pending_approval'
  );

  let ordersCount = 0;
  let paidOrderCount = 0;
  let pendingOrderCount = 0;
  let returnedOrderCount = 0;
  let unitsOrdered = 0;
  let unitsSold = 0;
  let unitsPendingDue = 0;
  let unitsReturned = 0;
  let grossItemSales = 0;
  let pendingDueValue = 0;
  let productRevenueNet = 0;
  let returnDeliveryLoss = 0;
  let activeDeliveryFees = 0;
  const matchedOrderRows: SingleItemOrderRow[] = [];

  for (let idx = 0; idx < approvedCustomers.length; idx += 1) {
    const c = approvedCustomers[idx];
    const items = getCustomerOrderItems(c);
    const matchedItems = items.filter((it) => {
      const itPid = (it.productId || '').trim();
      if (!isVirtualNameProduct && itPid !== '') {
        if (itPid === input.product.id) return true;
        if (knownProductIds.has(itPid)) return false;
      }
      const itNameLower = (it.productName || '').trim().toLowerCase();
      if (targetNameLower !== '' && itNameLower === targetNameLower) return true;
      if (hasRealSku && itNameLower === targetSkuLower) return true;
      return false;
    });

    if (matchedItems.length === 0) continue;

    ordersCount += 1;
    const totals = getCustomerOrderTotals(c);
    const matchedQtyRaw = matchedItems.reduce(
      (s, it) => s + Math.max(0, Number(it.quantity) || 0),
      0
    );
    const matchedQty = matchedQtyRaw > 0 ? matchedQtyRaw : matchedItems.length;
    const matchedSubtotalRaw = matchedItems.reduce(
      (s, it) =>
        s + Math.max(0, Number(it.quantity) || 0) * Math.max(0, Number(it.unitPrice) || 0),
      0
    );

    const shareRatio =
      matchedItems.length === items.length
        ? 1
        : totals.productSubtotal > 0 && matchedSubtotalRaw > 0
        ? matchedSubtotalRaw / totals.productSubtotal
        : totals.totalQuantity > 0
        ? matchedQty / totals.totalQuantity
        : 1;

    const itemOrderValue = round2(
      matchedSubtotalRaw > 0 ? matchedSubtotalRaw : totals.productSubtotal * shareRatio
    );

    unitsOrdered += matchedQty;
    const normStatus = normalizeCustomerOrderStatus(c.orderStatus);
    const payment = resolveCustomerPayment(c);
    const effectiveDeliveryCost = getCustomerEffectiveDeliveryCost(c);
    const allocatedDelivery = round2(effectiveDeliveryCost * shareRatio);
    const paidNet = getCustomerPaidProductRevenue(c);
    const variantSummary = matchedItems
      .map((it) => [it.productColor, it.productSize].filter(Boolean).join(' / '))
      .filter(Boolean)
      .join(', ');

    if (normStatus === 'unpaid_return' || normStatus === 'no_call') {
      returnedOrderCount += 1;
      unitsReturned += matchedQty;
      returnDeliveryLoss += allocatedDelivery;
      productRevenueNet -= allocatedDelivery;
      matchedOrderRows.push({
        customerId: c.id,
        serialNumber: c.serialNumber && c.serialNumber > 0 ? c.serialNumber : idx + 1,
        customerName: c.name,
        orderDate: c.orderDate || c.lastOrderDate || '',
        orderStatus: normStatus,
        matchedQty,
        variantSummary,
        itemOrderValue,
        itemPaidRevenue: allocatedDelivery > 0 ? round2(-allocatedDelivery) : 0,
        allocatedDelivery,
        returnDeliveryLoss: allocatedDelivery,
        isPaidCompleted: false,
        isReturned: true,
      });
    } else if (normStatus === 'paid_return') {
      const allocatedPaidNet = round2(paidNet * shareRatio);
      const allocatedPaidReturnLoss = Math.max(0, round2(-allocatedPaidNet));
      returnedOrderCount += 1;
      unitsReturned += matchedQty;
      returnDeliveryLoss += allocatedPaidReturnLoss;
      productRevenueNet += allocatedPaidNet;
      matchedOrderRows.push({
        customerId: c.id,
        serialNumber: c.serialNumber && c.serialNumber > 0 ? c.serialNumber : idx + 1,
        customerName: c.name,
        orderDate: c.orderDate || c.lastOrderDate || '',
        orderStatus: normStatus,
        matchedQty,
        variantSummary,
        itemOrderValue,
        itemPaidRevenue: Math.abs(allocatedPaidNet) <= 0.001 ? 0 : allocatedPaidNet,
        allocatedDelivery,
        returnDeliveryLoss: allocatedPaidReturnLoss,
        isPaidCompleted: false,
        isReturned: true,
      });
    } else if (isCustomerReturnedStatus(normStatus)) {
      returnedOrderCount += 1;
      unitsReturned += matchedQty;
      matchedOrderRows.push({
        customerId: c.id,
        serialNumber: c.serialNumber && c.serialNumber > 0 ? c.serialNumber : idx + 1,
        customerName: c.name,
        orderDate: c.orderDate || c.lastOrderDate || '',
        orderStatus: normStatus,
        matchedQty,
        variantSummary,
        itemOrderValue,
        itemPaidRevenue: 0,
        allocatedDelivery,
        returnDeliveryLoss: 0,
        isPaidCompleted: false,
        isReturned: true,
      });
    } else {
      const isPaidCompleted = payment.isFullPaid || normStatus === 'paid_delivered';
      const itemPaidRevenue = round2(Math.max(0, paidNet) * shareRatio);
      grossItemSales += itemOrderValue;
      productRevenueNet += itemPaidRevenue;

      if (isPaidCompleted) {
        paidOrderCount += 1;
        unitsSold += matchedQty;
        if (allocatedDelivery > 0) {
          activeDeliveryFees += allocatedDelivery;
        }
      } else {
        pendingOrderCount += 1;
        unitsPendingDue += matchedQty;
        pendingDueValue += Math.max(0, round2(itemOrderValue - itemPaidRevenue));
        if (payment.paidAmount > 0 && allocatedDelivery > 0) {
          activeDeliveryFees += allocatedDelivery;
        }
      }

      matchedOrderRows.push({
        customerId: c.id,
        serialNumber: c.serialNumber && c.serialNumber > 0 ? c.serialNumber : idx + 1,
        customerName: c.name,
        orderDate: c.orderDate || c.lastOrderDate || '',
        orderStatus: normStatus,
        matchedQty,
        variantSummary,
        itemOrderValue,
        itemPaidRevenue,
        allocatedDelivery,
        returnDeliveryLoss: 0,
        isPaidCompleted,
        isReturned: false,
      });
    }
  }

  grossItemSales = round2(grossItemSales);
  pendingDueValue = round2(pendingDueValue);
  productRevenueNet = round2(productRevenueNet);
  returnDeliveryLoss = round2(returnDeliveryLoss);
  activeDeliveryFees = round2(activeDeliveryFees);

  const deliveryAdjustment =
    input.deliveryMode === 'add'
      ? activeDeliveryFees
      : input.deliveryMode === 'subtract'
      ? -activeDeliveryFees
      : 0;

  const adjustedRevenue = round2(productRevenueNet + deliveryAdjustment);
  const unitPurchaseCost = Math.max(0, Number(input.product.purchaseCost) || 0);
  const cogsUnitsCount =
    cogsScope === 'active_units' ? unitsSold + unitsPendingDue : unitsSold;
  const itemCogsCost = includeCogs ? round2(cogsUnitsCount * unitPurchaseCost) : 0;

  const avgSellingPrice =
    unitsSold + unitsPendingDue > 0
      ? round2(grossItemSales / (unitsSold + unitsPendingDue))
      : Math.max(0, Number(input.product.sellingPrice) || 0);

  let linkedProductExpensesTotal = 0;
  let allExpensesTotal = 0;
  let activeExpenseTotal = 0;
  let excludedExpenseTotal = 0;
  let activeExpenseCount = 0;
  let excludedExpenseCount = 0;
  const catMap = new Map<string, { count: number; totalAmount: number; paidAmount: number }>();

  for (const exp of input.expenses) {
    const payment = resolveExpensePayment(exp);
    const rawVal = usePaidOnly ? payment.paidAmount : Number(exp.amount) || 0;
    const valBdt = convertToBdt(rawVal, exp.currency, rate);
    const paidBdt = convertToBdt(payment.paidAmount, exp.currency, rate);
    allExpensesTotal += valBdt;

    if (exp.sourceProductId && exp.sourceProductId === input.product.id) {
      linkedProductExpensesTotal += valBdt;
    }

    const prevCat = catMap.get(exp.category) || { count: 0, totalAmount: 0, paidAmount: 0 };
    prevCat.count += 1;
    prevCat.totalAmount = round2(prevCat.totalAmount + valBdt);
    prevCat.paidAmount = round2(prevCat.paidAmount + paidBdt);
    catMap.set(exp.category, prevCat);

    const isExcluded = excludedCategories.has(exp.category) || excludedIds.has(exp.id);
    if (isExcluded) {
      excludedExpenseTotal += valBdt;
      excludedExpenseCount += 1;
    } else {
      activeExpenseTotal += valBdt;
      activeExpenseCount += 1;
    }
  }

  linkedProductExpensesTotal = round2(linkedProductExpensesTotal);
  allExpensesTotal = round2(allExpensesTotal);
  activeExpenseTotal = round2(activeExpenseTotal);
  excludedExpenseTotal = round2(excludedExpenseTotal);

  let partnerCapitalPaidTotal = 0;
  for (const p of input.partners || []) {
    const pay = resolvePartnerPaymentClient(p);
    partnerCapitalPaidTotal += convertToBdt(pay.paidAmount, p.currency, rate);
  }
  partnerCapitalPaidTotal = round2(partnerCapitalPaidTotal);

  const remainingStockQty = Math.max(0, Number(input.product.stockQty) || 0);
  const estimatedInventoryAndSoldCost = round2(
    (unitsSold + unitsPendingDue + remainingStockQty) * unitPurchaseCost
  );
  const productStockInvestValue =
    linkedProductExpensesTotal > 0
      ? linkedProductExpensesTotal
      : estimatedInventoryAndSoldCost;

  const selectedInvestTotal = round2(
    investBasis === 'partner_capital'
      ? partnerCapitalPaidTotal
      : investBasis === 'custom'
      ? Math.max(0, Number(input.customInvestAmount) || 0)
      : productStockInvestValue
  );

  const investMinusRevenue = round2(selectedInvestTotal - adjustedRevenue);
  const revenueMinusInvest = round2(adjustedRevenue - selectedInvestTotal);

  const incomePoolTotal = round2(
    incomeSource === 'revenue_plus_invest'
      ? adjustedRevenue + selectedInvestTotal
      : incomeSource === 'invest_only'
      ? selectedInvestTotal
      : incomeSource === 'invest_minus_revenue'
      ? investMinusRevenue
      : incomeSource === 'revenue_minus_invest'
      ? revenueMinusInvest
      : adjustedRevenue
  );

  const operatingProfitLoss = round2(
    adjustedRevenue - itemCogsCost - activeExpenseTotal - customExtraCost
  );
  const netProfitLoss = round2(
    incomePoolTotal - itemCogsCost - activeExpenseTotal - customExtraCost
  );
  const profitMarginPercent =
    adjustedRevenue > 0 ? round2((operatingProfitLoss / adjustedRevenue) * 100) : 0;
  const roiOnInvestPercent =
    selectedInvestTotal > 0 ? round2((operatingProfitLoss / selectedInvestTotal) * 100) : 0;

  const categoryBreakdown: CalcCategoryBreakdown[] = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      count: info.count,
      totalAmount: info.totalAmount,
      paidAmount: info.paidAmount,
      isExcluded: excludedCategories.has(category),
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  matchedOrderRows.sort((a, b) => b.serialNumber - a.serialNumber);

  return {
    ordersCount,
    paidOrderCount,
    pendingOrderCount,
    returnedOrderCount,
    unitsOrdered,
    unitsSold,
    unitsPendingDue,
    unitsReturned,
    grossItemSales,
    pendingDueValue,
    avgSellingPrice,
    productRevenueNet,
    returnDeliveryLoss,
    activeDeliveryFees,
    deliveryAdjustment: round2(deliveryAdjustment),
    adjustedRevenue,
    itemCogsCost,
    linkedProductExpensesTotal,
    productStockInvestValue,
    partnerCapitalPaidTotal,
    selectedInvestTotal,
    investMinusRevenue,
    revenueMinusInvest,
    incomePoolTotal,
    customExtraCost,
    allExpensesTotal,
    activeExpenseTotal,
    excludedExpenseTotal,
    activeExpenseCount,
    excludedExpenseCount,
    operatingProfitLoss,
    netProfitLoss,
    profitMarginPercent,
    roiOnInvestPercent,
    categoryBreakdown,
    matchedOrderRows,
  };
}

export function evaluatePhoneCourierGate(
  successRate: number,
  hasHistory: boolean,
  thresholdPercent = 50
): {
  shouldWarn: boolean;
  status: 'pass' | 'warning' | 'no_history';
} {
  if (!hasHistory) {
    return { shouldWarn: false, status: 'no_history' };
  }
  const threshold = Math.max(1, Math.min(100, Number(thresholdPercent) || 50));
  if (successRate < threshold) {
    return { shouldWarn: true, status: 'warning' };
  }
  return { shouldWarn: false, status: 'pass' };
}

export const EXPENSE_CSV_HEADERS = [
  'Mode',
  'Date',
  'Title',
  'Category',
  'CategoryKey',
  'Quantity',
  'Per Piece Price',
  'Total Amount',
  'Paid Amount',
  'Due Amount',
  'Payment Status',
  'Currency',
  'Payment Method',
  'Ad Account ID',
  'Campaign Name',
  'Partner / Agency',
  'Model Name',
  'Photographer',
  'Studio',
  'Vendor / Courier',
  'Description',
];

export function buildExpensesCsvRows(
  expenses: Expense[],
  categoryLabels?: Record<string, string>
): { headers: string[]; rows: Array<Array<string | number>> } {
  let totalAmountSum = 0;
  let totalPaidSum = 0;
  let totalDueSum = 0;

  const rows: Array<Array<string | number>> = expenses.map((e) => {
    const payment = resolveExpensePayment(e);
    totalAmountSum += e.amount || 0;
    totalPaidSum += payment.paidAmount;
    totalDueSum += payment.dueAmount;
    const statusLabel =
      payment.paymentStatus === 'paid'
        ? 'Paid'
        : payment.paymentStatus === 'partial'
        ? 'Partial Paid'
        : 'Due';
    return [
      e.mode,
      e.date,
      e.title,
      resolveCategoryLabel(e.category, categoryLabels),
      e.category,
      e.quantity ? e.quantity : '',
      e.unitPrice ? e.unitPrice.toFixed(2) : '',
      e.amount.toFixed(2),
      payment.paidAmount.toFixed(2),
      payment.dueAmount.toFixed(2),
      statusLabel,
      e.currency,
      e.paymentMethod,
      e.adAccountId || '',
      e.campaignName || '',
      e.partnerOrAgency || '',
      e.modelName || '',
      e.photographerName || '',
      e.studioName || '',
      e.vendorOrCourier || '',
      e.description || '',
    ];
  });

  if (expenses.length > 0) {
    rows.push([
      'TOTAL',
      `${expenses.length} Entries`,
      '',
      '',
      '',
      '',
      '',
      round2(totalAmountSum).toFixed(2),
      round2(totalPaidSum).toFixed(2),
      round2(totalDueSum).toFixed(2),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  return { headers: EXPENSE_CSV_HEADERS, rows };
}

function normalizeHeaderName(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolvePaymentMethodInput(raw: string): PaymentMethod {
  const s = raw.trim().toLowerCase();
  if (s.includes('bkash')) return 'bKash';
  if (s.includes('nagad')) return 'Nagad';
  if (s.includes('rocket')) return 'Rocket';
  if (s.includes('bank')) return 'Bank Transfer';
  if (s.includes('card')) return 'Card';
  return 'Cash';
}

function resolveCategoryKeyFromInput(
  rawKey: string,
  rawLabel: string,
  mode: AppMode,
  categories: ExpenseCategoryItem[]
): string {
  const candidateKey = rawKey.trim();
  if (candidateKey && /^[a-zA-Z0-9_-]+$/.test(candidateKey)) {
    return candidateKey;
  }
  const labelClean = rawLabel.trim().toLowerCase();
  if (labelClean) {
    for (const [k, v] of Object.entries(EXPENSE_CATEGORY_LABELS)) {
      if (k.toLowerCase() === labelClean || v.toLowerCase() === labelClean) {
        return k;
      }
    }
    const found = categories.find(
      (c) =>
        c.mode === mode &&
        (c.key.toLowerCase() === labelClean || c.label.toLowerCase() === labelClean)
    );
    if (found) return found.key;
    const anyFound = categories.find(
      (c) => c.key.toLowerCase() === labelClean || c.label.toLowerCase() === labelClean
    );
    if (anyFound) return anyFound.key;
  }

  if (mode === 'personal') {
    return Object.keys(PERSONAL_EXPENSE_CATEGORIES)[0];
  }
  return Object.keys(BUSINESS_EXPENSE_CATEGORIES)[3]; // operations_packaging fallback
}

export interface ParsedExpenseCsvResult {
  rows: ExpenseImportRowInput[];
  skippedErrors: Array<{ rowNumber: number; reason: string }>;
}

export function parseExpensesCsvText(
  rawText: string,
  defaultMode: AppMode = 'business',
  existingCategories: ExpenseCategoryItem[] = []
): ParsedExpenseCsvResult {
  const matrix = parseCsvText(rawText);
  if (matrix.length < 2) {
    return { rows: [], skippedErrors: [{ rowNumber: 1, reason: 'CSV must include header row and at least 1 expense row.' }] };
  }

  const headers = matrix[0].map(normalizeHeaderName);
  const findCol = (...aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(normalizeHeaderName(alias));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colMode = findCol('mode');
  const colDate = findCol('date', 'expensedate');
  const colTitle = findCol('title', 'name', 'expensetitle');
  const colCategory = findCol('category', 'categoryname');
  const colCategoryKey = findCol('categorykey', 'catkey');
  const colQty = findCol('quantity', 'qty');
  const colUnitPrice = findCol('perpieceprice', 'unitprice', 'price');
  const colAmount = findCol('totalamount', 'amount', 'total');
  const colPaid = findCol('paidamount', 'paid');
  const colDue = findCol('dueamount', 'due');
  const colPayStatus = findCol('paymentstatus', 'status');
  const colCurrency = findCol('currency');
  const colPayMethod = findCol('paymentmethod', 'method');
  const colAdAccount = findCol('adaccountid', 'adaccount');
  const colCampaign = findCol('campaignname', 'campaign');
  const colAgency = findCol('partneragency', 'partneroragency', 'agency');
  const colModel = findCol('modelname', 'model');
  const colPhotographer = findCol('photographer', 'photographername');
  const colStudio = findCol('studio', 'studioname');
  const colVendor = findCol('vendorcourier', 'vendororcourier', 'vendor', 'courier');
  const colDescription = findCol('description', 'notes', 'desc');

  const parsedRows: ExpenseImportRowInput[] = [];
  const skippedErrors: Array<{ rowNumber: number; reason: string }> = [];

  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i];
    const rowNum = i + 1;
    const firstCell = String(r[0] || '').trim().toUpperCase();
    if (firstCell === 'TOTAL' || firstCell === 'SUMMARY') continue;

    const getVal = (idx: number) => (idx >= 0 ? String(r[idx] ?? '').trim() : '');
    const title = getVal(colTitle);
    const dateRaw = getVal(colDate);
    if (!title) {
      skippedErrors.push({ rowNumber: rowNum, reason: 'Missing expense title.' });
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) {
      skippedErrors.push({ rowNumber: rowNum, reason: `Invalid date "${dateRaw}" (expected YYYY-MM-DD).` });
      continue;
    }

    const modeRaw = getVal(colMode).toLowerCase();
    const mode: AppMode = modeRaw === 'personal' ? 'personal' : modeRaw === 'business' ? 'business' : defaultMode;

    const qty = Math.max(0, Number(getVal(colQty)) || 0);
    const unitPrice = Math.max(0, Number(getVal(colUnitPrice)) || 0);
    let amount = Math.max(0, Number(getVal(colAmount)) || 0);
    if (amount === 0 && qty > 0 && unitPrice > 0) {
      amount = round2(qty * unitPrice);
    }

    const paidRaw = getVal(colPaid);
    const dueRaw = getVal(colDue);
    const statusRaw = getVal(colPayStatus).toLowerCase();

    let paidAmount: number | undefined = paidRaw !== '' ? Math.max(0, Number(paidRaw) || 0) : undefined;
    let dueAmount: number | undefined = dueRaw !== '' ? Math.max(0, Number(dueRaw) || 0) : undefined;
    let paymentStatus: 'paid' | 'partial' | 'due' | undefined =
      statusRaw === 'due'
        ? 'due'
        : statusRaw.includes('partial')
        ? 'partial'
        : statusRaw === 'paid'
        ? 'paid'
        : undefined;

    if (paidAmount !== undefined && paidAmount > amount) paidAmount = amount;
    if (dueAmount !== undefined && dueAmount > amount) dueAmount = amount;
    if (paidAmount === undefined && dueAmount === undefined && paymentStatus === undefined) {
      paidAmount = amount;
      dueAmount = 0;
      paymentStatus = 'paid';
    }

    const currencyRaw = getVal(colCurrency).toUpperCase();
    const currency: CurrencyCode = currencyRaw === 'USD' ? 'USD' : 'BDT';

    parsedRows.push({
      mode,
      date: dateRaw,
      title: title.slice(0, 200),
      description: getVal(colDescription).slice(0, 4000),
      category: resolveCategoryKeyFromInput(
        getVal(colCategoryKey),
        getVal(colCategory),
        mode,
        existingCategories
      ),
      quantity: qty,
      unitPrice,
      amount,
      paidAmount,
      dueAmount,
      paymentStatus,
      currency,
      paymentMethod: resolvePaymentMethodInput(getVal(colPayMethod)),
      adAccountId: getVal(colAdAccount).slice(0, 120),
      campaignName: getVal(colCampaign).slice(0, 160),
      partnerOrAgency: getVal(colAgency).slice(0, 160),
      modelName: getVal(colModel).slice(0, 120),
      photographerName: getVal(colPhotographer).slice(0, 120),
      studioName: getVal(colStudio).slice(0, 120),
      vendorOrCourier: getVal(colVendor).slice(0, 160),
    });
  }

  return { rows: parsedRows, skippedErrors };
}

export interface ParsedCustomerCsvResult {
  rows: CustomerImportRowInput[];
  skippedErrors: Array<{ rowNumber: number; reason: string }>;
}

function normalizeNumberOptionInput(
  raw: string
): CustomerImportRowInput['numberOption'] {
  const s = raw.trim().toLowerCase();
  if (s.includes('whatsapp')) return 'WhatsApp';
  if (s.includes('bkash')) return 'bKash';
  if (s.includes('nagad')) return 'Nagad';
  if (s.includes('rocket')) return 'Rocket';
  if (s.includes('alt')) return 'Alternate';
  return 'Call / Phone';
}

export function parseCustomerOrdersCsvText(rawText: string): ParsedCustomerCsvResult {
  const matrix = parseCsvText(rawText);
  if (matrix.length < 2) {
    return {
      rows: [],
      skippedErrors: [{ rowNumber: 1, reason: 'CSV must include header row and at least 1 customer row.' }],
    };
  }

  const headers = matrix[0].map(normalizeHeaderName);
  const findCol = (...aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(normalizeHeaderName(alias));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colSerial = findCol('serialnumber', 'serial', 'sl');
  const colOrderDate = findCol('orderdate', 'date');
  const colStatus = findCol('orderstatus', 'status');
  const colBookedDate = findCol('bookeddate', 'bookdate');
  const colReturnReason = findCol('returnreason', 'reason');
  const colNumberOption = findCol('numberoption', 'phoneoption', 'channel');
  const colEmail = findCol('email', 'customeremail');
  const colItemType = findCol('itemtype', 'type');
  const colStore = findCol('storename', 'store');
  const colMerchantId = findCol('merchantorderid', 'orderid');
  const colName = findCol('recipientname', 'name', 'customername');
  const colPhone = findCol('recipientphone', 'phone', 'mobile');
  const colAddress = findCol('recipientaddress', 'address');
  const colDistrict = findCol('recipientcity', 'district', 'city');
  const colZone = findCol('recipientzone', 'zone');
  const colArea = findCol('recipientarea', 'area');
  const colDelivery = findCol('deliverycharge', 'deliveryfee', 'delivery');
  const colCollect = findCol('amounttocollect', 'cod', 'totalcollect', 'collect');
  const colPaid = findCol('paidtk', 'paidamount', 'paid');
  const colDue = findCol('duetk', 'dueamount', 'due');
  const colProdName = findCol('productname', 'product');
  const colProdColor = findCol('productcolor', 'color');
  const colProdSize = findCol('productsize', 'size');
  const colUnitPrice = findCol('unitprice', 'price');
  const colQty = findCol('itemquantity', 'quantity', 'qty');
  const colWeight = findCol('itemweight', 'weight');
  const colOrderDetails = findCol('orderdetails', 'details');
  const colItemsJson = findCol('itemsjson');
  const colItemDesc = findCol('itemdesc', 'itemdescription', 'description');
  const colNotes = findCol('specialinstruction', 'notes', 'note');

  const rows: CustomerImportRowInput[] = [];
  const skippedErrors: Array<{ rowNumber: number; reason: string }> = [];

  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i];
    const rowNum = i + 1;
    const firstCell = String(r[0] || '').trim().toUpperCase();
    if (firstCell === 'TOTAL' || firstCell === 'SUMMARY') continue;

    const getVal = (idx: number) => (idx >= 0 ? String(r[idx] ?? '').trim() : '');
    const name = getVal(colName);
    const phoneRaw = getVal(colPhone);
    if (!name) {
      skippedErrors.push({ rowNumber: rowNum, reason: 'Missing customer name.' });
      continue;
    }
    if (!isValidBdPhone(phoneRaw)) {
      skippedErrors.push({
        rowNumber: rowNum,
        reason: `Invalid BD phone "${phoneRaw}" for ${name}.`,
      });
      continue;
    }

    let parsedItems:
      | Array<{
          id?: string;
          productId: string;
          productName: string;
          productColor: string;
          productSize: string;
          quantity: number;
          unitPrice: number;
        }>
      | undefined;
    const itemsJsonRaw = getVal(colItemsJson);
    if (itemsJsonRaw) {
      try {
        const arr = JSON.parse(itemsJsonRaw);
        if (Array.isArray(arr) && arr.length > 0) {
          parsedItems = arr.slice(0, 30).map((it: Record<string, unknown>, idx: number) => ({
            id: String(it.id || `item_${idx + 1}`).slice(0, 64),
            productId: String(it.productId || '').slice(0, 128),
            productName: String(it.productName || '').slice(0, 160),
            productColor: String(it.productColor || '').slice(0, 60),
            productSize: String(it.productSize || '').slice(0, 40),
            quantity: Math.max(0, Number(it.quantity) || 1),
            unitPrice: Math.max(0, Number(it.unitPrice) || 0),
          }));
        }
      } catch {
        // ignore invalid JSON fallback to flat columns
      }
    }

    const orderDateRaw = getVal(colOrderDate);
    const bookedDateRaw = getVal(colBookedDate);
    const deliveryCharge = Math.max(0, Number(getVal(colDelivery)) || 0);
    const amountToCollect = Math.max(0, Number(getVal(colCollect)) || 0);
    const paidRaw = getVal(colPaid);
    const dueRaw = getVal(colDue);
    const quantity = Math.max(1, Math.round(Number(getVal(colQty)) || 1));
    const unitPrice = Math.max(0, Number(getVal(colUnitPrice)) || 0);
    const orderDetails = getVal(colOrderDetails) || (parsedItems ? '' : getVal(colItemDesc));

    rows.push({
      serialNumber: Math.max(0, Math.round(Number(getVal(colSerial)) || 0)),
      orderDate: /^\d{4}-\d{2}-\d{2}$/.test(orderDateRaw) ? orderDateRaw : '',
      bookedDate: /^\d{4}-\d{2}-\d{2}$/.test(bookedDateRaw) ? bookedDateRaw : '',
      name: name.slice(0, 140),
      phone: normalizeBdPhone(phoneRaw),
      numberOption: normalizeNumberOptionInput(getVal(colNumberOption)),
      email: getVal(colEmail).slice(0, 140),
      address: getVal(colAddress).slice(0, 240),
      district: (getVal(colDistrict) || 'Dhaka').slice(0, 80),
      zone: getVal(colZone).slice(0, 80),
      area: getVal(colArea).slice(0, 80),
      itemType: getVal(colItemType).toLowerCase() === 'document' ? 'document' : 'parcel',
      storeName: getVal(colStore).slice(0, 120),
      merchantOrderId: getVal(colMerchantId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      itemWeight: Math.max(0.1, Math.min(500, Number(getVal(colWeight)) || 0.5)),
      productName: getVal(colProdName).slice(0, 160),
      productColor: getVal(colProdColor).slice(0, 60),
      productSize: getVal(colProdSize).slice(0, 40),
      quantity,
      unitPrice,
      ...(parsedItems ? { items: parsedItems } : {}),
      deliveryCharge,
      amountToCollect,
      ...(paidRaw !== '' ? { paidAmount: Math.max(0, Number(paidRaw) || 0) } : {}),
      ...(dueRaw !== '' ? { dueAmount: Math.max(0, Number(dueRaw) || 0) } : {}),
      orderStatus: normalizeImportedOrderStatus(getVal(colStatus)),
      returnReason: getVal(colReturnReason).slice(0, 500),
      orderDetails: orderDetails.slice(0, 500),
      notes: getVal(colNotes).slice(0, 1000),
    });
  }

  return { rows, skippedErrors };
}

