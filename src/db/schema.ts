import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface StoredCustomerOrderItem {
  id?: string;
  productId?: string;
  productName: string;
  productColor?: string;
  productSize?: string;
  quantity: number;
  unitPrice: number;
}

export interface StockDeductedItem {
  productId: string;
  productColor?: string;
  productSize?: string;
  quantity: number;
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

export interface StoredReceiptLineItem {
  name: string;
  sku: string;
  qty: number;
  unitPrice: number;
  total: number;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  authProvider: text('auth_provider').notNull().default('google'),
  isAdmin: boolean('is_admin').notNull().default(false),
  loginCount: integer('login_count').notNull().default(1),
  firstLoginAt: timestamp('first_login_at').defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSettings = pgTable('user_settings', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessName: text('business_name').notNull().default('EkTally'),
  ownerName: text('owner_name').notNull().default('Owner'),
  currencyCode: text('currency_code').notNull().default('BDT'),
  currencySymbol: text('currency_symbol').notNull().default('৳'),
  lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
  usdToBdtRate: doublePrecision('usd_to_bdt_rate').notNull().default(120),
  personalMonthlyBudget: doublePrecision('personal_monthly_budget').notNull().default(35000),
  address: text('address').notNull().default('Dhaka, Bangladesh'),
  phone: text('phone').notNull().default(''),
  fraudThresholdPercent: doublePrecision('fraud_threshold_percent').notNull().default(50),
  businessesCleared: boolean('businesses_cleared').notNull().default(false),
  categoriesSeeded: boolean('categories_seeded').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const receiptTemplates = pgTable('receipt_templates', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessName: text('business_name').notNull().default('My BD Business'),
  businessTagline: text('business_tagline').notNull().default(''),
  businessPhone: text('business_phone').notNull().default(''),
  businessAddress: text('business_address').notNull().default(''),
  memoTitle: text('memo_title').notNull().default('Invoice'),
  logoType: text('logo_type').notNull().default('monogram'),
  logoText: text('logo_text').notNull().default('BD'),
  logoDataUrl: text('logo_data_url').notNull().default(''),
  logoSize: text('logo_size').notNull().default('md'),
  logoPosition: text('logo_position').notNull().default('left'),
  textStyle: text('text_style').notNull().default('modern_sans'),
  fontSizeScale: text('font_size_scale').notNull().default('md'),
  accentColor: text('accent_color').notNull().default('#16a34a'),
  headerBgColor: text('header_bg_color').notNull().default('#ffffff'),
  paperStyle: text('paper_style').notNull().default('a4_clean'),
  footerNote: text('footer_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businesses = pgTable('businesses', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const expenseCategories = pgTable('expense_categories', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  mode: text('mode').notNull(),
  key: text('key').notNull(),
  label: text('label').notNull(),
  photoUrl: text('photo_url').notNull().default(''),
  quantity: doublePrecision('quantity').notNull().default(0),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const expenses = pgTable('expenses', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  userEmail: text('user_email').notNull().default(''),
  businessId: text('business_id').notNull().default(''),
  mode: text('mode').notNull().default('business'),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull(),
  amount: doublePrecision('amount').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  dueAmount: doublePrecision('due_amount').notNull().default(0),
  paymentStatus: text('payment_status').notNull().default('paid'),
  quantity: doublePrecision('quantity').notNull().default(0),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  currency: text('currency').notNull().default('BDT'),
  date: text('date').notNull(),
  paymentMethod: text('payment_method').notNull().default('Cash'),
  adAccountId: text('ad_account_id').notNull().default(''),
  campaignName: text('campaign_name').notNull().default(''),
  partnerOrAgency: text('partner_or_agency').notNull().default(''),
  modelName: text('model_name').notNull().default(''),
  photographerName: text('photographer_name').notNull().default(''),
  studioName: text('studio_name').notNull().default(''),
  vendorOrCourier: text('vendor_or_courier').notNull().default(''),
  sourceProductId: text('source_product_id').notNull().default(''),
  sourceStockLogId: text('source_stock_log_id').notNull().default(''),
  receiptThumb: text('receipt_thumb').notNull().default(''),
  receiptCount: integer('receipt_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const expenseReceipts = pgTable('expense_receipts', {
  id: text('id').primaryKey(),
  expenseId: text('expense_id')
    .notNull()
    .references(() => expenses.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull().default('receipt.jpg'),
  mimeType: text('mime_type').notNull().default('image/jpeg'),
  width: integer('width').notNull().default(100),
  height: integer('height').notNull().default(100),
  sizeBytes: integer('size_bytes').notNull().default(1),
  dataUrl: text('data_url').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  userEmail: text('user_email').notNull().default(''),
  businessId: text('business_id').notNull().default(''),
  name: text('name').notNull(),
  sku: text('sku').notNull(),
  category: text('category').notNull(),
  purchaseCost: doublePrecision('purchase_cost').notNull().default(0),
  sellingPrice: doublePrecision('selling_price').notNull().default(0),
  currency: text('currency').notNull().default('BDT'),
  stockQty: integer('stock_qty').notNull().default(0),
  lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
  notes: text('notes').notNull().default(''),
  variants: jsonb('variants').$type<ProductColorVariant[]>().notNull().default([]),
  attributes: jsonb('attributes').$type<ProductCategoryAttributes>().notNull().default({}),
  thumbnailUrl: text('thumbnail_url').notNull().default(''),
  photoCount: integer('photo_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const productPhotos = pgTable('product_photos', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull().default('product.jpg'),
  mimeType: text('mime_type').notNull().default('image/jpeg'),
  caption: text('caption').notNull().default(''),
  width: integer('width').notNull().default(100),
  height: integer('height').notNull().default(100),
  sizeBytes: integer('size_bytes').notNull().default(1),
  dataUrl: text('data_url').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessId: text('business_id').notNull().default(''),
  serialNumber: integer('serial_number').notNull().default(1),
  orderDate: text('order_date').notNull().default(''),
  bookedDate: text('booked_date').notNull().default(''),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  numberOption: text('number_option').notNull().default('Call / Phone'),
  email: text('email').notNull().default(''),
  address: text('address').notNull().default(''),
  district: text('district').notNull().default('Dhaka'),
  zone: text('zone').notNull().default(''),
  area: text('area').notNull().default(''),
  itemType: text('item_type').notNull().default('parcel'),
  storeName: text('store_name').notNull().default(''),
  merchantOrderId: text('merchant_order_id').notNull().default(''),
  itemWeight: doublePrecision('item_weight').notNull().default(0.5),
  productName: text('product_name').notNull().default(''),
  productSize: text('product_size').notNull().default(''),
  quantity: doublePrecision('quantity').notNull().default(1),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  items: jsonb('items').$type<StoredCustomerOrderItem[]>().notNull().default([]),
  deliveryCharge: doublePrecision('delivery_charge').notNull().default(0),
  actualDeliveryCharge: doublePrecision('actual_delivery_charge'),
  amountToCollect: doublePrecision('amount_to_collect').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  dueAmount: doublePrecision('due_amount').notNull().default(0),
  stockDeductedItems: jsonb('stock_deducted_items').$type<StockDeductedItem[]>().notNull().default([]),
  orderDetails: text('order_details').notNull().default(''),
  orderStatus: text('order_status').notNull().default('pending'),
  returnReason: text('return_reason').notNull().default(''),
  source: text('source').notNull().default('manual'),
  approvalStatus: text('approval_status').notNull().default('approved'),
  externalOrderId: text('external_order_id').notNull().default(''),
  notes: text('notes').notNull().default(''),
  totalOrders: integer('total_orders').notNull().default(0),
  totalSpent: doublePrecision('total_spent').notNull().default(0),
  lastOrderDate: text('last_order_date').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businessPartners = pgTable('business_partners', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessId: text('business_id').notNull().default(''),
  name: text('name').notNull(),
  phone: text('phone').notNull().default(''),
  sharePercent: doublePrecision('share_percent').notNull().default(0),
  investedAmount: doublePrecision('invested_amount').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  dueAmount: doublePrecision('due_amount').notNull().default(0),
  currency: text('currency').notNull().default('BDT'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const personalLoans = pgTable('personal_loans', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  direction: text('direction').notNull().default('given'),
  personName: text('person_name').notNull(),
  phone: text('phone').notNull().default(''),
  amount: doublePrecision('amount').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  currency: text('currency').notNull().default('BDT'),
  date: text('date').notNull(),
  dueDate: text('due_date').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pathaoParcels = pgTable('pathao_parcels', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessId: text('business_id').notNull().default(''),
  customerId: text('customer_id').notNull().default(''),
  merchantOrderId: text('merchant_order_id').notNull().default(''),
  consignmentId: text('consignment_id').notNull().default(''),
  storeId: integer('store_id').notNull().default(0),
  storeName: text('store_name').notNull().default(''),
  courierProvider: text('courier_provider').notNull().default('pathao'),
  courierIntegrationId: text('courier_integration_id').notNull().default(''),
  cityId: integer('city_id').notNull().default(0),
  zoneId: integer('zone_id').notNull().default(0),
  areaId: integer('area_id').notNull().default(0),
  recipientName: text('recipient_name').notNull(),
  recipientPhone: text('recipient_phone').notNull().default(''),
  recipientAddress: text('recipient_address').notNull().default(''),
  recipientDistrict: text('recipient_district').notNull().default('Dhaka'),
  deliveryType: integer('delivery_type').notNull().default(48),
  itemType: integer('item_type').notNull().default(2),
  itemQuantity: integer('item_quantity').notNull().default(1),
  itemWeight: doublePrecision('item_weight').notNull().default(0.5),
  amountToCollect: doublePrecision('amount_to_collect').notNull().default(0),
  deliveryFee: doublePrecision('delivery_fee').notNull().default(0),
  itemDescription: text('item_description').notNull().default(''),
  specialInstruction: text('special_instruction').notNull().default(''),
  orderStatus: text('order_status').notNull().default('Queued (Draft)'),
  dispatchMode: text('dispatch_mode').notNull().default('queued'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const courierIntegrations = pgTable('courier_integrations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessId: text('business_id').notNull().default(''),
  provider: text('provider').notNull().default('pathao'),
  label: text('label').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  environment: text('environment').notNull().default('production'),
  baseUrl: text('base_url').notNull().default('https://api-hermes.pathao.com'),
  merchantId: text('merchant_id').notNull().default(''),
  storeId: integer('store_id').notNull().default(0),
  storeName: text('store_name').notNull().default(''),
  clientId: text('client_id').notNull().default(''),
  clientSecret: text('client_secret').notNull().default(''),
  username: text('username').notNull().default(''),
  password: text('password').notNull().default(''),
  apiKey: text('api_key').notNull().default(''),
  apiSecret: text('api_secret').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const productStockLogs = pgTable('product_stock_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessId: text('business_id').notNull().default(''),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').notNull().default(''),
  variantColor: text('variant_color').notNull().default(''),
  variantSize: text('variant_size').notNull().default(''),
  changeType: text('change_type').notNull().default('restock'),
  quantityDelta: integer('quantity_delta').notNull().default(0),
  previousQty: integer('previous_qty').notNull().default(0),
  newQty: integer('new_qty').notNull().default(0),
  unitCost: doublePrecision('unit_cost').notNull().default(0),
  date: text('date').notNull().default(''),
  referenceId: text('reference_id').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customerReceipts = pgTable('customer_receipts', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  userEmail: text('user_email').notNull().default(''),
  businessId: text('business_id').notNull().default(''),
  receiptNumber: text('receipt_number').notNull(),
  issueDate: text('issue_date').notNull(),
  issueTime: text('issue_time').notNull().default(''),
  memoTitle: text('memo_title').notNull().default('Invoice'),
  status: text('status').notNull().default('paid'),
  paymentMethod: text('payment_method').notNull().default('Cash'),
  businessName: text('business_name').notNull().default('My BD Business'),
  businessTagline: text('business_tagline').notNull().default(''),
  businessPhone: text('business_phone').notNull().default(''),
  businessAddress: text('business_address').notNull().default(''),
  logoType: text('logo_type').notNull().default('monogram'),
  logoText: text('logo_text').notNull().default('BD'),
  logoDataUrl: text('logo_data_url').notNull().default(''),
  logoSize: text('logo_size').notNull().default('md'),
  logoPosition: text('logo_position').notNull().default('left'),
  textStyle: text('text_style').notNull().default('modern_sans'),
  fontSizeScale: text('font_size_scale').notNull().default('md'),
  accentColor: text('accent_color').notNull().default('#16a34a'),
  headerBgColor: text('header_bg_color').notNull().default('#ffffff'),
  paperStyle: text('paper_style').notNull().default('a4_clean'),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull().default(''),
  customerEmail: text('customer_email').notNull().default(''),
  customerAddress: text('customer_address').notNull().default(''),
  customerDistrict: text('customer_district').notNull().default('Dhaka'),
  deliveryZone: text('delivery_zone').notNull().default('inside_dhaka'),
  courierName: text('courier_name').notNull().default(''),
  items: jsonb('items').$type<StoredReceiptLineItem[]>().notNull().default([]),
  currency: text('currency').notNull().default('BDT'),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  deliveryCharge: doublePrecision('delivery_charge').notNull().default(0),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  vatPercent: doublePrecision('vat_percent').notNull().default(0),
  vatAmount: doublePrecision('vat_amount').notNull().default(0),
  grandTotal: doublePrecision('grand_total').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  dueAmount: doublePrecision('due_amount').notNull().default(0),
  footerNote: text('footer_note').notNull().default(''),
  isCourierSticker: boolean('is_courier_sticker').notNull().default(false),
  pathaoConsignmentId: text('pathao_consignment_id').notNull().default(''),
  pathaoOrderId: text('pathao_order_id').notNull().default(''),
  recipientZone: text('recipient_zone').notNull().default(''),
  recipientArea: text('recipient_area').notNull().default(''),
  itemQuantity: integer('item_quantity').notNull().default(1),
  itemWeight: doublePrecision('item_weight').notNull().default(0.5),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const websiteIntegrations = pgTable('website_integrations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  businessId: text('business_id').notNull().default(''),
  name: text('name').notNull(),
  platform: text('platform').notNull().default('woocommerce'),
  websiteUrl: text('website_url').notNull().default(''),
  webhookTokenHash: text('webhook_token_hash').notNull(),
  webhookTokenPreview: text('webhook_token_preview').notNull().default(''),
  autoApprove: boolean('auto_approve').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  orderCount: integer('order_count').notNull().default(0),
  lastOrderAt: text('last_order_at').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  actorEmail: text('actor_email').notNull().default(''),
  businessId: text('business_id').notNull().default(''),
  mode: text('mode').notNull().default('business'),
  action: text('action').notNull(),
  summary: text('summary').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  amount: doublePrecision('amount').notNull().default(0),
  currency: text('currency').notNull().default('BDT'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  settings: one(userSettings, {
    fields: [users.uid],
    references: [userSettings.userId],
  }),
  receiptTemplate: one(receiptTemplates, {
    fields: [users.uid],
    references: [receiptTemplates.userId],
  }),
  businesses: many(businesses),
  expenseCategories: many(expenseCategories),
  expenses: many(expenses),
  products: many(products),
  customers: many(customers),
  businessPartners: many(businessPartners),
  personalLoans: many(personalLoans),
  pathaoParcels: many(pathaoParcels),
  courierIntegrations: many(courierIntegrations),
  productStockLogs: many(productStockLogs),
  customerReceipts: many(customerReceipts),
  websiteIntegrations: many(websiteIntegrations),
  activityLogs: many(activityLogs),
}));

export const expensesRelations = relations(expenses, ({ one, many }) => ({
  user: one(users, {
    fields: [expenses.userId],
    references: [users.uid],
  }),
  receipts: many(expenseReceipts),
}));

export const expenseReceiptsRelations = relations(expenseReceipts, ({ one }) => ({
  expense: one(expenses, {
    fields: [expenseReceipts.expenseId],
    references: [expenses.id],
  }),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  user: one(users, {
    fields: [products.userId],
    references: [users.uid],
  }),
  photos: many(productPhotos),
  stockLogs: many(productStockLogs),
}));

export const productPhotosRelations = relations(productPhotos, ({ one }) => ({
  product: one(products, {
    fields: [productPhotos.productId],
    references: [products.id],
  }),
}));

export const productStockLogsRelations = relations(productStockLogs, ({ one }) => ({
  product: one(products, {
    fields: [productStockLogs.productId],
    references: [products.id],
  }),
}));
