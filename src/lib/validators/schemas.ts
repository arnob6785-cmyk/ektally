import { z } from 'zod';
import { isValidBdPhone, normalizeBdPhone } from '../utils.ts';
import { isValidFontSizeValue, isValidLogoSizeValue } from '../receiptSizing.ts';

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  password: z.string().min(1, 'Password is required.').max(128),
  rememberMe: z.boolean().default(true),
});

export const registerSchema = z
  .object({
    displayName: z.string().trim().min(2, 'Your name is required.').max(120),
    businessName: z.string().trim().min(2, 'Business or workspace name is required.').max(140),
    email: z.string().trim().email('Enter a valid email address.').max(254),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128)
      .regex(/(?=.*[A-Za-z])(?=.*\d)/, 'Password must include at least one letter and one number.'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const expenseSchema = z
  .object({
    mode: z.enum(['business', 'personal']),
    title: z.string().trim().min(1, 'Expense title is required.').max(200),
    description: z.string().trim().max(4000).default(''),
    category: z
      .string()
      .trim()
      .min(1, 'Expense category is required.')
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid category key format.'),
    amount: z.coerce.number().min(0, 'Amount cannot be negative.').max(999999999),
    paidAmount: z.coerce.number().min(0, 'Paid amount cannot be negative.').max(999999999).optional(),
    dueAmount: z.coerce.number().min(0, 'Due amount cannot be negative.').max(999999999).optional(),
    paymentStatus: z.enum(['paid', 'partial', 'due']).optional(),
    quantity: z.coerce.number().min(0, 'Quantity cannot be negative.').max(9999999).default(0),
    unitPrice: z.coerce.number().min(0, 'Per piece price cannot be negative.').max(999999999).default(0),
    currency: z.enum(['BDT', 'USD']),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.'),
    paymentMethod: z.enum(['bKash', 'Nagad', 'Rocket', 'Bank Transfer', 'Cash', 'Card']),
    adAccountId: z.string().trim().max(120).default(''),
    campaignName: z.string().trim().max(160).default(''),
    partnerOrAgency: z.string().trim().max(160).default(''),
    modelName: z.string().trim().max(120).default(''),
    photographerName: z.string().trim().max(120).default(''),
    studioName: z.string().trim().max(120).default(''),
    vendorOrCourier: z.string().trim().max(160).default(''),
    sourceProductId: z.string().trim().max(128).default(''),
    sourceStockLogId: z.string().trim().max(128).default(''),
  })
  .refine(
    (data) => data.paidAmount === undefined || data.paidAmount <= data.amount + 0.01,
    {
      message: 'Paid amount cannot exceed total expense amount.',
      path: ['paidAmount'],
    }
  )
  .refine(
    (data) => data.dueAmount === undefined || data.dueAmount <= data.amount + 0.01,
    {
      message: 'Due amount cannot exceed total expense amount.',
      path: ['dueAmount'],
    }
  );

export const expenseImportRowSchema = z.object({
  mode: z.enum(['business', 'personal']).default('business'),
  title: z.string().trim().min(1, 'Expense title is required.').max(200),
  description: z.string().trim().max(4000).default(''),
  category: z.string().trim().min(1).max(64).default('operations_packaging'),
  amount: z.coerce.number().min(0).max(999999999),
  paidAmount: z.coerce.number().min(0).max(999999999).optional(),
  dueAmount: z.coerce.number().min(0).max(999999999).optional(),
  paymentStatus: z.enum(['paid', 'partial', 'due']).optional(),
  quantity: z.coerce.number().min(0).max(9999999).default(0),
  unitPrice: z.coerce.number().min(0).max(999999999).default(0),
  currency: z.enum(['BDT', 'USD']).default('BDT'),
  date: z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD date format.'),
  paymentMethod: z
    .enum(['bKash', 'Nagad', 'Rocket', 'Bank Transfer', 'Cash', 'Card'])
    .default('Cash'),
  adAccountId: z.string().trim().max(120).default(''),
  campaignName: z.string().trim().max(160).default(''),
  partnerOrAgency: z.string().trim().max(160).default(''),
  modelName: z.string().trim().max(120).default(''),
  photographerName: z.string().trim().max(120).default(''),
  studioName: z.string().trim().max(120).default(''),
  vendorOrCourier: z.string().trim().max(160).default(''),
});

export const expenseImportBatchSchema = z.object({
  businessId: z.string().max(128).optional(),
  rows: z.array(expenseImportRowSchema).min(1, 'Select at least 1 expense row to import.').max(500),
});

export const expenseCategorySchema = z.object({
  mode: z.enum(['business', 'personal']),
  label: z
    .string()
    .trim()
    .min(1, 'Category name is required.')
    .max(60, 'Category name must be 60 characters or fewer.'),
  photoUrl: z.string().max(80000).default(''),
  quantity: z.coerce.number().min(0, 'Quantity cannot be negative.').max(9999999).default(0),
  unitPrice: z.coerce.number().min(0, 'Per piece price cannot be negative.').max(999999999).default(0),
});

export const productSizeStockSchema = z.object({
  size: z.string().trim().min(1).max(32),
  quantity: z.coerce.number().int('Size quantity must be a whole number.').min(0).max(999999),
});

export const productColorVariantSchema = z.object({
  id: z.string().trim().max(64).optional(),
  color: z.string().trim().min(1, 'Color name is required.').max(60),
  hex: z.string().trim().max(20).optional(),
  sizes: z.array(productSizeStockSchema).max(40).default([]),
  quantity: z.coerce.number().int().min(0).max(999999).optional(),
});

export const productAttributesSchema = z
  .object({
    brand: z.string().trim().max(100).optional(),
    fabricOrMaterial: z.string().trim().max(120).optional(),
    fitOrStyle: z.string().trim().max(120).optional(),
    shadeOrFlavor: z.string().trim().max(120).optional(),
    volumeOrWeight: z.string().trim().max(80).optional(),
    expiryDate: z.string().trim().max(32).optional(),
    modelCode: z.string().trim().max(80).optional(),
    warrantyMonths: z.coerce.number().int().min(0).max(240).optional(),
    dimensions: z.string().trim().max(120).optional(),
  })
  .default({});

export const productSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required.').max(200),
  sku: z
    .string()
    .trim()
    .min(1, 'SKU code is required.')
    .max(60)
    .regex(/^[a-zA-Z0-9_-]+$/, 'SKU can only contain letters, numbers, hyphens, and underscores.'),
  category: z.string().trim().min(1, 'Category is required.').max(80),
  purchaseCost: z.coerce.number().min(0, 'Purchase cost cannot be negative.').max(999999999),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative.').max(999999999),
  currency: z.enum(['BDT', 'USD']),
  stockQty: z.coerce.number().int('Stock quantity must be a whole number.').min(0).max(9999999),
  lowStockThreshold: z.coerce.number().int().min(0).max(99999),
  notes: z.string().trim().max(4000).default(''),
  variants: z.array(productColorVariantSchema).max(40).default([]),
  attributes: productAttributesSchema,
  logInitialExpense: z.boolean().optional().default(true),
  initialExpensePaymentStatus: z.enum(['paid', 'partial', 'due']).optional().default('paid'),
  initialExpensePaidAmount: z.coerce.number().min(0).max(999999999).optional(),
});

export const productRestockSchema = z.object({
  quantityAdded: z.coerce
    .number()
    .int('Restock quantity must be a whole number.')
    .min(1, 'Restock quantity must be at least 1.')
    .max(9999999),
  variantColor: z.string().trim().max(60).default(''),
  variantSize: z.string().trim().max(32).default(''),
  unitCost: z.coerce.number().min(0, 'Unit cost cannot be negative.').max(999999999).optional(),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD restock date format.'),
  notes: z.string().trim().max(400).default(''),
  logExpense: z.boolean().optional().default(true),
  expensePaymentStatus: z.enum(['paid', 'partial', 'due']).optional().default('paid'),
  expensePaidAmount: z.coerce.number().min(0).max(999999999).optional(),
});

export const customerOrderItemSchema = z.object({
  id: z.string().trim().max(64).optional(),
  productId: z.string().trim().max(128).optional().default(''),
  productName: z.string().trim().max(160).default(''),
  productColor: z.string().trim().max(60).optional().default(''),
  productSize: z.string().trim().max(40).default(''),
  quantity: z.coerce.number().min(0, 'Quantity cannot be negative.').max(99999).default(1),
  unitPrice: z.coerce.number().min(0, 'Tk per product cannot be negative.').max(999999999).default(0),
});

export const customerSchema = z.object({
  serialNumber: z.coerce
    .number()
    .int('Serial number must be a whole number.')
    .min(1, 'Serial number must be at least 1.')
    .max(9999999)
    .default(1),
  orderDate: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD order date format.')
    .default(''),
  name: z.string().trim().min(1, 'Customer name is required.').max(140),
  phone: z
    .string()
    .trim()
    .refine((val) => isValidBdPhone(val), {
      message: 'Enter a valid Bangladeshi carrier phone number (+8801XXXXXXXXX or 01XXXXXXXXX).',
    })
    .transform((val) => normalizeBdPhone(val)),
  numberOption: z
    .enum(['Call / Phone', 'WhatsApp', 'bKash', 'Nagad', 'Rocket', 'Alternate'])
    .default('Call / Phone'),
  email: z
    .string()
    .trim()
    .max(140)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address.')
    .default(''),
  address: z.string().trim().max(240).default(''),
  district: z.string().trim().max(80).default('Dhaka'),
  zone: z.string().trim().max(80).default(''),
  area: z.string().trim().max(80).default(''),
  itemType: z.enum(['parcel', 'document']).default('parcel'),
  storeName: z.string().trim().max(120).default(''),
  merchantOrderId: z
    .string()
    .trim()
    .max(64)
    .refine(
      (v) => !v || /^[a-zA-Z0-9_-]+$/.test(v),
      'Order ID can only contain letters, numbers, hyphens, and underscores.'
    )
    .default(''),
  itemWeight: z.coerce
    .number()
    .min(0.1, 'Weight must be at least 0.1 kg.')
    .max(500, 'Weight cannot exceed 500 kg.')
    .default(0.5),
  productName: z.string().trim().max(160).default(''),
  productSize: z.string().trim().max(40).default(''),
  quantity: z.coerce.number().min(0, 'Quantity cannot be negative.').max(99999).default(1),
  unitPrice: z.coerce.number().min(0, 'Tk per product cannot be negative.').max(999999999).default(0),
  items: z.array(customerOrderItemSchema).max(30).optional(),
  deliveryCharge: z.coerce.number().min(0, 'Delivery charge cannot be negative.').max(999999999).default(0),
  actualDeliveryCharge: z
    .union([z.null(), z.coerce.number().min(0, 'Actual delivery cost cannot be negative.').max(999999999)])
    .optional(),
  amountToCollect: z.coerce.number().min(0, 'Amount to collect cannot be negative.').max(999999999).default(0),
  paidAmount: z.coerce.number().min(0, 'Paid Tk cannot be negative.').max(999999999).default(0),
  dueAmount: z.coerce.number().min(0, 'Due Tk cannot be negative.').max(999999999).default(0),
  bookedDate: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD booked date format.')
    .default(''),
  orderDetails: z.string().trim().max(500).default(''),
  orderStatus: z
    .enum([
      'pending',
      'packed',
      'sent_to_hub',
      'booked',
      'due',
      'paid_delivered',
      'paid_return',
      'unpaid_return',
      'no_call',
      'received',
      'rejected',
    ])
    .default('pending'),
  returnReason: z.string().trim().max(500).default(''),
  source: z.enum(['manual', 'csv', 'website']).default('manual'),
  approvalStatus: z.enum(['approved', 'pending_approval', 'rejected']).default('approved'),
  externalOrderId: z.string().trim().max(120).default(''),
  notes: z.string().trim().max(1000).default(''),
});

export const customerImportRowSchema = z.object({
  serialNumber: z.coerce.number().int().min(0).max(9999999).optional().default(0),
  orderDate: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD order date format.')
    .default(''),
  bookedDate: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD booked date format.')
    .default(''),
  name: z.string().trim().min(1, 'Customer name is required.').max(140),
  phone: z
    .string()
    .trim()
    .refine((val) => isValidBdPhone(val), {
      message: 'Invalid BD phone (+8801XXXXXXXXX or 01XXXXXXXXX).',
    })
    .transform((val) => normalizeBdPhone(val)),
  numberOption: z
    .enum(['Call / Phone', 'WhatsApp', 'bKash', 'Nagad', 'Rocket', 'Alternate'])
    .default('Call / Phone'),
  email: z
    .string()
    .trim()
    .max(140)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address.')
    .default(''),
  address: z.string().trim().max(240).default(''),
  district: z.string().trim().max(80).default('Dhaka'),
  zone: z.string().trim().max(80).default(''),
  area: z.string().trim().max(80).default(''),
  itemType: z.enum(['parcel', 'document']).default('parcel'),
  storeName: z.string().trim().max(120).default(''),
  merchantOrderId: z
    .string()
    .trim()
    .max(64)
    .transform((val) => val.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64))
    .default(''),
  itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
  productName: z.string().trim().max(160).default(''),
  productColor: z.string().trim().max(60).default(''),
  productSize: z.string().trim().max(40).default(''),
  quantity: z.coerce.number().min(1).max(99999).default(1),
  unitPrice: z.coerce.number().min(0).max(999999999).default(0),
  items: z.array(customerOrderItemSchema).max(30).optional(),
  deliveryCharge: z.coerce.number().min(0).max(999999999).default(0),
  actualDeliveryCharge: z
    .union([z.literal(''), z.null(), z.coerce.number().min(0).max(999999999)])
    .optional(),
  amountToCollect: z.coerce.number().min(0).max(999999999).default(0),
  paidAmount: z.coerce.number().min(0).max(999999999).optional(),
  dueAmount: z.coerce.number().min(0).max(999999999).optional(),
  orderStatus: z
    .enum([
      'pending',
      'packed',
      'sent_to_hub',
      'booked',
      'due',
      'paid_delivered',
      'paid_return',
      'unpaid_return',
      'no_call',
      'received',
      'rejected',
    ])
    .default('pending'),
  returnReason: z.string().trim().max(500).default(''),
  orderDetails: z.string().trim().max(500).default(''),
  notes: z.string().trim().max(1000).default(''),
});

export const customerImportBatchSchema = z.object({
  businessId: z.string().max(128).optional(),
  rows: z.array(customerImportRowSchema).min(1, 'Select at least 1 customer row to import.').max(500),
});

export const settingsSchema = z.object({
  businessName: z.string().trim().min(1, 'Business name is required.').max(140),
  ownerName: z.string().trim().min(1, 'Owner name is required.').max(120),
  currencyCode: z.enum(['BDT', 'USD']),
  lowStockThreshold: z.coerce.number().int().min(0).max(10000),
  usdToBdtRate: z.coerce.number().min(1).max(10000),
  personalMonthlyBudget: z.coerce.number().min(0).max(999999999),
  address: z.string().trim().max(240).default(''),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine((v) => !v || isValidBdPhone(v), {
      message: 'Enter a valid Bangladeshi phone number (+8801XXXXXXXXX) or leave blank.',
    })
    .transform((v) => (v ? normalizeBdPhone(v) : ''))
    .default(''),
});

export const businessProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Business name is required.')
    .max(140, 'Business name must be 140 characters or fewer.'),
});

export const businessPartnerSchema = z
  .object({
    name: z.string().trim().min(1, 'Partner name is required.').max(140),
    phone: z.string().trim().max(40).default(''),
    sharePercent: z.coerce
      .number()
      .min(0, 'Share % cannot be negative.')
      .max(100, 'Share % cannot exceed 100.')
      .default(0),
    investedAmount: z.coerce
      .number()
      .min(0, 'Invested amount cannot be negative.')
      .max(999999999)
      .default(0),
    paidAmount: z.coerce
      .number()
      .min(0, 'Paid amount cannot be negative.')
      .max(999999999)
      .optional(),
    dueAmount: z.coerce
      .number()
      .min(0, 'Due amount cannot be negative.')
      .max(999999999)
      .default(0),
    currency: z.enum(['BDT', 'USD']).default('BDT'),
    notes: z.string().trim().max(1000).default(''),
  })
  .refine(
    (data) => data.paidAmount === undefined || data.paidAmount <= data.investedAmount + 0.01,
    {
      message: 'Paid amount cannot exceed total investment amount.',
      path: ['paidAmount'],
    }
  );

export const personalLoanSchema = z
  .object({
    direction: z.enum(['given', 'taken']),
    personName: z.string().trim().min(1, 'Person name is required.').max(140),
    phone: z.string().trim().max(40).default(''),
    amount: z.coerce
      .number()
      .min(0.01, 'Loan amount must be greater than 0.')
      .max(999999999),
    paidAmount: z.coerce
      .number()
      .min(0, 'Repaid amount cannot be negative.')
      .max(999999999)
      .default(0),
    currency: z.enum(['BDT', 'USD']).default('BDT'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.'),
    dueDate: z
      .string()
      .trim()
      .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD due date format.')
      .default(''),
    notes: z.string().trim().max(1000).default(''),
  })
  .refine((data) => data.paidAmount <= data.amount, {
    message: 'Repaid amount cannot exceed total loan amount.',
    path: ['paidAmount'],
  });

export const pathaoParcelSchema = z.object({
  customerId: z.string().trim().max(128).default(''),
  courierProvider: z.enum(['pathao', 'steadfast', 'redx', 'custom']).default('pathao'),
  courierIntegrationId: z.string().trim().max(128).default(''),
  merchantOrderId: z
    .string()
    .trim()
    .min(1, 'Merchant order ID is required.')
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Order ID can only contain letters, numbers, hyphens, and underscores.'),
  storeId: z.coerce.number().int().min(0).max(99999999).default(0),
  storeName: z.string().trim().max(120).default(''),
  cityId: z.coerce.number().int().min(0).max(99999999).default(0),
  zoneId: z.coerce.number().int().min(0).max(99999999).default(0),
  areaId: z.coerce.number().int().min(0).max(99999999).default(0),
  recipientName: z.string().trim().min(1, 'Customer name is required.').max(140),
  recipientPhone: z
    .string()
    .trim()
    .refine((val) => isValidBdPhone(val), {
      message: 'Enter a valid Bangladeshi phone number (01XXXXXXXXX or +8801XXXXXXXXX).',
    })
    .transform((val) => {
      const normalized = normalizeBdPhone(val);
      return normalized.startsWith('+880') ? normalized.slice(3) : normalized;
    }),
  recipientAddress: z
    .string()
    .trim()
    .min(10, 'Full delivery address (at least 10 characters, including area/thana) is required.')
    .max(300),
  recipientDistrict: z.string().trim().max(80).default('Dhaka'),
  deliveryType: z.union([z.literal(48), z.literal(12)]).default(48),
  itemType: z.union([z.literal(2), z.literal(1)]).default(2),
  itemQuantity: z.coerce.number().int().min(1, 'Quantity must be at least 1.').max(99999).default(1),
  itemWeight: z.coerce
    .number()
    .min(0.1, 'Weight must be at least 0.1 kg.')
    .max(500, 'Weight cannot exceed 500 kg.')
    .default(0.5),
  amountToCollect: z.coerce
    .number()
    .min(0, 'COD amount cannot be negative.')
    .max(999999999)
    .default(0),
  itemDescription: z.string().trim().max(300).default(''),
  specialInstruction: z.string().trim().max(300).default(''),
});

export const courierIntegrationSchema = z.object({
  provider: z.enum(['pathao', 'steadfast', 'redx', 'custom']),
  label: z.string().trim().min(1, 'Account label is required.').max(100),
  businessId: z.string().trim().max(128).default(''),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  environment: z.enum(['production', 'sandbox']).default('production'),
  baseUrl: z.string().trim().max(240).default(''),
  merchantId: z.string().trim().max(100).default(''),
  storeId: z.coerce.number().int().min(0).max(99999999).default(0),
  storeName: z.string().trim().max(120).default(''),
  clientId: z.string().trim().max(200).default(''),
  clientSecret: z.string().trim().max(500).default(''),
  username: z.string().trim().max(200).default(''),
  password: z.string().trim().max(300).default(''),
  apiKey: z.string().trim().max(500).default(''),
  apiSecret: z.string().trim().max(500).default(''),
});

const receiptLineItemSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required.').max(160),
  sku: z.string().trim().max(60).default(''),
  qty: z.coerce.number().min(1, 'Quantity must be at least 1.').max(99999),
  unitPrice: z.coerce.number().min(0).max(999999999),
  total: z.coerce.number().min(0).max(999999999),
});

const receiptTemplateBaseObject = z.object({
  businessName: z.string().trim().max(140).default(''),
  businessTagline: z.string().trim().max(160).default(''),
  businessPhone: z.string().trim().max(40).default(''),
  businessAddress: z.string().trim().max(240).default(''),
  memoTitle: z.string().trim().min(1, 'Memo / Receipt title is required.').max(60),
  logoType: z.enum(['monogram', 'uploaded', 'minimal_text']),
  logoText: z.string().trim().max(8).default('BD'),
  logoDataUrl: z.string().max(80000).default(''),
  logoSize: z
    .string()
    .trim()
    .max(16)
    .refine(isValidLogoSizeValue, 'Choose a valid logo size preset or percentage (60–180%).'),
  logoPosition: z.enum(['left', 'center', 'right']),
  textStyle: z.enum([
    'modern_sans',
    'classic_serif',
    'mono_thermal',
    'editorial_display',
    'compact_grotesk',
    'bangla_clean',
  ]),
  fontSizeScale: z
    .string()
    .trim()
    .max(16)
    .refine(isValidFontSizeValue, 'Choose a valid font scale preset or percentage (75–185%).'),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a valid 6-digit hex accent color.'),
  headerBgColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Choose a valid 6-digit hex header background color.'),
  paperStyle: z.enum([
    'a4_clean',
    'a5_half',
    'pos_thermal',
    'thermal_58mm',
    'sticker_4x6',
    'sticker_3x2',
    'sticker_2x3',
    'dark_luxury',
  ]),
  footerNote: z.string().trim().max(400).default(''),
});

function hasBrandNameOrLogo(data: {
  businessName: string;
  logoType: 'monogram' | 'uploaded' | 'minimal_text';
  logoDataUrl: string;
  logoText: string;
}) {
  const hasName = data.businessName.trim().length > 0;
  const hasUploadedLogo = data.logoType === 'uploaded' && data.logoDataUrl.trim().length > 0;
  const hasMonogram = data.logoType === 'monogram' && data.logoText.trim().length > 0;
  return hasName || hasUploadedLogo || hasMonogram;
}

export const receiptTemplateSchema = receiptTemplateBaseObject.superRefine((data, ctx) => {
  if (!hasBrandNameOrLogo(data)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['businessName'],
      message: 'Business name is required unless a business logo is set.',
    });
  }
});

export const customerReceiptSchema = receiptTemplateBaseObject
  .extend({
    receiptNumber: z
      .string()
      .trim()
      .min(1, 'Receipt number is required.')
      .max(50)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Receipt number can only contain letters, numbers, hyphens, and underscores.'),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.'),
    issueTime: z.string().trim().max(30).default(''),
    status: z.enum(['paid', 'partial', 'cod', 'unpaid']),
    paymentMethod: z.enum([
      'Cash on Delivery',
      'bKash',
      'Nagad',
      'Rocket',
      'Bank Transfer',
      'Cash',
      'Card',
    ]),
    customerName: z.string().trim().min(1, 'Customer name is required.').max(140),
    customerPhone: z
      .string()
      .trim()
      .max(40)
      .refine((v) => !v || isValidBdPhone(v), {
        message: 'Use a valid BD carrier phone (+8801XXXXXXXXX) or leave blank.',
      })
      .transform((v) => (v ? normalizeBdPhone(v) : ''))
      .default(''),
    customerEmail: z.string().trim().max(140).default(''),
    customerAddress: z.string().trim().max(240).default(''),
    customerDistrict: z.string().trim().max(80).default('Dhaka'),
    deliveryZone: z.enum(['inside_dhaka', 'outside_dhaka', 'pickup']),
    courierName: z.string().trim().max(80).default(''),
    items: z.array(receiptLineItemSchema).min(1, 'Add at least 1 item to generate a receipt.').max(30),
    currency: z.enum(['BDT', 'USD']),
    subtotal: z.coerce.number().min(0).max(999999999),
    deliveryCharge: z.coerce.number().min(0).max(999999999),
    discountAmount: z.coerce.number().min(0).max(999999999),
    vatPercent: z.coerce.number().min(0).max(100),
    vatAmount: z.coerce.number().min(0).max(999999999),
    grandTotal: z.coerce.number().min(0).max(999999999),
    paidAmount: z.coerce.number().min(0).max(999999999),
    dueAmount: z.coerce.number().min(0).max(999999999),
    isCourierSticker: z.boolean().optional().default(false),
    pathaoConsignmentId: z.string().trim().max(100).default(''),
    pathaoOrderId: z.string().trim().max(100).default(''),
    recipientZone: z.string().trim().max(80).default(''),
    recipientArea: z.string().trim().max(80).default(''),
    itemQuantity: z.coerce.number().int().min(1).max(99999).default(1),
    itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
  })
  .superRefine((data, ctx) => {
    if (!hasBrandNameOrLogo(data)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['businessName'],
        message: 'Business name is required unless a business logo is set.',
      });
    }
  });

export const userProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'Your name is required.')
    .max(120, 'Name must be 120 characters or fewer.'),
  photoUrl: z.string().max(80000).default(''),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128)
      .regex(/(?=.*[A-Za-z])(?=.*\d)/, 'Password must include at least one letter and one number.'),
    confirmPassword: z.string().min(1, 'Please confirm your new password.').max(128),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword'],
  });

export const resetPasswordWithCodeSchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address.').max(254),
    resetCode: z
      .string()
      .trim()
      .min(4, 'Enter the reset code provided by your admin.')
      .max(32),
    newPassword: z.string().min(6, 'Password must be at least 6 characters.').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your new password.').max(128),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const websiteIntegrationSchema = z.object({
  name: z.string().trim().min(1, 'Website store name is required.').max(120),
  businessId: z.string().trim().max(128).default(''),
  platform: z.enum(['woocommerce', 'shopify', 'custom_webhook']).default('woocommerce'),
  websiteUrl: z
    .string()
    .trim()
    .max(240)
    .refine((v) => !v || /^https?:\/\//i.test(v), 'Website URL must start with http:// or https://')
    .default(''),
  autoApprove: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const websiteOrderWebhookSchema = z.object({
  externalOrderId: z.string().trim().max(120).optional().default(''),
  customerName: z.string().trim().min(1, 'Customer name is required.').max(140),
  phone: z
    .string()
    .trim()
    .refine((val) => isValidBdPhone(val), {
      message: 'Valid BD phone number (+8801XXXXXXXXX or 01XXXXXXXXX) is required.',
    })
    .transform((val) => normalizeBdPhone(val)),
  email: z.string().trim().max(140).optional().default(''),
  address: z.string().trim().max(240).optional().default(''),
  district: z.string().trim().max(80).optional().default('Dhaka'),
  zone: z.string().trim().max(80).optional().default(''),
  area: z.string().trim().max(80).optional().default(''),
  orderDate: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use YYYY-MM-DD order date format.')
    .optional()
    .default(''),
  deliveryCharge: z.coerce.number().min(0).max(999999999).optional().default(0),
  paidAmount: z.coerce.number().min(0).max(999999999).optional().default(0),
  items: z
    .array(
      z.object({
        productId: z.string().trim().max(128).optional().default(''),
        productName: z.string().trim().min(1).max(160),
        productColor: z.string().trim().max(60).optional().default(''),
        productSize: z.string().trim().max(40).optional().default(''),
        quantity: z.coerce.number().min(1).max(99999).default(1),
        unitPrice: z.coerce.number().min(0).max(999999999).default(0),
      })
    )
    .min(1, 'At least one order item is required.')
    .max(30),
  orderDetails: z.string().trim().max(500).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const fraudThresholdSchema = z.object({
  fraudThresholdPercent: z.coerce.number().min(1).max(100),
});

export const phoneCheckSchema = z.object({
  phone: z.string().trim().min(8).max(32),
  businessId: z.string().trim().max(128).optional(),
});

export type ExpenseFormValues = z.infer<typeof expenseSchema>;
export type ExpenseImportRowInput = z.infer<typeof expenseImportRowSchema>;
export type ProductFormValues = z.infer<typeof productSchema>;
export type ProductRestockFormValues = z.infer<typeof productRestockSchema>;
export type CustomerFormValues = z.infer<typeof customerSchema>;
export type BusinessPartnerFormValues = z.infer<typeof businessPartnerSchema>;
export type PersonalLoanFormValues = z.infer<typeof personalLoanSchema>;
export type PathaoParcelFormValues = z.infer<typeof pathaoParcelSchema>;
export type CourierIntegrationFormValues = z.infer<typeof courierIntegrationSchema>;
export type SettingsFormValues = z.infer<typeof settingsSchema>;
export type ReceiptTemplateFormValues = z.infer<typeof receiptTemplateSchema>;
export type CustomerReceiptFormValues = z.infer<typeof customerReceiptSchema>;
export type CustomerImportRowInput = z.infer<typeof customerImportRowSchema>;
export type WebsiteIntegrationFormValues = z.infer<typeof websiteIntegrationSchema>;

