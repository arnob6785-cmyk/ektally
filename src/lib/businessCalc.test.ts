import test from 'node:test';
import assert from 'node:assert/strict';
import type { BusinessPartner, Customer, Expense } from '../types';
import {
  calculateBusinessSimulation,
  calculateItemProfitAnalysis,
  calculateSingleItemLedgerSimulation,
  computePartnerAutoShares,
  evaluatePhoneCourierGate,
  parseCustomerOrdersCsvText,
  parseExpensesCsvText,
  resolvePartnerPaymentClient,
} from './businessCalc';
import {
  buildCustomerOrdersCsvExportData,
  buildExpensesCsvExportData,
  getCustomerPaidProductRevenue,
  resolveCustomerPayment,
} from './utils';
import { parsePathaoUserSuccessPayload } from '../../server/pathaoRating';
import { CODE128_PATTERNS, encodeCode128Bars } from './barcode';
import { parseBdAddressDetails } from './bdLocations';
import {
  isCustomerStatusTrackable,
  mapPathaoStatusToCustomerStatus,
  parsePathaoOrderBillingPayload,
  parsePathaoPricePlanPayload,
} from './pathaoStatus';
import {
  isValidFontSizeValue,
  isValidLogoSizeValue,
  resolveFontScaleFactor,
  resolveFontScalePercent,
  resolveLogoScaleFactor,
  resolveLogoScalePercent,
} from './receiptSizing';
import { customerReceiptSchema, receiptTemplateSchema } from './validators/schemas';
import {
  buildInitialReceiptDraft,
  buildReceiptDraftFromCustomerOrder,
  expandReceiptCopies,
  findMatchingParcelForCustomer,
  getPrintPageRuleForPaperStyle,
} from './receiptBuilder';

function makeCustomer(overrides: Partial<Customer>): Customer {
  return {
    id: 'cst_1',
    userId: 'u_1',
    businessId: 'b_1',
    serialNumber: 1,
    orderDate: '2026-12-01',
    bookedDate: '',
    name: 'Test Buyer',
    phone: '+8801711000001',
    numberOption: 'Call / Phone',
    email: '',
    address: 'House 12, Uttara, Dhaka',
    district: 'Dhaka',
    zone: 'Uttara',
    area: 'Sector 6',
    itemType: 'parcel',
    storeName: 'Dhaka Main',
    merchantOrderId: 'ORD-101',
    itemWeight: 0.5,
    productName: 'Cotton Panjabi',
    productSize: 'L',
    quantity: 1,
    unitPrice: 1000,
    items: [
      {
        id: 'i1',
        productId: 'p1',
        productName: 'Cotton Panjabi',
        productColor: 'Olive',
        productSize: 'L',
        quantity: 1,
        unitPrice: 1000,
      },
    ],
    deliveryCharge: 70,
    amountToCollect: 1070,
    paidAmount: 1070,
    dueAmount: 0,
    orderDetails: 'Gift wrap',
    orderStatus: 'paid_delivered',
    returnReason: '',
    source: 'manual',
    approvalStatus: 'approved',
    externalOrderId: '',
    notes: 'Call before arrival',
    totalOrders: 1,
    totalSpent: 1000,
    lastOrderDate: '2026-12-01',
    createdAt: undefined,
    updatedAt: undefined,
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense>): Expense {
  return {
    id: 'exp_1',
    userId: 'u_1',
    userEmail: 'owner@example.com',
    businessId: 'b_1',
    mode: 'business',
    title: 'Facebook Ad Spend',
    description: 'Boosted Eid video reel',
    category: 'facebook_ads',
    amount: 500,
    paidAmount: 500,
    dueAmount: 0,
    paymentStatus: 'paid',
    quantity: 1,
    unitPrice: 500,
    currency: 'BDT',
    date: '2026-12-01',
    paymentMethod: 'Card',
    adAccountId: '',
    campaignName: 'Eid-1',
    partnerOrAgency: '',
    modelName: '',
    photographerName: '',
    studioName: '',
    vendorOrCourier: '',
    sourceProductId: '',
    sourceStockLogId: '',
    receiptThumb: '',
    receiptCount: 0,
    createdAt: undefined,
    updatedAt: undefined,
    ...overrides,
  };
}

function makePartner(overrides: Partial<BusinessPartner>): BusinessPartner {
  return {
    id: 'prt_1',
    userId: 'u_1',
    businessId: 'b_1',
    name: 'Partner A',
    phone: '01700000001',
    sharePercent: 0,
    investedAmount: 10000,
    paidAmount: 10000,
    dueAmount: 0,
    currency: 'BDT',
    notes: '',
    createdAt: undefined,
    updatedAt: undefined,
    ...overrides,
  };
}

function serializeCsvMatrix(headers: string[], rows: Array<Array<string | number>>): string {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

test('unpaid_return, no_call, and paid_return deduct remaining due or add surplus above delivery charge', () => {
  const unpaidReturn = makeCustomer({ orderStatus: 'unpaid_return', deliveryCharge: 70, paidAmount: 0 });
  const noCallFraud = makeCustomer({ orderStatus: 'no_call', deliveryCharge: 120, paidAmount: 0 });
  const paidReturnZeroPaid = makeCustomer({ orderStatus: 'paid_return', deliveryCharge: 120, paidAmount: 0 });
  const paidReturnPartialPaid = makeCustomer({ orderStatus: 'paid_return', deliveryCharge: 60, paidAmount: 40 });
  const paidReturnFullDelivery = makeCustomer({ orderStatus: 'paid_return', deliveryCharge: 120, paidAmount: 120 });
  const paidReturnSurplus = makeCustomer({ orderStatus: 'paid_return', deliveryCharge: 60, paidAmount: 80 });
  const paidDelivered = makeCustomer({ orderStatus: 'paid_delivered', deliveryCharge: 70, paidAmount: 1070 });

  assert.equal(getCustomerPaidProductRevenue(unpaidReturn), -70);
  assert.equal(getCustomerPaidProductRevenue(noCallFraud), -120);
  assert.equal(getCustomerPaidProductRevenue(paidReturnZeroPaid), -120);
  assert.equal(getCustomerPaidProductRevenue(paidReturnPartialPaid), -20);
  assert.equal(getCustomerPaidProductRevenue(paidReturnFullDelivery), 0);
  assert.equal(getCustomerPaidProductRevenue(paidReturnSurplus), 20);
  assert.equal(getCustomerPaidProductRevenue(paidDelivered), 1000);

  assert.deepEqual(resolveCustomerPayment(paidReturnPartialPaid), {
    billTotal: 60,
    paidAmount: 40,
    dueAmount: 20,
    isFullPaid: false,
    hasDue: true,
  });
  assert.deepEqual(resolveCustomerPayment(paidReturnSurplus), {
    billTotal: 60,
    paidAmount: 80,
    dueAmount: 0,
    isFullPaid: false,
    hasDue: false,
  });
});

test('simulators deduct paid_return delivery due and add paid_return surplus above delivery charge', () => {
  const targetProduct = {
    id: 'p1',
    name: 'Cotton Panjabi',
    sku: 'SKU-P1',
    purchaseCost: 600,
    sellingPrice: 1000,
  };
  const customers = [
    makeCustomer({ id: 'c1', orderStatus: 'paid_delivered', deliveryCharge: 70, paidAmount: 1070 }),
    makeCustomer({ id: 'c2', orderStatus: 'paid_return', deliveryCharge: 60, paidAmount: 40 }),
    makeCustomer({ id: 'c3', orderStatus: 'paid_return', deliveryCharge: 60, paidAmount: 80 }),
  ];

  const sim = calculateBusinessSimulation({
    customers,
    expenses: [],
    partners: [],
    incomeSource: 'revenue_only',
    deliveryMode: 'exclude',
  });
  // 1000 - 20 + 20 = 1000; loss from c2 = 20
  assert.equal(sim.returnDeliveryLoss, 20);
  assert.equal(sim.productRevenueNet, 1000);

  const ledger = calculateSingleItemLedgerSimulation({
    product: targetProduct,
    customers,
    expenses: [],
    deliveryMode: 'exclude',
    includeProductPurchaseCogs: false,
  });
  assert.equal(ledger.returnedOrderCount, 2);
  assert.equal(ledger.returnDeliveryLoss, 20);
  assert.equal(ledger.productRevenueNet, 1000);
});

test('partner paid/due resolution and automatic equity shares based on paid capital', () => {
  const p1 = makePartner({ id: 'p1', investedAmount: 20000, paidAmount: 15000, dueAmount: 5000 });
  const p2 = makePartner({ id: 'p2', investedAmount: 10000, paidAmount: 5000, dueAmount: 5000 });
  const p3 = makePartner({ id: 'p3', investedAmount: 5000, paidAmount: 0, dueAmount: 5000 });

  assert.deepEqual(resolvePartnerPaymentClient(p1), {
    investedAmount: 20000,
    paidAmount: 15000,
    dueAmount: 5000,
    status: 'partial',
  });
  assert.equal(resolvePartnerPaymentClient(p3).status, 'due');

  const shares = computePartnerAutoShares([p1, p2, p3]);
  assert.equal(shares[0].sharePercent, 75);
  assert.equal(shares[1].sharePercent, 25);
  assert.equal(shares[2].sharePercent, 0);
});

test('phone courier gate respects dynamic threshold percentage', () => {
  assert.deepEqual(evaluatePhoneCourierGate(49, true, 50), {
    shouldWarn: true,
    status: 'warning',
  });
  assert.deepEqual(evaluatePhoneCourierGate(50, true, 50), {
    shouldWarn: false,
    status: 'pass',
  });
  assert.deepEqual(evaluatePhoneCourierGate(65, true, 75), {
    shouldWarn: true,
    status: 'warning',
  });
  assert.deepEqual(evaluatePhoneCourierGate(0, false, 75), {
    shouldWarn: false,
    status: 'no_history',
  });
});

test('item profit calculator handles quantity, returns, costs, and break-even', () => {
  const res = calculateItemProfitAnalysis({
    sellingPrice: 1200,
    purchaseCost: 600,
    quantity: 10,
    deliveryChargePerOrder: 70,
    adCostPerOrder: 100,
    packagingCostPerUnit: 30,
    returnRatePercent: 10,
    additionalFixedCost: 1000,
  });

  // deliveredUnits = 9 -> effectiveRevenue = 10800
  // cost = (600+30)*10 + 700 + 1000 + 1000 = 9000
  // netProfit = 1800
  assert.equal(res.deliveredUnits, 9);
  assert.equal(res.effectiveRevenue, 10800);
  assert.equal(res.totalCost, 9000);
  assert.equal(res.netProfit, 1800);
  assert.equal(res.unitMargin, 180);
  // contribution/unit = 1200*0.9 - 800 = 280 -> ceil(1000/280) = 4
  assert.equal(res.breakEvenUnits, 4);
});

test('business simulator handles income pool, delivery toggles, and category/expense exclusions', () => {
  const customers = [
    makeCustomer({ id: 'c1', orderStatus: 'paid_delivered', deliveryCharge: 70, paidAmount: 1070 }),
    makeCustomer({ id: 'c2', orderStatus: 'unpaid_return', deliveryCharge: 70, paidAmount: 0 }),
  ];
  const expenses = [
    makeExpense({ id: 'e1', category: 'facebook_ads', amount: 300 }),
    makeExpense({ id: 'e2', category: 'raw_materials', amount: 400 }),
  ];
  const partners = [makePartner({ id: 'p1', investedAmount: 2000, paidAmount: 1500, dueAmount: 500 })];

  // productRevenueNet = 1000 - 70 = 930; activeDeliveryFees = 70
  const simRevOnly = calculateBusinessSimulation({
    customers,
    expenses,
    partners,
    incomeSource: 'revenue_only',
    deliveryMode: 'exclude',
  });
  assert.equal(simRevOnly.productRevenueNet, 930);
  assert.equal(simRevOnly.incomePoolTotal, 930);
  assert.equal(simRevOnly.activeExpenseTotal, 700);
  assert.equal(simRevOnly.netResult, 230);

  // revenue_plus_invest + add delivery + exclude facebook_ads category
  const simCustom = calculateBusinessSimulation({
    customers,
    expenses,
    partners,
    incomeSource: 'revenue_plus_invest',
    deliveryMode: 'add',
    excludedCategoryKeys: ['facebook_ads'],
  });
  // adjustedRevenue = 930 + 70 = 1000; pool = 1000 + 1500 = 2500; activeExpense = 400 -> net = 2100
  assert.equal(simCustom.adjustedRevenue, 1000);
  assert.equal(simCustom.incomePoolTotal, 2500);
  assert.equal(simCustom.activeExpenseTotal, 400);
  assert.equal(simCustom.netResult, 2100);

  // subtract delivery + invest_only + exclude specific expense e2
  const simSub = calculateBusinessSimulation({
    customers,
    expenses,
    partners,
    incomeSource: 'invest_only',
    deliveryMode: 'subtract',
    excludedExpenseIds: ['e2'],
  });
  assert.equal(simSub.adjustedRevenue, 860);
  assert.equal(simSub.incomePoolTotal, 1500);
  assert.equal(simSub.activeExpenseTotal, 300);
  assert.equal(simSub.netResult, 1200);

  // invest_minus_revenue & revenue_minus_invest pools
  const simInvMinusRev = calculateBusinessSimulation({
    customers,
    expenses,
    partners,
    incomeSource: 'invest_minus_revenue',
    deliveryMode: 'exclude',
  });
  // investPaid = 1500, adjustedRevenue = 930 -> pool = 570, expenses = 700 -> net = -130
  assert.equal(simInvMinusRev.investMinusRevenue, 570);
  assert.equal(simInvMinusRev.revenueMinusInvest, -570);
  assert.equal(simInvMinusRev.incomePoolTotal, 570);
  assert.equal(simInvMinusRev.netResult, -130);

  const simRevMinusInv = calculateBusinessSimulation({
    customers,
    expenses,
    partners,
    incomeSource: 'revenue_minus_invest',
    deliveryMode: 'exclude',
    excludedCategoryKeys: ['raw_materials'],
  });
  // revMinusInvest = -570, activeExpense = 300 -> net = -870
  assert.equal(simRevMinusInv.incomePoolTotal, -570);
  assert.equal(simRevMinusInv.netResult, -870);
});

test('single-item ledger simulator computes revenue, proportional multi-item split, COGS, and expense subtraction', () => {
  const targetProduct = {
    id: 'p1',
    name: 'Cotton Panjabi',
    sku: 'SKU-P1',
    purchaseCost: 600,
    sellingPrice: 1000,
  };
  const customers = [
    // Single item delivered: 2 pcs @ 1000 + 70 delivery -> paidNet = 2000
    makeCustomer({
      id: 'c1',
      orderStatus: 'paid_delivered',
      items: [
        {
          id: 'i1',
          productId: 'p1',
          productName: 'Cotton Panjabi',
          productColor: 'White',
          productSize: 'L',
          quantity: 2,
          unitPrice: 1000,
        },
      ],
      deliveryCharge: 70,
      amountToCollect: 2070,
      paidAmount: 2070,
    }),
    // Multi-item order: p1 (1000) + p2 (1000), 100 delivery -> p1 gets 50% (paidNet 1000, activeDelivery 50)
    makeCustomer({
      id: 'c2',
      orderStatus: 'paid_delivered',
      items: [
        {
          id: 'i2',
          productId: 'p1',
          productName: 'Cotton Panjabi',
          productColor: 'Black',
          productSize: 'M',
          quantity: 1,
          unitPrice: 1000,
        },
        {
          id: 'i3',
          productId: 'p2',
          productName: 'Cap',
          productColor: 'Black',
          productSize: 'Free',
          quantity: 1,
          unitPrice: 1000,
        },
      ],
      deliveryCharge: 100,
      amountToCollect: 2100,
      paidAmount: 2100,
    }),
    // Unpaid return for p1 with 80 delivery -> -80 revenue
    makeCustomer({
      id: 'c3',
      orderStatus: 'unpaid_return',
      items: [
        {
          id: 'i4',
          productId: 'p1',
          productName: 'Cotton Panjabi',
          productColor: 'Olive',
          productSize: 'XL',
          quantity: 1,
          unitPrice: 1000,
        },
      ],
      deliveryCharge: 80,
      amountToCollect: 1080,
      paidAmount: 0,
    }),
  ];

  const expenses = [
    makeExpense({ id: 'e_ad', category: 'facebook_ads', amount: 400 }),
    makeExpense({ id: 'e_pack', category: 'operations_packaging', amount: 200 }),
  ];

  const withCogsAndAds = calculateSingleItemLedgerSimulation({
    product: targetProduct,
    customers,
    expenses,
    deliveryMode: 'exclude',
    includeProductPurchaseCogs: true,
    excludedCategoryKeys: ['operations_packaging'],
  });

  // unitsSold = 3, unitsReturned = 1, productRevenueNet = 2000 + 1000 - 80 = 2920
  // COGS = 3 * 600 = 1800, activeExpenses = 400 -> netProfitLoss = 2920 - 1800 - 400 = 720
  assert.equal(withCogsAndAds.ordersCount, 3);
  assert.equal(withCogsAndAds.unitsSold, 3);
  assert.equal(withCogsAndAds.unitsReturned, 1);
  assert.equal(withCogsAndAds.productRevenueNet, 2920);
  assert.equal(withCogsAndAds.itemCogsCost, 1800);
  assert.equal(withCogsAndAds.activeExpenseTotal, 400);
  assert.equal(withCogsAndAds.netProfitLoss, 720);
});

test('lossless customer CSV export & re-import preserves returnReason, bookedDate, orderDetails, and multi-item JSON', () => {
  const customer = makeCustomer({
    serialNumber: 7,
    orderDate: '2026-12-03',
    bookedDate: '2026-12-09',
    orderStatus: 'unpaid_return',
    returnReason: 'Customer phone switched off during rider call',
    numberOption: 'WhatsApp',
    email: 'buyer@example.com',
    orderDetails: 'Red Box + Custom Greeting Card',
    notes: 'Deliver after 5 PM',
    items: [
      {
        id: 'i1',
        productId: 'p1',
        productName: 'Premium Panjabi',
        productColor: 'Black',
        productSize: 'XL',
        quantity: 2,
        unitPrice: 950,
      },
      {
        id: 'i2',
        productId: 'p2',
        productName: 'Cotton Pajama',
        productColor: 'White',
        productSize: 'L',
        quantity: 1,
        unitPrice: 450,
      },
    ],
    deliveryCharge: 80,
    amountToCollect: 2430,
  });

  const { headers, rows } = buildCustomerOrdersCsvExportData([customer]);
  const csv = serializeCsvMatrix(headers, rows);
  const parsed = parseCustomerOrdersCsvText(csv);

  assert.equal(parsed.skippedErrors.length, 0);
  assert.equal(parsed.rows.length, 1);
  const r = parsed.rows[0];
  assert.equal(r.serialNumber, 7);
  assert.equal(r.orderDate, '2026-12-03');
  assert.equal(r.bookedDate, '2026-12-09');
  assert.equal(r.orderStatus, 'unpaid_return');
  assert.equal(r.returnReason, 'Customer phone switched off during rider call');
  assert.equal(r.numberOption, 'WhatsApp');
  assert.equal(r.email, 'buyer@example.com');
  assert.equal(r.orderDetails, 'Red Box + Custom Greeting Card');
  assert.equal(r.notes, 'Deliver after 5 PM');
  assert.equal(r.items?.length, 2);
  assert.equal(r.items?.[0].productName, 'Premium Panjabi');
  assert.equal(r.items?.[0].productColor, 'Black');
  assert.equal(r.items?.[1].unitPrice, 450);
});

test('expense CSV export & re-import skips TOTAL row and preserves description, paid/due, and category', () => {
  const expenses = [
    makeExpense({
      id: 'e1',
      title: 'Stock Purchase: Velvet Hijab',
      category: 'raw_materials',
      amount: 5000,
      paidAmount: 2000,
      dueAmount: 3000,
      paymentStatus: 'partial',
      description: 'Partial deposit to Islampur supplier',
      vendorOrCourier: 'Islampur Silk Mart',
    }),
  ];

  const { headers, rows } = buildExpensesCsvExportData(expenses);
  const csv = serializeCsvMatrix(headers, rows);
  const parsed = parseExpensesCsvText(csv, 'business', []);

  assert.equal(parsed.skippedErrors.length, 0);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].title, 'Stock Purchase: Velvet Hijab');
  assert.equal(parsed.rows[0].category, 'raw_materials');
  assert.equal(parsed.rows[0].amount, 5000);
  assert.equal(parsed.rows[0].paidAmount, 2000);
  assert.equal(parsed.rows[0].dueAmount, 3000);
  assert.equal(parsed.rows[0].paymentStatus, 'partial');
  assert.equal(parsed.rows[0].description, 'Partial deposit to Islampur supplier');
  assert.equal(parsed.rows[0].vendorOrCourier, 'Islampur Silk Mart');
});

test('parsePathaoUserSuccessPayload handles excellent, high-return new_customer, and empty Pathao records', () => {
  const cleanBuyer = parsePathaoUserSuccessPayload({
    data: {
      customer: {
        total_delivery: 29,
        successful_delivery: 28,
      },
      customer_rating: 'excellent_customer',
      message: 'This customer seems to have a very clean track record.',
    },
  });
  assert.equal(cleanBuyer.available, true);
  assert.equal(cleanBuyer.processed, 29);
  assert.equal(cleanBuyer.delivered, 28);
  assert.equal(cleanBuyer.returned, 1);
  assert.equal(cleanBuyer.successRate, 97);
  assert.equal(cleanBuyer.customerRating, 'Excellent');
  assert.equal(cleanBuyer.riskLevel, 'safe');

  // Even if Pathao labels 1 delivered / 3 returned as new_customer, EkTally classifies 25% as risky
  const riskyLabeledNew = parsePathaoUserSuccessPayload({
    data: {
      customer: {
        total_delivery: 4,
        successful_delivery: 1,
        cancelled_delivery: 3,
      },
      customer_rating: 'new_customer',
      message: "We don't have enough information about this customer.",
    },
  });
  assert.equal(riskyLabeledNew.available, true);
  assert.equal(riskyLabeledNew.processed, 4);
  assert.equal(riskyLabeledNew.delivered, 1);
  assert.equal(riskyLabeledNew.returned, 3);
  assert.equal(riskyLabeledNew.successRate, 25);
  assert.equal(riskyLabeledNew.customerRating, 'New Customer');
  assert.equal(riskyLabeledNew.riskLevel, 'risky');

  const brandNew = parsePathaoUserSuccessPayload({
    data: {
      customer: {
        total_delivery: 0,
        successful_delivery: 0,
      },
      customer_rating: 'new_customer',
    },
  });
  assert.equal(brandNew.available, true);
  assert.equal(brandNew.processed, 0);
  assert.equal(brandNew.successRate, null);
  assert.equal(brandNew.customerRating, 'New Customer');
  assert.equal(brandNew.riskLevel, 'new');
});

test('CODE128_PATTERNS follow ISO/IEC 15417 module width invariants and encodeCode128Bars produces valid Start/Checksum/Stop', () => {
  assert.equal(CODE128_PATTERNS.length, 107);
  for (let i = 0; i <= 105; i++) {
    const digits = Array.from(CODE128_PATTERNS[i]).map(Number);
    assert.equal(digits.length, 6);
    const sum = digits.reduce((a, b) => a + b, 0);
    assert.equal(sum, 11, `Pattern ${i} must sum to 11 modules`);
    const barSum = digits[0] + digits[2] + digits[4];
    assert.equal(barSum % 2, 0, `Pattern ${i} bars must sum to an even number`);
  }
  const stopDigits = Array.from(CODE128_PATTERNS[106]).map(Number);
  assert.equal(stopDigits.reduce((a, b) => a + b, 0), 13);

  const numericPairBarcode = encodeCode128Bars('DD1122334455', 10);
  assert.equal(numericPairBarcode.text, 'DD1122334455');
  assert.equal(numericPairBarcode.values[0], 104); // Start B
  assert.equal(numericPairBarcode.values[1], 36); // 'D'
  assert.equal(numericPairBarcode.values[2], 36); // 'D'
  assert.equal(numericPairBarcode.values[3], 99); // Code C switch
  assert.equal(numericPairBarcode.values[4], 11);
  assert.equal(numericPairBarcode.values[8], 55);
  assert.equal(numericPairBarcode.values.at(-1), 106); // Stop

  let weighted = numericPairBarcode.values[0];
  for (let i = 1; i < numericPairBarcode.values.length - 2; i++) {
    weighted += i * numericPairBarcode.values[i];
  }
  assert.equal(numericPairBarcode.checksum, weighted % 103);
  assert.equal(numericPairBarcode.values.at(-2), numericPairBarcode.checksum);

  // Verify quiet zones + exact bar geometry
  assert.equal(numericPairBarcode.rects[0].x, 10);
  const symbolModules = (numericPairBarcode.values.length - 1) * 11 + 13;
  assert.equal(numericPairBarcode.totalWidth, symbolModules + 20);

  const alphanumericOrder = encodeCode128Bars('ORD-1024', 8);
  assert.equal(alphanumericOrder.values[0], 104);
  assert.equal(alphanumericOrder.values.at(-1), 106);
  assert.ok(alphanumericOrder.rects.length > 10);
});

test('parseBdAddressDetails auto-detects District, Zone, and Area from realistic BD delivery addresses', () => {
  const uttara = parseBdAddressDetails('House 12, Road 4, Sec 6, Uttara, Dhaka');
  assert.equal(uttara.matched, true);
  assert.equal(uttara.district, 'Dhaka');
  assert.equal(uttara.zone, 'Uttara');
  assert.equal(uttara.area, 'Sector 6');

  const ctg = parseBdAddressDetails('Green tower, opposite A.K. Khan, Chittagong');
  assert.equal(ctg.matched, true);
  assert.equal(ctg.district, 'Chattogram');
  assert.equal(ctg.zone, 'A.K. Khan & Pahartali');
  assert.equal(ctg.area, 'A.K. Khan');

  const mirpur = parseBdAddressDetails('Mirpur 10, Dhaka');
  assert.equal(mirpur.matched, true);
  assert.equal(mirpur.district, 'Dhaka');
  assert.equal(mirpur.zone, 'Mirpur');
  assert.equal(mirpur.area, 'Mirpur 10');

  const gazipur = parseBdAddressDetails('Gazipur, joydebpur road');
  assert.equal(gazipur.matched, true);
  assert.equal(gazipur.district, 'Gazipur');
  assert.equal(gazipur.zone, 'Gazipur Sadar / Joydebpur');

  const cumilla = parseBdAddressDetails('cumilla chutora eid gha');
  assert.equal(cumilla.matched, true);
  assert.equal(cumilla.district, 'Cumilla');
  assert.equal(cumilla.zone, 'Cumilla Sadar');
  assert.equal(cumilla.area, 'Chutora');

  const shamsulHaque = parseBdAddressDetails('House No: 42, Shamsul Haque Khan School and College road');
  assert.equal(shamsulHaque.matched, true);
  assert.equal(shamsulHaque.district, 'Dhaka');
  assert.equal(shamsulHaque.zone, 'Demra');
  assert.equal(shamsulHaque.area, 'Matuail');

  const shonirAkhra = parseBdAddressDetails('Shonir Akhra, Jatrabari, Dhaka');
  assert.equal(shonirAkhra.matched, true);
  assert.equal(shonirAkhra.district, 'Dhaka');
  assert.equal(shonirAkhra.zone, 'Jatrabari');
  assert.equal(shonirAkhra.area, 'Shonir Akhra');

  const azimpur = parseBdAddressDetails('Azimpur, Dhaka');
  assert.equal(azimpur.matched, true);
  assert.equal(azimpur.district, 'Dhaka');
  assert.equal(azimpur.zone, 'New Market & Azimpur');
  assert.equal(azimpur.area, 'Azimpur');
});

test('receiptSizing resolves legacy presets and custom manual percentage scales cleanly', () => {
  assert.equal(resolveFontScalePercent('sm'), 90);
  assert.equal(resolveFontScalePercent('md'), 100);
  assert.equal(resolveFontScalePercent('lg'), 120);
  assert.equal(resolveFontScalePercent('xl'), 140);
  assert.equal(resolveFontScalePercent('155'), 155);
  assert.equal(resolveFontScaleFactor('150'), 1.5);
  assert.equal(isValidFontSizeValue('165'), true);
  assert.equal(isValidFontSizeValue('300'), false);

  assert.equal(resolveLogoScalePercent('sm'), 75);
  assert.equal(resolveLogoScalePercent('md'), 100);
  assert.equal(resolveLogoScalePercent('lg'), 135);
  assert.equal(resolveLogoScalePercent('xl'), 165);
  assert.equal(resolveLogoScalePercent('145'), 145);
  assert.equal(resolveLogoScaleFactor('150'), 1.5);
  assert.equal(isValidLogoSizeValue('120'), true);
  assert.equal(isValidLogoSizeValue('10'), false);
});

test('receiptTemplateSchema and customerReceiptSchema allow empty businessName when a logo is set', () => {
  const baseTemplate = {
    businessName: '',
    businessTagline: '',
    businessPhone: '',
    businessAddress: '',
    memoTitle: 'Money Receipt',
    logoType: 'uploaded' as const,
    logoText: 'BD',
    logoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    logoSize: '145',
    logoPosition: 'left' as const,
    textStyle: 'modern_sans' as const,
    fontSizeScale: '165',
    accentColor: '#991b1b',
    headerBgColor: '#991b1b',
    paperStyle: 'sticker_2x3' as const,
    footerNote: '',
  };

  assert.equal(receiptTemplateSchema.safeParse(baseTemplate).success, true);

  const validReceipt = customerReceiptSchema.safeParse({
    ...baseTemplate,
    receiptNumber: 'INV-BD-20261213-4806',
    issueDate: '2026-12-13',
    issueTime: '18:00',
    status: 'cod',
    paymentMethod: 'Cash on Delivery',
    customerName: 'Mosrur Chowdhury',
    customerPhone: '01403888637',
    customerEmail: '',
    customerAddress: 'Matuail, Demra, Dhaka',
    customerDistrict: 'Dhaka',
    deliveryZone: 'inside_dhaka',
    courierName: 'Pathao',
    items: [{ name: 'Gulabo Farsi Set', sku: '', qty: 1, unitPrice: 1250, total: 1250 }],
    currency: 'BDT',
    subtotal: 1250,
    deliveryCharge: 80,
    discountAmount: 0,
    vatPercent: 0,
    vatAmount: 0,
    grandTotal: 1330,
    paidAmount: 0,
    dueAmount: 1330,
    isCourierSticker: true,
    pathaoConsignmentId: 'DZ1222334455',
    pathaoOrderId: 'INV-BD-20261213-4806',
    recipientZone: 'Demra',
    recipientArea: 'Matuail',
    itemQuantity: 1,
    itemWeight: 0.5,
  });
  assert.equal(validReceipt.success, true);

  const missingBoth = receiptTemplateSchema.safeParse({
    ...baseTemplate,
    businessName: '',
    logoType: 'minimal_text',
    logoDataUrl: '',
  });
  assert.equal(missingBoth.success, false);
});

test('parseBdAddressDetails detects West Rampura & Rampura from quoted BD address string', () => {
  const rampura = parseBdAddressDetails(
    "244/1 Rampura kacha bazar ' West Rampura ' Dhaka -1212, Rampura, Dhaka"
  );
  assert.equal(rampura.matched, true);
  assert.equal(rampura.district, 'Dhaka');
  assert.equal(rampura.zone, 'Rampura & Banasree');
  assert.equal(rampura.area, 'Rampura Kacha Bazar');

  const westRampura = parseBdAddressDetails("House 10, West Rampura, Dhaka");
  assert.equal(westRampura.matched, true);
  assert.equal(westRampura.district, 'Dhaka');
  assert.equal(westRampura.zone, 'Rampura & Banasree');
  assert.equal(westRampura.area, 'West Rampura');
});

test('parsePathaoOrderBillingPayload preserves return fees, array payloads, and price plan quotes', () => {
  const withExcludedReturnFee = parsePathaoOrderBillingPayload({
    data: [
      {
        consignment_id: 'DT11223344',
        order_status: 'Return',
        fee_details: {
          order_delivery_fee: 70,
          cash_on_delivery_fee: 10,
          return_delivery_fee: 35,
          total_delivery_fee: 80,
        },
      },
    ],
  });
  assert.equal(withExcludedReturnFee.consignmentId, 'DT11223344');
  assert.equal(withExcludedReturnFee.deliveryFee, 70);
  assert.equal(withExcludedReturnFee.codFee, 10);
  assert.equal(withExcludedReturnFee.returnFee, 35);
  assert.equal(withExcludedReturnFee.totalFee, 115);
  assert.equal(withExcludedReturnFee.hasBillingBreakdown, true);

  const plan = parsePathaoPricePlanPayload(
    {
      data: {
        price: 70,
        final_price: 70,
        cod_enabled: true,
        cod_percentage: 1,
      },
    },
    1070
  );
  assert.equal(plan.price, 70);
  assert.equal(plan.codFee, 10.7);
  assert.equal(plan.totalFee, 80.7);
});

test('Pathao status helpers track non-final orders and map statuses accurately', () => {
  assert.equal(isCustomerStatusTrackable('pending'), true);
  assert.equal(isCustomerStatusTrackable('sent_to_hub'), true);
  assert.equal(isCustomerStatusTrackable('booked'), true);
  assert.equal(isCustomerStatusTrackable('paid_delivered'), false);
  assert.equal(isCustomerStatusTrackable('unpaid_return'), false);

  assert.equal(mapPathaoStatusToCustomerStatus('Delivered'), 'paid_delivered');
  assert.equal(mapPathaoStatusToCustomerStatus('In_Transit'), 'sent_to_hub');
  assert.equal(mapPathaoStatusToCustomerStatus('Return'), 'unpaid_return');
  assert.equal(
    mapPathaoStatusToCustomerStatus('Return', { currentStatus: 'paid_return', paidAmount: 70 }),
    'paid_return'
  );
});

test('total-preserving Edit Order delivery update keeps COD fixed, adjusts product price, and recalculates revenue', () => {
  // Initial: product 1000 + delivery 70 = 1070 COD; Pathao later charges 110 total delivery
  const keptTotal = 1070;
  const extractedTotalDelivery = 110;
  const adjustedProductPrice = keptTotal - extractedTotalDelivery;

  const updatedDelivered = makeCustomer({
    orderStatus: 'paid_delivered',
    unitPrice: adjustedProductPrice,
    items: [
      {
        id: 'i1',
        productId: 'p1',
        productName: 'Cotton Panjabi',
        productColor: 'Olive',
        productSize: 'L',
        quantity: 1,
        unitPrice: adjustedProductPrice,
      },
    ],
    deliveryCharge: extractedTotalDelivery,
    actualDeliveryCharge: extractedTotalDelivery,
    amountToCollect: keptTotal,
    paidAmount: keptTotal,
    dueAmount: 0,
  });
  assert.equal(getCustomerPaidProductRevenue(updatedDelivered), 960);

  // Unpaid return with actual Pathao cost (delivery + return fee = 115) deducts 115 from revenue
  const returnedWithPathaoFee = makeCustomer({
    orderStatus: 'unpaid_return',
    deliveryCharge: 70,
    actualDeliveryCharge: 115,
    paidAmount: 0,
    dueAmount: 0,
  });
  assert.equal(getCustomerPaidProductRevenue(returnedWithPathaoFee), -115);

  // Paid return where buyer paid 70 delivery but Pathao charged 110 actual delivery -> -40 net
  const paidReturnExtraPathao = makeCustomer({
    orderStatus: 'paid_return',
    deliveryCharge: 70,
    actualDeliveryCharge: 110,
    paidAmount: 70,
    dueAmount: 0,
  });
  assert.equal(getCustomerPaidProductRevenue(paidReturnExtraPathao), -40);
});

test('bulk sticker builder maps customer + parcel, expands copies, and produces valid @page rules', () => {
  const base = buildInitialReceiptDraft('Zaybor Official', '+8801711111111', 'Banani, Dhaka', 'BDT');
  const customer = makeCustomer({
    id: 'cst_bulk_1',
    serialNumber: 42,
    name: 'Nadia Rahman',
    phone: '01712345678',
    district: 'Dhaka',
    zone: 'Uttara',
    area: 'Sector 6',
    deliveryCharge: 80,
    paidAmount: 0,
    orderStatus: 'pending',
    items: [
      {
        id: 'it_1',
        productId: 'p1',
        productName: 'Mehnoor Kurti',
        productColor: 'Red',
        productSize: 'M',
        quantity: 2,
        unitPrice: 1200,
      },
    ],
  });
  const parcel = {
    id: 'prc_1',
    userId: 'u_1',
    businessId: 'b_1',
    customerId: 'cst_bulk_1',
    recipientName: 'Nadia Rahman',
    recipientPhone: '01712345678',
    consignmentId: 'DT99887766',
    merchantOrderId: 'ORD-42',
    deliveryFee: 80,
    itemQuantity: 2,
    itemWeight: 0.7,
    courierProvider: 'pathao' as const,
  } as unknown as import('../types').PathaoParcel;

  const matched = findMatchingParcelForCustomer(customer, [parcel]);
  assert.equal(matched?.consignmentId, 'DT99887766');

  const sticker = buildReceiptDraftFromCustomerOrder(customer, matched, base, {
    paperStyle: 'sticker_2x3',
    isCourierSticker: true,
  });

  assert.equal(sticker.receiptNumber, 'SL-0042');
  assert.equal(sticker.paperStyle, 'sticker_2x3');
  assert.equal(sticker.isCourierSticker, true);
  assert.equal(sticker.pathaoConsignmentId, 'DT99887766');
  assert.equal(sticker.subtotal, 2400);
  assert.equal(sticker.grandTotal, 2480);
  assert.equal(sticker.dueAmount, 2480);
  assert.equal(sticker.status, 'cod');
  assert.equal(customerReceiptSchema.safeParse(sticker).success, true);

  const expanded = expandReceiptCopies([{ receipt: sticker, copies: 3 }]);
  assert.equal(expanded.length, 3);
  assert.equal(expanded[2].pathaoConsignmentId, 'DT99887766');

  assert.match(getPrintPageRuleForPaperStyle('sticker_2x3', 'per_page'), /50\.8mm 76\.2mm/);
  assert.match(getPrintPageRuleForPaperStyle('sticker_2x3', 'a4_grid'), /A4 portrait/);
  assert.match(getPrintPageRuleForPaperStyle('sticker_4x6', 'a4_grid'), /A4 landscape/);
});


