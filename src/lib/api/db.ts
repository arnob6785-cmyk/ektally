import {
  ActivityLog,
  AppMode,
  AppUser,
  BusinessPartner,
  BusinessProfile,
  CourierIntegration,
  CourierProvider,
  Customer,
  CustomerOrderStatus,
  CustomerReceipt,
  Expense,
  ExpenseCategoryItem,
  PathaoParcel,
  PersonalLoan,
  PhoneFraudCheckResult,
  Product,
  ProductPhoto,
  ProductStockLog,
  ReceiptAsset,
  ReceiptTemplate,
  UserDirectoryEntry,
  UserProfileData,
  UserSettings,
  WebsiteIntegration,
} from '../../types';
import {
  BUSINESS_EXPENSE_CATEGORIES,
  generateSafeId,
  PERSONAL_EXPENSE_CATEGORIES,
} from '../utils';
import {
  BusinessPartnerFormValues,
  CourierIntegrationFormValues,
  CustomerFormValues,
  CustomerImportRowInput,
  CustomerReceiptFormValues,
  ExpenseFormValues,
  ExpenseImportRowInput,
  PathaoParcelFormValues,
  PersonalLoanFormValues,
  ProductFormValues,
  ProductRestockFormValues,
  ReceiptTemplateFormValues,
  SettingsFormValues,
  WebsiteIntegrationFormValues,
} from '../validators/schemas';
import { apiFetch, hydrateTimestamps } from './client';

export interface StagedAssetInput {
  id?: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  caption?: string;
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  thumbDataUrl?: string;
  isExisting?: boolean;
}

export interface ExpenseCategoryOptions {
  photoUrl?: string;
  quantity?: number;
  unitPrice?: number;
}

export interface PathaoMerchantContext {
  userId?: string;
  userEmail?: string | null;
  businessId?: string;
  integrationId?: string;
}

export interface PathaoServerStatus {
  configured: boolean;
  environment: 'production' | 'sandbox';
  defaultStoreId: number | null;
  merchantId?: string;
  merchantLabel?: string;
  accountScope?: 'user' | 'business' | 'default' | 'unconfigured';
  provider?: CourierProvider;
  integrationId?: string;
  stores?: PathaoStoreOption[];
}

export interface CourierStatusResponse {
  configured: boolean;
  provider: CourierProvider;
  environment: 'production' | 'sandbox';
  defaultStoreId: number | null;
  integrationId?: string;
  merchantLabel?: string;
  accountScope?: string;
  integrationsCount?: number;
}

export interface CourierTestResult {
  ok: boolean;
  provider: CourierProvider;
  message: string;
  stores?: PathaoStoreOption[];
}

export interface PathaoCityOption {
  city_id: number;
  city_name: string;
}

export interface PathaoZoneOption {
  zone_id: number;
  zone_name: string;
}

export interface PathaoAreaOption {
  area_id: number;
  area_name: string;
  home_delivery_available?: boolean;
  pickup_available?: boolean;
}

export interface PathaoStoreOption {
  store_id: number;
  store_name: string;
  store_address?: string;
  is_default_store?: boolean;
  city_id?: number;
  zone_id?: number;
  hub_id?: number;
}

export interface DispatchPathaoOptions {
  businessId?: string;
  mode: 'api' | 'queued';
  existing?: PathaoParcel;
  courierIntegrationId?: string;
  courierProvider?: CourierProvider;
  estimatedDeliveryFee?: number;
  customerSync?: {
    actualDeliveryCharge?: number | null;
    deliveryCharge?: number;
    amountToCollect?: number;
    district?: string;
    zone?: string;
    area?: string;
  };
}

export function getDefaultBusinessId(uid: string): string {
  return `biz_default_${uid}`;
}

export interface CourierParcelLookupResult {
  consignmentId: string;
  merchantOrderId: string;
  orderStatus: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  recipientDistrict: string;
  recipientZone: string;
  recipientArea: string;
  amountToCollect: number;
  deliveryFee: number;
  itemQuantity: number;
  itemWeight: number;
  courierName: string;
}

export interface PathaoPricePlanResult {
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

export interface PathaoOrderBillingResult {
  consignment_id: string;
  order_status: string;
  order_status_slug?: string;
  delivery_fee: number;
  cod_fee: number;
  return_fee: number;
  additional_charge?: number;
  discount?: number;
  total_fee: number;
  has_billing_breakdown?: boolean;
  mapped_customer_status?: CustomerOrderStatus | null;
  updated_at?: string;
  pathaoParcels?: PathaoParcel[];
}

export interface PathaoSyncSuggestion {
  customerId: string;
  parcelId: string;
  consignmentId: string;
  customerName: string;
  customerPhone: string;
  currentCustomerStatus: CustomerOrderStatus | string;
  suggestedCustomerStatus: CustomerOrderStatus | null;
  pathaoRawStatus: string;
  currentActualDeliveryCharge: number | null;
  customerDeliveryCharge: number;
  extractedTotalFee: number;
  deliveryFee: number;
  codFee: number;
  returnFee: number;
  hasBillingBreakdown: boolean;
  statusChanged: boolean;
  feeChanged: boolean;
  isTrackable: boolean;
  updatedAt: string;
}

export interface PathaoSyncResult {
  configured: boolean;
  checkedCount: number;
  updatedParcelsCount: number;
  rateLimited: boolean;
  suggestions: PathaoSyncSuggestion[];
  pathaoParcels?: PathaoParcel[];
}

export interface BulkPathaoStatusUpdateInput {
  customerId: string;
  orderStatus: CustomerOrderStatus;
  actualDeliveryCharge?: number | null;
  returnReason?: string;
}

interface WorkspaceSnapshot {
  settings: UserSettings | null;
  profile: UserProfileData | null;
  receiptTemplate: ReceiptTemplate | null;
  businesses: BusinessProfile[];
  expenseCategories: ExpenseCategoryItem[];
  expenses: Expense[];
  products: Product[];
  productStockLogs: ProductStockLog[];
  customers: Customer[];
  businessPartners: BusinessPartner[];
  personalLoans: PersonalLoan[];
  pathaoParcels: PathaoParcel[];
  courierIntegrations: CourierIntegration[];
  websiteIntegrations: WebsiteIntegration[];
  customerReceipts: CustomerReceipt[];
  activityLogs: ActivityLog[];
}

interface AdminSnapshot {
  directory: UserDirectoryEntry[];
  settings: UserSettings[];
  businesses: BusinessProfile[];
}

const DEFAULT_ORDER: Record<string, number> = {
  ...Object.fromEntries(
    Object.keys(BUSINESS_EXPENSE_CATEGORIES).map((k, idx) => [`business:${k}`, idx])
  ),
  ...Object.fromEntries(
    Object.keys(PERSONAL_EXPENSE_CATEGORIES).map((k, idx) => [`personal:${k}`, idx])
  ),
};

function sortBusinesses(items: BusinessProfile[]): BusinessProfile[] {
  return [...items].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const at = a.createdAt?.toMillis?.() || 0;
    const bt = b.createdAt?.toMillis?.() || 0;
    if (at !== bt) return at - bt;
    return a.name.localeCompare(b.name);
  });
}

function sortCategories(items: ExpenseCategoryItem[]): ExpenseCategoryItem[] {
  return [...items].sort((a, b) => {
    const orderA = DEFAULT_ORDER[`${a.mode}:${a.key}`];
    const orderB = DEFAULT_ORDER[`${b.mode}:${b.key}`];
    if (orderA !== undefined && orderB !== undefined) return orderA - orderB;
    if (orderA !== undefined) return -1;
    if (orderB !== undefined) return 1;
    const timeDiff = (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0);
    if (timeDiff !== 0) return timeDiff;
    return a.label.localeCompare(b.label);
  });
}

function sortExpenses(items: Expense[]): Expense[] {
  return [...items].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
  });
}

function sortProducts(items: Product[]): Product[] {
  return [...items].sort(
    (a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0)
  );
}

function sortCustomers(items: Customer[]): Customer[] {
  return [...items].sort((a, b) => {
    const sa = a.serialNumber && a.serialNumber > 0 ? a.serialNumber : Number.MAX_SAFE_INTEGER;
    const sb = b.serialNumber && b.serialNumber > 0 ? b.serialNumber : Number.MAX_SAFE_INTEGER;
    if (sa !== sb) return sa - sb;
    const ta = a.createdAt?.toMillis?.() ?? 0;
    const tb = b.createdAt?.toMillis?.() ?? 0;
    if (ta !== tb) return ta - tb;
    return a.name.localeCompare(b.name);
  });
}

function sortPartners(items: BusinessPartner[]): BusinessPartner[] {
  return [...items].sort((a, b) => {
    const at = a.createdAt?.toMillis?.() || 0;
    const bt = b.createdAt?.toMillis?.() || 0;
    if (at !== bt) return bt - at;
    return a.name.localeCompare(b.name);
  });
}

function sortLoans(items: PersonalLoan[]): PersonalLoan[] {
  return [...items].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    const at = a.createdAt?.toMillis?.() || 0;
    const bt = b.createdAt?.toMillis?.() || 0;
    if (at !== bt) return bt - at;
    return a.personName.localeCompare(b.personName);
  });
}

function sortParcels(items: PathaoParcel[]): PathaoParcel[] {
  return [...items].sort(
    (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
  );
}

function sortReceipts(items: CustomerReceipt[]): CustomerReceipt[] {
  return [...items].sort((a, b) => {
    const cmp = b.issueDate.localeCompare(a.issueDate);
    if (cmp !== 0) return cmp;
    return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
  });
}

function sortLogs(items: ActivityLog[]): ActivityLog[] {
  return [...items]
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
    .slice(0, 30);
}

function sortProductStockLogs(items: ProductStockLog[]): ProductStockLog[] {
  return [...items].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
  });
}

function sortCourierIntegrations(items: CourierIntegration[]): CourierIntegration[] {
  return [...items].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0);
  });
}

function sortWebsiteIntegrations(items: WebsiteIntegration[]): WebsiteIntegration[] {
  return [...items].sort(
    (a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0)
  );
}

type Subscriber<K extends keyof WorkspaceSnapshot> = {
  uid: string;
  key: K;
  onData: (data: WorkspaceSnapshot[K]) => void;
  onError: (err: Error) => void;
};

type AdminSubscriber<K extends keyof AdminSnapshot> = {
  key: K;
  onData: (data: AdminSnapshot[K]) => void;
  onError: (err: Error) => void;
};

export interface BusinessDataAdapter {
  bootstrapWorkspace(
    user: AppUser,
    defaults?: { businessName?: string; ownerName?: string; recordLogin?: boolean }
  ): Promise<{ isAdmin: boolean }>;
  subscribeBusinesses(
    user: AppUser,
    onData: (businesses: BusinessProfile[]) => void,
    onError: (err: Error) => void
  ): () => void;
  addBusiness(user: AppUser, name: string): Promise<BusinessProfile>;
  renameBusiness(user: AppUser, business: BusinessProfile, newName: string): Promise<void>;
  deleteBusiness(
    user: AppUser,
    business: BusinessProfile,
    remainingBusinesses?: BusinessProfile[]
  ): Promise<void>;
  subscribeExpenses(
    user: AppUser,
    onData: (items: Expense[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeExpenseCategories(
    user: AppUser,
    onData: (items: ExpenseCategoryItem[]) => void,
    onError: (err: Error) => void
  ): () => void;
  addExpenseCategory(
    user: AppUser,
    mode: AppMode,
    label: string,
    options?: ExpenseCategoryOptions
  ): Promise<ExpenseCategoryItem>;
  updateExpenseCategory(
    user: AppUser,
    categoryDocId: string,
    updates: {
      label?: string;
      photoUrl?: string;
      quantity?: number;
      unitPrice?: number;
    }
  ): Promise<void>;
  deleteExpenseCategory(user: AppUser, categoryDocId: string): Promise<void>;
  restoreDefaultExpenseCategories(
    user: AppUser,
    mode: AppMode,
    existingKeys: Set<string>
  ): Promise<void>;
  subscribeProducts(
    user: AppUser,
    onData: (items: Product[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeProductStockLogs(
    user: AppUser,
    onData: (items: ProductStockLog[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeCustomers(
    user: AppUser,
    onData: (items: Customer[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeSettings(
    user: AppUser,
    onData: (settings: UserSettings | null) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeUserProfile(
    user: AppUser,
    onData: (profile: UserProfileData | null) => void,
    onError: (err: Error) => void
  ): () => void;
  saveUserProfile(
    user: AppUser,
    values: { displayName: string; photoUrl: string },
    hasExisting?: boolean
  ): Promise<void>;
  subscribeActivityLogs(
    user: AppUser,
    onData: (logs: ActivityLog[]) => void,
    onError: (err: Error) => void
  ): () => void;
  fetchExpenseReceipts(expenseId: string, user: AppUser): Promise<ReceiptAsset[]>;
  saveExpense(
    user: AppUser,
    values: ExpenseFormValues,
    receipts: StagedAssetInput[],
    removedReceiptIds: string[],
    existing?: Expense,
    businessId?: string
  ): Promise<string>;
  importExpensesCsv(
    user: AppUser,
    rows: ExpenseImportRowInput[],
    businessId?: string
  ): Promise<number>;
  updateExpensePayment(user: AppUser, expense: Expense, nextPaidAmount: number): Promise<void>;
  deleteExpense(user: AppUser, expense: Expense): Promise<void>;
  fetchProductPhotos(productId: string, user: AppUser): Promise<ProductPhoto[]>;
  saveProduct(
    user: AppUser,
    values: ProductFormValues,
    photos: StagedAssetInput[],
    removedPhotoIds: string[],
    existing?: Product,
    businessId?: string
  ): Promise<string>;
  adjustProductStock(user: AppUser, product: Product, newStockQty: number): Promise<void>;
  restockProduct(
    user: AppUser,
    product: Product,
    values: ProductRestockFormValues
  ): Promise<void>;
  deleteProduct(user: AppUser, product: Product): Promise<void>;
  saveCustomer(
    user: AppUser,
    values: CustomerFormValues,
    existing?: Customer,
    businessId?: string,
    recordOrder?: boolean
  ): Promise<string>;
  importCustomersCsv(
    user: AppUser,
    rows: CustomerImportRowInput[],
    businessId?: string
  ): Promise<number>;
  incrementCustomerOrderMetrics(
    customer: Customer,
    orderAmount: number,
    orderDate: string
  ): Promise<void>;
  updateCustomerOrderStatus(
    user: AppUser,
    customer: Customer,
    orderStatus: CustomerOrderStatus,
    bookedDate?: string,
    returnReason?: string,
    actualDeliveryCharge?: number | null
  ): Promise<void>;
  bulkApplyPathaoStatuses(
    user: AppUser,
    updates: BulkPathaoStatusUpdateInput[]
  ): Promise<{ appliedCount: number }>;
  approveWebsiteOrder(
    user: AppUser,
    customer: Customer,
    approvalStatus: 'approved' | 'rejected'
  ): Promise<void>;
  updateCustomerBookedDate(
    user: AppUser,
    customer: Customer,
    bookedDate: string
  ): Promise<void>;
  updateCustomerPayment(
    user: AppUser,
    customer: Customer,
    nextPaidAmount: number,
    nextDueAmount?: number
  ): Promise<void>;
  deleteCustomer(user: AppUser, customer: Customer): Promise<void>;
  subscribeBusinessPartners(
    user: AppUser,
    onData: (partners: BusinessPartner[]) => void,
    onError: (err: Error) => void
  ): () => void;
  saveBusinessPartner(
    user: AppUser,
    values: BusinessPartnerFormValues,
    existing?: BusinessPartner,
    businessId?: string
  ): Promise<string>;
  saveMultipleBusinessPartners(
    user: AppUser,
    entries: BusinessPartnerFormValues[],
    businessId?: string
  ): Promise<string[]>;
  updateBusinessPartnerPayment(
    user: AppUser,
    partner: BusinessPartner,
    nextPaidAmount: number
  ): Promise<void>;
  deleteBusinessPartner(user: AppUser, partner: BusinessPartner): Promise<void>;
  subscribePersonalLoans(
    user: AppUser,
    onData: (loans: PersonalLoan[]) => void,
    onError: (err: Error) => void
  ): () => void;
  savePersonalLoan(
    user: AppUser,
    values: PersonalLoanFormValues,
    existing?: PersonalLoan
  ): Promise<string>;
  saveMultiplePersonalLoans(
    user: AppUser,
    entries: PersonalLoanFormValues[]
  ): Promise<string[]>;
  deletePersonalLoan(user: AppUser, loan: PersonalLoan): Promise<void>;
  subscribePathaoParcels(
    user: AppUser,
    onData: (parcels: PathaoParcel[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeCourierIntegrations(
    user: AppUser,
    onData: (integrations: CourierIntegration[]) => void,
    onError: (err: Error) => void
  ): () => void;
  saveCourierIntegration(
    user: AppUser,
    values: CourierIntegrationFormValues,
    existing?: CourierIntegration,
    clearSecrets?: boolean
  ): Promise<CourierIntegration>;
  deleteCourierIntegration(user: AppUser, integration: CourierIntegration): Promise<void>;
  subscribeWebsiteIntegrations(
    user: AppUser,
    onData: (integrations: WebsiteIntegration[]) => void,
    onError: (err: Error) => void
  ): () => void;
  saveWebsiteIntegration(
    user: AppUser,
    values: WebsiteIntegrationFormValues,
    existing?: WebsiteIntegration
  ): Promise<{ integration: WebsiteIntegration; webhookSecretOnce?: string }>;
  rotateWebsiteSecret(
    user: AppUser,
    integration: WebsiteIntegration
  ): Promise<{ webhookSecretOnce: string }>;
  simulateWebsiteOrder(
    user: AppUser,
    integration: WebsiteIntegration,
    sample?: {
      customerName?: string;
      phone?: string;
      productName?: string;
      quantity?: number;
      unitPrice?: number;
      deliveryCharge?: number;
      address?: string;
      district?: string;
    }
  ): Promise<string>;
  deleteWebsiteIntegration(user: AppUser, integration: WebsiteIntegration): Promise<void>;
  fetchCourierStatus(ctx?: PathaoMerchantContext): Promise<CourierStatusResponse>;
  testCourierIntegration(payload: {
    integrationId?: string;
    provider?: CourierProvider;
    environment?: 'production' | 'sandbox';
    baseUrl?: string;
    clientId?: string;
    clientSecret?: string;
    username?: string;
    password?: string;
    apiKey?: string;
    apiSecret?: string;
  }): Promise<CourierTestResult>;
  fetchPathaoServerStatus(ctx?: PathaoMerchantContext): Promise<PathaoServerStatus>;
  fetchPathaoStores(ctx?: PathaoMerchantContext): Promise<PathaoStoreOption[]>;
  fetchPathaoCities(ctx?: PathaoMerchantContext): Promise<PathaoCityOption[]>;
  fetchPathaoZones(cityId: number, ctx?: PathaoMerchantContext): Promise<PathaoZoneOption[]>;
  fetchPathaoAreas(zoneId: number, ctx?: PathaoMerchantContext): Promise<PathaoAreaOption[]>;
  parseAddressLocation(
    address: string,
    ctx?: PathaoMerchantContext
  ): Promise<{
    district: string | null;
    zone: string | null;
    area: string | null;
    cityId: number;
    zoneId: number;
    areaId: number;
    matched: boolean;
    source: 'pathao' | 'local';
  }>;
  fetchPathaoPricePlan(
    params: {
      storeId?: number;
      cityId: number;
      zoneId: number;
      itemType?: 1 | 2;
      deliveryType?: 12 | 48;
      itemWeight?: number;
      amountToCollect?: number;
    },
    ctx?: PathaoMerchantContext
  ): Promise<PathaoPricePlanResult>;
  fetchPathaoOrderDetail(
    consignmentId: string,
    ctx?: PathaoMerchantContext & { userId?: string; forceRefresh?: boolean }
  ): Promise<PathaoOrderBillingResult>;
  syncTrackablePathaoOrders(
    user: AppUser,
    options?: {
      businessId?: string;
      customerIds?: string[];
      forceRefresh?: boolean;
      maxUncached?: number;
    }
  ): Promise<PathaoSyncResult>;
  checkCourierPhoneScore(phone: string, businessId?: string): Promise<PhoneFraudCheckResult>;
  lookupCourierParcel(params: {
    consignmentId?: string;
    merchantOrderId?: string;
    customerId?: string;
  }): Promise<CourierParcelLookupResult>;
  dispatchPathaoParcel(
    user: AppUser,
    values: PathaoParcelFormValues,
    options: DispatchPathaoOptions
  ): Promise<{ parcelId: string; consignmentId: string; orderStatus: string }>;
  refreshPathaoParcelStatus(
    parcel: PathaoParcel,
    ctx?: PathaoMerchantContext
  ): Promise<string>;
  deletePathaoParcel(user: AppUser, parcel: PathaoParcel): Promise<void>;
  saveSettings(user: AppUser, values: SettingsFormValues, hasExisting: boolean): Promise<void>;
  updateFraudThreshold(user: AppUser, fraudThresholdPercent: number): Promise<UserSettings>;
  subscribeReceiptTemplate(
    user: AppUser,
    onData: (template: ReceiptTemplate | null) => void,
    onError: (err: Error) => void
  ): () => void;
  saveReceiptTemplate(
    user: AppUser,
    values: ReceiptTemplateFormValues,
    hasExisting: boolean
  ): Promise<void>;
  subscribeCustomerReceipts(
    user: AppUser,
    onData: (receipts: CustomerReceipt[]) => void,
    onError: (err: Error) => void
  ): () => void;
  saveCustomerReceipt(
    user: AppUser,
    values: CustomerReceiptFormValues,
    existing?: CustomerReceipt,
    activeMode?: AppMode,
    businessId?: string
  ): Promise<string>;
  deleteCustomerReceipt(
    user: AppUser,
    receipt: CustomerReceipt,
    activeMode?: AppMode
  ): Promise<void>;
  checkIsAdmin(user: AppUser): Promise<boolean>;
  recordUserLogin(
    user: AppUser,
    defaults?: { businessName?: string; ownerName?: string }
  ): Promise<void>;
  markFreshLoginAttempt(): void;
  clearSessionLoginMarker(uid?: string): void;
  subscribeAllUserDirectory(
    onData: (entries: UserDirectoryEntry[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeAllSettingsForAdmin(
    onData: (items: UserSettings[]) => void,
    onError: (err: Error) => void
  ): () => void;
  subscribeAllBusinessesForAdmin(
    onData: (items: BusinessProfile[]) => void,
    onError: (err: Error) => void
  ): () => void;
}

function normalizeWorkspace(raw: Record<string, unknown>): WorkspaceSnapshot {
  const hydrated = hydrateTimestamps(raw) as Partial<WorkspaceSnapshot>;
  return {
    settings: hydrated.settings ?? null,
    profile: hydrated.profile ?? null,
    receiptTemplate: hydrated.receiptTemplate ?? null,
    businesses: sortBusinesses(Array.isArray(hydrated.businesses) ? hydrated.businesses : []),
    expenseCategories: sortCategories(
      Array.isArray(hydrated.expenseCategories) ? hydrated.expenseCategories : []
    ),
    expenses: sortExpenses(Array.isArray(hydrated.expenses) ? hydrated.expenses : []),
    products: sortProducts(Array.isArray(hydrated.products) ? hydrated.products : []),
    productStockLogs: sortProductStockLogs(
      Array.isArray(hydrated.productStockLogs) ? hydrated.productStockLogs : []
    ),
    customers: sortCustomers(Array.isArray(hydrated.customers) ? hydrated.customers : []),
    businessPartners: sortPartners(
      Array.isArray(hydrated.businessPartners) ? hydrated.businessPartners : []
    ),
    personalLoans: sortLoans(Array.isArray(hydrated.personalLoans) ? hydrated.personalLoans : []),
    pathaoParcels: sortParcels(Array.isArray(hydrated.pathaoParcels) ? hydrated.pathaoParcels : []),
    courierIntegrations: sortCourierIntegrations(
      Array.isArray(hydrated.courierIntegrations) ? hydrated.courierIntegrations : []
    ),
    websiteIntegrations: sortWebsiteIntegrations(
      Array.isArray(hydrated.websiteIntegrations) ? hydrated.websiteIntegrations : []
    ),
    customerReceipts: sortReceipts(
      Array.isArray(hydrated.customerReceipts) ? hydrated.customerReceipts : []
    ),
    activityLogs: sortLogs(Array.isArray(hydrated.activityLogs) ? hydrated.activityLogs : []),
  };
}

function buildMerchantHeaders(ctx?: PathaoMerchantContext): Record<string, string> {
  const headers: Record<string, string> = {};
  if (ctx?.businessId) headers['x-ektally-business-id'] = ctx.businessId;
  if (ctx?.integrationId) headers['x-ektally-courier-id'] = ctx.integrationId;
  return headers;
}

class ApiBusinessAdapter implements BusinessDataAdapter {
  private cacheByUid = new Map<string, WorkspaceSnapshot>();
  private loadingByUid = new Map<string, Promise<WorkspaceSnapshot>>();
  private subscribers = new Set<Subscriber<keyof WorkspaceSnapshot>>();
  private pollTimer: number | null = null;

  private adminCache: AdminSnapshot | null = null;
  private adminLoading: Promise<AdminSnapshot> | null = null;
  private adminSubscribers = new Set<AdminSubscriber<keyof AdminSnapshot>>();

  private emitKey<K extends keyof WorkspaceSnapshot>(uid: string, key: K): void {
    const snap = this.cacheByUid.get(uid);
    if (!snap) return;
    for (const sub of this.subscribers) {
      if (sub.uid === uid && sub.key === key) {
        sub.onData(snap[key]);
      }
    }
  }

  private emitKeys(uid: string, keys: Array<keyof WorkspaceSnapshot>): void {
    for (const k of keys) {
      this.emitKey(uid, k);
    }
  }

  private patchWorkspace(uid: string, partial: Partial<WorkspaceSnapshot>): void {
    const current = this.cacheByUid.get(uid) || normalizeWorkspace({});
    const next: WorkspaceSnapshot = {
      ...current,
      ...(partial.settings !== undefined ? { settings: partial.settings } : {}),
      ...(partial.profile !== undefined ? { profile: partial.profile } : {}),
      ...(partial.receiptTemplate !== undefined
        ? { receiptTemplate: partial.receiptTemplate }
        : {}),
      ...(partial.businesses !== undefined
        ? { businesses: sortBusinesses(partial.businesses) }
        : {}),
      ...(partial.expenseCategories !== undefined
        ? { expenseCategories: sortCategories(partial.expenseCategories) }
        : {}),
      ...(partial.expenses !== undefined ? { expenses: sortExpenses(partial.expenses) } : {}),
      ...(partial.products !== undefined ? { products: sortProducts(partial.products) } : {}),
      ...(partial.productStockLogs !== undefined
        ? { productStockLogs: sortProductStockLogs(partial.productStockLogs) }
        : {}),
      ...(partial.customers !== undefined ? { customers: sortCustomers(partial.customers) } : {}),
      ...(partial.businessPartners !== undefined
        ? { businessPartners: sortPartners(partial.businessPartners) }
        : {}),
      ...(partial.personalLoans !== undefined
        ? { personalLoans: sortLoans(partial.personalLoans) }
        : {}),
      ...(partial.pathaoParcels !== undefined
        ? { pathaoParcels: sortParcels(partial.pathaoParcels) }
        : {}),
      ...(partial.courierIntegrations !== undefined
        ? { courierIntegrations: sortCourierIntegrations(partial.courierIntegrations) }
        : {}),
      ...(partial.websiteIntegrations !== undefined
        ? { websiteIntegrations: sortWebsiteIntegrations(partial.websiteIntegrations) }
        : {}),
      ...(partial.customerReceipts !== undefined
        ? { customerReceipts: sortReceipts(partial.customerReceipts) }
        : {}),
      ...(partial.activityLogs !== undefined
        ? { activityLogs: sortLogs(partial.activityLogs) }
        : {}),
    };
    this.cacheByUid.set(uid, next);
    this.emitKeys(uid, Object.keys(partial) as Array<keyof WorkspaceSnapshot>);
  }

  private ensurePollingStarted(): void {
    if (typeof window === 'undefined' || this.pollTimer !== null) return;
    this.pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const activeUids = new Set(Array.from(this.subscribers).map((s) => s.uid));
      for (const uid of activeUids) {
        void this.loadWorkspace(uid, true).catch(() => undefined);
      }
    }, 25000);
  }

  private maybeStopPolling(): void {
    if (this.subscribers.size === 0 && this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async loadWorkspace(uid: string, force = false): Promise<WorkspaceSnapshot> {
    if (!force) {
      const existing = this.cacheByUid.get(uid);
      if (existing) return existing;
    }
    const pending = this.loadingByUid.get(uid);
    if (pending) return pending;

    const task = (async () => {
      const res = await apiFetch<{ workspace: Record<string, unknown> }>('/api/workspace/all', {
        method: 'GET',
      });
      const snap = normalizeWorkspace(res.workspace || {});
      this.cacheByUid.set(uid, snap);
      this.emitKeys(uid, [
        'settings',
        'profile',
        'receiptTemplate',
        'businesses',
        'expenseCategories',
        'expenses',
        'products',
        'productStockLogs',
        'customers',
        'businessPartners',
        'personalLoans',
        'pathaoParcels',
        'courierIntegrations',
        'websiteIntegrations',
        'customerReceipts',
        'activityLogs',
      ]);
      return snap;
    })().finally(() => {
      this.loadingByUid.delete(uid);
    });

    this.loadingByUid.set(uid, task);
    return task;
  }

  private subscribeSlice<K extends keyof WorkspaceSnapshot>(
    user: AppUser,
    key: K,
    onData: (data: WorkspaceSnapshot[K]) => void,
    onError: (err: Error) => void
  ): () => void {
    const sub: Subscriber<K> = { uid: user.uid, key, onData, onError };
    this.subscribers.add(sub as unknown as Subscriber<keyof WorkspaceSnapshot>);
    this.ensurePollingStarted();

    const cached = this.cacheByUid.get(user.uid);
    if (cached) {
      onData(cached[key]);
    } else {
      this.loadWorkspace(user.uid, false).catch((err) => {
        onError(err instanceof Error ? err : new Error(String(err)));
      });
    }

    return () => {
      this.subscribers.delete(sub as unknown as Subscriber<keyof WorkspaceSnapshot>);
      this.maybeStopPolling();
    };
  }

  async bootstrapWorkspace(
    user: AppUser,
    defaults?: { businessName?: string; ownerName?: string; recordLogin?: boolean }
  ): Promise<{ isAdmin: boolean }> {
    const res = await apiFetch<{ workspace: Record<string, unknown>; isAdmin?: boolean }>(
      '/api/workspace/bootstrap',
      {
        method: 'POST',
        body: JSON.stringify(defaults || {}),
      }
    );
    const snap = normalizeWorkspace(res.workspace || {});
    this.cacheByUid.set(user.uid, snap);
    this.emitKeys(user.uid, [
      'settings',
      'profile',
      'receiptTemplate',
      'businesses',
      'expenseCategories',
      'expenses',
      'products',
      'productStockLogs',
      'customers',
      'businessPartners',
      'personalLoans',
      'pathaoParcels',
      'courierIntegrations',
      'websiteIntegrations',
      'customerReceipts',
      'activityLogs',
    ]);
    return { isAdmin: Boolean(res.isAdmin) };
  }

  subscribeBusinesses = (
    user: AppUser,
    onData: (businesses: BusinessProfile[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'businesses', onData, onError);

  async addBusiness(user: AppUser, name: string): Promise<BusinessProfile> {
    const res = await apiFetch<{
      created: BusinessProfile;
      businesses: BusinessProfile[];
      settings?: UserSettings | null;
    }>('/api/businesses', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businesses: hydrated.businesses,
      ...(hydrated.settings !== undefined ? { settings: hydrated.settings } : {}),
    });
    return hydrated.created;
  }

  async renameBusiness(
    user: AppUser,
    business: BusinessProfile,
    newName: string
  ): Promise<void> {
    const res = await apiFetch<{
      businesses: BusinessProfile[];
      settings?: UserSettings | null;
    }>(`/api/businesses/${encodeURIComponent(business.id)}`, {
      method: 'PUT',
      body: JSON.stringify({ name: newName }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businesses: hydrated.businesses,
      ...(hydrated.settings !== undefined ? { settings: hydrated.settings } : {}),
    });
  }

  async deleteBusiness(
    user: AppUser,
    business: BusinessProfile,
    _remainingBusinesses?: BusinessProfile[]
  ): Promise<void> {
    const res = await apiFetch<{
      businesses: BusinessProfile[];
      settings?: UserSettings | null;
    }>(`/api/businesses/${encodeURIComponent(business.id)}`, {
      method: 'DELETE',
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businesses: hydrated.businesses,
      ...(hydrated.settings !== undefined ? { settings: hydrated.settings } : {}),
    });
  }

  subscribeExpenses = (
    user: AppUser,
    onData: (items: Expense[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'expenses', onData, onError);

  subscribeExpenseCategories = (
    user: AppUser,
    onData: (items: ExpenseCategoryItem[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'expenseCategories', onData, onError);

  async addExpenseCategory(
    user: AppUser,
    mode: AppMode,
    label: string,
    options?: ExpenseCategoryOptions
  ): Promise<ExpenseCategoryItem> {
    const res = await apiFetch<{
      category: ExpenseCategoryItem;
      expenseCategories: ExpenseCategoryItem[];
    }>('/api/expense-categories', {
      method: 'POST',
      body: JSON.stringify({
        mode,
        label,
        photoUrl: options?.photoUrl || '',
        quantity: options?.quantity ?? 0,
        unitPrice: options?.unitPrice ?? 0,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { expenseCategories: hydrated.expenseCategories });
    return hydrated.category;
  }

  async updateExpenseCategory(
    user: AppUser,
    categoryDocId: string,
    updates: {
      label?: string;
      photoUrl?: string;
      quantity?: number;
      unitPrice?: number;
    }
  ): Promise<void> {
    const res = await apiFetch<{ expenseCategories: ExpenseCategoryItem[] }>(
      `/api/expense-categories/${encodeURIComponent(categoryDocId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(updates),
      }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { expenseCategories: hydrated.expenseCategories });
  }

  async deleteExpenseCategory(user: AppUser, categoryDocId: string): Promise<void> {
    const res = await apiFetch<{ expenseCategories: ExpenseCategoryItem[] }>(
      `/api/expense-categories/${encodeURIComponent(categoryDocId)}`,
      { method: 'DELETE' }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { expenseCategories: hydrated.expenseCategories });
  }

  async restoreDefaultExpenseCategories(
    user: AppUser,
    mode: AppMode,
    _existingKeys: Set<string>
  ): Promise<void> {
    const res = await apiFetch<{ expenseCategories: ExpenseCategoryItem[] }>(
      '/api/expense-categories/restore-defaults',
      {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { expenseCategories: hydrated.expenseCategories });
  }

  subscribeProducts = (
    user: AppUser,
    onData: (items: Product[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'products', onData, onError);

  subscribeProductStockLogs = (
    user: AppUser,
    onData: (items: ProductStockLog[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'productStockLogs', onData, onError);

  subscribeCustomers = (
    user: AppUser,
    onData: (items: Customer[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'customers', onData, onError);

  subscribeSettings = (
    user: AppUser,
    onData: (settings: UserSettings | null) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'settings', onData, onError);

  subscribeUserProfile = (
    user: AppUser,
    onData: (profile: UserProfileData | null) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'profile', onData, onError);

  async saveUserProfile(
    user: AppUser,
    values: { displayName: string; photoUrl: string }
  ): Promise<void> {
    const res = await apiFetch<{ profile: UserProfileData }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(values),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { profile: hydrated.profile });
  }

  subscribeActivityLogs = (
    user: AppUser,
    onData: (logs: ActivityLog[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'activityLogs', onData, onError);

  async fetchExpenseReceipts(expenseId: string, _user: AppUser): Promise<ReceiptAsset[]> {
    const res = await apiFetch<{ receipts: ReceiptAsset[] }>(
      `/api/expenses/${encodeURIComponent(expenseId)}/receipts`,
      { method: 'GET' }
    );
    return hydrateTimestamps(res.receipts || []);
  }

  async saveExpense(
    user: AppUser,
    values: ExpenseFormValues,
    receipts: StagedAssetInput[],
    removedReceiptIds: string[],
    existing?: Expense,
    businessId?: string
  ): Promise<string> {
    const res = await apiFetch<{
      expenseId: string;
      expenses: Expense[];
      activityLogs: ActivityLog[];
    }>('/api/expenses/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        businessId,
        values,
        receipts,
        removedReceiptIds,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      expenses: hydrated.expenses,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.expenseId;
  }

  async importExpensesCsv(
    user: AppUser,
    rows: ExpenseImportRowInput[],
    businessId?: string
  ): Promise<number> {
    const res = await apiFetch<{
      importedCount: number;
      expenses: Expense[];
      activityLogs: ActivityLog[];
    }>('/api/expenses/import', {
      method: 'POST',
      body: JSON.stringify({
        businessId,
        rows,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      expenses: hydrated.expenses,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.importedCount;
  }

  async updateExpensePayment(
    user: AppUser,
    expense: Expense,
    nextPaidAmount: number
  ): Promise<void> {
    const res = await apiFetch<{ expenses: Expense[]; activityLogs: ActivityLog[] }>(
      `/api/expenses/${encodeURIComponent(expense.id)}/payment`,
      {
        method: 'PATCH',
        body: JSON.stringify({ nextPaidAmount }),
      }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      expenses: hydrated.expenses,
      activityLogs: hydrated.activityLogs,
    });
  }

  async deleteExpense(user: AppUser, expense: Expense): Promise<void> {
    const res = await apiFetch<{ expenses: Expense[]; activityLogs: ActivityLog[] }>(
      `/api/expenses/${encodeURIComponent(expense.id)}`,
      { method: 'DELETE' }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      expenses: hydrated.expenses,
      activityLogs: hydrated.activityLogs,
    });
  }

  async fetchProductPhotos(productId: string, _user: AppUser): Promise<ProductPhoto[]> {
    const res = await apiFetch<{ photos: ProductPhoto[] }>(
      `/api/products/${encodeURIComponent(productId)}/photos`,
      { method: 'GET' }
    );
    return hydrateTimestamps(res.photos || []);
  }

  async saveProduct(
    user: AppUser,
    values: ProductFormValues,
    photos: StagedAssetInput[],
    removedPhotoIds: string[],
    existing?: Product,
    businessId?: string
  ): Promise<string> {
    const res = await apiFetch<{
      productId: string;
      products: Product[];
      productStockLogs?: ProductStockLog[];
      expenses?: Expense[];
      activityLogs: ActivityLog[];
    }>('/api/products/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        businessId,
        values,
        photos,
        removedPhotoIds,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      products: hydrated.products,
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      ...(hydrated.expenses ? { expenses: hydrated.expenses } : {}),
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.productId;
  }

  async adjustProductStock(
    user: AppUser,
    product: Product,
    newStockQty: number
  ): Promise<void> {
    const res = await apiFetch<{
      products: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>(`/api/products/${encodeURIComponent(product.id)}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ newStockQty }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      products: hydrated.products,
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
  }

  async restockProduct(
    user: AppUser,
    product: Product,
    values: ProductRestockFormValues
  ): Promise<void> {
    const res = await apiFetch<{
      products: Product[];
      productStockLogs?: ProductStockLog[];
      expenses?: Expense[];
      activityLogs: ActivityLog[];
    }>(`/api/products/${encodeURIComponent(product.id)}/restock`, {
      method: 'POST',
      body: JSON.stringify(values),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      products: hydrated.products,
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      ...(hydrated.expenses ? { expenses: hydrated.expenses } : {}),
      activityLogs: hydrated.activityLogs,
    });
  }

  async deleteProduct(user: AppUser, product: Product): Promise<void> {
    const res = await apiFetch<{
      products: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>(`/api/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      products: hydrated.products,
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
  }

  async saveCustomer(
    user: AppUser,
    values: CustomerFormValues,
    existing?: Customer,
    businessId?: string,
    recordOrder?: boolean
  ): Promise<string> {
    const res = await apiFetch<{
      customerId: string;
      customers: Customer[];
      products?: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>('/api/customers/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        businessId,
        recordOrder,
        values,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      ...(hydrated.products ? { products: hydrated.products } : {}),
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.customerId;
  }

  async importCustomersCsv(
    user: AppUser,
    rows: CustomerImportRowInput[],
    businessId?: string
  ): Promise<number> {
    const res = await apiFetch<{
      importedCount: number;
      customers: Customer[];
      activityLogs: ActivityLog[];
    }>('/api/customers/import', {
      method: 'POST',
      body: JSON.stringify({
        businessId,
        rows,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.importedCount;
  }

  async incrementCustomerOrderMetrics(
    customer: Customer,
    orderAmount: number,
    orderDate: string
  ): Promise<void> {
    const res = await apiFetch<{ customers: Customer[] }>(
      `/api/customers/${encodeURIComponent(customer.id)}/increment-metrics`,
      {
        method: 'POST',
        body: JSON.stringify({ orderAmount, orderDate }),
      }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(customer.userId, { customers: hydrated.customers });
  }

  async updateCustomerOrderStatus(
    user: AppUser,
    customer: Customer,
    orderStatus: CustomerOrderStatus,
    bookedDate?: string,
    returnReason?: string,
    actualDeliveryCharge?: number | null
  ): Promise<void> {
    const res = await apiFetch<{
      customers: Customer[];
      products?: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>(`/api/customers/${encodeURIComponent(customer.id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        orderStatus,
        bookedDate,
        returnReason,
        ...(actualDeliveryCharge !== undefined ? { actualDeliveryCharge } : {}),
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      ...(hydrated.products ? { products: hydrated.products } : {}),
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
  }

  async bulkApplyPathaoStatuses(
    user: AppUser,
    updates: BulkPathaoStatusUpdateInput[]
  ): Promise<{ appliedCount: number }> {
    const res = await apiFetch<{
      appliedCount: number;
      customers: Customer[];
      products?: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>('/api/customers/bulk-apply-pathao', {
      method: 'POST',
      body: JSON.stringify({ updates }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      ...(hydrated.products ? { products: hydrated.products } : {}),
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
    return { appliedCount: res.appliedCount };
  }

  async approveWebsiteOrder(
    user: AppUser,
    customer: Customer,
    approvalStatus: 'approved' | 'rejected'
  ): Promise<void> {
    const res = await apiFetch<{
      customers: Customer[];
      products?: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>(`/api/customers/${encodeURIComponent(customer.id)}/approval`, {
      method: 'PATCH',
      body: JSON.stringify({ approvalStatus }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      ...(hydrated.products ? { products: hydrated.products } : {}),
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
  }

  async updateCustomerBookedDate(
    user: AppUser,
    customer: Customer,
    bookedDate: string
  ): Promise<void> {
    const res = await apiFetch<{ customers: Customer[]; activityLogs: ActivityLog[] }>(
      `/api/customers/${encodeURIComponent(customer.id)}/booked-date`,
      {
        method: 'PATCH',
        body: JSON.stringify({ bookedDate }),
      }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      activityLogs: hydrated.activityLogs,
    });
  }

  async updateCustomerPayment(
    user: AppUser,
    customer: Customer,
    nextPaidAmount: number,
    nextDueAmount?: number
  ): Promise<void> {
    const res = await apiFetch<{ customers: Customer[]; activityLogs: ActivityLog[] }>(
      `/api/customers/${encodeURIComponent(customer.id)}/payment`,
      {
        method: 'PATCH',
        body: JSON.stringify({ nextPaidAmount, nextDueAmount }),
      }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      activityLogs: hydrated.activityLogs,
    });
  }

  async deleteCustomer(user: AppUser, customer: Customer): Promise<void> {
    const res = await apiFetch<{
      customers: Customer[];
      products?: Product[];
      productStockLogs?: ProductStockLog[];
      activityLogs: ActivityLog[];
    }>(`/api/customers/${encodeURIComponent(customer.id)}`, { method: 'DELETE' });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      ...(hydrated.products ? { products: hydrated.products } : {}),
      ...(hydrated.productStockLogs ? { productStockLogs: hydrated.productStockLogs } : {}),
      activityLogs: hydrated.activityLogs,
    });
  }

  subscribeBusinessPartners = (
    user: AppUser,
    onData: (partners: BusinessPartner[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'businessPartners', onData, onError);

  async saveBusinessPartner(
    user: AppUser,
    values: BusinessPartnerFormValues,
    existing?: BusinessPartner,
    businessId?: string
  ): Promise<string> {
    const res = await apiFetch<{
      partnerIds: string[];
      businessPartners: BusinessPartner[];
      activityLogs: ActivityLog[];
    }>('/api/partners/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        businessId,
        entries: [values],
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businessPartners: hydrated.businessPartners,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.partnerIds[0] || '';
  }

  async saveMultipleBusinessPartners(
    user: AppUser,
    entries: BusinessPartnerFormValues[],
    businessId?: string
  ): Promise<string[]> {
    const res = await apiFetch<{
      partnerIds: string[];
      businessPartners: BusinessPartner[];
      activityLogs: ActivityLog[];
    }>('/api/partners/save', {
      method: 'POST',
      body: JSON.stringify({
        businessId,
        entries,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businessPartners: hydrated.businessPartners,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.partnerIds;
  }

  async updateBusinessPartnerPayment(
    user: AppUser,
    partner: BusinessPartner,
    nextPaidAmount: number
  ): Promise<void> {
    const res = await apiFetch<{
      businessPartners: BusinessPartner[];
      activityLogs: ActivityLog[];
    }>(`/api/partners/${encodeURIComponent(partner.id)}/payment`, {
      method: 'PATCH',
      body: JSON.stringify({ nextPaidAmount }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businessPartners: hydrated.businessPartners,
      activityLogs: hydrated.activityLogs,
    });
  }

  async deleteBusinessPartner(user: AppUser, partner: BusinessPartner): Promise<void> {
    const res = await apiFetch<{
      businessPartners: BusinessPartner[];
      activityLogs: ActivityLog[];
    }>(`/api/partners/${encodeURIComponent(partner.id)}`, { method: 'DELETE' });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      businessPartners: hydrated.businessPartners,
      activityLogs: hydrated.activityLogs,
    });
  }

  subscribePersonalLoans = (
    user: AppUser,
    onData: (loans: PersonalLoan[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'personalLoans', onData, onError);

  async savePersonalLoan(
    user: AppUser,
    values: PersonalLoanFormValues,
    existing?: PersonalLoan
  ): Promise<string> {
    const res = await apiFetch<{
      loanIds: string[];
      personalLoans: PersonalLoan[];
      activityLogs: ActivityLog[];
    }>('/api/loans/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        entries: [values],
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      personalLoans: hydrated.personalLoans,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.loanIds[0] || '';
  }

  async saveMultiplePersonalLoans(
    user: AppUser,
    entries: PersonalLoanFormValues[]
  ): Promise<string[]> {
    const res = await apiFetch<{
      loanIds: string[];
      personalLoans: PersonalLoan[];
      activityLogs: ActivityLog[];
    }>('/api/loans/save', {
      method: 'POST',
      body: JSON.stringify({ entries }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      personalLoans: hydrated.personalLoans,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.loanIds;
  }

  async deletePersonalLoan(user: AppUser, loan: PersonalLoan): Promise<void> {
    const res = await apiFetch<{ personalLoans: PersonalLoan[]; activityLogs: ActivityLog[] }>(
      `/api/loans/${encodeURIComponent(loan.id)}`,
      { method: 'DELETE' }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      personalLoans: hydrated.personalLoans,
      activityLogs: hydrated.activityLogs,
    });
  }

  subscribePathaoParcels = (
    user: AppUser,
    onData: (parcels: PathaoParcel[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'pathaoParcels', onData, onError);

  subscribeCourierIntegrations = (
    user: AppUser,
    onData: (integrations: CourierIntegration[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'courierIntegrations', onData, onError);

  async saveCourierIntegration(
    user: AppUser,
    values: CourierIntegrationFormValues,
    existing?: CourierIntegration,
    clearSecrets = false
  ): Promise<CourierIntegration> {
    const res = await apiFetch<{
      courierId?: string;
      integration?: CourierIntegration;
      courierIntegrations: CourierIntegration[];
      activityLogs: ActivityLog[];
    }>('/api/couriers/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        clearSecrets,
        values,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      courierIntegrations: hydrated.courierIntegrations,
      activityLogs: hydrated.activityLogs,
    });
    return (
      hydrated.integration ||
      hydrated.courierIntegrations.find((c) => c.id === hydrated.courierId) ||
      hydrated.courierIntegrations[0]
    );
  }

  async deleteCourierIntegration(user: AppUser, integration: CourierIntegration): Promise<void> {
    const res = await apiFetch<{
      courierIntegrations: CourierIntegration[];
      activityLogs: ActivityLog[];
    }>(`/api/couriers/${encodeURIComponent(integration.id)}`, { method: 'DELETE' });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      courierIntegrations: hydrated.courierIntegrations,
      activityLogs: hydrated.activityLogs,
    });
  }

  subscribeWebsiteIntegrations = (
    user: AppUser,
    onData: (integrations: WebsiteIntegration[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'websiteIntegrations', onData, onError);

  async saveWebsiteIntegration(
    user: AppUser,
    values: WebsiteIntegrationFormValues,
    existing?: WebsiteIntegration
  ): Promise<{ integration: WebsiteIntegration; webhookSecretOnce?: string }> {
    const res = await apiFetch<{
      integrationId?: string;
      integration?: WebsiteIntegration;
      webhookSecretOnce?: string;
      websiteIntegrations: WebsiteIntegration[];
    }>('/api/website-integrations/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        values,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      websiteIntegrations: hydrated.websiteIntegrations,
    });
    return {
      integration:
        hydrated.integration ||
        hydrated.websiteIntegrations.find((w) => w.id === hydrated.integrationId) ||
        hydrated.websiteIntegrations[0],
      ...(hydrated.webhookSecretOnce ? { webhookSecretOnce: hydrated.webhookSecretOnce } : {}),
    };
  }

  async rotateWebsiteSecret(
    user: AppUser,
    integration: WebsiteIntegration
  ): Promise<{ webhookSecretOnce: string }> {
    const res = await apiFetch<{
      webhookSecretOnce: string;
      websiteIntegrations: WebsiteIntegration[];
    }>(`/api/website-integrations/${encodeURIComponent(integration.id)}/rotate-secret`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      websiteIntegrations: hydrated.websiteIntegrations,
    });
    return { webhookSecretOnce: hydrated.webhookSecretOnce };
  }

  async simulateWebsiteOrder(
    user: AppUser,
    integration: WebsiteIntegration,
    sample?: {
      customerName?: string;
      phone?: string;
      productName?: string;
      quantity?: number;
      unitPrice?: number;
      deliveryCharge?: number;
      address?: string;
      district?: string;
    }
  ): Promise<string> {
    const res = await apiFetch<{
      customerId: string;
      customers: Customer[];
      websiteIntegrations?: WebsiteIntegration[];
      activityLogs: ActivityLog[];
    }>(`/api/website-integrations/${encodeURIComponent(integration.id)}/simulate-order`, {
      method: 'POST',
      body: JSON.stringify(sample || {}),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customers: hydrated.customers,
      ...(hydrated.websiteIntegrations ? { websiteIntegrations: hydrated.websiteIntegrations } : {}),
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.customerId;
  }

  async deleteWebsiteIntegration(
    user: AppUser,
    integration: WebsiteIntegration
  ): Promise<void> {
    const res = await apiFetch<{ websiteIntegrations: WebsiteIntegration[] }>(
      `/api/website-integrations/${encodeURIComponent(integration.id)}`,
      { method: 'DELETE' }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      websiteIntegrations: hydrated.websiteIntegrations,
    });
  }

  async fetchCourierStatus(ctx?: PathaoMerchantContext): Promise<CourierStatusResponse> {
    const params = ctx?.integrationId
      ? `?integrationId=${encodeURIComponent(ctx.integrationId)}`
      : '';
    return apiFetch<CourierStatusResponse>(`/api/courier/status${params}`, {
      method: 'GET',
      headers: buildMerchantHeaders(ctx),
    });
  }

  async testCourierIntegration(payload: {
    integrationId?: string;
    provider?: CourierProvider;
    environment?: 'production' | 'sandbox';
    baseUrl?: string;
    clientId?: string;
    clientSecret?: string;
    username?: string;
    password?: string;
    apiKey?: string;
    apiSecret?: string;
  }): Promise<CourierTestResult> {
    return apiFetch<CourierTestResult>('/api/courier/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async fetchPathaoServerStatus(ctx?: PathaoMerchantContext): Promise<PathaoServerStatus> {
    const params = ctx?.integrationId
      ? `?integrationId=${encodeURIComponent(ctx.integrationId)}`
      : '';
    return apiFetch<PathaoServerStatus>(`/api/pathao/status${params}`, {
      method: 'GET',
      headers: buildMerchantHeaders(ctx),
    });
  }

  async fetchPathaoStores(ctx?: PathaoMerchantContext): Promise<PathaoStoreOption[]> {
    const params = ctx?.integrationId
      ? `?integrationId=${encodeURIComponent(ctx.integrationId)}`
      : '';
    const data = await apiFetch<{ stores?: PathaoStoreOption[] }>(`/api/pathao/stores${params}`, {
      method: 'GET',
      headers: buildMerchantHeaders(ctx),
    });
    return Array.isArray(data.stores) ? data.stores : [];
  }

  async fetchPathaoCities(ctx?: PathaoMerchantContext): Promise<PathaoCityOption[]> {
    const params = ctx?.integrationId
      ? `?integrationId=${encodeURIComponent(ctx.integrationId)}`
      : '';
    const data = await apiFetch<{ cities?: PathaoCityOption[] }>(`/api/pathao/cities${params}`, {
      method: 'GET',
      headers: buildMerchantHeaders(ctx),
    });
    return Array.isArray(data.cities) ? data.cities : [];
  }

  async fetchPathaoZones(
    cityId: number,
    ctx?: PathaoMerchantContext
  ): Promise<PathaoZoneOption[]> {
    const params = ctx?.integrationId
      ? `?integrationId=${encodeURIComponent(ctx.integrationId)}`
      : '';
    const data = await apiFetch<{ zones?: PathaoZoneOption[] }>(
      `/api/pathao/cities/${encodeURIComponent(String(cityId))}/zones${params}`,
      {
        method: 'GET',
        headers: buildMerchantHeaders(ctx),
      }
    );
    return Array.isArray(data.zones) ? data.zones : [];
  }

  async fetchPathaoAreas(
    zoneId: number,
    ctx?: PathaoMerchantContext
  ): Promise<PathaoAreaOption[]> {
    const params = ctx?.integrationId
      ? `?integrationId=${encodeURIComponent(ctx.integrationId)}`
      : '';
    const data = await apiFetch<{ areas?: PathaoAreaOption[] }>(
      `/api/pathao/zones/${encodeURIComponent(String(zoneId))}/areas${params}`,
      {
        method: 'GET',
        headers: buildMerchantHeaders(ctx),
      }
    );
    return Array.isArray(data.areas) ? data.areas : [];
  }

  async parseAddressLocation(
    address: string,
    ctx?: PathaoMerchantContext
  ): Promise<{
    district: string | null;
    zone: string | null;
    area: string | null;
    cityId: number;
    zoneId: number;
    areaId: number;
    matched: boolean;
    source: 'pathao' | 'local';
  }> {
    return apiFetch('/api/pathao/parse-address', {
      method: 'POST',
      headers: buildMerchantHeaders(ctx),
      body: JSON.stringify({ address }),
    });
  }

  async fetchPathaoPricePlan(
    params: {
      storeId?: number;
      cityId: number;
      zoneId: number;
      itemType?: 1 | 2;
      deliveryType?: 12 | 48;
      itemWeight?: number;
      amountToCollect?: number;
    },
    ctx?: PathaoMerchantContext
  ): Promise<PathaoPricePlanResult> {
    return apiFetch<PathaoPricePlanResult>('/api/pathao/price-plan', {
      method: 'POST',
      headers: buildMerchantHeaders(ctx),
      body: JSON.stringify({
        integrationId: ctx?.integrationId,
        store_id: params.storeId,
        recipient_city: params.cityId,
        recipient_zone: params.zoneId,
        item_type: params.itemType ?? 2,
        delivery_type: params.deliveryType ?? 48,
        item_weight: params.itemWeight ?? 0.5,
        amount_to_collect: params.amountToCollect ?? 0,
      }),
    });
  }

  async fetchPathaoOrderDetail(
    consignmentId: string,
    ctx?: PathaoMerchantContext & { userId?: string; forceRefresh?: boolean }
  ): Promise<PathaoOrderBillingResult> {
    const q = new URLSearchParams();
    if (ctx?.integrationId) q.set('integrationId', ctx.integrationId);
    if (ctx?.forceRefresh) q.set('refresh', '1');
    const qs = q.toString() ? `?${q.toString()}` : '';
    const res = await apiFetch<PathaoOrderBillingResult>(
      `/api/pathao/orders/${encodeURIComponent(consignmentId.trim())}${qs}`,
      {
        method: 'GET',
        headers: buildMerchantHeaders(ctx),
      }
    );
    if (ctx?.userId && Array.isArray(res.pathaoParcels)) {
      const hydrated = hydrateTimestamps({ pathaoParcels: res.pathaoParcels });
      this.patchWorkspace(ctx.userId, { pathaoParcels: hydrated.pathaoParcels });
    }
    return res;
  }

  async syncTrackablePathaoOrders(
    user: AppUser,
    options?: {
      businessId?: string;
      customerIds?: string[];
      forceRefresh?: boolean;
      maxUncached?: number;
    }
  ): Promise<PathaoSyncResult> {
    const res = await apiFetch<PathaoSyncResult>('/api/pathao/sync-trackable', {
      method: 'POST',
      headers: buildMerchantHeaders({ businessId: options?.businessId }),
      body: JSON.stringify({
        businessId: options?.businessId || '',
        customerIds: options?.customerIds,
        forceRefresh: Boolean(options?.forceRefresh),
        maxUncached: options?.maxUncached,
      }),
    });
    if (Array.isArray(res.pathaoParcels)) {
      const hydrated = hydrateTimestamps({ pathaoParcels: res.pathaoParcels });
      this.patchWorkspace(user.uid, { pathaoParcels: hydrated.pathaoParcels });
    }
    return res;
  }

  async checkCourierPhoneScore(
    phone: string,
    businessId?: string
  ): Promise<PhoneFraudCheckResult> {
    return apiFetch<PhoneFraudCheckResult>('/api/courier/check-phone', {
      method: 'POST',
      body: JSON.stringify({ phone, businessId }),
    });
  }

  async lookupCourierParcel(params: {
    consignmentId?: string;
    merchantOrderId?: string;
    customerId?: string;
  }): Promise<CourierParcelLookupResult> {
    const q = new URLSearchParams();
    if (params.consignmentId) q.set('consignmentId', params.consignmentId);
    if (params.merchantOrderId) q.set('merchantOrderId', params.merchantOrderId);
    if (params.customerId) q.set('customerId', params.customerId);
    return apiFetch<CourierParcelLookupResult>(`/api/courier/parcel-lookup?${q.toString()}`, {
      method: 'GET',
    });
  }

  async dispatchPathaoParcel(
    user: AppUser,
    values: PathaoParcelFormValues,
    options: DispatchPathaoOptions
  ): Promise<{ parcelId: string; consignmentId: string; orderStatus: string }> {
    const { existing, mode } = options;
    const resolvedBusinessId = (
      options.businessId !== undefined ? options.businessId : existing?.businessId || ''
    ).slice(0, 128);
    const resolvedIntegrationId = (
      options.courierIntegrationId !== undefined
        ? options.courierIntegrationId
        : values.courierIntegrationId || existing?.courierIntegrationId || ''
    ).slice(0, 128);
    const resolvedProvider: CourierProvider =
      options.courierProvider ||
      values.courierProvider ||
      existing?.courierProvider ||
      'pathao';

    const safeOrderId = (values.merchantOrderId || generateSafeId('ORD'))
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);

    let consignmentId = existing?.consignmentId || '';
    let orderStatus = existing?.orderStatus || 'Queued (Draft)';
    let deliveryFee = existing?.deliveryFee || 0;
    let dispatchMode: 'api' | 'queued' = mode;

    if (mode === 'api') {
      const data = await apiFetch<{
        consignment_id?: string;
        order_status?: string;
        delivery_fee?: number;
        courierProvider?: CourierProvider;
        integrationId?: string;
      }>('/api/courier/orders', {
        method: 'POST',
        headers: buildMerchantHeaders({
          businessId: resolvedBusinessId,
          integrationId: resolvedIntegrationId || undefined,
        }),
        body: JSON.stringify({
          courierIntegrationId: resolvedIntegrationId || undefined,
          courierProvider: resolvedProvider,
          store_id: Math.max(0, Math.round(Number(values.storeId) || 0)),
          merchant_order_id: safeOrderId,
          recipient_name: values.recipientName.trim().slice(0, 140),
          recipient_phone: values.recipientPhone.trim().slice(0, 20),
          recipient_address: values.recipientAddress.trim().slice(0, 300),
          recipient_district: (values.recipientDistrict || 'Dhaka').trim().slice(0, 80),
          recipient_city: values.cityId ? Math.round(Number(values.cityId)) : undefined,
          recipient_zone: values.zoneId ? Math.round(Number(values.zoneId)) : undefined,
          recipient_area: values.areaId ? Math.round(Number(values.areaId)) : undefined,
          delivery_type: Number(values.deliveryType) === 12 ? 12 : 48,
          item_type: Number(values.itemType) === 1 ? 1 : 2,
          item_quantity: Math.max(1, Math.round(Number(values.itemQuantity) || 1)),
          item_weight: Math.max(
            0.1,
            Math.min(500, Math.round((Number(values.itemWeight) || 0.5) * 100) / 100)
          ),
          amount_to_collect: Math.max(0, Math.round(Number(values.amountToCollect) || 0)),
          item_description: (values.itemDescription || '').trim().slice(0, 300),
          special_instruction: (values.specialInstruction || '').trim().slice(0, 300),
        }),
      });
      consignmentId = String(data.consignment_id || '').slice(0, 80);
      orderStatus = String(data.order_status || 'Pending').slice(0, 80) || 'Pending';
      const apiDeliveryFee = Math.max(0, Number(data.delivery_fee || 0));
      deliveryFee =
        apiDeliveryFee > 0
          ? apiDeliveryFee
          : Math.max(0, Number(options.estimatedDeliveryFee || 0));
      dispatchMode = 'api';
    } else if (!existing || existing.dispatchMode === 'queued') {
      consignmentId = '';
      orderStatus = 'Queued (Draft)';
      deliveryFee = Math.max(0, Number(options.estimatedDeliveryFee || 0));
      dispatchMode = 'queued';
    }

      const mergedCustomerSync = options.customerSync
        ? {
            ...options.customerSync,
            ...(mode === 'api' && deliveryFee > 0 ? { actualDeliveryCharge: deliveryFee } : {}),
          }
        : undefined;

      const res = await apiFetch<{
      parcelId: string;
      pathaoParcels: PathaoParcel[];
      customers?: Customer[];
      activityLogs: ActivityLog[];
    }>('/api/pathao-parcels/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        businessId: resolvedBusinessId,
        parcel: {
          customerId: (values.customerId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
          merchantOrderId: safeOrderId,
          consignmentId,
          courierProvider: resolvedProvider,
          courierIntegrationId: resolvedIntegrationId,
          storeId: Math.max(0, Math.round(Number(values.storeId) || 0)),
          storeName: (values.storeName || '').trim().slice(0, 120),
          cityId: Math.max(0, Math.round(Number(values.cityId) || 0)),
          zoneId: Math.max(0, Math.round(Number(values.zoneId) || 0)),
          areaId: Math.max(0, Math.round(Number(values.areaId) || 0)),
          recipientName: values.recipientName.trim().slice(0, 140),
          recipientPhone: values.recipientPhone.trim().slice(0, 20),
          recipientAddress: values.recipientAddress.trim().slice(0, 300),
          recipientDistrict: (values.recipientDistrict || 'Dhaka').trim().slice(0, 80),
          deliveryType: Number(values.deliveryType) === 12 ? 12 : 48,
          itemType: Number(values.itemType) === 1 ? 1 : 2,
          itemQuantity: Math.max(1, Math.round(Number(values.itemQuantity) || 1)),
          itemWeight: Math.max(
            0.1,
            Math.min(500, Math.round((Number(values.itemWeight) || 0.5) * 100) / 100)
          ),
          amountToCollect: Math.max(0, Math.round(Number(values.amountToCollect) || 0)),
          deliveryFee,
          itemDescription: (values.itemDescription || '').trim().slice(0, 300),
          specialInstruction: (values.specialInstruction || '').trim().slice(0, 300),
          orderStatus,
          dispatchMode,
        },
        ...(mergedCustomerSync ? { customerSync: mergedCustomerSync } : {}),
      }),
    });

    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      pathaoParcels: hydrated.pathaoParcels,
      ...(hydrated.customers ? { customers: hydrated.customers } : {}),
      activityLogs: hydrated.activityLogs,
    });

    return { parcelId: hydrated.parcelId, consignmentId, orderStatus };
  }

  async refreshPathaoParcelStatus(
    parcel: PathaoParcel,
    ctx?: PathaoMerchantContext
  ): Promise<string> {
    if (!parcel.consignmentId) {
      throw new Error('This parcel does not have a Courier Consignment ID yet.');
    }
    const res = await apiFetch<{
      order_status?: string;
      pathaoParcels?: PathaoParcel[];
    }>(`/api/courier/track/${encodeURIComponent(parcel.id)}`, {
      method: 'GET',
      headers: buildMerchantHeaders({
        businessId: ctx?.businessId ?? parcel.businessId,
        integrationId: ctx?.integrationId ?? parcel.courierIntegrationId,
      }),
    });
    const nextStatus = String(res.order_status || parcel.orderStatus || 'Pending')
      .trim()
      .slice(0, 80);

    if (Array.isArray(res.pathaoParcels)) {
      const hydrated = hydrateTimestamps({ pathaoParcels: res.pathaoParcels });
      this.patchWorkspace(parcel.userId, { pathaoParcels: hydrated.pathaoParcels });
      return nextStatus;
    }

    const updated = await apiFetch<{ pathaoParcels: PathaoParcel[] }>(
      `/api/pathao-parcels/${encodeURIComponent(parcel.id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ orderStatus: nextStatus }),
      }
    );
    const hydrated = hydrateTimestamps(updated);
    this.patchWorkspace(parcel.userId, { pathaoParcels: hydrated.pathaoParcels });
    return nextStatus;
  }

  async deletePathaoParcel(user: AppUser, parcel: PathaoParcel): Promise<void> {
    const res = await apiFetch<{ pathaoParcels: PathaoParcel[]; activityLogs: ActivityLog[] }>(
      `/api/pathao-parcels/${encodeURIComponent(parcel.id)}`,
      { method: 'DELETE' }
    );
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      pathaoParcels: hydrated.pathaoParcels,
      activityLogs: hydrated.activityLogs,
    });
  }

  async saveSettings(
    user: AppUser,
    values: SettingsFormValues,
    _hasExisting: boolean
  ): Promise<void> {
    const res = await apiFetch<{ settings: UserSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(values),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { settings: hydrated.settings });
  }

  async updateFraudThreshold(
    user: AppUser,
    fraudThresholdPercent: number
  ): Promise<UserSettings> {
    const res = await apiFetch<{ settings: UserSettings }>('/api/settings/fraud-threshold', {
      method: 'PATCH',
      body: JSON.stringify({ fraudThresholdPercent }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { settings: hydrated.settings });
    return hydrated.settings;
  }

  subscribeReceiptTemplate = (
    user: AppUser,
    onData: (template: ReceiptTemplate | null) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'receiptTemplate', onData, onError);

  async saveReceiptTemplate(
    user: AppUser,
    values: ReceiptTemplateFormValues,
    _hasExisting: boolean
  ): Promise<void> {
    const res = await apiFetch<{ receiptTemplate: ReceiptTemplate }>('/api/receipt-template', {
      method: 'PUT',
      body: JSON.stringify(values),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, { receiptTemplate: hydrated.receiptTemplate });
  }

  subscribeCustomerReceipts = (
    user: AppUser,
    onData: (receipts: CustomerReceipt[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeSlice(user, 'customerReceipts', onData, onError);

  async saveCustomerReceipt(
    user: AppUser,
    values: CustomerReceiptFormValues,
    existing?: CustomerReceipt,
    activeMode: AppMode = 'business',
    businessId?: string
  ): Promise<string> {
    const res = await apiFetch<{
      receiptId: string;
      customerReceipts: CustomerReceipt[];
      activityLogs: ActivityLog[];
    }>('/api/receipts/save', {
      method: 'POST',
      body: JSON.stringify({
        existingId: existing?.id,
        activeMode,
        businessId,
        values,
      }),
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customerReceipts: hydrated.customerReceipts,
      activityLogs: hydrated.activityLogs,
    });
    return hydrated.receiptId;
  }

  async deleteCustomerReceipt(
    user: AppUser,
    receipt: CustomerReceipt,
    activeMode: AppMode = 'business'
  ): Promise<void> {
    const res = await apiFetch<{
      customerReceipts: CustomerReceipt[];
      activityLogs: ActivityLog[];
    }>(`/api/receipts/${encodeURIComponent(receipt.id)}?mode=${encodeURIComponent(activeMode)}`, {
      method: 'DELETE',
    });
    const hydrated = hydrateTimestamps(res);
    this.patchWorkspace(user.uid, {
      customerReceipts: hydrated.customerReceipts,
      activityLogs: hydrated.activityLogs,
    });
  }

  async checkIsAdmin(_user: AppUser): Promise<boolean> {
    try {
      const res = await apiFetch<{ isAdmin: boolean }>('/api/auth/is-admin', { method: 'GET' });
      return Boolean(res.isAdmin);
    } catch {
      return false;
    }
  }

  async recordUserLogin(
    _user: AppUser,
    _defaults?: { businessName?: string; ownerName?: string }
  ): Promise<void> {
    // Recorded server-side during /api/auth/login and /api/auth/register
  }

  markFreshLoginAttempt(): void {}

  clearSessionLoginMarker(uid?: string): void {
    if (uid) {
      this.cacheByUid.delete(uid);
      this.loadingByUid.delete(uid);
    } else {
      this.cacheByUid.clear();
      this.loadingByUid.clear();
    }
    this.adminCache = null;
    this.adminLoading = null;
  }

  private async loadAdminOverview(force = false): Promise<AdminSnapshot> {
    if (!force && this.adminCache) return this.adminCache;
    if (this.adminLoading) return this.adminLoading;

    this.adminLoading = (async () => {
      const raw = await apiFetch<AdminSnapshot>('/api/admin/overview', { method: 'GET' });
      const snap = hydrateTimestamps(raw);
      this.adminCache = snap;
      for (const sub of this.adminSubscribers) {
        sub.onData(snap[sub.key]);
      }
      return snap;
    })().finally(() => {
      this.adminLoading = null;
    });

    return this.adminLoading;
  }

  private subscribeAdminSlice<K extends keyof AdminSnapshot>(
    key: K,
    onData: (data: AdminSnapshot[K]) => void,
    onError: (err: Error) => void
  ): () => void {
    const sub: AdminSubscriber<K> = { key, onData, onError };
    this.adminSubscribers.add(sub as unknown as AdminSubscriber<keyof AdminSnapshot>);

    this.loadAdminOverview(true)
      .then((snap) => onData(snap[key]))
      .catch((err) => onError(err instanceof Error ? err : new Error(String(err))));

    return () => {
      this.adminSubscribers.delete(sub as unknown as AdminSubscriber<keyof AdminSnapshot>);
    };
  }

  subscribeAllUserDirectory = (
    onData: (entries: UserDirectoryEntry[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeAdminSlice('directory', onData, onError);

  subscribeAllSettingsForAdmin = (
    onData: (items: UserSettings[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeAdminSlice('settings', onData, onError);

  subscribeAllBusinessesForAdmin = (
    onData: (items: BusinessProfile[]) => void,
    onError: (err: Error) => void
  ) => this.subscribeAdminSlice('businesses', onData, onError);
}

export const dbService: BusinessDataAdapter = new ApiBusinessAdapter();
