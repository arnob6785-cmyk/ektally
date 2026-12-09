import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  BookmarkCheck,
  Check,
  Clock,
  Download,
  FileDown,
  FilePlus2,
  ImagePlus,
  Loader2,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { ReceiptPreview } from '../components/receipts/ReceiptPreview';
import { Button, Card, Input, Select } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../context/LanguageContext';
import { useMode } from '../context/ModeContext';
import {
  useCustomerReceipts,
  useCustomers,
  useProducts,
  useReceiptTemplate,
  useSettings,
} from '../hooks/useBusinessData';
import { dbService } from '../lib/api/db';
import { processImageAsset } from '../lib/api/storage';
import { downloadReceiptAsPdf, downloadReceiptAsPng } from '../lib/receiptRenderer';
import {
  BD_COURIERS,
  BD_DISTRICTS,
  cn,
  COURIER_PROVIDER_LABELS,
  EKTALLY_LOGO_URL,
  formatMoney,
  generateReceiptNumber,
  getCustomerOrderItems,
  getNowDhakaDateTime,
  isEkTallyLogo,
  isValidBdPhone,
  normalizeBdPhone,
  normalizeCustomerOrderStatus,
  RECEIPT_PAYMENT_METHODS,
} from '../lib/utils';
import {
  CustomerReceiptFormValues,
  customerReceiptSchema,
  receiptTemplateSchema,
} from '../lib/validators/schemas';
import {
  CurrencyCode,
  Customer,
  CustomerReceipt,
  DeliveryZone,
  PathaoParcel,
  ReceiptFontSizeScale,
  ReceiptLineItem,
  ReceiptLogoPosition,
  ReceiptLogoSize,
  ReceiptLogoType,
  ReceiptPaperStyle,
  ReceiptPaymentMethod,
  ReceiptStatus,
  ReceiptTextStyle,
} from '../types';

type StudioTab = 'brand' | 'customer' | 'items';

const PAPER_FORMAT_LABELS: Record<ReceiptPaperStyle, string> = {
  a4_clean: 'A4 Clean Sheet',
  a5_half: 'A5 Half Sheet',
  pos_thermal: 'POS 80mm Thermal',
  thermal_58mm: '58mm Mini Thermal',
  sticker_4x6: '4×6" Shipping Sticker',
  sticker_3x2: '3×2" Box Sticker',
  dark_luxury: 'Dark Sheet (A4)',
};

const TEXT_STYLE_OPTIONS: Array<{ value: ReceiptTextStyle; label: string }> = [
  { value: 'modern_sans', label: 'Modern Sans' },
  { value: 'classic_serif', label: 'Classic Serif' },
  { value: 'mono_thermal', label: 'Monospace Thermal' },
  { value: 'editorial_display', label: 'Editorial Display Serif' },
  { value: 'compact_grotesk', label: 'Compact Grotesk' },
  { value: 'bangla_clean', label: 'Bangla Clean (Noto)' },
];

const ACCENT_PRESETS = [
  { label: 'Emerald Mint', hex: '#16a34a' },
  { label: 'Teal Slate', hex: '#0d9488' },
  { label: 'Royal Blue', hex: '#2563eb' },
  { label: 'Deep Indigo', hex: '#4f46e5' },
  { label: 'Crimson', hex: '#e11d48' },
  { label: 'Amber Gold', hex: '#d97706' },
];

const HEADER_BG_PRESETS = [
  { label: 'Soft Ice', hex: '#f8fafc' },
  { label: 'Pure White', hex: '#ffffff' },
  { label: 'Mint Wash', hex: '#f0fdf4' },
  { label: 'Warm Sand', hex: '#fffbeb' },
  { label: 'Slate Dark', hex: '#121214' },
  { label: 'Midnight', hex: '#09090b' },
];

const MEMO_TITLE_PRESETS = ['Money Receipt', 'Cash Memo', 'Invoice', 'Sales Memo'];

const DEFAULT_FOOTER =
  'Thank you for shopping with us! For returns or exchanges within 3 days, keep this receipt intact.';

function computeTotals(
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

function buildInitialDraft(
  businessName: string,
  businessPhone: string,
  businessAddress: string,
  currency: CurrencyCode
): CustomerReceiptFormValues {
  const items: ReceiptLineItem[] = [
    { name: 'Signature Product', sku: 'BD-ITEM-01', qty: 1, unitPrice: 1250, total: 1250 },
  ];
  const deliveryCharge = 70;
  const totals = computeTotals(items, deliveryCharge, 0, 0, 0);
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
    footerNote: DEFAULT_FOOTER,
    isCourierSticker: false,
    pathaoConsignmentId: '',
    pathaoOrderId: '',
    recipientZone: '',
    recipientArea: '',
    itemQuantity: 1,
    itemWeight: 0.5,
  };
}

export const ReceiptsPage: React.FC = () => {
  const { user, isAuthorized } = useAuth();
  const { t } = useLanguage();
  const { mode, activeBusiness, activeBusinessId, matchesBusiness } = useMode();
  const location = useLocation();
  const { settings } = useSettings(user, isAuthorized);
  const { products: allProducts } = useProducts(user, isAuthorized);
  const { customers: allCustomers } = useCustomers(user, isAuthorized);
  const { template } = useReceiptTemplate(user, isAuthorized);
  const { receipts: allReceipts, loading: receiptsLoading, error: receiptsError } =
    useCustomerReceipts(user, isAuthorized);

  const products = useMemo(
    () => (mode === 'business' ? allProducts.filter((p) => matchesBusiness(p.businessId)) : []),
    [allProducts, mode, matchesBusiness]
  );

  const customers = useMemo(
    () =>
      mode === 'business'
        ? allCustomers.filter((c) => matchesBusiness(c.businessId))
        : [],
    [allCustomers, mode, matchesBusiness]
  );

  const receipts = useMemo(
    () =>
      mode === 'business'
        ? allReceipts.filter((r) => r.businessId !== 'personal_mode' && matchesBusiness(r.businessId))
        : allReceipts.filter((r) => r.businessId === 'personal_mode'),
    [allReceipts, mode, matchesBusiness]
  );

  const [activeTab, setActiveTab] = useState<StudioTab>('brand');
  const [editingReceipt, setEditingReceipt] = useState<CustomerReceipt | undefined>(undefined);
  const [draft, setDraft] = useState<CustomerReceiptFormValues>(() =>
    buildInitialDraft('EkTally', '', 'Dhaka, Bangladesh', 'BDT')
  );
  const [templateHydrated, setTemplateHydrated] = useState(false);

  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [loadedFromCustomerOrder, setLoadedFromCustomerOrder] = useState(false);
  const [pullingPathao, setPullingPathao] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [savingReceipt, setSavingReceipt] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Pre-fill customer, order items & Pathao parcel details if navigated from CustomersPage
  useEffect(() => {
    const stateObj = location.state as {
      customer?: Customer;
      parcel?: PathaoParcel | null;
    } | null;
    const incoming = stateObj?.customer;
    const incomingParcel = stateObj?.parcel || null;
    if (!incoming) return;

    setSelectedCustomerId(incoming.id);
    setLoadedFromCustomerOrder(true);
    setEditingReceipt(undefined);

    setDraft((prev) => {
      const orderItems = getCustomerOrderItems(incoming);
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
        const qty = Math.max(1, Number(incoming.quantity) || 1);
        const rawGross =
          Number(incoming.amountToCollect) || Number(incoming.totalSpent) || 0;
        const deliv = Math.max(0, Number(incoming.deliveryCharge) || 0);
        const netTotal = Math.max(
          0,
          Number(incoming.unitPrice) > 0
            ? Math.round(Number(incoming.unitPrice) * qty * 100) / 100
            : Math.max(0, Math.round((rawGross - deliv) * 100) / 100)
        );
        const unitPrice = Math.round((netTotal / qty) * 100) / 100;
        const fallbackName =
          incoming.orderDetails?.trim() ||
          incoming.productName?.trim() ||
          (incoming.serialNumber ? `Order #${incoming.serialNumber}` : 'Customer Order');
        nextItems = [
          {
            name: fallbackName.slice(0, 160),
            sku: incoming.merchantOrderId || '',
            qty,
            unitPrice,
            total: Math.round(qty * unitPrice * 100) / 100,
          },
        ];
      }

      const nextDeliveryCharge =
        incoming.deliveryCharge !== undefined
          ? Math.max(0, Number(incoming.deliveryCharge) || 0)
          : incomingParcel?.deliveryFee !== undefined
          ? Math.max(0, Number(incomingParcel.deliveryFee) || 0)
          : prev.deliveryCharge;

      const subtotalGuess = nextItems.reduce((sum, it) => sum + it.total, 0);
      const roughTotal = Math.max(
        0,
        subtotalGuess + nextDeliveryCharge - prev.discountAmount
      );
      const normalizedIncomingStatus = normalizeCustomerOrderStatus(incoming.orderStatus);
      const hasPaidOrDueMeta =
        incoming.paidAmount !== undefined ||
        incoming.dueAmount !== undefined ||
        normalizedIncomingStatus === 'paid_delivered' ||
        normalizedIncomingStatus === 'due';
      const resolvedIncomingPaid = hasPaidOrDueMeta
        ? incoming.paidAmount !== undefined
          ? Math.max(0, Number(incoming.paidAmount) || 0)
          : normalizedIncomingStatus === 'paid_delivered'
          ? roughTotal
          : 0
        : 0;

      const totals = computeTotals(
        nextItems,
        nextDeliveryCharge,
        prev.discountAmount,
        prev.vatPercent,
        resolvedIncomingPaid
      );
      const mappedPayment: ReceiptPaymentMethod =
        incoming.numberOption === 'bKash' ||
        incoming.numberOption === 'Nagad' ||
        incoming.numberOption === 'Rocket'
          ? incoming.numberOption
          : resolvedIncomingPaid >= totals.grandTotal && totals.grandTotal > 0
          ? 'Cash'
          : 'Cash on Delivery';

      const district = (incoming.district || 'Dhaka').trim() || 'Dhaka';
      const isDhaka =
        district.toLowerCase() === 'dhaka' || district.toLowerCase() === 'savar';
      const totalQty =
        incomingParcel?.itemQuantity ||
        nextItems.reduce((sum, it) => sum + (Number(it.qty) || 1), 0) ||
        1;
      const courierLabel = incomingParcel
        ? COURIER_PROVIDER_LABELS[incomingParcel.courierProvider || 'pathao'] ||
          'Pathao Courier'
        : prev.courierName || 'Pathao Courier';

      const cleanPhone = incoming.phone
        ? isValidBdPhone(incoming.phone)
          ? normalizeBdPhone(incoming.phone)
          : incoming.phone.trim()
        : '';

      return {
        ...prev,
        receiptNumber: incoming.serialNumber
          ? `SL-${String(incoming.serialNumber).padStart(4, '0')}`
          : generateReceiptNumber(),
        customerName: incoming.name || 'Customer',
        customerPhone: cleanPhone,
        customerEmail: incoming.email || '',
        customerDistrict: district,
        customerAddress: incoming.address || '',
        deliveryZone: isDhaka ? 'inside_dhaka' : 'outside_dhaka',
        courierName: courierLabel || 'Pathao Courier',
        paymentMethod: mappedPayment,
        deliveryCharge: nextDeliveryCharge,
        paidAmount: resolvedIncomingPaid,
        items: nextItems,
        subtotal: totals.subtotal,
        vatAmount: totals.vatAmount,
        grandTotal: totals.grandTotal,
        dueAmount: totals.dueAmount,
        status:
          totals.dueAmount <= 0.001 && totals.grandTotal > 0
            ? 'paid'
            : resolvedIncomingPaid > 0
            ? 'partial'
            : 'cod',
        pathaoConsignmentId: incomingParcel?.consignmentId || '',
        pathaoOrderId:
          incomingParcel?.merchantOrderId ||
          incoming.merchantOrderId ||
          (incoming.serialNumber ? `SL-${incoming.serialNumber}` : ''),
        recipientZone:
          incoming.zone ||
          (incomingParcel?.zoneId ? `Zone ${incomingParcel.zoneId}` : ''),
        recipientArea:
          incoming.area ||
          (incomingParcel?.areaId ? `Area ${incomingParcel.areaId}` : ''),
        itemQuantity: totalQty,
        itemWeight: incomingParcel?.itemWeight || incoming.itemWeight || 0.5,
      };
    });
    setActiveTab('customer');
    setFeedback({
      type: 'success',
      text: `Loaded order details for ${incoming.name}. Preview ready for PDF, PNG, or Shipping Sticker print.`,
    });
  }, [location.state]);

  // Hydrate business settings & saved brand template once on initial load
  useEffect(() => {
    if (templateHydrated || editingReceipt) return;
    if (template) {
      setDraft((prev) => ({
        ...prev,
        businessName: template.businessName,
        businessTagline: template.businessTagline,
        businessPhone: template.businessPhone,
        businessAddress: template.businessAddress,
        memoTitle: template.memoTitle || prev.memoTitle,
        logoType: template.logoType,
        logoText: template.logoText,
        logoDataUrl: template.logoDataUrl,
        logoSize: template.logoSize || prev.logoSize,
        logoPosition: template.logoPosition || prev.logoPosition,
        textStyle: template.textStyle,
        fontSizeScale: template.fontSizeScale || prev.fontSizeScale,
        accentColor: template.accentColor,
        headerBgColor: template.headerBgColor || prev.headerBgColor,
        paperStyle: template.paperStyle,
        footerNote: template.footerNote,
      }));
      setTemplateHydrated(true);
    } else if (settings) {
      setDraft((prev) => ({
        ...prev,
        businessName: activeBusiness?.name || settings.businessName || prev.businessName,
        businessPhone: settings.phone || prev.businessPhone,
        businessAddress: settings.address || prev.businessAddress,
        logoText: ((activeBusiness?.name || settings.businessName) || 'BD').slice(0, 2).toUpperCase(),
        currency: settings.currencyCode || prev.currency,
      }));
      setTemplateHydrated(true);
    }
  }, [template, settings, templateHydrated, editingReceipt, activeBusiness]);

  // Reset stale editing/selection state when switching workspace mode or business
  useEffect(() => {
    setEditingReceipt(undefined);
    setSelectedCustomerId('');
    setSelectedProductId('');
    setConfirmDeleteId(null);
  }, [mode, activeBusinessId]);

  // Keep draft businessName synced when user switches active business (for fresh/new receipts)
  useEffect(() => {
    if (!activeBusiness?.name || editingReceipt) return;
    setDraft((prev) => ({
      ...prev,
      businessName: activeBusiness.name,
      logoText:
        prev.logoType === 'monogram' && (!prev.logoText || prev.logoText === 'BD' || prev.logoText === 'ET')
          ? activeBusiness.name.slice(0, 2).toUpperCase()
          : prev.logoText,
    }));
  }, [activeBusiness?.id, activeBusiness?.name, editingReceipt]);

  const updateDraftWithTotals = (
    updater: (prev: CustomerReceiptFormValues) => CustomerReceiptFormValues
  ) => {
    setDraft((prev) => {
      const next = updater(prev);
      const totals = computeTotals(
        next.items,
        next.deliveryCharge,
        next.discountAmount,
        next.vatPercent,
        next.paidAmount
      );
      return {
        ...next,
        ...totals,
      };
    });
  };

  const handleSelectSavedCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    setLoadedFromCustomerOrder(false);
    if (!custId) return;
    const cust = customers.find((c) => c.id === custId);
    if (!cust) return;
    const isDhaka =
      cust.district.toLowerCase() === 'dhaka' || cust.district.toLowerCase() === 'savar';
    const zone: DeliveryZone = isDhaka ? 'inside_dhaka' : 'outside_dhaka';
    const charge =
      cust.deliveryCharge !== undefined && cust.deliveryCharge > 0
        ? cust.deliveryCharge
        : isDhaka
        ? 70
        : 130;

    const custItems = getCustomerOrderItems(cust);
    let mappedItems: ReceiptLineItem[];
    if (custItems.length > 0) {
      mappedItems = custItems.map((it) => {
        const label = it.productSize?.trim()
          ? `${it.productName?.trim() || 'Product'} (${it.productSize.trim()})`
          : it.productName?.trim() || 'Product';
        const qty = Math.max(1, it.quantity || 1);
        const unitPrice = Math.max(0, it.unitPrice || 0);
        return {
          name: label.slice(0, 160),
          sku: '',
          qty,
          unitPrice,
          total: Math.round(qty * unitPrice * 100) / 100,
        };
      });
    } else {
      const qty = Math.max(1, Number(cust.quantity) || 1);
      const rawGross = Number(cust.amountToCollect) || Number(cust.totalSpent) || 0;
      const netTotal = Math.max(
        0,
        Number(cust.unitPrice) > 0
          ? Math.round(Number(cust.unitPrice) * qty * 100) / 100
          : Math.max(0, Math.round((rawGross - charge) * 100) / 100)
      );
      const unitPrice = Math.round((netTotal / qty) * 100) / 100;
      mappedItems = [
        {
          name: (cust.orderDetails?.trim() || cust.productName?.trim() || 'Customer Order').slice(
            0,
            160
          ),
          sku: cust.merchantOrderId || '',
          qty,
          unitPrice,
          total: Math.round(qty * unitPrice * 100) / 100,
        },
      ];
    }

    const totalQty = mappedItems.reduce((sum, it) => sum + (Number(it.qty) || 1), 0) || 1;
    updateDraftWithTotals((prev) => ({
      ...prev,
      customerName: cust.name,
      customerPhone: cust.phone,
      customerEmail: cust.email,
      customerDistrict: cust.district || 'Dhaka',
      customerAddress: cust.address,
      deliveryZone: zone,
      deliveryCharge: charge,
      items: mappedItems,
      recipientZone: cust.zone || prev.recipientZone,
      recipientArea: cust.area || prev.recipientArea,
      pathaoOrderId: cust.merchantOrderId || (cust.serialNumber ? `SL-${cust.serialNumber}` : prev.pathaoOrderId),
      itemQuantity: totalQty,
      itemWeight: cust.itemWeight || prev.itemWeight || 0.5,
    }));
  };

  const handleDeliveryZoneChange = (zone: DeliveryZone) => {
    const defaultCharge = zone === 'inside_dhaka' ? 70 : zone === 'outside_dhaka' ? 130 : 0;
    updateDraftWithTotals((prev) => ({
      ...prev,
      deliveryZone: zone,
      deliveryCharge: defaultCharge,
      courierName:
        zone === 'pickup'
          ? 'Store Pickup / Rider'
          : prev.courierName === 'Store Pickup / Rider'
          ? 'Steadfast Courier'
          : prev.courierName,
    }));
  };

  const handleLogoUpload = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    setUploadingLogo(true);
    setFeedback(null);
    try {
      const processed = await processImageAsset(files[0]);
      setDraft((prev) => ({
        ...prev,
        logoType: 'uploaded',
        logoDataUrl: processed.thumbDataUrl,
      }));
      setFeedback({ type: 'success', text: 'Custom logo uploaded and applied to preview.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process logo file.',
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleItemChange = (
    index: number,
    field: keyof ReceiptLineItem,
    value: string | number
  ) => {
    updateDraftWithTotals((prev) => {
      const updated = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const nextItem = { ...item, [field]: value };
        const qty = Math.max(1, Number(nextItem.qty) || 1);
        const price = Math.max(0, Number(nextItem.unitPrice) || 0);
        nextItem.total = Math.round(qty * price * 100) / 100;
        return nextItem;
      });
      return { ...prev, items: updated };
    });
  };

  const handleAddBlankItem = () => {
    if (draft.items.length >= 30) {
      setFeedback({ type: 'error', text: 'Maximum 30 line items allowed per receipt.' });
      return;
    }
    updateDraftWithTotals((prev) => ({
      ...prev,
      items: [...prev.items, { name: '', sku: '', qty: 1, unitPrice: 0, total: 0 }],
    }));
  };

  const handleAddProductItem = () => {
    if (!selectedProductId) return;
    const prod = products.find((p) => p.id === selectedProductId);
    if (!prod) return;
    if (draft.items.length >= 30) {
      setFeedback({ type: 'error', text: 'Maximum 30 line items allowed per receipt.' });
      return;
    }
    updateDraftWithTotals((prev) => {
      const hasOnlyEmptyRow =
        prev.items.length === 1 && !prev.items[0].name.trim() && prev.items[0].unitPrice === 0;
      const newItem: ReceiptLineItem = {
        name: prod.name,
        sku: prod.sku,
        qty: 1,
        unitPrice: prod.sellingPrice,
        total: prod.sellingPrice,
      };
      return {
        ...prev,
        items: hasOnlyEmptyRow ? [newItem] : [...prev.items, newItem],
      };
    });
    setSelectedProductId('');
  };

  const handleRemoveItem = (index: number) => {
    if (draft.items.length <= 1) return;
    updateDraftWithTotals((prev) => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index),
    }));
  };

  const handleMarkPaidInFull = () => {
    updateDraftWithTotals((prev) => ({
      ...prev,
      status: 'paid',
      paidAmount: prev.grandTotal,
    }));
  };

  const handleSaveTemplate = async () => {
    if (!user) return;
    setFeedback(null);
    const parsed = receiptTemplateSchema.safeParse(draft);
    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message || 'Check your brand template fields.',
      });
      return;
    }
    setSavingTemplate(true);
    try {
      await dbService.saveReceiptTemplate(user, parsed.data, Boolean(template));
      setFeedback({
        type: 'success',
        text: 'Brand style, logo, colors, and footer saved as default template.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save brand template.',
      });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handlePullPathaoInfo = async () => {
    if (!user) return;
    const consignmentId = draft.pathaoConsignmentId.trim();
    const merchantOrderId = draft.pathaoOrderId.trim();
    const customerId = selectedCustomerId || undefined;
    if (!consignmentId && !merchantOrderId && !customerId) {
      setFeedback({
        type: 'error',
        text: 'Enter a Pathao Consignment ID or Order ID (or select a customer) first.',
      });
      return;
    }

    setPullingPathao(true);
    setFeedback(null);
    try {
      const info = await dbService.lookupCourierParcel({
        consignmentId: consignmentId || undefined,
        merchantOrderId: merchantOrderId || undefined,
        customerId,
      });

      setDraft((prev) => {
        const nextDelivery =
          info.deliveryFee > 0 ? info.deliveryFee : prev.deliveryCharge;
        const targetTotal =
          info.amountToCollect > 0 ? info.amountToCollect : prev.grandTotal;
        const productSubtotal = Math.max(
          0,
          Math.round((targetTotal - nextDelivery + prev.discountAmount) * 100) / 100
        );
        const qty = Math.max(1, info.itemQuantity || prev.itemQuantity || 1);
        const shouldReplaceDemoItem =
          prev.items.length === 1 &&
          prev.items[0].name === 'Signature Product' &&
          prev.items[0].sku === 'BD-ITEM-01';
        const nextItems =
          shouldReplaceDemoItem && productSubtotal > 0
            ? [
                {
                  name: 'Pathao Parcel Order',
                  sku: info.merchantOrderId || '',
                  qty,
                  unitPrice: Math.round((productSubtotal / qty) * 100) / 100,
                  total: productSubtotal,
                },
              ]
            : prev.items;
        const totals = computeTotals(
          nextItems,
          nextDelivery,
          prev.discountAmount,
          prev.vatPercent,
          prev.paidAmount
        );
        const cleanPhone = info.recipientPhone
          ? isValidBdPhone(info.recipientPhone)
            ? normalizeBdPhone(info.recipientPhone)
            : prev.customerPhone
          : prev.customerPhone;
        const isDhaka = (info.recipientDistrict || 'Dhaka').toLowerCase() === 'dhaka';

        return {
          ...prev,
          customerName: info.recipientName || prev.customerName,
          customerPhone: cleanPhone,
          customerAddress: info.recipientAddress || prev.customerAddress,
          customerDistrict: info.recipientDistrict || prev.customerDistrict,
          deliveryZone: isDhaka ? 'inside_dhaka' : 'outside_dhaka',
          courierName: info.courierName || 'Pathao Courier',
          pathaoConsignmentId: info.consignmentId || prev.pathaoConsignmentId,
          pathaoOrderId: info.merchantOrderId || prev.pathaoOrderId,
          recipientZone: info.recipientZone || prev.recipientZone,
          recipientArea: info.recipientArea || prev.recipientArea,
          itemQuantity: qty,
          itemWeight: info.itemWeight || prev.itemWeight || 0.5,
          deliveryCharge: nextDelivery,
          items: nextItems,
          ...totals,
        };
      });

      setFeedback({
        type: 'success',
        text: `Extracted Pathao info (${info.consignmentId || info.merchantOrderId}) for ${info.recipientName || 'recipient'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to extract parcel info from Pathao.',
      });
    } finally {
      setPullingPathao(false);
    }
  };

  const handleSaveReceipt = async () => {
    if (!user) return;
    setFeedback(null);
    const parsed = customerReceiptSchema.safeParse(draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFeedback({
        type: 'error',
        text: issue?.message || 'Please complete all required receipt fields.',
      });
      if (
        issue?.path[0] === 'customerName' ||
        issue?.path[0] === 'customerPhone' ||
        issue?.path[0] === 'receiptNumber'
      ) {
        setActiveTab('customer');
      } else if (issue?.path[0] === 'items') {
        setActiveTab('items');
      }
      return;
    }

    setSavingReceipt(true);
    try {
      await dbService.saveCustomerReceipt(
        user,
        parsed.data,
        editingReceipt,
        mode,
        mode === 'business'
          ? editingReceipt && editingReceipt.businessId !== 'personal_mode'
            ? editingReceipt.businessId
            : activeBusinessId
          : 'personal_mode'
      );
      if (!editingReceipt && selectedCustomerId && !loadedFromCustomerOrder) {
        const matchedCustomer = customers.find((c) => c.id === selectedCustomerId);
        if (matchedCustomer) {
          const netProductRevenue = Math.max(
            0,
            Math.round(
              ((Number(parsed.data.subtotal) || 0) - (Number(parsed.data.discountAmount) || 0)) *
                100
            ) / 100
          );
          await dbService.incrementCustomerOrderMetrics(
            matchedCustomer,
            netProductRevenue,
            parsed.data.issueDate
          );
        }
      }
      setFeedback({
        type: 'success',
        text: editingReceipt
          ? `Updated receipt ${parsed.data.receiptNumber}.`
          : `Saved receipt ${parsed.data.receiptNumber} to private history.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save receipt.',
      });
    } finally {
      setSavingReceipt(false);
    }
  };

  const buildDownloadableDraft = () =>
    customerReceiptSchema.safeParse({
      ...draft,
      customerName: draft.customerName.trim() || 'Walk-in Customer',
      customerPhone:
        draft.customerPhone && isValidBdPhone(draft.customerPhone)
          ? normalizeBdPhone(draft.customerPhone)
          : '',
    });

  const handleDownloadPng = async () => {
    setFeedback(null);
    const parsed = buildDownloadableDraft();
    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message || 'Verify receipt items before downloading.',
      });
      return;
    }
    setDownloadingPng(true);
    try {
      await downloadReceiptAsPng(parsed.data);
      setFeedback({
        type: 'success',
        text: `Downloaded ${parsed.data.receiptNumber}.png`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to export PNG receipt.',
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleDownloadPdf = async () => {
    setFeedback(null);
    const parsed = buildDownloadableDraft();
    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message || 'Verify receipt items before downloading.',
      });
      return;
    }
    setDownloadingPdf(true);
    try {
      await downloadReceiptAsPdf(parsed.data);
      setFeedback({
        type: 'success',
        text: `Downloaded ${parsed.data.receiptNumber}.pdf`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to export PDF receipt.',
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadSavedReceipt = async (
    saved: CustomerReceipt,
    format: 'pdf' | 'png'
  ) => {
    setFeedback(null);
    const normalized: CustomerReceiptFormValues = {
      ...saved,
      issueTime: saved.issueTime || '',
      memoTitle: saved.memoTitle || 'Money Receipt',
      logoSize: saved.logoSize || 'md',
      logoPosition: saved.logoPosition || 'left',
      fontSizeScale: saved.fontSizeScale || 'md',
      headerBgColor: saved.headerBgColor || '#f8fafc',
      isCourierSticker: saved.isCourierSticker ?? false,
      pathaoConsignmentId: saved.pathaoConsignmentId || '',
      pathaoOrderId: saved.pathaoOrderId || '',
      recipientZone: saved.recipientZone || '',
      recipientArea: saved.recipientArea || '',
      itemQuantity: saved.itemQuantity || 1,
      itemWeight: saved.itemWeight || 0.5,
      items:
        saved.items.length > 0
          ? saved.items
          : [{ name: 'Item', sku: '', qty: 1, unitPrice: 0, total: 0 }],
    };
    if (format === 'pdf') setDownloadingPdf(true);
    else setDownloadingPng(true);
    try {
      if (format === 'pdf') {
        await downloadReceiptAsPdf(normalized);
      } else {
        await downloadReceiptAsPng(normalized);
      }
      setFeedback({
        type: 'success',
        text: `Downloaded ${normalized.receiptNumber}.${format}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : `Unable to export ${format.toUpperCase()} receipt.`,
      });
    } finally {
      if (format === 'pdf') setDownloadingPdf(false);
      else setDownloadingPng(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleNewReceipt = () => {
    setEditingReceipt(undefined);
    setSelectedCustomerId('');
    setLoadedFromCustomerOrder(false);
    setFeedback(null);
    const { date, time } = getNowDhakaDateTime();
    setDraft((prev) => {
      const resetItems: ReceiptLineItem[] = [
        { name: 'Signature Product', sku: 'BD-ITEM-01', qty: 1, unitPrice: 1250, total: 1250 },
      ];
      const totals = computeTotals(resetItems, 70, 0, 0, 0);
      return {
        ...prev,
        receiptNumber: generateReceiptNumber(),
        issueDate: date,
        issueTime: time,
        status: 'cod',
        paymentMethod: 'Cash on Delivery',
        customerName: '',
        customerPhone: '',
        customerEmail: '',
        customerAddress: '',
        customerDistrict: 'Dhaka',
        deliveryZone: 'inside_dhaka',
        courierName: 'Pathao Courier',
        items: resetItems,
        deliveryCharge: 70,
        discountAmount: 0,
        vatPercent: 0,
        paidAmount: 0,
        pathaoConsignmentId: '',
        pathaoOrderId: '',
        recipientZone: '',
        recipientArea: '',
        itemQuantity: 1,
        itemWeight: 0.5,
        ...totals,
      };
    });
  };

  const handleLoadSavedReceipt = (saved: CustomerReceipt) => {
    setEditingReceipt(saved);
    setLoadedFromCustomerOrder(false);
    setFeedback({
      type: 'success',
      text: `Loaded receipt ${saved.receiptNumber} for editing or download.`,
    });
    setDraft({
      receiptNumber: saved.receiptNumber,
      issueDate: saved.issueDate,
      issueTime: saved.issueTime || '',
      memoTitle: saved.memoTitle || 'Money Receipt',
      status: saved.status,
      paymentMethod: saved.paymentMethod,
      businessName: saved.businessName,
      businessTagline: saved.businessTagline,
      businessPhone: saved.businessPhone,
      businessAddress: saved.businessAddress,
      logoType: saved.logoType,
      logoText: saved.logoText,
      logoDataUrl: saved.logoDataUrl,
      logoSize: saved.logoSize || 'md',
      logoPosition: saved.logoPosition || 'left',
      textStyle: saved.textStyle,
      fontSizeScale: saved.fontSizeScale || 'md',
      accentColor: saved.accentColor,
      headerBgColor: saved.headerBgColor || '#f8fafc',
      paperStyle: saved.paperStyle,
      customerName: saved.customerName,
      customerPhone: saved.customerPhone,
      customerEmail: saved.customerEmail,
      customerAddress: saved.customerAddress,
      customerDistrict: saved.customerDistrict,
      deliveryZone: saved.deliveryZone,
      courierName: saved.courierName,
      items:
        saved.items.length > 0
          ? saved.items
          : [{ name: 'Item', sku: '', qty: 1, unitPrice: 0, total: 0 }],
      currency: saved.currency,
      subtotal: saved.subtotal,
      deliveryCharge: saved.deliveryCharge,
      discountAmount: saved.discountAmount,
      vatPercent: saved.vatPercent,
      vatAmount: saved.vatAmount,
      grandTotal: saved.grandTotal,
      paidAmount: saved.paidAmount,
      dueAmount: saved.dueAmount,
      footerNote: saved.footerNote,
      isCourierSticker: saved.isCourierSticker ?? false,
      pathaoConsignmentId: saved.pathaoConsignmentId || '',
      pathaoOrderId: saved.pathaoOrderId || '',
      recipientZone: saved.recipientZone || '',
      recipientArea: saved.recipientArea || '',
      itemQuantity: saved.itemQuantity || 1,
      itemWeight: saved.itemWeight || 0.5,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSaved = async (receipt: CustomerReceipt) => {
    if (!user) return;
    try {
      await dbService.deleteCustomerReceipt(user, receipt, mode);
      if (editingReceipt?.id === receipt.id) {
        setEditingReceipt(undefined);
      }
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: `Deleted receipt ${receipt.receiptNumber}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete receipt.',
      });
    }
  };

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return receipts;
    return receipts.filter(
      (r) =>
        r.receiptNumber.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.customerPhone.toLowerCase().includes(q) ||
        r.customerDistrict.toLowerCase().includes(q) ||
        r.courierName.toLowerCase().includes(q)
    );
  }, [receipts, searchQuery]);

  return (
    <DashboardShell
      businessName={activeBusiness?.name || settings?.businessName || 'EkTally'}
      headerAction={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            className="flex-1 min-w-[90px] md:flex-none min-h-[40px] md:min-h-0"
            onClick={handlePrint}
            disabled={downloadingPng || downloadingPdf}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t.receipts.print}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="flex-1 min-w-[82px] md:flex-none min-h-[40px] md:min-h-0"
            onClick={handleDownloadPng}
            disabled={downloadingPng || downloadingPdf}
          >
            {downloadingPng ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#4ade80]" />
            )}
            <span>PNG</span>
          </Button>
          <Button
            size="sm"
            className="flex-1 min-w-[130px] md:flex-none min-h-[40px] md:min-h-0"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf || downloadingPng}
          >
            {downloadingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>{t.receipts.downloadPdf}</span>
          </Button>
        </div>
      }
    >
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:px-8 space-y-5 sm:space-y-6">
        {/* Studio Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 no-print">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-100">
              BD Receipt &amp; Memo Studio
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Customize logo size &amp; position, header background, memo title, typography, BD delivery, and export PDF or PNG.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[40px] sm:min-h-0"
              onClick={handleNewReceipt}
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              {t.receipts.newBlankReceipt}
            </Button>
            <Button
              size="sm"
              className="min-h-[40px] sm:min-h-0"
              onClick={handleSaveReceipt}
              disabled={savingReceipt}
            >
              {savingReceipt ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {editingReceipt ? 'Update Saved' : 'Save Receipt'}
            </Button>
          </div>
        </div>

        {feedback && (
          <div
            className={cn(
              'px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 no-print',
              feedback.type === 'success'
                ? 'bg-[#22c55e]/10 border-[#22c55e]/30 text-[#4ade80]'
                : 'bg-red-500/10 border-red-500/30 text-red-400'
            )}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-zinc-400 hover:text-zinc-100 cursor-pointer text-xs shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Split Studio: Editor + Live Preview */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Editor Column */}
          <Card className="xl:col-span-5 p-4 sm:p-5 space-y-5 no-print">
            {/* Segmented Tab Bar */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#09090b] border border-[#27272a] rounded-lg">
              {(
                [
                  { id: 'brand', label: t.receipts.brandStyleTab },
                  { id: 'customer', label: t.receipts.customerTab },
                  { id: 'items', label: t.receipts.itemsTotalsTab },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'min-h-[40px] sm:min-h-0 py-2 px-1.5 sm:px-2.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer text-center leading-tight',
                    activeTab === tab.id
                      ? 'bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 border border-transparent'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: BRAND & STYLE */}
            {activeTab === 'brand' && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-300">
                    Memo / Document Title
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {MEMO_TITLE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, memoTitle: preset }))}
                        className={cn(
                          'px-2.5 py-1.5 sm:py-1 rounded-md border text-[11px] font-medium cursor-pointer',
                          draft.memoTitle === preset
                            ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#4ade80]'
                            : 'bg-zinc-50 dark:bg-[#09090b] border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                        )}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    maxLength={60}
                    value={draft.memoTitle}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, memoTitle: e.target.value }))
                    }
                    placeholder="Money Receipt"
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-300">Logo Type</label>
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    {(
                      [
                        { id: 'monogram', label: 'Monogram' },
                        { id: 'uploaded', label: 'Custom Image' },
                        { id: 'minimal_text', label: 'Text Only' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            logoType: opt.id as ReceiptLogoType,
                          }))
                        }
                        className={cn(
                          'px-1.5 sm:px-2.5 min-h-[40px] sm:min-h-0 py-2 rounded-lg border text-[11px] sm:text-xs font-medium transition-colors cursor-pointer leading-tight text-center',
                          draft.logoType === opt.id
                            ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#4ade80]'
                            : 'bg-zinc-50 dark:bg-[#09090b] border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {draft.logoType === 'monogram' && (
                  <Input
                    label="Monogram Initials (max 8 chars)"
                    maxLength={8}
                    value={draft.logoText}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, logoText: e.target.value }))
                    }
                    placeholder="BD"
                  />
                )}

                {draft.logoType === 'uploaded' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-zinc-300">
                      Brand Logo Image
                    </label>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleLogoUpload(e.target.files)}
                    />
                    <div className="flex items-center gap-3 p-3 bg-[#09090b] border border-[#27272a] rounded-lg">
                      {draft.logoDataUrl ? (
                        <img
                          src={isEkTallyLogo(draft.logoDataUrl) ? EKTALLY_LOGO_URL : draft.logoDataUrl}
                          alt="Uploaded brand logo"
                          className={cn(
                            'h-11 rounded-md border border-[#27272a] shrink-0',
                            isEkTallyLogo(draft.logoDataUrl)
                              ? 'w-auto max-w-[130px] object-contain bg-[#121214] px-2.5 py-1.5'
                              : 'w-11 object-cover'
                          )}
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-md bg-[#18181b] border border-dashed border-[#27272a] flex items-center justify-center text-zinc-500 shrink-0">
                          <ImagePlus className="w-4 h-4" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="min-h-[40px] sm:min-h-0"
                          onClick={() => logoInputRef.current?.click()}
                          disabled={uploadingLogo}
                        >
                          {uploadingLogo ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5" />
                          )}
                          {draft.logoDataUrl ? 'Replace Logo' : 'Upload Logo'}
                        </Button>
                        {!isEkTallyLogo(draft.logoDataUrl) && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[40px] sm:min-h-0"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                logoType: 'uploaded',
                                logoDataUrl: EKTALLY_LOGO_URL,
                              }))
                            }
                          >
                            Use EkTally Logo
                          </Button>
                        )}
                        {draft.logoDataUrl && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="min-h-[40px] sm:min-h-0"
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, logoDataUrl: '' }))
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Logo Size"
                    value={draft.logoSize}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        logoSize: e.target.value as ReceiptLogoSize,
                      }))
                    }
                  >
                    <option value="sm">Small (Compact)</option>
                    <option value="md">Medium (Standard)</option>
                    <option value="lg">Large (Prominent)</option>
                  </Select>

                  <Select
                    label="Logo Position"
                    value={draft.logoPosition}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        logoPosition: e.target.value as ReceiptLogoPosition,
                      }))
                    }
                  >
                    <option value="left">Left Aligned</option>
                    <option value="center">Centered Header</option>
                  </Select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Select
                    label="Typography (6 Fonts)"
                    value={draft.textStyle}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        textStyle: e.target.value as ReceiptTextStyle,
                      }))
                    }
                  >
                    {TEXT_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>

                  <Select
                    label="Font Scale"
                    value={draft.fontSizeScale}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        fontSizeScale: e.target.value as ReceiptFontSizeScale,
                      }))
                    }
                  >
                    <option value="sm">Compact</option>
                    <option value="md">Standard</option>
                    <option value="lg">Large</option>
                  </Select>

                  <Select
                    label="Paper / Sticker Format"
                    value={draft.paperStyle}
                    onChange={(e) => {
                      const paper = e.target.value as ReceiptPaperStyle;
                      const isStickerSize =
                        paper === 'sticker_4x6' || paper === 'sticker_3x2';
                      setDraft((prev) => ({
                        ...prev,
                        paperStyle: paper,
                        isCourierSticker: isStickerSize ? true : prev.isCourierSticker,
                        headerBgColor:
                          paper === 'dark_luxury' && prev.headerBgColor === '#f8fafc'
                            ? '#121214'
                            : paper !== 'dark_luxury' && prev.headerBgColor === '#121214'
                            ? '#f8fafc'
                            : prev.headerBgColor,
                      }));
                    }}
                  >
                    {(Object.entries(PAPER_FORMAT_LABELS) as Array<[ReceiptPaperStyle, string]>).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      )
                    )}
                  </Select>
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#09090b] border border-[#27272a] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.isCourierSticker)}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        isCourierSticker: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-[#22c55e] focus:ring-[#22c55e]"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#4ade80]" />
                      Shipping Box Sticker Layout (Barcode + Pathao IDs + COD)
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Prints a high-contrast courier box label on 4×6", 3×2", 80mm/58mm thermal, A5, or A4.
                    </p>
                  </div>
                </label>

                {/* Accent Color */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">
                    Primary Brand Accent Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((preset) => {
                      const active =
                        draft.accentColor.toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.label}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, accentColor: preset.hex }))
                          }
                          className={cn(
                            'w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer transition-transform hover:scale-105',
                            active ? 'border-white ring-2 ring-white/30' : 'border-zinc-700'
                          )}
                          style={{ backgroundColor: preset.hex }}
                        >
                          {active && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      );
                    })}

                    <label className="flex items-center gap-2 px-2.5 py-1 bg-[#09090b] border border-[#27272a] rounded-lg cursor-pointer">
                      <input
                        type="color"
                        value={
                          /^#[0-9a-fA-F]{6}$/.test(draft.accentColor)
                            ? draft.accentColor
                            : '#16a34a'
                        }
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, accentColor: e.target.value }))
                        }
                        className="w-5 h-5 bg-transparent border-0 cursor-pointer p-0"
                      />
                      <span className="text-xs font-mono text-zinc-300 uppercase">
                        {draft.accentColor}
                      </span>
                    </label>
                  </div>
                </div>

                {/* Header Background Color */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">
                    Header Background Tint
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {HEADER_BG_PRESETS.map((preset) => {
                      const active =
                        draft.headerBgColor.toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.label}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, headerBgColor: preset.hex }))
                          }
                          className={cn(
                            'w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer transition-transform hover:scale-105',
                            active ? 'border-[#22c55e] ring-2 ring-[#22c55e]/40' : 'border-zinc-600'
                          )}
                          style={{ backgroundColor: preset.hex }}
                        >
                          {active && (
                            <Check
                              className={cn(
                                'w-3.5 h-3.5',
                                preset.hex === '#09090b' || preset.hex === '#121214'
                                  ? 'text-white'
                                  : 'text-zinc-900'
                              )}
                            />
                          )}
                        </button>
                      );
                    })}

                    <label className="flex items-center gap-2 px-2.5 py-1 bg-[#09090b] border border-[#27272a] rounded-lg cursor-pointer">
                      <input
                        type="color"
                        value={
                          /^#[0-9a-fA-F]{6}$/.test(draft.headerBgColor)
                            ? draft.headerBgColor
                            : '#f8fafc'
                        }
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, headerBgColor: e.target.value }))
                        }
                        className="w-5 h-5 bg-transparent border-0 cursor-pointer p-0"
                      />
                      <span className="text-xs font-mono text-zinc-300 uppercase">
                        {draft.headerBgColor}
                      </span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Business Name *"
                    maxLength={140}
                    value={draft.businessName}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, businessName: e.target.value }))
                    }
                  />
                  <Input
                    label="Tagline / Subtitle"
                    maxLength={160}
                    value={draft.businessTagline}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, businessTagline: e.target.value }))
                    }
                    placeholder="Dhaka Lifestyle Brand"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Business Phone"
                    maxLength={40}
                    value={draft.businessPhone}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, businessPhone: e.target.value }))
                    }
                    placeholder="+88017XXXXXXXX"
                  />
                  <Input
                    label="Business Address"
                    maxLength={240}
                    value={draft.businessAddress}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, businessAddress: e.target.value }))
                    }
                    placeholder="Banani, Dhaka 1213"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-300">
                    Footer / Return Policy / Terms
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={draft.footerNote}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, footerNote: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-base sm:text-sm bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e]"
                  />
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  className="w-full min-h-[42px] sm:min-h-0"
                  onClick={handleSaveTemplate}
                  disabled={savingTemplate}
                >
                  {savingTemplate ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <BookmarkCheck className="w-4 h-4 text-[#4ade80]" />
                  )}
                  {t.receipts.saveBrandStyle}
                </Button>
              </div>
            )}

            {/* TAB 2: CUSTOMER & BD DELIVERY */}
            {activeTab === 'customer' && (
              <div className="space-y-4">
                {customers.length > 0 && (
                  <div className="p-3 bg-[#09090b] border border-[#27272a] rounded-lg space-y-1.5">
                    <label className="block text-xs font-medium text-zinc-300">
                      Quick Fill from Saved BD Customers
                    </label>
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => handleSelectSavedCustomer(e.target.value)}
                      className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-xs bg-[#18181b] text-zinc-100 border border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                    >
                      <option value="">Select saved customer or enter manually below...</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.phone}) — {c.district}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Memo / Receipt # *
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            receiptNumber: generateReceiptNumber(),
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-[#4ade80] hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Auto
                      </button>
                    </div>
                    <input
                      value={draft.receiptNumber}
                      maxLength={50}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, receiptNumber: e.target.value }))
                      }
                      className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-mono bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                    />
                  </div>

                  <Input
                    label="Issue Date (Dhaka) *"
                    type="date"
                    value={draft.issueDate}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, issueDate: e.target.value }))
                    }
                    className="font-mono"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-zinc-300">
                      Issue Time (Asia/Dhaka BST)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const { date, time } = getNowDhakaDateTime();
                        setDraft((prev) => ({ ...prev, issueDate: date, issueTime: time }));
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-[#4ade80] hover:underline cursor-pointer"
                    >
                      <Clock className="w-3 h-3" />
                      Set Dhaka Now
                    </button>
                  </div>
                  <input
                    value={draft.issueTime}
                    maxLength={30}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, issueTime: e.target.value }))
                    }
                    placeholder="10:30 AM BST"
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-mono bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Payment Status"
                    value={draft.status}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        status: e.target.value as ReceiptStatus,
                      }))
                    }
                  >
                    <option value="cod">Cash on Delivery (COD)</option>
                    <option value="paid">Paid in Full</option>
                    <option value="partial">Partial / Advance Paid</option>
                    <option value="unpaid">Unpaid</option>
                  </Select>

                  <Select
                    label="Payment Method"
                    value={draft.paymentMethod}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        paymentMethod: e.target.value as ReceiptPaymentMethod,
                      }))
                    }
                  >
                    {RECEIPT_PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </Select>
                </div>

                <Input
                  label="Customer Full Name *"
                  maxLength={140}
                  value={draft.customerName}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, customerName: e.target.value }))
                  }
                  placeholder="e.g. Tariqul Islam"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="BD Phone (+8801XXXXXXXXX)"
                    maxLength={40}
                    value={draft.customerPhone}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, customerPhone: e.target.value }))
                    }
                    placeholder="+88017XXXXXXXX"
                    className="font-mono"
                  />
                  <Input
                    label="Customer Email"
                    type="email"
                    maxLength={140}
                    value={draft.customerEmail}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, customerEmail: e.target.value }))
                    }
                    placeholder="optional@email.com"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="BD District"
                    value={draft.customerDistrict}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, customerDistrict: e.target.value }))
                    }
                  >
                    {BD_DISTRICTS.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                  </Select>

                  <Select
                    label="Courier Partner"
                    value={draft.courierName}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, courierName: e.target.value }))
                    }
                  >
                    {BD_COURIERS.map((courier) => (
                      <option key={courier} value={courier}>
                        {courier}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-300">
                    Delivery Zone (Auto-sets BD Courier Charge)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'inside_dhaka', label: 'Inside Dhaka ৳70' },
                        { id: 'outside_dhaka', label: 'Outside Dhaka ৳130' },
                        { id: 'pickup', label: 'Pickup ৳0' },
                      ] as const
                    ).map((z) => (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => handleDeliveryZoneChange(z.id)}
                        className={cn(
                          'px-2.5 min-h-[40px] sm:min-h-0 py-2 rounded-lg border text-xs sm:text-[11px] font-medium transition-colors cursor-pointer',
                          draft.deliveryZone === z.id
                            ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#4ade80]'
                            : 'bg-zinc-50 dark:bg-[#09090b] border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                        )}
                      >
                        {z.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pathao & Shipping Sticker Extraction */}
                <div className="p-3 bg-[#09090b] border border-[#27272a] rounded-lg space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                      <Truck className="w-3.5 h-3.5 text-[#4ade80]" />
                      Pathao / Shipping Sticker Data
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void handlePullPathaoInfo()}
                      disabled={pullingPathao}
                      className="min-h-[34px] sm:min-h-0"
                    >
                      {pullingPathao ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Truck className="w-3.5 h-3.5 text-[#4ade80]" />
                      )}
                      {pullingPathao ? 'Extracting...' : 'Extract from Pathao'}
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Input
                      label="Pathao Consignment ID"
                      maxLength={100}
                      value={draft.pathaoConsignmentId}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pathaoConsignmentId: e.target.value,
                        }))
                      }
                      placeholder="e.g. DL123456"
                      className="font-mono"
                    />
                    <Input
                      label="Pathao Order / Merchant ID"
                      maxLength={100}
                      value={draft.pathaoOrderId}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          pathaoOrderId: e.target.value,
                        }))
                      }
                      placeholder="e.g. ORD-1024"
                      className="font-mono"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <Input
                      label="Zone"
                      maxLength={80}
                      value={draft.recipientZone}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, recipientZone: e.target.value }))
                      }
                      placeholder="Mirpur"
                    />
                    <Input
                      label="Area"
                      maxLength={80}
                      value={draft.recipientArea}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, recipientArea: e.target.value }))
                      }
                      placeholder="Section 10"
                    />
                    <Input
                      label="Qty (pcs)"
                      type="number"
                      min={1}
                      value={draft.itemQuantity}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          itemQuantity: Math.max(1, Math.round(Number(e.target.value) || 1)),
                        }))
                      }
                      className="font-mono tabular-nums"
                    />
                    <Input
                      label="Weight (kg)"
                      type="number"
                      min={0.1}
                      step="0.1"
                      value={draft.itemWeight}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          itemWeight: Math.max(0.1, Number(e.target.value) || 0.5),
                        }))
                      }
                      className="font-mono tabular-nums"
                    />
                  </div>
                </div>

                <Input
                  label="Full Street Delivery Address"
                  maxLength={240}
                  value={draft.customerAddress}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, customerAddress: e.target.value }))
                  }
                  placeholder="House, Road, Block / Thana"
                />
              </div>
            )}

            {/* TAB 3: ITEMS & TOTALS */}
            {activeTab === 'items' && (
              <div className="space-y-4">
                <div className="p-3 bg-[#09090b] border border-[#27272a] rounded-lg space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">
                    Quick Add from Product Inventory
                  </label>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <select
                      value={selectedProductId}
                      onChange={(e) => setSelectedProductId(e.target.value)}
                      className="w-full sm:flex-1 min-w-0 px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-xs bg-[#18181b] text-zinc-100 border border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                    >
                      <option value="">Select inventory SKU...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku}) — {formatMoney(p.sellingPrice, p.currency)}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                      onClick={handleAddProductItem}
                      disabled={!selectedProductId}
                    >
                      <PackagePlus className="w-3.5 h-3.5" />
                      Add
                    </Button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">
                      Line Items ({draft.items.length}/30)
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-[36px] sm:min-h-0"
                      onClick={handleAddBlankItem}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Line
                    </Button>
                  </div>

                  <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                    {draft.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-[#09090b] border border-[#27272a] rounded-lg space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={item.name}
                            maxLength={160}
                            placeholder="Product or service name"
                            onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-2 sm:py-1.5 text-base sm:text-xs bg-[#18181b] text-zinc-100 border border-[#27272a] rounded-md focus:outline-none focus:border-[#22c55e]"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            disabled={draft.items.length <= 1}
                            title="Remove item"
                            className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-1.5 text-zinc-500 hover:text-red-400 disabled:opacity-30 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <div className="col-span-2 sm:col-span-1">
                            <label className="block text-[10px] text-zinc-500 mb-1">SKU</label>
                            <input
                              type="text"
                              value={item.sku}
                              maxLength={60}
                              placeholder="SKU"
                              onChange={(e) => handleItemChange(idx, 'sku', e.target.value)}
                              className="w-full px-2 py-1.5 sm:py-1 text-base sm:text-xs font-mono bg-[#18181b] text-zinc-200 border border-[#27272a] rounded-md focus:outline-none focus:border-[#22c55e]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Qty</label>
                            <input
                              type="number"
                              min={1}
                              max={99999}
                              value={item.qty}
                              onChange={(e) =>
                                handleItemChange(idx, 'qty', Number(e.target.value))
                              }
                              className="w-full px-2 py-1.5 sm:py-1 text-base sm:text-xs font-mono bg-[#18181b] text-zinc-200 border border-[#27272a] rounded-md tabular-nums focus:outline-none focus:border-[#22c55e]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">
                              Unit Price
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={item.unitPrice}
                              onChange={(e) =>
                                handleItemChange(idx, 'unitPrice', Number(e.target.value))
                              }
                              className="w-full px-2 py-1.5 sm:py-1 text-base sm:text-xs font-mono bg-[#18181b] text-zinc-200 border border-[#27272a] rounded-md tabular-nums focus:outline-none focus:border-[#22c55e]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Charges & Paid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#27272a]">
                  <Select
                    label="Currency"
                    value={draft.currency}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        currency: e.target.value as CurrencyCode,
                      }))
                    }
                  >
                    <option value="BDT">BDT (৳)</option>
                    <option value="USD">USD ($)</option>
                  </Select>

                  <Input
                    label="Delivery Charge"
                    type="number"
                    min={0}
                    value={draft.deliveryCharge}
                    onChange={(e) =>
                      updateDraftWithTotals((prev) => ({
                        ...prev,
                        deliveryCharge: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="font-mono tabular-nums"
                  />

                  <Input
                    label="Discount"
                    type="number"
                    min={0}
                    value={draft.discountAmount}
                    onChange={(e) =>
                      updateDraftWithTotals((prev) => ({
                        ...prev,
                        discountAmount: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="font-mono tabular-nums"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="VAT (%)"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={draft.vatPercent}
                    onChange={(e) =>
                      updateDraftWithTotals((prev) => ({
                        ...prev,
                        vatPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    className="font-mono tabular-nums"
                  />
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-zinc-300">Paid Amount</label>
                      <button
                        type="button"
                        onClick={handleMarkPaidInFull}
                        className="text-[11px] text-[#4ade80] hover:underline cursor-pointer"
                      >
                        Paid Full
                      </button>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={draft.paidAmount}
                      onChange={(e) =>
                        updateDraftWithTotals((prev) => ({
                          ...prev,
                          paidAmount: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-mono bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg tabular-nums focus:outline-none focus:border-[#22c55e]"
                    />
                  </div>
                </div>

                <div className="p-3 bg-[#09090b] border border-[#27272a] rounded-lg grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Grand Total:</span>
                    <span className="font-mono font-semibold text-[#4ade80] tabular-nums">
                      {formatMoney(draft.grandTotal, draft.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Due:</span>
                    <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                      {formatMoney(draft.dueAmount, draft.currency)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </Card>

          {/* Live Preview Column */}
          <div className="xl:col-span-7 space-y-3 sm:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-1 no-print">
              <div className="text-xs text-zinc-400">
                {t.receipts.livePreview} ·{' '}
                <span className="font-mono text-zinc-200">
                  {PAPER_FORMAT_LABELS[draft.paperStyle]}
                </span>
                {(draft.isCourierSticker ||
                  draft.paperStyle === 'sticker_4x6' ||
                  draft.paperStyle === 'sticker_3x2') && (
                  <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-[#22c55e]/15 text-[#4ade80] font-mono text-[10px] font-semibold">
                    Shipping Sticker
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[38px] sm:min-h-0"
                  onClick={handlePrint}
                >
                  <Printer className="w-3.5 h-3.5" />
                  {t.receipts.print}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[38px] sm:min-h-0"
                  onClick={handleDownloadPng}
                  disabled={downloadingPng || downloadingPdf}
                >
                  {downloadingPng ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#4ade80]" />
                  )}
                  {t.receipts.downloadPng}
                </Button>
                <Button
                  size="sm"
                  className="min-h-[38px] sm:min-h-0"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf || downloadingPng}
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5" />
                  )}
                  {t.receipts.downloadPdf}
                </Button>
              </div>
            </div>

            <div className="p-2.5 sm:p-6 bg-[#121214] border border-[#27272a] rounded-xl overflow-x-auto">
              <ReceiptPreview receipt={draft} />
            </div>
          </div>
        </div>

        {/* Saved Receipts History */}
        <Card className="overflow-hidden no-print">
          <div className="px-4 py-4 sm:px-5 border-b border-[#27272a] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                {t.receipts.savedReceipts} ({receipts.length})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Private to your account. Reload any receipt to edit, export PDF, or download PNG.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search receipt #, customer, phone..."
                className="w-full pl-8 pr-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-base sm:text-xs bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              />
            </div>
          </div>

          {receiptsError && (
            <div className="px-4 sm:px-5 py-3 text-xs text-red-400 bg-red-500/10 border-b border-red-500/20">
              {receiptsError}
            </div>
          )}

          {receiptsLoading ? (
            <div className="px-5 py-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-[#22c55e]" />
              Loading saved receipts...
            </div>
          ) : filteredReceipts.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-zinc-400">
              No saved receipts yet. Customize a receipt above and click Save Receipt.
            </div>
          ) : (
            <>
              {/* Mobile Saved Receipts Cards */}
              <div className="md:hidden divide-y divide-[#27272a]">
                {filteredReceipts.map((r) => (
                  <div key={r.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-zinc-100 truncate">
                            {r.receiptNumber}
                          </span>
                          <span className="text-[11px] font-mono uppercase text-zinc-400">
                            · {r.status}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-zinc-400 tabular-nums mt-0.5">
                          {[r.issueDate, r.issueTime].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#4ade80] tabular-nums shrink-0">
                        {formatMoney(r.grandTotal, r.currency)}
                      </span>
                    </div>

                    <div className="text-xs space-y-0.5">
                      <p className="font-medium text-zinc-100">
                        {r.customerName}
                        {r.customerPhone ? (
                          <span className="font-mono text-zinc-400 ml-1.5">
                            · {r.customerPhone}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-zinc-400">
                        {r.customerDistrict || 'Dhaka'}
                        {r.courierName ? ` · ${r.courierName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#27272a]/70">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="flex-1 min-h-[40px]"
                        onClick={() => handleLoadSavedReceipt(r)}
                      >
                        Edit / View
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-[40px]"
                        disabled={downloadingPdf || downloadingPng}
                        onClick={() => void handleDownloadSavedReceipt(r, 'pdf')}
                        title="Download PDF"
                      >
                        <FileDown className="w-3.5 h-3.5 text-[#4ade80]" />
                        <span>PDF</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-[40px]"
                        disabled={downloadingPdf || downloadingPng}
                        onClick={() => void handleDownloadSavedReceipt(r, 'png')}
                        title="Download PNG"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PNG</span>
                      </Button>
                      {confirmDeleteId === r.id ? (
                        <Button
                          variant="danger"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => handleDeleteSaved(r)}
                        >
                          Confirm
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="min-h-[40px] min-w-[40px]"
                          onClick={() => setConfirmDeleteId(r.id)}
                          title="Delete receipt"
                        >
                          <Trash2 className="w-4 h-4 text-red-400" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Saved Receipts Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#27272a] text-[11px] font-mono uppercase tracking-wider text-zinc-400 bg-[#09090b]/50">
                      <th className="py-2.5 px-4">Receipt #</th>
                      <th className="py-2.5 px-4">Date &amp; Time</th>
                      <th className="py-2.5 px-4">Customer</th>
                      <th className="py-2.5 px-4">Delivery / Courier</th>
                      <th className="py-2.5 px-4 text-right">Total</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272a] text-xs">
                    {filteredReceipts.map((r) => (
                      <tr key={r.id} className="hover:bg-zinc-50 dark:hover:bg-[#09090b]/40 transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-zinc-100 whitespace-nowrap">
                          {r.receiptNumber}
                        </td>
                        <td className="py-3 px-4 font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                          {[r.issueDate, r.issueTime].filter(Boolean).join(' · ')}
                        </td>
                        <td className="py-3 px-4 min-w-[160px]">
                          <p className="font-medium text-zinc-100">{r.customerName}</p>
                          {r.customerPhone && (
                            <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
                              {r.customerPhone}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-zinc-300">
                          {r.customerDistrict || 'Dhaka'}
                          {r.courierName ? ` · ${r.courierName}` : ''}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-[#4ade80] tabular-nums whitespace-nowrap">
                          {formatMoney(r.grandTotal, r.currency)}
                        </td>
                        <td className="py-3 px-4 font-mono uppercase text-zinc-300 whitespace-nowrap">
                          {r.status}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleLoadSavedReceipt(r)}
                            >
                              Edit / View
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={downloadingPdf || downloadingPng}
                              onClick={() => void handleDownloadSavedReceipt(r, 'pdf')}
                              title="Download PDF"
                            >
                              <FileDown className="w-3.5 h-3.5 text-[#4ade80]" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={downloadingPdf || downloadingPng}
                              onClick={() => void handleDownloadSavedReceipt(r, 'png')}
                              title="Download PNG"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </Button>
                            {confirmDeleteId === r.id ? (
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => handleDeleteSaved(r)}
                              >
                                Confirm
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setConfirmDeleteId(r.id)}
                                title="Delete receipt"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-red-400" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>
    </DashboardShell>
  );
};
