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
