export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  authProvider?: 'google' | 'password';
}

export interface AppTimestamp {
  toDate: () => Date;
  toMillis: () => number;
}

export type Timestamp = AppTimestamp;

export type CurrencyCode = 'BDT' | 'USD';

export type AppMode = 'business' | 'personal';

export type BusinessExpenseCategory =
  | 'facebook_ads'
  | 'marketing_promo'
  | 'photoshoot_model'
  | 'operations_packaging'
  | 'raw_materials'
  | 'rent_utilities';

export type PersonalExpenseCategory =
  | 'groceries_bazaar'
  | 'bills_utilities'
  | 'transportation'
  | 'personal_shopping'
  | 'family_health'
  | 'dining_out';

export type ExpenseCategory = BusinessExpenseCategory | PersonalExpenseCategory | (string & {});

export interface ExpenseCategoryItem {
  id: string;
  userId: string;
  mode: AppMode;
  key: string;
  label: string;
  photoUrl?: string;
  quantity?: number;
  unitPrice?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PaymentMethod =
  | 'bKash'
  | 'Nagad'
  | 'Rocket'
  | 'Bank Transfer'
  | 'Cash'
  | 'Card';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type DateRangePreset = 'all' | 'today' | 'last_7_days' | 'this_month' | 'custom';

export interface UserSettings {
  id: string;
  userId: string;
  businessName: string;
  ownerName: string;
  currencyCode: CurrencyCode;
  currencySymbol: string;
  lowStockThreshold: number;
  usdToBdtRate: number;
  personalMonthlyBudget: number;
  address: string;
  phone: string;
  fraudThresholdPercent?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BusinessProfile {
  id: string;
  userId: string;
  name: string;
  isDefault: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ExpensePaymentStatus = 'paid' | 'partial' | 'due';

export interface Expense {
  id: string;
  userId: string;
  userEmail: string;
  businessId?: string;
  mode: AppMode;
  title: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  paidAmount?: number;
  dueAmount?: number;
  paymentStatus?: ExpensePaymentStatus;
  quantity?: number;
  unitPrice?: number;
  currency: CurrencyCode;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  paymentMethod: PaymentMethod;
  adAccountId: string;
  campaignName: string;
  partnerOrAgency: string;
  modelName: string;
  photographerName: string;
  studioName: string;
  vendorOrCourier: string;
  sourceProductId?: string;
  sourceStockLogId?: string;
  receiptThumb: string;
  receiptCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReceiptAsset {
  id: string;
  expenseId: string;
  userId: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProductSizeStock {
  size: string;
  quantity: number;
}

export interface ProductColorVariant {
  id?: string;
  color: string;
  hex?: string;
  sizes: ProductSizeStock[];
  quantity?: number;
}

export interface ProductCategoryAttributes {
  brand?: string;
  fabricOrMaterial?: string;
  fitOrStyle?: string;
  shadeOrFlavor?: string;
  volumeOrWeight?: string;
  expiryDate?: string;
  modelCode?: string;
  warrantyMonths?: number;
  dimensions?: string;
}

export type ProductStockChangeType =
  | 'initial'
  | 'restock'
  | 'order_deduct'
  | 'order_restore'
  | 'manual_adjust';

export interface ProductStockLog {
  id: string;
  userId: string;
  businessId?: string;
  productId: string;
  productName: string;
  sku: string;
  variantColor: string;
  variantSize: string;
  changeType: ProductStockChangeType;
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  unitCost: number;
  date: string;
  referenceId: string;
  notes: string;
  createdAt?: Timestamp;
}

export interface Product {
  id: string;
  userId: string;
  userEmail: string;
  businessId?: string;
  name: string;
  sku: string;
  category: string;
  purchaseCost: number;
  sellingPrice: number;
  currency: CurrencyCode;
  stockQty: number;
  lowStockThreshold: number;
  notes: string;
  variants?: ProductColorVariant[];
  attributes?: ProductCategoryAttributes;
  thumbnailUrl: string;
  photoCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProductPhoto {
  id: string;
  productId: string;
  userId: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  caption: string;
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CustomerNumberOption =
  | 'Call / Phone'
  | 'WhatsApp'
  | 'bKash'
  | 'Nagad'
  | 'Rocket'
  | 'Alternate';

export type CustomerOrderStatus =
  | 'pending'
  | 'packed'
  | 'sent_to_hub'
  | 'booked'
  | 'due'
  | 'paid_delivered'
  | 'paid_return'
  | 'unpaid_return'
  | 'no_call'
  | 'received'
  | 'rejected';

export interface StockDeductedItem {
  productId: string;
  productColor?: string;
  productSize?: string;
  quantity: number;
}

export interface CustomerOrderItem {
  id?: string;
  productId?: string;
  productName: string;
  productColor?: string;
  productSize?: string;
  quantity: number;
  unitPrice: number;
}

export interface Customer {
  id: string;
  userId: string;
  businessId?: string;
  serialNumber?: number;
  orderDate?: string;
  bookedDate?: string;
  name: string;
  phone: string;
  numberOption?: CustomerNumberOption;
  email: string;
  address: string;
  district: string;
  zone?: string;
  area?: string;
  itemType?: 'parcel' | 'document';
  storeName?: string;
  merchantOrderId?: string;
  itemWeight?: number;
  productName?: string;
  productSize?: string;
  quantity?: number;
  unitPrice?: number;
  items?: CustomerOrderItem[];
  deliveryCharge?: number;
  actualDeliveryCharge?: number | null;
  amountToCollect?: number;
  paidAmount?: number;
  dueAmount?: number;
  stockDeductedItems?: StockDeductedItem[];
  orderDetails?: string;
  orderStatus?: CustomerOrderStatus;
  returnReason?: string;
  source?: 'manual' | 'csv' | 'website';
  approvalStatus?: 'approved' | 'pending_approval' | 'rejected';
  externalOrderId?: string;
  notes: string;
  totalOrders: number;
  totalSpent: number;
  lastOrderDate: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BusinessPartner {
  id: string;
  userId: string;
  businessId?: string;
  name: string;
  phone: string;
  sharePercent: number;
  investedAmount: number;
  paidAmount?: number;
  dueAmount: number;
  paymentStatus?: ExpensePaymentStatus;
  currency: CurrencyCode;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ActivityLog {
  id: string;
  userId: string;
  actorEmail: string;
  businessId?: string;
  mode: AppMode;
  action:
    | 'expense_created'
    | 'expense_updated'
    | 'expense_deleted'
    | 'product_created'
    | 'product_updated'
    | 'product_restocked'
    | 'product_deleted'
    | 'customer_created'
    | 'customer_updated'
    | 'customer_deleted'
    | 'partner_created'
    | 'partner_updated'
    | 'partner_deleted'
    | 'receipt_created'
    | 'receipt_deleted'
    | 'loan_created'
    | 'loan_updated'
    | 'loan_deleted'
    | 'pathao_created'
    | 'pathao_updated'
    | 'pathao_deleted'
    | 'courier_updated'
    | 'website_order_received'
    | 'website_order_approved';
  summary: string;
  entityType: 'expense' | 'product' | 'customer' | 'partner' | 'receipt' | 'loan' | 'pathao' | 'courier' | 'website';
  entityId: string;
  amount: number;
  currency: CurrencyCode;
  createdAt?: Timestamp;
}

export type LoanDirection = 'given' | 'taken';

export interface PersonalLoan {
  id: string;
  userId: string;
  direction: LoanDirection;
  personName: string;
  phone: string;
  amount: number;
  paidAmount: number;
  currency: CurrencyCode;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  dueDate: string; // YYYY-MM-DD or ''
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PathaoDeliveryType = 48 | 12;
export type PathaoItemType = 2 | 1;

export type CourierProvider = 'pathao' | 'steadfast' | 'redx' | 'custom';
export type CourierEnvironment = 'production' | 'sandbox';

export interface CourierIntegration {
  id: string;
  userId: string;
  businessId?: string;
  provider: CourierProvider;
  label: string;
  isDefault: boolean;
  isActive: boolean;
  environment: CourierEnvironment;
  baseUrl: string;
  merchantId: string;
  storeId: number;
  storeName: string;
  clientId: string;
  username: string;
  hasClientSecret: boolean;
  hasPassword: boolean;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  maskedKeyTail: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PathaoParcel {
  id: string;
  userId: string;
  businessId?: string;
  customerId: string;
  merchantOrderId: string;
  consignmentId: string;
  storeId: number;
  storeName: string;
  courierProvider?: CourierProvider;
  courierIntegrationId?: string;
  cityId?: number;
  zoneId?: number;
  areaId?: number;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  recipientDistrict: string;
  deliveryType: PathaoDeliveryType;
  itemType: PathaoItemType;
  itemQuantity: number;
  itemWeight: number;
  amountToCollect: number;
  deliveryFee: number;
  itemDescription: string;
  specialInstruction: string;
  orderStatus: string;
  dispatchMode: 'api' | 'queued';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ReceiptLogoType = 'monogram' | 'uploaded' | 'minimal_text';
export type ReceiptLogoSize = 'sm' | 'md' | 'lg' | 'xl' | (string & {});
export type ReceiptLogoPosition = 'left' | 'center' | 'right';
export type ReceiptTextStyle =
  | 'modern_sans'
  | 'classic_serif'
  | 'mono_thermal'
  | 'editorial_display'
  | 'compact_grotesk'
  | 'bangla_clean';
export type ReceiptFontSizeScale = 'sm' | 'md' | 'lg' | 'xl' | (string & {});
export type ReceiptPaperStyle =
  | 'a4_clean'
  | 'a5_half'
  | 'pos_thermal'
  | 'thermal_58mm'
  | 'sticker_4x6'
  | 'sticker_3x2'
  | 'sticker_2x3'
  | 'dark_luxury';
export type ReceiptStatus = 'paid' | 'partial' | 'cod' | 'unpaid';
export type DeliveryZone = 'inside_dhaka' | 'outside_dhaka' | 'pickup';
export type ReceiptPaymentMethod =
  | 'Cash on Delivery'
  | 'bKash'
  | 'Nagad'
  | 'Rocket'
  | 'Bank Transfer'
  | 'Cash'
  | 'Card';

export interface ReceiptLineItem {
  name: string;
  sku: string;
  qty: number;
  unitPrice: number;
  total: number;
}

export interface ReceiptTemplate {
  id: string;
  userId: string;
  businessName: string;
  businessTagline: string;
  businessPhone: string;
  businessAddress: string;
  memoTitle: string;
  logoType: ReceiptLogoType;
  logoText: string;
  logoDataUrl: string;
  logoSize: ReceiptLogoSize;
  logoPosition: ReceiptLogoPosition;
  textStyle: ReceiptTextStyle;
  fontSizeScale: ReceiptFontSizeScale;
  accentColor: string;
  headerBgColor: string;
  paperStyle: ReceiptPaperStyle;
  footerNote: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CustomerReceipt {
  id: string;
  userId: string;
  userEmail: string;
  businessId?: string;
  receiptNumber: string;
  issueDate: string;
  issueTime: string;
  memoTitle: string;
  status: ReceiptStatus;
  paymentMethod: ReceiptPaymentMethod;
  businessName: string;
  businessTagline: string;
  businessPhone: string;
  businessAddress: string;
  logoType: ReceiptLogoType;
  logoText: string;
  logoDataUrl: string;
  logoSize: ReceiptLogoSize;
  logoPosition: ReceiptLogoPosition;
  textStyle: ReceiptTextStyle;
  fontSizeScale: ReceiptFontSizeScale;
  accentColor: string;
  headerBgColor: string;
  paperStyle: ReceiptPaperStyle;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  customerDistrict: string;
  deliveryZone: DeliveryZone;
  courierName: string;
  items: ReceiptLineItem[];
  currency: CurrencyCode;
  subtotal: number;
  deliveryCharge: number;
  discountAmount: number;
  vatPercent: number;
  vatAmount: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  footerNote: string;
  isCourierSticker?: boolean;
  pathaoConsignmentId?: string;
  pathaoOrderId?: string;
  recipientZone?: string;
  recipientArea?: string;
  itemQuantity?: number;
  itemWeight?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserDirectoryEntry {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  businessName: string;
  loginCount: number;
  firstLoginAt?: Timestamp;
  lastLoginAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserProfileData {
  id: string;
  userId: string;
  displayName: string;
  photoUrl: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type WebsitePlatform = 'woocommerce' | 'shopify' | 'custom_webhook';

export interface WebsiteIntegration {
  id: string;
  userId: string;
  businessId?: string;
  name: string;
  platform: WebsitePlatform;
  websiteUrl: string;
  webhookTokenPreview: string;
  autoApprove: boolean;
  isActive: boolean;
  orderCount: number;
  lastOrderAt: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PathaoCustomerRatingStats {
  available: boolean;
  processed: number;
  delivered: number;
  returned: number;
  successRate: number | null;
  customerRating: string;
  riskLevel: 'safe' | 'moderate' | 'risky' | 'new' | 'unknown';
  note?: string;
  error?: string;
  rateLimited?: boolean;
  cached?: boolean;
}

export interface PhoneFraudCheckResult {
  phone: string;
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  fraudCount: number;
  inProgressCount: number;
  successRate: number;
  hasHistory: boolean;
  source: 'internal' | 'pathao' | 'hybrid';
  externalSummary?: string;
  pathaoStats?: PathaoCustomerRatingStats;
  localStats?: {
    totalOrders: number;
    deliveredCount: number;
    returnedCount: number;
    fraudCount: number;
    inProgressCount: number;
    successRate: number;
    hasHistory: boolean;
  };
}

