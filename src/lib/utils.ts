import type {
  ActivityLog,
  AppMode,
  BusinessExpenseCategory,
  BusinessPartner,
  CurrencyCode,
  Customer,
  CustomerOrderItem,
  CustomerOrderStatus,
  DateRangePreset,
  Expense,
  ExpenseCategory,
  ExpenseCategoryItem,
  PathaoParcel,
  PersonalExpenseCategory,
  PersonalLoan,
  Product,
  ProductColorVariant,
  StockStatus,
} from '../types/index.ts';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export const EKTALLY_LOGO_URL = '/assets/ektally-logo.png';
export const EKTALLY_LOGO_LIGHT_URL = '/assets/ektally-logo-light.png';
const LEGACY_EKTALLY_LOGO_URL =
  '/assets/aistudio/Gemini_Generated_Image_42zml642zml642zm_05ca8ec6.jpg';

export function isEkTallyLogo(url: string): boolean {
  return url === EKTALLY_LOGO_URL || url === EKTALLY_LOGO_LIGHT_URL || url === LEGACY_EKTALLY_LOGO_URL;
}

export function resolveReceiptLogoUrl(url: string, headerIsDark: boolean): string {
  if (!url) return '';
  if (isEkTallyLogo(url)) {
    return headerIsDark ? EKTALLY_LOGO_URL : EKTALLY_LOGO_LIGHT_URL;
  }
  return url;
}

export const BUSINESS_EXPENSE_CATEGORIES: Record<BusinessExpenseCategory, string> = {
  facebook_ads: 'Facebook & Meta Ads',
  marketing_promo: 'Marketing & Influencers',
  photoshoot_model: 'Photoshoot & Model Costs',
  operations_packaging: 'Packaging & Courier',
  raw_materials: 'Raw Materials & Stock',
  rent_utilities: 'Rent & Office Utilities',
};

export const PERSONAL_EXPENSE_CATEGORIES: Record<PersonalExpenseCategory, string> = {
  groceries_bazaar: 'Groceries & Bazaar',
  bills_utilities: 'Bills & Utilities',
  transportation: 'Transportation & CNG/Uber',
  personal_shopping: 'Personal Shopping',
  family_health: 'Family & Healthcare',
  dining_out: 'Dining & Tea/Coffee',
};

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  ...BUSINESS_EXPENSE_CATEGORIES,
  ...PERSONAL_EXPENSE_CATEGORIES,
};

export function getCategoriesForMode(mode: AppMode): Array<[ExpenseCategory, string]> {
  const source = mode === 'business' ? BUSINESS_EXPENSE_CATEGORIES : PERSONAL_EXPENSE_CATEGORIES;
  return Object.entries(source) as Array<[ExpenseCategory, string]>;
}

export function resolveExpenseMode(
  expense: Pick<Expense, 'mode' | 'category'>,
  allCategories: ExpenseCategoryItem[] = []
): AppMode {
  if (Object.prototype.hasOwnProperty.call(PERSONAL_EXPENSE_CATEGORIES, expense.category)) {
    return 'personal';
  }
  if (Object.prototype.hasOwnProperty.call(BUSINESS_EXPENSE_CATEGORIES, expense.category)) {
    return 'business';
  }
  if (allCategories.length > 0) {
    const matching = allCategories.filter((c) => c.key === expense.category);
    const hasPersonal = matching.some((c) => c.mode === 'personal');
    const hasBusiness = matching.some((c) => c.mode === 'business');
    if (hasPersonal && !hasBusiness) return 'personal';
    if (hasBusiness && !hasPersonal) return 'business';
  }
  return expense.mode === 'personal' ? 'personal' : 'business';
}

export function resolveActivityLogMode(
  log: Pick<ActivityLog, 'mode' | 'summary'>
): AppMode {
  if (log.mode === 'personal') return 'personal';
  if (log.mode === 'business') {
    const summaryLower = (log.summary || '').toLowerCase();
    if (
      summaryLower.startsWith('logged personal expense:') ||
      summaryLower.startsWith('updated personal expense:')
    ) {
      return 'personal';
    }
    return 'business';
  }
  const summaryLower = (log.summary || '').toLowerCase();
  if (summaryLower.includes('personal expense')) return 'personal';
  return 'business';
}

export function resolveCategoryLabel(
  key: string,
  labelMap?: Record<string, string>
): string {
  if (labelMap && labelMap[key]) return labelMap[key];
  if (EXPENSE_CATEGORY_LABELS[key]) return EXPENSE_CATEGORY_LABELS[key];
  return key.replace(/[_-]+/g, ' ');
}

export const PAYMENT_METHODS = [
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Cash',
  'Card',
] as const;

export const PRODUCT_CATEGORIES = [
  'Apparel & Fashion',
  'Footwear',
  'Cosmetics & Skincare',
  'Accessories',
  'Electronics',
  'Packaging Supplies',
  'General',
] as const;

export const BD_DISTRICTS = [
  'Dhaka',
  'Gazipur',
  'Narayanganj',
  'Chattogram',
  'Sylhet',
  'Cumilla',
  'Rajshahi',
  'Khulna',
  'Barishal',
  'Rangpur',
  'Mymensingh',
  'Bagerhat',
  'Bandarban',
  'Barguna',
  'Bhola',
  'Bogura',
  'Brahmanbaria',
  'Chandpur',
  'Chapainawabganj',
  'Chuadanga',
  "Cox's Bazar",
  'Dinajpur',
  'Faridpur',
  'Feni',
  'Gaibandha',
  'Gopalganj',
  'Habiganj',
  'Jamalpur',
  'Jashore',
  'Jhalokati',
  'Jhenaidah',
  'Joypurhat',
  'Khagrachhari',
  'Kishoreganj',
  'Kurigram',
  'Kushtia',
  'Lakshmipur',
  'Lalmonirhat',
  'Madaripur',
  'Magura',
  'Manikganj',
  'Meherpur',
  'Moulvibazar',
  'Munshiganj',
  'Naogaon',
  'Narail',
  'Narsingdi',
  'Natore',
  'Netrokona',
  'Nilphamari',
  'Noakhali',
  'Pabna',
  'Panchagarh',
  'Patuakhali',
  'Pirojpur',
  'Rajbari',
  'Rangamati',
  'Satkhira',
  'Shariatpur',
  'Sherpur',
  'Sirajganj',
  'Sunamganj',
  'Tangail',
  'Thakurgaon',
] as const;

export const BD_COURIERS = [
  'Steadfast Courier',
  'Pathao Courier',
  'RedX',
  'Sundarban Courier',
  'SA Paribahan',
  'Paperfly',
  'Store Pickup / Rider',
] as const;

export const COURIER_PROVIDER_LABELS = {
  pathao: 'Pathao Courier',
  steadfast: 'Steadfast Courier',
  redx: 'RedX',
  custom: 'Custom / Manual Courier',
} as const;

export const RECEIPT_PAYMENT_METHODS = [
  'Cash on Delivery',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Cash',
  'Card',
] as const;

export const CUSTOMER_NUMBER_OPTIONS = [
  'Call / Phone',
  'WhatsApp',
  'bKash',
  'Nagad',
  'Rocket',
  'Alternate',
] as const;

export const PRODUCT_SIZE_PRESETS = ['S', 'M', 'L', 'XL', 'XXL', 'Free Size'] as const;
export const FOOTWEAR_SIZE_PRESETS = ['39', '40', '41', '42', '43', '44', '45'] as const;
export const COMMON_APPAREL_COLORS = [
  'Black',
  'White',
  'Navy',
  'Olive',
  'Maroon',
  'Beige',
  'Grey',
  'Sky Blue',
  'Red',
  'Green',
] as const;

export const CUSTOMER_ORDER_STATUSES: Array<{
  value: CustomerOrderStatus;
  label: string;
}> = [
  { value: 'pending', label: 'Pending' },
  { value: 'packed', label: 'Packed' },
  { value: 'sent_to_hub', label: 'Sent to Hub' },
  { value: 'booked', label: 'Booked' },
  { value: 'due', label: 'Due' },
  { value: 'paid_delivered', label: 'Paid / Delivered' },
  { value: 'paid_return', label: 'Paid / Return' },
  { value: 'unpaid_return', label: 'Unpaid Return' },
  { value: 'no_call', label: 'Not Receive Call (Fraud)' },
];

export function normalizeCustomerOrderStatus(
  status?: CustomerOrderStatus | string | null
): CustomerOrderStatus {
  const s = String(status || 'pending').trim().toLowerCase();
  if (s === 'received') return 'paid_delivered';
  if (s === 'rejected') return 'unpaid_return';
  if (
    s === 'pending' ||
    s === 'packed' ||
    s === 'sent_to_hub' ||
    s === 'booked' ||
    s === 'due' ||
    s === 'paid_delivered' ||
    s === 'paid_return' ||
    s === 'unpaid_return' ||
    s === 'no_call'
  ) {
    return s;
  }
  return 'pending';
}

export function isCustomerPaidStatus(status?: CustomerOrderStatus | string | null): boolean {
  const norm = normalizeCustomerOrderStatus(status);
  return norm === 'paid_delivered';
}

export function isCustomerReturnedStatus(status?: CustomerOrderStatus | string | null): boolean {
  const norm = normalizeCustomerOrderStatus(status);
  return norm === 'paid_return' || norm === 'unpaid_return' || norm === 'no_call';
}

export function computeProductTotalFromVariants(variants?: ProductColorVariant[]): number {
  if (!Array.isArray(variants) || variants.length === 0) return 0;
  return variants.reduce((sum, v) => {
    if (Array.isArray(v.sizes) && v.sizes.length > 0) {
      return sum + v.sizes.reduce((s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)), 0);
    }
    return sum + Math.max(0, Math.round(Number(v.quantity) || 0));
  }, 0);
}

const BD_CARRIER_PHONE_REGEX = /^(?:\+?88)?01[3-9]\d{8}$/;

export function normalizeBdPhone(raw: string): string {
  const compact = raw.replace(/[\s\-()]/g, '');
  if (!compact) return '';
  if (/^01[3-9]\d{8}$/.test(compact)) {
    return `+88${compact}`;
  }
  if (/^8801[3-9]\d{8}$/.test(compact)) {
    return `+${compact}`;
  }
  if (/^\+8801[3-9]\d{8}$/.test(compact)) {
    return compact;
  }
  return raw.trim();
}

export function isValidBdPhone(raw: string): boolean {
  const compact = raw.replace(/[\s\-()]/g, '');
  return BD_CARRIER_PHONE_REGEX.test(compact);
}

export function toLocalBdPhone11(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.startsWith('01') && digits.length === 11) {
    return digits;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  return String(raw || '').trim();
}

export function getTodayDhakaDate(): string {
  const now = new Date();
  const dhakaTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
  const y = dhakaTime.getFullYear();
  const m = String(dhakaTime.getMonth() + 1).padStart(2, '0');
  const d = String(dhakaTime.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNowDhakaDateTime(): { date: string; time: string } {
  const now = new Date();
  const date = getTodayDhakaDate();
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  return { date, time: `${time} BST` };
}

export function getDhakaDayOfMonth(): number {
  const now = new Date();
  const dhakaTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
  return Math.max(1, dhakaTime.getDate());
}

export function generateReceiptNumber(): string {
  const today = getTodayDhakaDate().replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `INV-BD-${today}-${rand}`;
}

export function formatMoney(amount: number, currency: CurrencyCode = 'BDT'): string {
  const symbol = currency === 'BDT' ? '৳' : '$';
  const locale = currency === 'BDT' ? 'en-BD' : 'en-US';
  return `${symbol}${amount.toLocaleString(locale, {
    minimumFractionDigits: currency === 'BDT' ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function convertToBdt(amount: number, currency: CurrencyCode, usdToBdtRate = 120): number {
  if (currency === 'BDT') return amount;
  return amount * usdToBdtRate;
}

export function isDateInRange(
  dateStr: string,
  preset: DateRangePreset,
  customStart?: string,
  customEnd?: string
): boolean {
  if (preset === 'all') return true;
  if (!dateStr) return false;
  const today = getTodayDhakaDate();

  if (preset === 'today') {
    return dateStr === today;
  }
  if (preset === 'last_7_days') {
    const base = new Date(`${today}T00:00:00Z`);
    base.setUTCDate(base.getUTCDate() - 6);
    const start = base.toISOString().slice(0, 10);
    return dateStr >= start && dateStr <= today;
  }
  if (preset === 'this_month') {
    return dateStr.slice(0, 7) === today.slice(0, 7);
  }
  if (preset === 'custom') {
    if (customStart && dateStr < customStart) return false;
    if (customEnd && dateStr > customEnd) return false;
    return true;
  }
  return true;
}

export function getStockStatus(product: Pick<Product, 'stockQty' | 'lowStockThreshold'>): StockStatus {
  if (product.stockQty <= 0) return 'out_of_stock';
  if (product.stockQty <= product.lowStockThreshold) return 'low_stock';
  return 'in_stock';
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'id';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function generateSku(category = 'PRD'): string {
  const code = category.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3) || 'SKU';
  const num = Math.floor(1000 + Math.random() * 9000);
  return `BD-${code}-${num}`;
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  // Delay cleanup so iOS Safari and Android Chrome finish reading the Blob before revocation
  window.setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    URL.revokeObjectURL(url);
  }, 25000);
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const content = [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ].join('\n');

  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
}

function downloadPathaoStandardCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>
) {
  const escapeMinimal = (v: string | number) => {
    const str = String(v ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const content = [
    headers.map(escapeMinimal).join(','),
    ...rows.map((r) => r.map(escapeMinimal).join(',')),
  ].join('\n');

  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
}

export function resolveExpensePayment(
  exp: Pick<Expense, 'amount' | 'paidAmount' | 'dueAmount' | 'paymentStatus'>
): {
  paidAmount: number;
  dueAmount: number;
  paymentStatus: 'paid' | 'partial' | 'due';
} {
  const total = Math.max(0, Math.round((Number(exp.amount) || 0) * 100) / 100);
  if (
    exp.paidAmount === undefined &&
    exp.dueAmount === undefined &&
    exp.paymentStatus === undefined
  ) {
    return { paidAmount: total, dueAmount: 0, paymentStatus: 'paid' };
  }

  let paid: number;
  let due: number;

  if (exp.paidAmount !== undefined && !Number.isNaN(Number(exp.paidAmount))) {
    paid = Math.max(0, Math.min(total, Math.round(Number(exp.paidAmount) * 100) / 100));
    due = Math.max(0, Math.round((total - paid) * 100) / 100);
  } else if (exp.dueAmount !== undefined && !Number.isNaN(Number(exp.dueAmount))) {
    due = Math.max(0, Math.min(total, Math.round(Number(exp.dueAmount) * 100) / 100));
    paid = Math.max(0, Math.round((total - due) * 100) / 100);
  } else if (exp.paymentStatus === 'due') {
    paid = 0;
    due = total;
  } else {
    paid = total;
    due = 0;
  }

  const paymentStatus: 'paid' | 'partial' | 'due' =
    due <= 0.001 ? 'paid' : paid <= 0.001 ? 'due' : 'partial';

  return { paidAmount: paid, dueAmount: due, paymentStatus };
}

export function buildExpensesCsvExportData(
  expenses: Expense[],
  categoryLabels?: Record<string, string>
): { headers: string[]; rows: (string | number)[][] } {
  const headers = [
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
  let totalAmountSum = 0;
  let totalPaidSum = 0;
  let totalDueSum = 0;

  const rows: (string | number)[][] = expenses.map((e) => {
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
      (Math.round(totalAmountSum * 100) / 100).toFixed(2),
      (Math.round(totalPaidSum * 100) / 100).toFixed(2),
      (Math.round(totalDueSum * 100) / 100).toFixed(2),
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

  return { headers, rows };
}

export function exportExpensesCsv(
  expenses: Expense[],
  categoryLabels?: Record<string, string>
) {
  const { headers, rows } = buildExpensesCsvExportData(expenses, categoryLabels);
  downloadCsv(`bd-expenses-${getTodayDhakaDate()}.csv`, headers, rows);
}

export function downloadExpenseImportSampleCsv() {
  const headers = [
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
    'Vendor / Courier',
    'Description',
  ];
  const sampleRows = [
    [
      'business',
      getTodayDhakaDate(),
      'Polybag & Box Packaging Batch',
      'Packaging & Courier',
      'operations_packaging',
      '500',
      '12',
      '6000',
      '6000',
      '0',
      'Paid',
      'BDT',
      'bKash',
      'Dhaka Packaging House',
      '500 branded mailers and tape rolls',
    ],
    [
      'business',
      getTodayDhakaDate(),
      'Meta Eid Campaign Boost',
      'Facebook & Meta Ads',
      'facebook_ads',
      '1',
      '4500',
      '4500',
      '3000',
      '1500',
      'Partial Paid',
      'BDT',
      'Card',
      'Meta Ad Account',
      'Conversion campaign for panjabi collection',
    ],
  ];
  downloadCsv('ektally-expenses-sample.csv', headers, sampleRows);
}

export function exportProductsCsv(products: Product[]) {
  const headers = [
    'SKU',
    'Product Name',
    'Category',
    'Purchase Cost',
    'Selling Price',
    'Currency',
    'Stock Qty',
    'Low Stock Threshold',
    'Status',
    'Inventory Cost Value',
    'Notes',
  ];
  const rows = products.map((p) => {
    const status = getStockStatus(p);
    const statusLabel =
      status === 'out_of_stock' ? 'Out of Stock' : status === 'low_stock' ? 'Low Stock' : 'In Stock';
    return [
      p.sku,
      p.name,
      p.category,
      p.purchaseCost.toFixed(2),
      p.sellingPrice.toFixed(2),
      p.currency,
      p.stockQty,
      p.lowStockThreshold,
      statusLabel,
      (p.purchaseCost * p.stockQty).toFixed(2),
      p.notes,
    ];
  });
  downloadCsv(`bd-inventory-${getTodayDhakaDate()}.csv`, headers, rows);
}

export interface AdminUserCsvRow {
  userId: string;
  displayName: string;
  email: string;
  businesses: string;
  loginCount: number;
  lastLoginText: string;
  firstSeenText: string;
}

export function exportAdminUsersCsv(users: AdminUserCsvRow[]) {
  const headers = [
    'User ID',
    'Name',
    'Email',
    'Businesses',
    'Login Count',
    'Last Login (Asia/Dhaka)',
    'First Seen (Asia/Dhaka)',
  ];
  const rows = users.map((u) => [
    u.userId,
    u.displayName,
    u.email,
    u.businesses,
    u.loginCount,
    u.lastLoginText,
    u.firstSeenText,
  ]);
  downloadCsv(`ektally-users-logins-${getTodayDhakaDate()}.csv`, headers, rows);
}

export function exportBusinessPartnersCsv(partners: BusinessPartner[], businessName: string) {
  const headers = [
    'Business Name',
    'Partner Name',
    'Phone',
    'Share %',
    'Invested Amount',
    'Due Amount',
    'Currency',
    'Status',
    'Notes',
  ];
  const rows = partners.map((p) => [
    businessName,
    p.name,
    p.phone,
    p.sharePercent ? p.sharePercent.toFixed(2) : '0',
    p.investedAmount.toFixed(2),
    p.dueAmount.toFixed(2),
    p.currency,
    p.dueAmount > 0 ? 'Due Pending' : 'Settled',
    p.notes,
  ]);
  downloadCsv(`bd-partners-${getTodayDhakaDate()}.csv`, headers, rows);
}

export function exportPersonalLoansCsv(loans: PersonalLoan[]) {
  const headers = [
    'Type',
    'Person Name',
    'Phone',
    'Loan Date',
    'Due Date',
    'Loan Amount',
    'Repaid Amount',
    'Remaining Due',
    'Currency',
    'Status',
    'Notes',
  ];
  const rows = loans.map((l) => {
    const remaining = Math.max(0, (l.amount || 0) - (l.paidAmount || 0));
    return [
      l.direction === 'given' ? 'Lent Out (They Owe Me)' : 'Borrowed (I Owe)',
      l.personName,
      l.phone || '',
      l.date,
      l.dueDate || '',
      (l.amount || 0).toFixed(2),
      (l.paidAmount || 0).toFixed(2),
      remaining.toFixed(2),
      l.currency,
      remaining <= 0 ? 'Settled' : 'Pending',
      l.notes || '',
    ];
  });
  downloadCsv(`personal-loans-${getTodayDhakaDate()}.csv`, headers, rows);
}

const PATHAO_SAMPLE_CSV_HEADERS = [
  'ItemType',
  'StoreName',
  'MerchantOrderId',
  'RecipientName(*)',
  'RecipientPhone(*)',
  'RecipientAddress(*)',
  'RecipientCity(*)',
  'RecipientZone(*)',
  'RecipientArea',
  'AmountToCollect(*)',
  'ItemQuantity',
  'ItemWeight',
  'ItemDesc',
  'SpecialInstruction',
];

export function exportPathaoBulkCsv(parcels: PathaoParcel[]) {
  const rows = parcels.map((p) => [
    p.itemType === 1 ? 'document' : 'parcel',
    p.storeName || '',
    p.merchantOrderId || '',
    p.recipientName,
    toLocalBdPhone11(p.recipientPhone),
    p.recipientAddress,
    p.recipientDistrict || 'Dhaka',
    '',
    '',
    Math.round(p.amountToCollect || 0),
    Math.max(1, Math.round(p.itemQuantity || 1)),
    p.itemWeight || 0.5,
    p.itemDescription || '',
    p.specialInstruction || '',
  ]);
  downloadPathaoStandardCsv(
    `pathao-bulk-orders-${getTodayDhakaDate()}.csv`,
    PATHAO_SAMPLE_CSV_HEADERS,
    rows
  );
}

export function formatCustomerOrderStatusLabel(
  status?: Customer['orderStatus']
): string {
  switch (normalizeCustomerOrderStatus(status)) {
    case 'packed':
      return 'Packed';
    case 'sent_to_hub':
      return 'Sent to Hub';
    case 'booked':
      return 'Booked';
    case 'due':
      return 'Due';
    case 'paid_delivered':
      return 'Paid / Delivered';
    case 'paid_return':
      return 'Paid / Return';
    case 'unpaid_return':
      return 'Unpaid Return';
    case 'no_call':
      return 'Not Receive Call (Fraud)';
    default:
      return 'Pending';
  }
}

export function getCustomerOrderItems(
  customer: Pick<Customer, 'items' | 'productName' | 'productSize' | 'quantity' | 'unitPrice'>
): CustomerOrderItem[] {
  if (Array.isArray(customer.items) && customer.items.length > 0) {
    const normalized = customer.items
      .map((item) => ({
        id: item.id,
        productId: item.productId ? String(item.productId).trim() : '',
        productName: String(item.productName || '').trim(),
        productColor: String(item.productColor || '').trim(),
        productSize: String(item.productSize || '').trim(),
        quantity: Math.max(0, Number(item.quantity) || 0),
        unitPrice: Math.max(0, Number(item.unitPrice) || 0),
      }))
      .filter(
        (item) =>
          item.productId !== '' ||
          item.productName !== '' ||
          item.productColor !== '' ||
          item.productSize !== '' ||
          item.unitPrice > 0 ||
          item.quantity > 0
      );
    if (normalized.length > 0) {
      return normalized;
    }
  }

  const legacyName = String(customer.productName || '').trim();
  const legacySize = String(customer.productSize || '').trim();
  const legacyQty = Math.max(0, Number(customer.quantity) || 0);
  const legacyPrice = Math.max(0, Number(customer.unitPrice) || 0);

  if (legacyName || legacySize || legacyPrice > 0) {
    return [
      {
        productName: legacyName,
        productColor: '',
        productSize: legacySize,
        quantity: legacyQty > 0 ? legacyQty : 1,
        unitPrice: legacyPrice,
      },
    ];
  }

  return [];
}

export function getCustomerOrderTotals(
  customer: Pick<
    Customer,
    | 'items'
    | 'productName'
    | 'productSize'
    | 'quantity'
    | 'unitPrice'
    | 'deliveryCharge'
    | 'amountToCollect'
  >
): {
  items: CustomerOrderItem[];
  totalQuantity: number;
  productSubtotal: number;
  deliveryCharge: number;
  orderTotal: number;
  hasItems: boolean;
} {
  const items = getCustomerOrderItems(customer);
  const totalQuantity = items.reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
  const itemsSubtotal =
    Math.round(
      items.reduce(
        (sum, it) =>
          sum + Math.max(0, Number(it.quantity) || 0) * Math.max(0, Number(it.unitPrice) || 0),
        0
      ) * 100
    ) / 100;
  const deliveryCharge = Math.max(0, Number(customer.deliveryCharge) || 0);
  const explicitCollect = Math.max(0, Number(customer.amountToCollect) || 0);

  const productSubtotal =
    itemsSubtotal > 0
      ? itemsSubtotal
      : explicitCollect > 0
      ? Math.max(0, Math.round((explicitCollect - deliveryCharge) * 100) / 100)
      : 0;
  const orderTotal =
    explicitCollect > 0 && itemsSubtotal === 0
      ? Math.round(explicitCollect * 100) / 100
      : Math.round((productSubtotal + deliveryCharge) * 100) / 100;

  return {
    items,
    totalQuantity,
    productSubtotal,
    deliveryCharge,
    orderTotal,
    hasItems: items.length > 0,
  };
}

export function getCustomerNetProductRevenue(
  customer: Pick<
    Customer,
    | 'items'
    | 'productName'
    | 'productSize'
    | 'quantity'
    | 'unitPrice'
    | 'deliveryCharge'
    | 'amountToCollect'
    | 'totalSpent'
    | 'totalOrders'
    | 'orderStatus'
  >
): number {
  if (isCustomerReturnedStatus(customer.orderStatus)) {
    return 0;
  }
  const totals = getCustomerOrderTotals(customer);
  if ((customer.totalOrders || 0) <= 1 && totals.productSubtotal > 0) {
    return totals.productSubtotal;
  }
  const spent = Math.max(0, Math.round((Number(customer.totalSpent) || 0) * 100) / 100);
  if (spent > 0) {
    // Legacy rows where totalSpent equaled productSubtotal + deliveryCharge for a single order
    if (
      (customer.totalOrders || 0) <= 1 &&
      totals.deliveryCharge > 0 &&
      Math.abs(spent - totals.orderTotal) < 0.01 &&
      totals.productSubtotal > 0
    ) {
      return totals.productSubtotal;
    }
    return spent;
  }
  return totals.productSubtotal;
}

export function getCustomerEffectiveDeliveryCost(
  customer: Pick<
    Customer,
    | 'items'
    | 'productName'
    | 'productSize'
    | 'quantity'
    | 'unitPrice'
    | 'deliveryCharge'
    | 'actualDeliveryCharge'
    | 'amountToCollect'
  >
): number {
  const rawActual = customer.actualDeliveryCharge;
  if (rawActual !== undefined && rawActual !== null && !Number.isNaN(Number(rawActual))) {
    return Math.max(0, Math.round(Number(rawActual) * 100) / 100);
  }
  return getCustomerOrderTotals(customer).deliveryCharge;
}

export function getCustomerPaidProductRevenue(
  customer: Pick<
    Customer,
    | 'items'
    | 'productName'
    | 'productSize'
    | 'quantity'
    | 'unitPrice'
    | 'deliveryCharge'
    | 'actualDeliveryCharge'
    | 'amountToCollect'
    | 'totalSpent'
    | 'totalOrders'
    | 'paidAmount'
    | 'dueAmount'
    | 'orderStatus'
  >
): number {
  const normalizedStatus = normalizeCustomerOrderStatus(customer.orderStatus);
  const totals = getCustomerOrderTotals(customer);
  const effectiveDeliveryCost = getCustomerEffectiveDeliveryCost(customer);

  if (normalizedStatus === 'unpaid_return' || normalizedStatus === 'no_call') {
    return effectiveDeliveryCost > 0 ? -effectiveDeliveryCost : 0;
  }
  if (normalizedStatus === 'paid_return') {
    const payment = resolveCustomerPayment(customer);
    const netAfterDelivery =
      Math.round((payment.paidAmount - effectiveDeliveryCost) * 100) / 100;
    return Math.abs(netAfterDelivery) <= 0.001 ? 0 : netAfterDelivery;
  }
  if (isCustomerReturnedStatus(normalizedStatus)) {
    return 0;
  }
  const payment = resolveCustomerPayment(customer);
  if (payment.paidAmount <= 0.001) {
    if (
      normalizedStatus === 'paid_delivered' &&
      customer.actualDeliveryCharge !== undefined &&
      customer.actualDeliveryCharge !== null &&
      effectiveDeliveryCost > 0
    ) {
      return -effectiveDeliveryCost;
    }
    return 0;
  }

  const rawPaidAfterDelivery = Math.round((payment.paidAmount - effectiveDeliveryCost) * 100) / 100;
  const allowSignedFullPaid =
    (normalizedStatus === 'paid_delivered' || payment.isFullPaid) &&
    (customer.totalOrders || 0) <= 1;
  const currentOrderPaidExclDelivery = allowSignedFullPaid
    ? Math.abs(rawPaidAfterDelivery) <= 0.001
      ? 0
      : rawPaidAfterDelivery
    : Math.max(0, rawPaidAfterDelivery);

  if ((customer.totalOrders || 0) > 1) {
    const netHistorical = getCustomerNetProductRevenue(customer);
    const currentOrderUnpaid =
      totals.productSubtotal > 0
        ? Math.max(
            0,
            Math.round((totals.productSubtotal - currentOrderPaidExclDelivery) * 100) / 100
          )
        : 0;
    return Math.max(0, Math.round((netHistorical - currentOrderUnpaid) * 100) / 100);
  }

  return currentOrderPaidExclDelivery;
}

export function getCustomerOrderSummary(
  customer: Pick<
    Customer,
    | 'items'
    | 'productName'
    | 'productSize'
    | 'quantity'
    | 'unitPrice'
    | 'deliveryCharge'
    | 'amountToCollect'
  >
): {
  items: CustomerOrderItem[];
  totalQuantity: number;
  productSubtotal: number;
  deliveryCharge: number;
  orderTotal: number;
  productNamesText: string;
} {
  const totals = getCustomerOrderTotals(customer);
  const productNamesText = totals.items
    .map((it) => it.productName.trim())
    .filter(Boolean)
    .join(', ');
  return {
    items: totals.items,
    totalQuantity: totals.totalQuantity,
    productSubtotal: totals.productSubtotal,
    deliveryCharge: totals.deliveryCharge,
    orderTotal: totals.orderTotal,
    productNamesText,
  };
}

export function formatCustomerOrderItemsSummary(
  customer: Pick<
    Customer,
    'items' | 'productName' | 'productSize' | 'quantity' | 'unitPrice' | 'orderDetails'
  >
): string {
  const items = getCustomerOrderItems(customer);
  const itemsDesc = items
    .map((it, idx) => {
      const namePart = it.productName || `Item ${idx + 1}`;
      const colorPart = it.productColor ? ` · ${it.productColor}` : '';
      const sizePart = it.productSize ? ` (Size: ${it.productSize})` : '';
      const qtyPart = it.quantity > 0 ? ` x${it.quantity}` : '';
      const pricePart = it.unitPrice > 0 ? ` @Tk${it.unitPrice}` : '';
      const prefix = items.length > 1 ? `${idx + 1}) ` : '';
      return `${prefix}${namePart}${colorPart}${sizePart}${qtyPart}${pricePart}`;
    })
    .join(' | ');

  return [itemsDesc, customer.orderDetails?.trim()].filter(Boolean).join(' · ');
}

export function resolveCustomerPayment(
  customer: Pick<
    Customer,
    | 'items'
    | 'productName'
    | 'productSize'
    | 'quantity'
    | 'unitPrice'
    | 'deliveryCharge'
    | 'amountToCollect'
    | 'totalSpent'
    | 'paidAmount'
    | 'dueAmount'
    | 'orderStatus'
  >
): {
  billTotal: number;
  paidAmount: number;
  dueAmount: number;
  isFullPaid: boolean;
  hasDue: boolean;
} {
  const normalizedStatus = normalizeCustomerOrderStatus(customer.orderStatus);
  const totals = getCustomerOrderTotals(customer);
  const currentOrderTotal = totals.orderTotal;
  const spentWithDeliveryFallback =
    Math.max(0, Math.round((Number(customer.totalSpent) || 0) * 100) / 100) +
    (totals.productSubtotal > 0 ? 0 : totals.deliveryCharge);
  const baseTotal = currentOrderTotal > 0 ? currentOrderTotal : spentWithDeliveryFallback;

  if (normalizedStatus === 'paid_return') {
    const hasExplicitPaid =
      customer.paidAmount !== undefined && !Number.isNaN(Number(customer.paidAmount));
    const paidAmount = hasExplicitPaid
      ? Math.max(0, Math.round(Number(customer.paidAmount) * 100) / 100)
      : 0;
    const dueAmount = Math.max(
      0,
      Math.round((totals.deliveryCharge - paidAmount) * 100) / 100
    );
    return {
      billTotal: totals.deliveryCharge,
      paidAmount,
      dueAmount,
      isFullPaid: false,
      hasDue: dueAmount > 0.001,
    };
  }

  if (isCustomerReturnedStatus(normalizedStatus)) {
    return {
      billTotal: baseTotal,
      paidAmount: 0,
      dueAmount: 0,
      isFullPaid: false,
      hasDue: false,
    };
  }

  const hasExplicitPaid =
    customer.paidAmount !== undefined && !Number.isNaN(Number(customer.paidAmount));
  const hasExplicitDue =
    customer.dueAmount !== undefined && !Number.isNaN(Number(customer.dueAmount));

  let paidAmount = 0;
  let dueAmount = 0;

  if (hasExplicitPaid || hasExplicitDue) {
    paidAmount = hasExplicitPaid
      ? Math.max(0, Math.round(Number(customer.paidAmount) * 100) / 100)
      : 0;
    dueAmount = hasExplicitDue
      ? Math.max(0, Math.round(Number(customer.dueAmount) * 100) / 100)
      : Math.max(0, Math.round((baseTotal - paidAmount) * 100) / 100);

    if (paidAmount === 0 && dueAmount === 0 && baseTotal > 0) {
      if (normalizedStatus === 'paid_delivered') {
        paidAmount = baseTotal;
      } else if (normalizedStatus === 'due') {
        dueAmount = baseTotal;
      }
    } else if (
      normalizedStatus !== 'paid_delivered' &&
      baseTotal > 0 &&
      dueAmount <= 0.001 &&
      paidAmount >= baseTotal - 0.001
    ) {
      paidAmount = 0;
      dueAmount = baseTotal;
    }
  } else if (normalizedStatus === 'paid_delivered') {
    paidAmount = baseTotal;
    dueAmount = 0;
  } else if (normalizedStatus === 'due') {
    paidAmount = 0;
    dueAmount = baseTotal;
  }

  const billTotal = Math.max(baseTotal, Math.round((paidAmount + dueAmount) * 100) / 100);
  const hasDue = dueAmount > 0.001;
  const isFullPaid =
    normalizedStatus === 'paid_delivered' &&
    !hasDue &&
    (paidAmount > 0.001 || billTotal === 0);

  return {
    billTotal,
    paidAmount,
    dueAmount,
    isFullPaid,
    hasDue,
  };
}

export function getCustomerProductCount(
  customer: Pick<
    Customer,
    'items' | 'productName' | 'productSize' | 'quantity' | 'unitPrice' | 'totalOrders'
  >
): number {
  const items = getCustomerOrderItems(customer);
  const qtyCount = items.reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
  const distinctCount = items.length;
  const multiOrderCount = (customer.totalOrders || 0) > 1 ? Number(customer.totalOrders) || 0 : 0;
  return Math.max(distinctCount, qtyCount, multiOrderCount);
}

const CUSTOMER_ORDERS_CSV_HEADERS = [
  'SerialNumber',
  'OrderDate',
  'OrderStatus',
  'BookedDate',
  'ReturnReason',
  'NumberOption',
  'Email',
  'ItemType',
  'StoreName',
  'MerchantOrderId',
  'RecipientName(*)',
  'RecipientPhone(*)',
  'RecipientAddress(*)',
  'RecipientCity(*)',
  'RecipientZone(*)',
  'RecipientArea',
  'DeliveryCharge',
  'AmountToCollect(*)',
  'PaidTk',
  'DueTk',
  'TotalSpent',
  'ProductName',
  'ProductSize',
  'UnitPrice',
  'ItemQuantity',
  'ItemWeight',
  'OrderDetails',
  'ItemsJson',
  'ItemDesc',
  'SpecialInstruction',
];

export function buildCustomerOrdersCsvExportData(
  customers: Customer[],
  latestParcelByCustomer: Record<string, PathaoParcel> = {},
  serialById: Record<string, number> = {}
): { headers: string[]; rows: (string | number)[][] } {
  let totalDeliveryChargeSum = 0;
  let totalAmountToCollectSum = 0;
  let totalPaidTkSum = 0;
  let totalDueTkSum = 0;
  let totalSpentSum = 0;
  let totalQuantitySum = 0;

  const rows: (string | number)[][] = customers.map((c, idx) => {
    const serialNumber =
      serialById[c.id] ||
      (c.serialNumber && c.serialNumber > 0 ? c.serialNumber : idx + 1);
    const orderDate = c.orderDate?.trim() || c.lastOrderDate?.trim() || '';
    const bookedDate = c.bookedDate?.trim() || '';
    const totals = getCustomerOrderTotals(c);
    const qty = Math.max(1, Math.round(totals.totalQuantity || Number(c.quantity) || 1));
    const deliveryCharge = totals.deliveryCharge;
    const currentOrderTotal = totals.orderTotal;
    const amountToCollect = Math.round(
      Number(c.amountToCollect) > 0
        ? Number(c.amountToCollect)
        : currentOrderTotal > 0
        ? currentOrderTotal
        : c.totalSpent || 0
    );
    const customerCollectedNet = Math.round(getCustomerPaidProductRevenue(c) * 100) / 100;
    const payment = resolveCustomerPayment(c);

    totalDeliveryChargeSum += Math.round(deliveryCharge);
    totalAmountToCollectSum += amountToCollect;
    totalPaidTkSum += payment.paidAmount;
    totalDueTkSum += payment.dueAmount;
    totalSpentSum += customerCollectedNet;
    totalQuantitySum += qty;

    const parcel = latestParcelByCustomer[c.id];
    const itemDesc = formatCustomerOrderItemsSummary(c);
    const itemsJson = totals.items.length > 0 ? JSON.stringify(totals.items) : '';

    return [
      serialNumber,
      orderDate,
      formatCustomerOrderStatusLabel(c.orderStatus),
      bookedDate,
      c.returnReason?.trim() || '',
      c.numberOption || 'Call / Phone',
      c.email?.trim() || '',
      c.itemType === 'document' ? 'document' : 'parcel',
      c.storeName?.trim() || parcel?.storeName || '',
      c.merchantOrderId?.trim() || parcel?.merchantOrderId || '',
      c.name,
      toLocalBdPhone11(c.phone),
      c.address?.trim() || '',
      c.district?.trim() || 'Dhaka',
      c.zone?.trim() || '',
      c.area?.trim() || '',
      Math.round(deliveryCharge),
      amountToCollect,
      Math.round(payment.paidAmount * 100) / 100,
      Math.round(payment.dueAmount * 100) / 100,
      customerCollectedNet,
      c.productName?.trim() || totals.items.map((i) => i.productName).filter(Boolean).join(', '),
      c.productSize?.trim() || totals.items.map((i) => i.productSize).filter(Boolean).join(', '),
      Number(c.unitPrice) || (totals.items[0]?.unitPrice ?? 0),
      qty,
      c.itemWeight && c.itemWeight > 0 ? c.itemWeight : 0.5,
      c.orderDetails?.trim() || '',
      itemsJson,
      itemDesc,
      c.notes?.trim() || '',
    ];
  });

  if (customers.length > 0) {
    rows.push([
      'TOTAL',
      `${customers.length} Orders`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'TOTAL COLLECTED NET SUM',
      '',
      '',
      '',
      '',
      '',
      Math.round(totalDeliveryChargeSum),
      Math.round(totalAmountToCollectSum),
      Math.round(totalPaidTkSum * 100) / 100,
      Math.round(totalDueTkSum * 100) / 100,
      Math.round(totalSpentSum * 100) / 100,
      '',
      '',
      '',
      totalQuantitySum,
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  return { headers: CUSTOMER_ORDERS_CSV_HEADERS, rows };
}

export function exportCustomersOrdersCsv(
  customers: Customer[],
  latestParcelByCustomer: Record<string, PathaoParcel> = {},
  serialById: Record<string, number> = {}
) {
  const { headers, rows } = buildCustomerOrdersCsvExportData(
    customers,
    latestParcelByCustomer,
    serialById
  );
  downloadPathaoStandardCsv(
    `customer-orders-${getTodayDhakaDate()}.csv`,
    headers,
    rows
  );
}

export function exportCustomersCourierCsv(
  customers: Customer[],
  latestParcelByCustomer: Record<string, PathaoParcel> = {},
  serialById: Record<string, number> = {}
) {
  const rows: (string | number)[][] = customers.map((c, idx) => {
    const serialNo =
      serialById[c.id] ||
      (c.serialNumber && c.serialNumber > 0 ? c.serialNumber : idx + 1);
    const parcel = latestParcelByCustomer[c.id];
    const totals = getCustomerOrderTotals(c);
    const qty = Math.max(1, Math.round(totals.totalQuantity || Number(c.quantity) || 1));
    const amountToCollect = Math.round(
      Number(c.amountToCollect) > 0
        ? Number(c.amountToCollect)
        : totals.orderTotal > 0
        ? totals.orderTotal
        : c.totalSpent || 0
    );
    const fullAddr =
      c.address?.trim() ||
      [c.area, c.zone, c.district].filter(Boolean).join(', ') ||
      c.district ||
      'Dhaka';

    return [
      c.itemType === 'document' ? 'document' : 'parcel',
      c.storeName?.trim() || parcel?.storeName || '',
      c.merchantOrderId?.trim() || parcel?.merchantOrderId || `ORD-${serialNo}`,
      c.name,
      toLocalBdPhone11(c.phone),
      fullAddr,
      c.district?.trim() || 'Dhaka',
      c.zone?.trim() || '',
      c.area?.trim() || '',
      amountToCollect,
      qty,
      c.itemWeight && c.itemWeight > 0 ? c.itemWeight : 0.5,
      formatCustomerOrderItemsSummary(c),
      c.notes?.trim() || '',
    ];
  });

  downloadPathaoStandardCsv(
    `courier-dispatch-${getTodayDhakaDate()}.csv`,
    PATHAO_SAMPLE_CSV_HEADERS,
    rows
  );
}

export function downloadCustomerImportSampleCsv() {
  const headers = [
    'Name',
    'Phone',
    'District',
    'Zone',
    'Area',
    'Address',
    'ProductName',
    'Color',
    'Size',
    'Quantity',
    'UnitPrice',
    'DeliveryCharge',
    'AmountToCollect',
    'OrderStatus',
    'OrderDate',
    'MerchantOrderId',
    'ItemWeight',
    'Notes',
  ];
  const sampleRows = [
    [
      'Nusrat Jahan',
      '01711000001',
      'Dhaka',
      'Uttara',
      'Sector 6',
      'House 12, Road 4, Uttara Sector 6, Dhaka',
      'Premium Cotton Panjabi',
      'Olive',
      'L',
      '1',
      '1200',
      '70',
      '1270',
      'pending',
      getTodayDhakaDate(),
      'ORD-1001',
      '0.5',
      'Call before delivery',
    ],
    [
      'Rafiqul Islam',
      '01812000002',
      'Chattogram',
      'Agrabad',
      'GEC Circle',
      'Road 2, Nasirabad Housing Society, Chattogram',
      'Linen Casual Shirt',
      'Navy',
      'XL',
      '2',
      '850',
      '130',
      '1830',
      'packed',
      getTodayDhakaDate(),
      'ORD-1002',
      '0.8',
      '',
    ],
  ];
  downloadPathaoStandardCsv('ektally-customers-sample.csv', headers, sampleRows);
}

export function parseCsvText(rawText: string): string[][] {
  const cleanText = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') {
        i += 1;
      }
      row.push(cell.trim());
      if (row.some((c) => c !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c !== '')) {
    rows.push(row);
  }
  return rows;
}

export function normalizeImportedOrderStatus(raw: string): CustomerOrderStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'pending' || s.includes('wait')) return 'pending';
  if (s === 'packed' || s.includes('pack')) return 'packed';
  if (s === 'sent_to_hub' || s.includes('hub') || s.includes('transit')) return 'sent_to_hub';
  if (s === 'booked' || s.includes('book')) return 'booked';
  if (s === 'due' || s === 'unpaid' || s.includes('partial')) return 'due';
  if (
    s === 'paid_delivered' ||
    s === 'received' ||
    s === 'delivered' ||
    s === 'paid' ||
    s === 'full paid' ||
    s.includes('deliver')
  ) {
    return 'paid_delivered';
  }
  if (
    s === 'unpaid_return' ||
    s === 'rejected' ||
    s.includes('unpaid return') ||
    s.includes('unpaid / return')
  ) {
    return 'unpaid_return';
  }
  if (s === 'paid_return' || s.includes('paid return') || s.includes('paid / return')) {
    return 'paid_return';
  }
  if (s.includes('return')) {
    return 'unpaid_return';
  }
  if (s === 'no_call' || s.includes('call') || s.includes('fraud')) {
    return 'no_call';
  }
  return 'pending';
}




