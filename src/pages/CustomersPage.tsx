import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  FilterX,
  Globe,
  Maximize2,
  Minimize2,
  PackageCheck,
  PhoneMissed,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../context/LanguageContext';
import { useMode } from '../context/ModeContext';
import {
  useCourierIntegrations,
  useCustomers,
  usePathaoParcels,
  useProducts,
  useSettings,
} from '../hooks/useBusinessData';
import {
  dbService,
  PathaoServerStatus,
  PathaoStoreOption,
} from '../lib/api/db';
import { evaluatePhoneCourierGate } from '../lib/businessCalc';
import {
  openPathaoSyncModal,
  syncTrackableForBusiness,
  usePathaoSyncStore,
} from '../lib/pathaoSyncStore';
import { pathaoParcelSchema } from '../lib/validators/schemas';
import {
  COURIER_PROVIDER_LABELS,
  CUSTOMER_ORDER_STATUSES,
  exportCustomersCourierCsv,
  exportCustomersOrdersCsv,
  formatCustomerOrderItemsSummary,
  formatCustomerOrderStatusLabel,
  formatMoney,
  generateSafeId,
  getCustomerOrderItems,
  getCustomerOrderTotals,
  getCustomerPaidProductRevenue,
  getCustomerProductCount,
  getTodayDhakaDate,
  isCustomerPaidStatus,
  isCustomerReturnedStatus,
  normalizeCustomerOrderStatus,
  resolveCustomerPayment,
  toLocalBdPhone11,
} from '../lib/utils';
import {
  CourierProvider,
  Customer,
  CustomerOrderStatus,
  PathaoParcel,
  PhoneFraudCheckResult,
} from '../types';
import { DashboardShell } from '../components/layout/DashboardShell';
import { CustomerCsvImportModal } from '../components/customers/CustomerCsvImportModal';
import { CustomerModal } from '../components/customers/CustomerModal';
import { PathaoCustomerRatingCard } from '../components/pathao/PathaoCustomerRatingCard';
import { PathaoDispatchModal } from '../components/pathao/PathaoDispatchModal';
import { Button, Card, Modal } from '../components/ui';

function getOrderStatusSelectStyle(status: CustomerOrderStatus | string): string {
  switch (normalizeCustomerOrderStatus(status)) {
    case 'packed':
      return 'border-indigo-400/60 dark:border-indigo-500/60 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300';
    case 'sent_to_hub':
      return 'border-cyan-400/60 dark:border-cyan-500/60 bg-cyan-50 dark:bg-cyan-500/15 text-cyan-700 dark:text-cyan-300';
    case 'booked':
      return 'border-sky-400/60 dark:border-sky-500/60 bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300';
    case 'paid_delivered':
      return 'border-emerald-400/60 dark:border-[#22c55e]/50 bg-emerald-50 dark:bg-[#22c55e]/10 text-emerald-700 dark:text-[#4ade80]';
    case 'due':
      return 'border-amber-400/60 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300';
    case 'paid_return':
      return 'border-purple-400/60 dark:border-purple-500/50 bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300';
    case 'unpaid_return':
      return 'border-red-400/60 dark:border-red-500/50 bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400';
    case 'no_call':
      return 'border-orange-400/60 dark:border-orange-500/50 bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300';
    default:
      return 'border-zinc-300 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300';
  }
}

function stripNonCloneable<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripNonCloneable(item)) as unknown as T;
  }
  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.toMillis === 'function' || typeof record.toDate === 'function') {
    return undefined as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === 'function' || typeof v === 'symbol' || v === undefined) continue;
    const cleaned = stripNonCloneable(v);
    if (cleaned !== undefined) {
      out[k] = cleaned;
    }
  }
  return out as T;
}

type BatchSafetyCategory = 'risky' | 'safe' | 'new' | 'pending';

function classifyBatchSafetyCategory(
  check: PhoneFraudCheckResult | null,
  threshold: number
): BatchSafetyCategory {
  if (!check) return 'pending';
  const belowThreshold = check.hasHistory && check.successRate < threshold;
  if (belowThreshold || check.pathaoStats?.riskLevel === 'risky') {
    return 'risky';
  }
  if (
    (check.pathaoStats?.available && check.pathaoStats.processed > 0) ||
    check.hasHistory
  ) {
    return 'safe';
  }
  return 'new';
}

export const CustomersPage: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { activeBusiness, activeBusinessId, matchesBusiness } = useMode();
  const { customers, loading } = useCustomers(user, Boolean(user));
  const { parcels } = usePathaoParcels(user, Boolean(user));
  const { products } = useProducts(user, Boolean(user));
  const { settings } = useSettings(user, Boolean(user));
  const { integrations } = useCourierIntegrations(user, Boolean(user));
  const pathaoSync = usePathaoSyncStore();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CustomerOrderStatus>('all');
  const [productFilter, setProductFilter] = useState<string>('all');
  const [sizeFilter, setSizeFilter] = useState<string>('all');
  const [colorFilter, setColorFilter] = useState<string>('all');
  const [minProductsFilter, setMinProductsFilter] = useState<number>(1);
  const [sortBy, setSortBy] = useState<
    'serial_asc' | 'products_desc' | 'products_asc' | 'revenue_desc' | 'date_desc'
  >('serial_asc');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending_approval'>('all');

  const [fraudThresholdInput, setFraudThresholdInput] = useState<string>('50');
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [checkingFraudId, setCheckingFraudId] = useState<string | null>(null);
  const [fraudWarningModal, setFraudWarningModal] = useState<{
    customer: Customer;
    check: PhoneFraudCheckResult;
  } | null>(null);
  const [safetyModal, setSafetyModal] = useState<{
    customer: Customer;
    check: PhoneFraudCheckResult | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [batchSafetyModal, setBatchSafetyModal] = useState<{
    loading: boolean;
    total: number;
    completed: number;
    filter: 'all' | 'risky' | 'safe' | 'new';
    results: Array<{
      customer: Customer;
      check: PhoneFraudCheckResult | null;
      error: string | null;
    }>;
  } | null>(null);
  const batchSafetyRunIdRef = useRef(0);
  const [returnPromptModal, setReturnPromptModal] = useState<{
    customer: Customer;
    nextStatus: CustomerOrderStatus;
    reason: string;
  } | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [payDueId, setPayDueId] = useState<string | null>(null);
  const [payDueInput, setPayDueInput] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [csvImportModalOpen, setCsvImportModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [pathaoModalOpen, setPathaoModalOpen] = useState(false);
  const [pathaoCustomer, setPathaoCustomer] = useState<Customer | null>(null);
  const [batchPathaoOpen, setBatchPathaoOpen] = useState(false);
  const [batchIntegrationId, setBatchIntegrationId] = useState('');
  const [batchServerStatus, setBatchServerStatus] = useState<PathaoServerStatus | null>(null);
  const [batchStores, setBatchStores] = useState<PathaoStoreOption[]>([]);
  const [batchStoreId, setBatchStoreId] = useState('0');
  const [batchPhoneChecks, setBatchPhoneChecks] = useState<Record<string, PhoneFraudCheckResult>>({});
  const [batchChecksLoading, setBatchChecksLoading] = useState(false);
  const [batchFraudApprovedIds, setBatchFraudApprovedIds] = useState<Set<string>>(new Set());
  const [batchSubmitting, setBatchSubmitting] = useState<'api' | 'queued' | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [pathaoNotice, setPathaoNotice] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isPcFullScreen, setIsPcFullScreen] = useState(true);

  useEffect(() => {
    if (settings?.fraudThresholdPercent !== undefined) {
      setFraudThresholdInput(String(settings.fraudThresholdPercent));
    }
  }, [settings?.fraudThresholdPercent]);

  const activeFraudThreshold = Math.max(
    1,
    Math.min(100, Number(fraudThresholdInput) || settings?.fraudThresholdPercent || 50)
  );

  const businessName = activeBusiness?.name || settings?.businessName || 'EkTally';

  const statusLabels = useMemo<Record<string, string>>(
    () => ({
      pending: t.customers.statusPending,
      packed: t.customers.statusPacked,
      sent_to_hub: t.customers.statusSentToHub,
      booked: t.customers.statusBooked,
      due: t.customers.statusDue,
      paid_delivered: t.customers.statusPaidDelivered,
      paid_return: t.customers.statusPaidReturn,
      unpaid_return: t.customers.statusUnpaidReturn,
      no_call: t.customers.statusNoCall,
      received: t.customers.statusPaidDelivered,
      rejected: t.customers.statusUnpaidReturn,
    }),
    [t]
  );

  const { businessCustomers, serialById, nextSerialNumber } = useMemo(() => {
    const matching = customers.filter((c) => matchesBusiness(c.businessId));
    const usedSerials = new Set<number>();
    for (const c of matching) {
      if (c.serialNumber && Number.isInteger(c.serialNumber) && c.serialNumber > 0) {
        usedSerials.add(c.serialNumber);
      }
    }

    const withoutSerial = matching
      .filter((c) => !(c.serialNumber && Number.isInteger(c.serialNumber) && c.serialNumber > 0))
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        if (ta !== tb) return ta - tb;
        return a.id.localeCompare(b.id);
      });

    const map: Record<string, number> = {};
    for (const c of matching) {
      if (c.serialNumber && Number.isInteger(c.serialNumber) && c.serialNumber > 0) {
        map[c.id] = c.serialNumber;
      }
    }

    let cursor = 1;
    for (const c of withoutSerial) {
      while (usedSerials.has(cursor)) cursor += 1;
      map[c.id] = cursor;
      usedSerials.add(cursor);
      cursor += 1;
    }

    const ordered = [...matching].sort((a, b) => {
      const sa = map[a.id] ?? 0;
      const sb = map[b.id] ?? 0;
      if (sa !== sb) return sa - sb;
      const da = a.orderDate || a.lastOrderDate || '';
      const db = b.orderDate || b.lastOrderDate || '';
      if (da !== db) return da.localeCompare(db);
      return a.name.localeCompare(b.name);
    });

    const maxSerial = ordered.reduce((max, c) => Math.max(max, map[c.id] ?? 0), 0);
    return {
      businessCustomers: ordered,
      serialById: map,
      nextSerialNumber: maxSerial + 1,
    };
  }, [customers, matchesBusiness]);

  const latestParcelByCustomer = useMemo(() => {
    const map: Record<string, PathaoParcel> = {};
    for (const p of parcels) {
      if (!p.customerId || !matchesBusiness(p.businessId)) continue;
      if (!map[p.customerId]) {
        map[p.customerId] = p;
      }
    }
    return map;
  }, [parcels, matchesBusiness]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: businessCustomers.length,
      pending: 0,
      packed: 0,
      sent_to_hub: 0,
      booked: 0,
      due: 0,
      paid_delivered: 0,
      paid_return: 0,
      unpaid_return: 0,
      no_call: 0,
    };
    for (const c of businessCustomers) {
      const s = normalizeCustomerOrderStatus(c.orderStatus);
      counts[s] = (counts[s] || 0) + 1;
    }
    return counts;
  }, [businessCustomers]);

  // Unique options for Product / Size / Color sales filters
  const filterOptions = useMemo(() => {
    const productMap = new Map<string, string>();
    const sizeMap = new Map<string, string>();
    const colorMap = new Map<string, string>();

    for (const prod of products) {
      if (!matchesBusiness(prod.businessId)) continue;
      const cleanName = prod.name.trim();
      if (cleanName) productMap.set(cleanName.toLowerCase(), cleanName);
      for (const v of prod.variants || []) {
        if (v.color?.trim()) colorMap.set(v.color.trim().toLowerCase(), v.color.trim());
        for (const sz of v.sizes || []) {
          if (sz.size?.trim()) sizeMap.set(sz.size.trim().toLowerCase(), sz.size.trim());
        }
      }
    }

    for (const c of businessCustomers) {
      const items = getCustomerOrderItems(c);
      for (const it of items) {
        if (it.productName?.trim()) {
          productMap.set(it.productName.trim().toLowerCase(), it.productName.trim());
        }
        if (it.productSize?.trim()) {
          sizeMap.set(it.productSize.trim().toLowerCase(), it.productSize.trim());
        }
        if (it.productColor?.trim()) {
          colorMap.set(it.productColor.trim().toLowerCase(), it.productColor.trim());
        }
      }
    }

    return {
      products: Array.from(productMap.values()).sort((a, b) => a.localeCompare(b)),
      sizes: Array.from(sizeMap.values()).sort((a, b) => a.localeCompare(b)),
      colors: Array.from(colorMap.values()).sort((a, b) => a.localeCompare(b)),
    };
  }, [businessCustomers, products, matchesBusiness]);

  const maxProductCountSlider = useMemo(() => {
    const highest = businessCustomers.reduce(
      (max, c) => Math.max(max, getCustomerProductCount(c)),
      1
    );
    return Math.min(20, Math.max(6, highest));
  }, [businessCustomers]);

  const pendingApprovalCount = useMemo(
    () => businessCustomers.filter((c) => c.approvalStatus === 'pending_approval').length,
    [businessCustomers]
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qSerial = q.replace(/^#/, '').trim();
    const qNumericSerial = /^\d+$/.test(qSerial) ? String(Number(qSerial)) : '';
    const prodKey = productFilter === 'all' ? '' : productFilter.trim().toLowerCase();
    const sizeKey = sizeFilter === 'all' ? '' : sizeFilter.trim().toLowerCase();
    const colorKey = colorFilter === 'all' ? '' : colorFilter.trim().toLowerCase();

    const matched = businessCustomers.filter((c) => {
      if (approvalFilter === 'pending_approval' && c.approvalStatus !== 'pending_approval') {
        return false;
      }
      const currentStatus = normalizeCustomerOrderStatus(c.orderStatus);
      if (statusFilter !== 'all' && currentStatus !== statusFilter) {
        return false;
      }

      if (minProductsFilter > 1 && getCustomerProductCount(c) < minProductsFilter) {
        return false;
      }

      const orderDateStr = (c.orderDate || c.lastOrderDate || '').trim();
      if (dateFrom && (!orderDateStr || orderDateStr < dateFrom)) {
        return false;
      }
      if (dateTo && (!orderDateStr || orderDateStr > dateTo)) {
        return false;
      }

      const orderItems = getCustomerOrderItems(c);

      if (prodKey || sizeKey || colorKey) {
        const hasMatchingItem = orderItems.some((it) => {
          if (prodKey && it.productName.trim().toLowerCase() !== prodKey) return false;
          if (sizeKey && (it.productSize || '').trim().toLowerCase() !== sizeKey) return false;
          if (colorKey && (it.productColor || '').trim().toLowerCase() !== colorKey) return false;
          return true;
        });
        if (!hasMatchingItem) return false;
      }

      if (!q) return true;
      const serialStr = String(serialById[c.id] ?? '');
      const bookedDateStr = (c.bookedDate || '').toLowerCase();
      const statusDisplay = `${formatCustomerOrderStatusLabel(currentStatus)} ${
        statusLabels[currentStatus] || ''
      }`.toLowerCase();
      const matchesProductItems = orderItems.some(
        (it) =>
          it.productName.toLowerCase().includes(q) ||
          (it.productSize || '').toLowerCase().includes(q) ||
          (it.productColor || '').toLowerCase().includes(q)
      );
      const payment = resolveCustomerPayment(c);
      const paymentSearchText = payment.isFullPaid
        ? 'paid full paid'
        : payment.hasDue
        ? payment.paidAmount > 0
          ? 'partial due'
          : 'due'
        : '';

      return (
        serialStr === qSerial ||
        (qNumericSerial !== '' && serialStr === qNumericSerial) ||
        `#${serialStr}`.includes(q) ||
        orderDateStr.toLowerCase().includes(q) ||
        bookedDateStr.includes(q) ||
        statusDisplay.includes(q) ||
        currentStatus.includes(q) ||
        paymentSearchText.includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.numberOption || '').toLowerCase().includes(q) ||
        c.district.toLowerCase().includes(q) ||
        (c.zone || '').toLowerCase().includes(q) ||
        (c.area || '').toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        (c.storeName || '').toLowerCase().includes(q) ||
        (c.merchantOrderId || '').toLowerCase().includes(q) ||
        (c.productName || '').toLowerCase().includes(q) ||
        (c.productSize || '').toLowerCase().includes(q) ||
        matchesProductItems ||
        (c.orderDetails || '').toLowerCase().includes(q) ||
        (c.returnReason || '').toLowerCase().includes(q) ||
        (c.externalOrderId || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
      );
    });

    if (sortBy === 'serial_asc') return matched;
    return [...matched].sort((a, b) => {
      if (sortBy === 'products_desc') {
        const diff = getCustomerProductCount(b) - getCustomerProductCount(a);
        if (diff !== 0) return diff;
      } else if (sortBy === 'products_asc') {
        const diff = getCustomerProductCount(a) - getCustomerProductCount(b);
        if (diff !== 0) return diff;
      } else if (sortBy === 'revenue_desc') {
        const diff = getCustomerPaidProductRevenue(b) - getCustomerPaidProductRevenue(a);
        if (diff !== 0) return diff;
      } else if (sortBy === 'date_desc') {
        const da = a.orderDate || a.lastOrderDate || '';
        const db = b.orderDate || b.lastOrderDate || '';
        const cmp = db.localeCompare(da);
        if (cmp !== 0) return cmp;
      }
      return (serialById[a.id] ?? 0) - (serialById[b.id] ?? 0);
    });
  }, [
    businessCustomers,
    searchQuery,
    statusFilter,
    approvalFilter,
    productFilter,
    sizeFilter,
    colorFilter,
    minProductsFilter,
    sortBy,
    dateFrom,
    dateTo,
    serialById,
    statusLabels,
  ]);

  // Analytics over filtered orders (paid amount excluding delivery & units sold from paid orders)
  const filteredAnalytics = useMemo(() => {
    const prodKey = productFilter === 'all' ? '' : productFilter.trim().toLowerCase();
    const sizeKey = sizeFilter === 'all' ? '' : sizeFilter.trim().toLowerCase();
    const colorKey = colorFilter === 'all' ? '' : colorFilter.trim().toLowerCase();
    const itemFiltersActive = Boolean(prodKey || sizeKey || colorKey);

    let unitsSold = 0;
    let netRevenue = 0;

    for (const c of filteredCustomers) {
      const orderPaidRev = getCustomerPaidProductRevenue(c);
      const payment = resolveCustomerPayment(c);
      const isPaidOrder = payment.isFullPaid || isCustomerPaidStatus(c.orderStatus);
      const totals = getCustomerOrderTotals(c);

      let matchedQty = 0;
      let matchedSubtotal = 0;
      for (const it of totals.items) {
        if (itemFiltersActive) {
          if (prodKey && it.productName.trim().toLowerCase() !== prodKey) continue;
          if (sizeKey && (it.productSize || '').trim().toLowerCase() !== sizeKey) continue;
          if (colorKey && (it.productColor || '').trim().toLowerCase() !== colorKey) continue;
        }
        const q = Math.max(0, Number(it.quantity) || 0);
        const up = Math.max(0, Number(it.unitPrice) || 0);
        matchedQty += q;
        matchedSubtotal += q * up;
      }

      if (itemFiltersActive && totals.items.length > 1) {
        const ratio =
          totals.productSubtotal > 0
            ? matchedSubtotal / totals.productSubtotal
            : totals.totalQuantity > 0
            ? matchedQty / totals.totalQuantity
            : 0;
        netRevenue += Math.round(orderPaidRev * ratio * 100) / 100;
      } else {
        netRevenue += orderPaidRev;
      }

      if (isPaidOrder) {
        unitsSold += matchedQty;
      }
    }

    return {
      matchingOrders: filteredCustomers.length,
      unitsSold,
      netRevenue: Math.round(netRevenue * 100) / 100,
    };
  }, [filteredCustomers, productFilter, sizeFilter, colorFilter]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== 'all' ||
    approvalFilter !== 'all' ||
    productFilter !== 'all' ||
    sizeFilter !== 'all' ||
    colorFilter !== 'all' ||
    minProductsFilter > 1 ||
    sortBy !== 'serial_asc' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resetAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setApprovalFilter('all');
    setProductFilter('all');
    setSizeFilter('all');
    setColorFilter('all');
    setMinProductsFilter(1);
    setSortBy('serial_asc');
    setDateFrom('');
    setDateTo('');
  };

  const handleSaveThreshold = async () => {
    if (!user) return;
    const pct = Math.max(1, Math.min(100, Math.round(Number(fraudThresholdInput) || 50)));
    setFraudThresholdInput(String(pct));
    setSavingThreshold(true);
    setActionError(null);
    try {
      await dbService.updateFraudThreshold(user, pct);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save threshold.');
    } finally {
      setSavingThreshold(false);
    }
  };

  const initiatePathaoDispatch = async (customer: Customer) => {
    if (!user) return;
    setActionError(null);
    setCheckingFraudId(customer.id);
    try {
      const check = await dbService.checkCourierPhoneScore(
        customer.phone,
        activeBusiness?.id || customer.businessId
      );
      const gate = evaluatePhoneCourierGate(
        check.successRate,
        check.hasHistory,
        activeFraudThreshold
      );
      if (gate.shouldWarn) {
        setFraudWarningModal({ customer, check });
      } else {
        setPathaoCustomer(customer);
        setPathaoModalOpen(true);
      }
    } catch {
      // Fall back to opening modal if check fails
      setPathaoCustomer(customer);
      setPathaoModalOpen(true);
    } finally {
      setCheckingFraudId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const handleCheckCustomerSafety = async (customer: Customer) => {
    if (!user) return;
    setSafetyModal({ customer, check: null, loading: true, error: null });
    try {
      const check = await dbService.checkCourierPhoneScore(
        customer.phone,
        activeBusiness?.id || customer.businessId
      );
      setSafetyModal({ customer, check, loading: false, error: null });
    } catch (err) {
      setSafetyModal({
        customer,
        check: null,
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to check customer safety.',
      });
    }
  };

  const handleCheckSelectedCustomersSafety = async (onlyIndices?: number[]) => {
    if (!user) return;
    const isRetryRun = Array.isArray(onlyIndices) && onlyIndices.length > 0;
    const targets = isRetryRun
      ? (batchSafetyModal?.results.map((r) => r.customer) ?? [...selectedCustomers])
      : [...selectedCustomers];
    if (targets.length === 0) return;

    const indicesToRun = isRetryRun
      ? onlyIndices.filter((i) => i >= 0 && i < targets.length)
      : targets.map((_, idx) => idx);
    if (indicesToRun.length === 0) return;

    const runId = batchSafetyRunIdRef.current + 1;
    batchSafetyRunIdRef.current = runId;

    if (isRetryRun) {
      setBatchSafetyModal((prev) => {
        if (!prev) return prev;
        const nextResults = [...prev.results];
        for (const idx of indicesToRun) {
          if (nextResults[idx]) {
            nextResults[idx] = { ...nextResults[idx], check: null, error: null };
          }
        }
        return {
          ...prev,
          loading: true,
          completed: Math.max(0, prev.total - indicesToRun.length),
          results: nextResults,
        };
      });
    } else {
      setBatchSafetyModal({
        loading: true,
        total: targets.length,
        completed: 0,
        filter: 'all',
        results: targets.map((customer) => ({
          customer,
          check: null,
          error: null,
        })),
      });
    }

    const phoneResults = new Map<string, PhoneFraudCheckResult>();
    const waitMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (let pos = 0; pos < indicesToRun.length; pos += 1) {
      if (batchSafetyRunIdRef.current !== runId) return;
      const idx = indicesToRun[pos];
      const cust = targets[idx];
      const phoneKey =
        toLocalBdPhone11(cust.phone) || cust.phone.trim() || cust.id;
      const bizId = activeBusiness?.id || cust.businessId;

      try {
        let check = phoneResults.get(phoneKey);
        const fromMemoryCache = Boolean(check);
        if (!check) {
          check = await dbService.checkCourierPhoneScore(cust.phone, bizId);
          if (batchSafetyRunIdRef.current !== runId) return;
          if (check.pathaoStats?.rateLimited) {
            await waitMs(3800);
            if (batchSafetyRunIdRef.current !== runId) return;
            check = await dbService.checkCourierPhoneScore(cust.phone, bizId);
          }
          if (!check.pathaoStats?.rateLimited) {
            phoneResults.set(phoneKey, check);
          }
        }
        if (batchSafetyRunIdRef.current !== runId) return;
        setBatchSafetyModal((prev) => {
          if (!prev) return prev;
          const nextResults = [...prev.results];
          nextResults[idx] = { customer: cust, check: check ?? null, error: null };
          return {
            ...prev,
            completed: prev.completed + 1,
            results: nextResults,
          };
        });
        if (!fromMemoryCache && !check.pathaoStats?.cached && pos < indicesToRun.length - 1) {
          await waitMs(250);
        }
      } catch (err) {
        if (batchSafetyRunIdRef.current !== runId) return;
        const message =
          err instanceof Error ? err.message : 'Unable to check customer safety.';
        setBatchSafetyModal((prev) => {
          if (!prev) return prev;
          const nextResults = [...prev.results];
          nextResults[idx] = { customer: cust, check: null, error: message };
          return {
            ...prev,
            completed: prev.completed + 1,
            results: nextResults,
          };
        });
      }
    }

    if (batchSafetyRunIdRef.current !== runId) return;
    setBatchSafetyModal((prev) => (prev ? { ...prev, loading: false } : prev));
  };

  const handleApproveWebsiteOrder = async (
    customer: Customer,
    approvalStatus: 'approved' | 'rejected'
  ) => {
    if (!user) return;
    setActionError(null);
    setApprovingId(customer.id);
    try {
      await dbService.approveWebsiteOrder(user, customer, approvalStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update website approval.');
    } finally {
      setApprovingId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const executeStatusChange = async (
    customer: Customer,
    nextNorm: CustomerOrderStatus,
    returnReason?: string
  ) => {
    if (!user) return;
    setActionError(null);
    setUpdatingStatusId(customer.id);
    try {
      await dbService.updateCustomerOrderStatus(
        user,
        customer,
        nextNorm,
        nextNorm === 'booked' ? customer.bookedDate || getTodayDhakaDate() : undefined,
        returnReason
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update order status.');
    } finally {
      setUpdatingStatusId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const handleQuickStatusChange = async (
    customer: Customer,
    nextStatus: CustomerOrderStatus
  ) => {
    const currentNorm = normalizeCustomerOrderStatus(customer.orderStatus);
    const nextNorm = normalizeCustomerOrderStatus(nextStatus);
    if (!user || currentNorm === nextNorm) return;
    if (isCustomerReturnedStatus(nextNorm)) {
      setReturnPromptModal({
        customer,
        nextStatus: nextNorm,
        reason: customer.returnReason || '',
      });
      return;
    }
    await executeStatusChange(customer, nextNorm);
  };

  const handleQuickBookedDateChange = async (customer: Customer, nextDate: string) => {
    if (!user || !nextDate || customer.bookedDate === nextDate) return;
    setActionError(null);
    setUpdatingStatusId(customer.id);
    try {
      await dbService.updateCustomerBookedDate(user, customer, nextDate);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update booked date.');
    } finally {
      setUpdatingStatusId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const handleMarkFullPaid = async (customer: Customer) => {
    if (!user) return;
    const payment = resolveCustomerPayment(customer);
    setActionError(null);
    setUpdatingPaymentId(customer.id);
    try {
      await dbService.updateCustomerPayment(user, customer, payment.billTotal, 0);
      if (payDueId === customer.id) {
        setPayDueId(null);
        setPayDueInput('');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update payment.');
    } finally {
      setUpdatingPaymentId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const handleApplyPayDue = async (customer: Customer) => {
    if (!user) return;
    const addAmount = Number(payDueInput);
    if (Number.isNaN(addAmount) || addAmount <= 0) return;
    const payment = resolveCustomerPayment(customer);
    const nextPaid = Math.min(
      payment.billTotal > 0 ? payment.billTotal : payment.paidAmount + addAmount,
      Math.round((payment.paidAmount + addAmount) * 100) / 100
    );
    setActionError(null);
    setUpdatingPaymentId(customer.id);
    try {
      await dbService.updateCustomerPayment(user, customer, nextPaid);
      setPayDueId(null);
      setPayDueInput('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to apply payment.');
    } finally {
      setUpdatingPaymentId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const handleDeleteCustomer = async (customer: Customer) => {
    if (!user) return;
    setActionError(null);
    setDeletingId(customer.id);
    try {
      await dbService.deleteCustomer(user, customer);
      setConfirmDeleteId(null);
      setSelectedIds((prev) => {
        if (!prev.has(customer.id)) return prev;
        const next = new Set(prev);
        next.delete(customer.id);
        return next;
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete customer.');
    } finally {
      setDeletingId((prev) => (prev === customer.id ? null : prev));
    }
  };

  const activeCourierIntegrations = useMemo(
    () =>
      integrations.filter(
        (i) => i.isActive && (!i.businessId || matchesBusiness(i.businessId))
      ),
    [integrations, matchesBusiness]
  );

  const selectedBatchIntegration = useMemo(
    () => activeCourierIntegrations.find((i) => i.id === batchIntegrationId) || null,
    [activeCourierIntegrations, batchIntegrationId]
  );

  const batchProvider: CourierProvider = selectedBatchIntegration?.provider || 'pathao';

  useEffect(() => {
    if (!batchPathaoOpen || !user) return;
    let active = true;
    setBatchStores([]);
    if (batchProvider !== 'pathao') {
      setBatchServerStatus(null);
      return;
    }
    const ctx = {
      userId: user.uid,
      userEmail: user.email,
      businessId: activeBusiness?.id || '',
      integrationId: batchIntegrationId || undefined,
    };
    dbService
      .fetchPathaoServerStatus(ctx)
      .then(async (status) => {
        if (!active) return;
        setBatchServerStatus(status);
        if (status.defaultStoreId) setBatchStoreId(String(status.defaultStoreId));
        if (status.configured) {
          const list = await dbService.fetchPathaoStores(ctx).catch(() => []);
          if (!active) return;
          setBatchStores(list);
          if (list.length > 0) {
            const pref =
              list.find(
                (s) => s.store_id === (selectedBatchIntegration?.storeId || status.defaultStoreId)
              ) ||
              list.find((s) => s.is_default_store) ||
              list[0];
            if (pref) setBatchStoreId(String(pref.store_id));
          }
        }
      })
      .catch(() => {
        if (active) setBatchServerStatus(null);
      });
    return () => {
      active = false;
    };
  }, [
    batchPathaoOpen,
    batchProvider,
    batchIntegrationId,
    activeBusiness?.id,
    selectedBatchIntegration?.storeId,
    user,
  ]);

  const metrics = useMemo(() => {
    let totalOrders = 0;
    let totalSpent = 0;
    let totalPaidTk = 0;
    let totalDueTk = 0;
    let fullPaidCount = 0;
    let dueCount = 0;

    for (const c of businessCustomers) {
      totalOrders += c.totalOrders || 0;
      totalSpent += getCustomerPaidProductRevenue(c);
      const payment = resolveCustomerPayment(c);
      totalPaidTk += payment.paidAmount;
      totalDueTk += payment.dueAmount;
      if (payment.isFullPaid) fullPaidCount += 1;
      if (payment.hasDue) dueCount += 1;
    }

    return {
      totalCustomers: businessCustomers.length,
      totalOrders,
      totalSpent: Math.round(totalSpent * 100) / 100,
      totalPaidTk: Math.round(totalPaidTk * 100) / 100,
      totalDueTk: Math.round(totalDueTk * 100) / 100,
      fullPaidCount,
      dueCount,
    };
  }, [businessCustomers]);

  useEffect(() => {
    setSelectedIds(new Set());
    setConfirmDeleteId(null);
    setConfirmBulkDelete(false);
    setBatchPathaoOpen(false);
    setPayDueId(null);
    setPayDueInput('');
    setEditingCustomer(null);
    setModalOpen(false);
    setActionError(null);
  }, [activeBusiness?.id]);

  const selectedCustomers = useMemo(
    () => businessCustomers.filter((c) => selectedIds.has(c.id)),
    [businessCustomers, selectedIds]
  );

  const handleBulkDeleteCustomers = async () => {
    if (!user || selectedCustomers.length === 0) return;
    setActionError(null);
    setBulkDeleting(true);
    let deletedCount = 0;
    try {
      for (const cust of selectedCustomers) {
        await dbService.deleteCustomer(user, cust);
        deletedCount += 1;
      }
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      setImportNotice(`Deleted ${deletedCount} selected order${deletedCount === 1 ? '' : 's'}.`);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Deleted ${deletedCount} order(s), then encountered an error.`
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const openSelectedPathaoDispatch = async () => {
    if (selectedCustomers.length === 0) return;
    if (selectedCustomers.length === 1) {
      await initiatePathaoDispatch(selectedCustomers[0]);
      return;
    }
    const preferred =
      activeCourierIntegrations.find((i) => i.isDefault) ||
      activeCourierIntegrations[0] ||
      null;
    setBatchIntegrationId(preferred?.id || '');
    setBatchStoreId(String(preferred?.storeId || 0));
    setBatchError(null);
    setBatchFraudApprovedIds(new Set());
    setBatchPhoneChecks({});
    setBatchPathaoOpen(true);
    setBatchChecksLoading(true);
    try {
      const phoneCache = new Map<string, PhoneFraudCheckResult>();
      for (const c of selectedCustomers) {
        const phoneKey = toLocalBdPhone11(c.phone) || c.phone.trim() || c.id;
        try {
          let check = phoneCache.get(phoneKey);
          if (!check) {
            check = await dbService.checkCourierPhoneScore(
              c.phone,
              activeBusiness?.id || c.businessId
            );
            if (!check.pathaoStats?.rateLimited) {
              phoneCache.set(phoneKey, check);
            }
          }
          setBatchPhoneChecks((prev) => ({ ...prev, [c.id]: check! }));
        } catch {
          // continue checking remaining customers
        }
      }
    } finally {
      setBatchChecksLoading(false);
    }
  };

  const handleRunBatchDispatch = async (dispatchMode: 'api' | 'queued') => {
    if (!user || selectedCustomers.length === 0) return;
    setBatchError(null);
    const numericStoreId = Number(batchStoreId) || 0;
    if (
      dispatchMode === 'api' &&
      batchProvider === 'pathao' &&
      numericStoreId <= 0 &&
      !batchServerStatus?.defaultStoreId
    ) {
      setBatchError('Select a Pathao Pickup Store before sending live.');
      return;
    }

    const approvedTargets = selectedCustomers.filter((c) => {
      if (dispatchMode === 'queued') return true;
      const check = batchPhoneChecks[c.id];
      if (!check) return true;
      const gate = evaluatePhoneCourierGate(
        check.successRate,
        check.hasHistory,
        activeFraudThreshold
      );
      return !gate.shouldWarn || batchFraudApprovedIds.has(c.id);
    });

    if (approvedTargets.length === 0) {
      setBatchError(
        'All selected customers are below the delivery ratio gate. Approve at least one after contacting buyer or use Save to Queue.'
      );
      return;
    }

    setBatchSubmitting(dispatchMode);
    let sentCount = 0;
    let failCount = 0;
    let firstErrorMsg = '';
    const storeName =
      batchStores.find((s) => s.store_id === numericStoreId)?.store_name ||
      selectedBatchIntegration?.storeName ||
      '';

    for (const c of approvedTargets) {
      const totals = getCustomerOrderTotals(c);
      const qty = Math.max(1, Math.round(totals.totalQuantity || c.quantity || 1));
      const cod =
        totals.orderTotal > 0
          ? Math.max(0, Math.round(totals.orderTotal - Math.max(0, Number(c.paidAmount) || 0)))
          : Math.round(c.totalSpent || 0);
      const composedAddress = [
        c.address?.trim(),
        c.area?.trim(),
        c.zone?.trim(),
        c.district?.trim(),
      ]
        .filter(Boolean)
        .join(', ');

      const parsed = pathaoParcelSchema.safeParse({
        customerId: c.id,
        courierProvider: batchProvider,
        courierIntegrationId: batchIntegrationId,
        merchantOrderId: (c.merchantOrderId?.trim() || generateSafeId('ORD')).slice(0, 28),
        storeId: numericStoreId,
        storeName,
        cityId: 0,
        zoneId: 0,
        areaId: 0,
        recipientName: c.name || 'Customer',
        recipientPhone: toLocalBdPhone11(c.phone || ''),
        recipientAddress: composedAddress || c.district || 'Bangladesh',
        recipientDistrict: c.district || 'Dhaka',
        deliveryType: 48,
        itemType: c.itemType === 'document' ? 1 : 2,
        itemQuantity: qty,
        itemWeight: c.itemWeight && c.itemWeight > 0 ? c.itemWeight : 0.5,
        amountToCollect: Math.max(0, cod),
        itemDescription: formatCustomerOrderItemsSummary(c).slice(0, 300),
        specialInstruction: (c.notes || '').slice(0, 300),
      });

      if (!parsed.success) {
        failCount += 1;
        if (!firstErrorMsg) {
          firstErrorMsg = `${c.name}: ${parsed.error.issues[0]?.message || 'Invalid address/phone'}`;
        }
        continue;
      }

      try {
        await dbService.dispatchPathaoParcel(user, parsed.data, {
          businessId: activeBusiness?.id || c.businessId,
          mode: dispatchMode,
          courierIntegrationId: batchIntegrationId,
          courierProvider: batchProvider,
        });
        sentCount += 1;
      } catch (err) {
        failCount += 1;
        if (!firstErrorMsg) {
          firstErrorMsg = `${c.name}: ${err instanceof Error ? err.message : 'Failed'}`;
        }
      }
    }

    setBatchSubmitting(null);
    if (sentCount > 0) {
      setBatchPathaoOpen(false);
      setSelectedIds(new Set());
      setPathaoNotice(
        `${dispatchMode === 'api' ? 'Dispatched' : 'Queued'} ${sentCount} order${
          sentCount === 1 ? '' : 's'
        } via ${COURIER_PROVIDER_LABELS[batchProvider]}${
          failCount > 0 ? ` (${failCount} failed: ${firstErrorMsg})` : '.'
        }`
      );
    } else {
      setBatchError(firstErrorMsg || 'Unable to dispatch selected orders.');
    }
  };

  const allFilteredSelected =
    filteredCustomers.length > 0 && filteredCustomers.every((c) => selectedIds.has(c.id));

  const toggleSelectOne = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredCustomers.forEach((c) => next.delete(c.id));
      } else {
        filteredCustomers.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  const statusCategoryTiles = useMemo(
    () => [
      {
        key: 'all' as const,
        label: t.customers.filterAllOrders,
        count: statusCounts.all,
        icon: Users,
        accent: 'text-zinc-900 dark:text-zinc-100',
        activeBorder:
          'border-zinc-500 bg-zinc-200/70 dark:border-zinc-400 dark:bg-zinc-800/40',
      },
      {
        key: 'pending' as const,
        label: t.customers.statusPending,
        count: statusCounts.pending,
        icon: Clock,
        accent: 'text-zinc-700 dark:text-zinc-300',
        activeBorder:
          'border-zinc-500 bg-zinc-200/70 dark:border-zinc-500 dark:bg-zinc-800/50',
      },
      {
        key: 'packed' as const,
        label: t.customers.statusPacked,
        count: statusCounts.packed,
        icon: PackageCheck,
        accent: 'text-indigo-700 dark:text-indigo-300',
        activeBorder: 'border-indigo-500 bg-indigo-500/15',
      },
      {
        key: 'sent_to_hub' as const,
        label: t.customers.statusSentToHub,
        count: statusCounts.sent_to_hub,
        icon: Send,
        accent: 'text-cyan-700 dark:text-cyan-300',
        activeBorder: 'border-cyan-500 bg-cyan-500/15',
      },
      {
        key: 'booked' as const,
        label: t.customers.statusBooked,
        count: statusCounts.booked,
        icon: CalendarCheck,
        accent: 'text-sky-700 dark:text-sky-300',
        activeBorder: 'border-sky-500 bg-sky-500/15',
      },
      {
        key: 'due' as const,
        label: t.customers.statusDue,
        count: statusCounts.due,
        icon: AlertCircle,
        accent: 'text-amber-700 dark:text-amber-300',
        activeBorder: 'border-amber-500 bg-amber-500/15',
      },
      {
        key: 'paid_delivered' as const,
        label: t.customers.statusPaidDelivered,
        count: statusCounts.paid_delivered,
        icon: CheckCircle2,
        accent: 'text-emerald-700 dark:text-[#4ade80]',
        activeBorder: 'border-[#22c55e] bg-[#22c55e]/10',
      },
      {
        key: 'paid_return' as const,
        label: t.customers.statusPaidReturn,
        count: statusCounts.paid_return,
        icon: RotateCcw,
        accent: 'text-purple-700 dark:text-purple-300',
        activeBorder: 'border-purple-500 bg-purple-500/15',
      },
      {
        key: 'unpaid_return' as const,
        label: t.customers.statusUnpaidReturn,
        count: statusCounts.unpaid_return,
        icon: XCircle,
        accent: 'text-red-700 dark:text-red-400',
        activeBorder: 'border-red-500 bg-red-500/10',
      },
      {
        key: 'no_call' as const,
        label: t.customers.statusNoCall,
        count: statusCounts.no_call,
        icon: PhoneMissed,
        accent: 'text-orange-700 dark:text-orange-300',
        activeBorder: 'border-orange-500 bg-orange-500/10',
      },
    ],
    [t, statusCounts]
  );

  return (
    <DashboardShell
      businessName={businessName}
      fullScreenDesktop={isPcFullScreen}
      headerAction={
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="hidden lg:inline-flex"
            onClick={() => setIsPcFullScreen((prev) => !prev)}
          >
            {isPcFullScreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                <span>{t.customers.exitFullScreenBtn}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                <span>{t.customers.fullScreenBtn}</span>
              </>
            )}
          </Button>
          {selectedCustomers.length > 0 && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
                disabled={Boolean(batchSafetyModal?.loading)}
                onClick={() => void handleCheckSelectedCustomersSafety()}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                <span>Check Safety ({selectedCustomers.length})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
                disabled={checkingFraudId !== null}
                onClick={() => void openSelectedPathaoDispatch()}
              >
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>Send to Pathao ({selectedCustomers.length})</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
                onClick={() => {
                  const parcelsByCustomer: Record<string, PathaoParcel | null> = {};
                  for (const cust of selectedCustomers) {
                    const p = latestParcelByCustomer[cust.id];
                    parcelsByCustomer[cust.id] = p ? stripNonCloneable(p) : null;
                  }
                  navigate('/receipts', {
                    state: {
                      bulkCustomers: selectedCustomers.map((cust) =>
                        stripNonCloneable(cust)
                      ),
                      parcelsByCustomer,
                    },
                  });
                }}
              >
                <Printer className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                <span>Bulk Stickers ({selectedCustomers.length})</span>
              </Button>
              {confirmBulkDelete ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-300 dark:border-red-500/40 text-xs">
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => void handleBulkDeleteCustomers()}
                    className="font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {bulkDeleting ? 'Deleting...' : `Confirm Delete (${selectedCustomers.length})`}
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setConfirmBulkDelete(false)}
                    className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                  >
                    {t.common.no}
                  </button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="flex-1 sm:flex-none min-h-[40px] md:min-h-0 text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10"
                  onClick={() => setConfirmBulkDelete(true)}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Delete ({selectedCustomers.length})</span>
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
                onClick={() =>
                  exportCustomersOrdersCsv(selectedCustomers, latestParcelByCustomer, serialById)
                }
              >
                <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                <span>
                  {t.customers.exportSelectedCsv} ({selectedCustomers.length})
                </span>
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
            disabled={filteredCustomers.length === 0}
            onClick={() =>
              exportCustomersOrdersCsv(filteredCustomers, latestParcelByCustomer, serialById)
            }
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t.customers.exportAllCsv} ({filteredCustomers.length})
            </span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
            disabled={
              selectedCustomers.length === 0 && filteredCustomers.length === 0
            }
            onClick={() =>
              exportCustomersCourierCsv(
                selectedCustomers.length > 0 ? selectedCustomers : filteredCustomers,
                latestParcelByCustomer,
                serialById
              )
            }
          >
            <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
            <span>
              {t.customers.exportCourierCsv} (
              {selectedCustomers.length > 0
                ? selectedCustomers.length
                : filteredCustomers.length}
              )
            </span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
            disabled={!user || pathaoSync.syncing}
            onClick={() => {
              if (!user) return;
              void syncTrackableForBusiness(user, activeBusinessId, parcels, customers, {
                forceRefresh: true,
                maxUncached: 25,
              });
              openPathaoSyncModal();
            }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0 ${
                pathaoSync.syncing ? 'animate-spin' : ''
              }`}
            />
            <span>
              Sync Pathao{pathaoSync.suggestions.length > 0 ? ` (${pathaoSync.suggestions.length})` : ''}
            </span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 sm:flex-none min-h-[40px] md:min-h-0"
            onClick={() => setCsvImportModalOpen(true)}
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
            <span>{t.customers.importCsvBtn}</span>
          </Button>
          <Button
            size="sm"
            className="w-full sm:w-auto min-h-[40px] md:min-h-0"
            onClick={() => {
              setEditingCustomer(null);
              setModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{t.customers.addCustomer}</span>
          </Button>
        </div>
      }
    >
      <div className="w-full max-w-none p-3 sm:p-5 lg:px-6 lg:py-6 space-y-4 sm:space-y-5 overflow-x-clip">
        {importNotice && (
          <div className="rounded-xl border border-[#22c55e]/30 bg-[#22c55e]/10 p-3 flex items-center justify-between gap-3 text-xs text-emerald-700 dark:text-[#4ade80]">
            <span>{importNotice}</span>
            <button
              type="button"
              onClick={() => setImportNotice(null)}
              className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer shrink-0"
            >
              {t.common.close}
            </button>
          </div>
        )}
        {actionError && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 flex items-center justify-between gap-3 text-xs text-red-600 dark:text-red-300">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer shrink-0"
            >
              {t.common.close}
            </button>
          </div>
        )}
        {pathaoNotice && (
          <div className="rounded-xl border border-[#22c55e]/30 bg-[#22c55e]/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-700 dark:text-[#4ade80]">
            <span>{pathaoNotice}</span>
            <div className="flex items-center gap-3 shrink-0">
              <Link to="/pathao" className="font-semibold underline hover:text-zinc-900 dark:hover:text-zinc-100">
                {t.nav.pathaoDelivery}
              </Link>
              <button
                type="button"
                onClick={() => setPathaoNotice(null)}
                className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        )}
        {pathaoSync.suggestions.length > 0 && (
          <div className="rounded-xl border border-[#22c55e]/40 bg-[#22c55e]/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-[#4ade80] min-w-0">
              <Truck className="w-4 h-4 shrink-0" />
              <span className="font-medium">
                {pathaoSync.suggestions.length} trackable order
                {pathaoSync.suggestions.length === 1 ? ' has' : 's have'} live Pathao status or delivery cost updates.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={openPathaoSyncModal}
              className="shrink-0"
            >
              Select &amp; Update Orders ({pathaoSync.suggestions.length})
            </Button>
          </div>
        )}

        {/* Customer Metrics */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4" aria-label="Customer Metrics">
          <Card className="p-3.5 sm:p-5 min-w-0">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">{t.customers.savedCustomers}</p>
            <p className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5 sm:mt-2 break-words">
              {metrics.totalCustomers.toLocaleString('en-BD')}
            </p>
          </Card>
          <Card className="p-3.5 sm:p-5 min-w-0">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">{t.customers.recordedOrders}</p>
            <p className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5 sm:mt-2 break-words">
              {metrics.totalOrders.toLocaleString('en-BD')}
            </p>
          </Card>
          <Card className="p-3.5 sm:p-5 min-w-0">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">Collected Amount</p>
            <p
              className={`text-lg sm:text-2xl font-semibold font-mono tabular-nums mt-1.5 sm:mt-2 break-words ${
                metrics.totalSpent < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-[#4ade80]'
              }`}
            >
              {metrics.totalSpent < 0 ? '-' : ''}
              {formatMoney(Math.abs(metrics.totalSpent), 'BDT')}
            </p>
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 truncate">
              {t.customers.deliveryExcludedNote}
            </p>
          </Card>
          <Card className="p-3.5 sm:p-5 min-w-0">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">{t.customers.totalPaidTk}</p>
            <p className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-[#4ade80] mt-1.5 sm:mt-2 break-words">
              {formatMoney(metrics.totalPaidTk, 'BDT')}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1 truncate">
              {metrics.fullPaidCount} {t.customers.fullPaidBadge}
            </p>
          </Card>
          <Card className="p-3.5 sm:p-5 min-w-0 col-span-2 sm:col-span-1">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">{t.customers.totalDueTk}</p>
            <p
              className={`text-lg sm:text-2xl font-semibold font-mono tabular-nums mt-1.5 sm:mt-2 break-words ${
                metrics.totalDueTk > 0
                  ? 'text-amber-600 dark:text-amber-300'
                  : 'text-zinc-600 dark:text-zinc-300'
              }`}
            >
              {formatMoney(metrics.totalDueTk, 'BDT')}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1 truncate">
              {metrics.dueCount} {t.customers.statusDue}
            </p>
          </Card>
        </section>

        {/* Order Outcome Category Counters & Filters (All 9 Categories + All Orders) */}
        <section
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-10 gap-2 sm:gap-2.5"
          aria-label="Order Status Categories"
        >
          {statusCategoryTiles.map((cat) => {
            const Icon = cat.icon;
            const active = statusFilter === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setStatusFilter(cat.key)}
                className={`text-left p-2.5 sm:p-3 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-1 min-h-[72px] ${
                  active
                    ? cat.activeBorder
                    : 'bg-white dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] hover:border-zinc-400 dark:hover:border-zinc-600'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 leading-tight line-clamp-2">
                    {cat.label}
                  </span>
                  <Icon className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${cat.accent}`} />
                </div>
                <p className={`text-base sm:text-lg font-semibold font-mono tabular-nums ${cat.accent}`}>
                  {cat.count.toLocaleString('en-BD')}
                </p>
              </button>
            );
          })}
        </section>

        {/* Search, Product/Size/Color Analytics Filter & Selection Bar */}
        <Card className="p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-xl">
              <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by SL #, name, phone, district, product, size, color, order ID, status..."
                className="w-full pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
              {/* Editable Phone Fraud Threshold % */}
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <label
                  htmlFor="fraud-threshold-input"
                  className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 whitespace-nowrap"
                >
                  Courier Gate ≥
                </label>
                <input
                  id="fraud-threshold-input"
                  type="number"
                  min={1}
                  max={100}
                  value={fraudThresholdInput}
                  onChange={(e) => setFraudThresholdInput(e.target.value)}
                  onBlur={() => void handleSaveThreshold()}
                  className="w-12 px-1.5 py-0.5 text-xs font-mono tabular-nums text-center bg-white dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded focus:outline-none focus:border-[#22c55e]"
                />
                <span className="text-[11px] font-mono text-zinc-500">%</span>
                {String(settings?.fraudThresholdPercent ?? 50) !== fraudThresholdInput && (
                  <button
                    type="button"
                    disabled={savingThreshold}
                    onClick={() => void handleSaveThreshold()}
                    className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-[#22c55e] text-zinc-950 cursor-pointer"
                  >
                    {savingThreshold ? '...' : 'Save'}
                  </button>
                )}
              </div>

              {pendingApprovalCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setApprovalFilter((prev) =>
                      prev === 'pending_approval' ? 'all' : 'pending_approval'
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    approvalFilter === 'pending_approval'
                      ? 'bg-amber-500 text-zinc-950 border-amber-500 font-semibold'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Website Pending ({pendingApprovalCount})</span>
                </button>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#09090b] border border-zinc-300 dark:border-[#27272a] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:border-zinc-400 cursor-pointer"
                >
                  <FilterX className="w-3.5 h-3.5 text-amber-500" />
                  <span>Reset</span>
                </button>
              )}
              {filteredCustomers.length > 0 && (
                <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-xs text-zinc-700 dark:text-zinc-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] bg-white dark:bg-[#09090b] accent-[#22c55e] cursor-pointer"
                  />
                  <span>{t.customers.selectAllVisible}</span>
                </label>
              )}
              <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                {t.customers.showingOf} {filteredCustomers.length} / {businessCustomers.length}{' '}
                {t.customers.customersWord}
              </span>
            </div>
          </div>

          {/* Product / Size / Color / Date Range Filters */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-2.5 border-t border-zinc-200 dark:border-[#27272a]">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {t.customers.productFilterLabel}
              </label>
              <select
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              >
                <option value="all">All Products</option>
                {filterOptions.products.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {t.customers.sizeFilterLabel}
              </label>
              <select
                value={sizeFilter}
                onChange={(e) => setSizeFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              >
                <option value="all">All Sizes</option>
                {filterOptions.sizes.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {t.customers.colorFilterLabel}
              </label>
              <select
                value={colorFilter}
                onChange={(e) => setColorFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              >
                <option value="all">All Colors</option>
                {filterOptions.colors.map((clr) => (
                  <option key={clr} value={clr}>
                    {clr}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                From Date
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              />
            </div>

            <div className="space-y-1 col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                To Date
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              />
            </div>
          </div>

          {/* Multi-Product Count Slider & Order Sorting */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2.5 border-t border-zinc-200 dark:border-[#27272a] items-center">
            <div className="lg:col-span-8 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center justify-between sm:justify-start gap-2 shrink-0">
                <label
                  htmlFor="min-products-slider"
                  className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  {t.customers.minProductsFilterLabel}:
                </label>
                <span className="px-2 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/30 text-[11px] font-mono font-semibold text-emerald-700 dark:text-[#4ade80]">
                  {minProductsFilter <= 1 ? '1+ (All)' : `${minProductsFilter}+ Products`}
                </span>
              </div>

              <div className="flex-1 flex items-center gap-2 min-w-[160px]">
                <input
                  id="min-products-slider"
                  type="range"
                  min={1}
                  max={maxProductCountSlider}
                  step={1}
                  value={minProductsFilter}
                  onChange={(e) => setMinProductsFilter(Number(e.target.value) || 1)}
                  className="w-full accent-[#22c55e] cursor-pointer"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 shrink-0">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setMinProductsFilter(n)}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md border transition-colors cursor-pointer ${
                      minProductsFilter === n
                        ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                        : 'bg-zinc-100 dark:bg-[#09090b] text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:border-zinc-400'
                    }`}
                  >
                    {n === 1 ? '1+ All' : `${n}+`}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 flex items-center gap-2">
              <label
                htmlFor="customers-sort-by"
                className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap"
              >
                {t.customers.sortByLabel}:
              </label>
              <select
                id="customers-sort-by"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as
                      | 'serial_asc'
                      | 'products_desc'
                      | 'products_asc'
                      | 'revenue_desc'
                      | 'date_desc'
                  )
                }
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              >
                <option value="serial_asc">Serial # (Default)</option>
                <option value="products_desc">Most Products First (Multi-Item)</option>
                <option value="products_asc">Fewest Products First</option>
                <option value="revenue_desc">Highest Order Value</option>
                <option value="date_desc">Latest Order Date</option>
              </select>
            </div>
          </div>

          {/* Live Matching Product / Size Sales Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums">
              <span className="text-zinc-600 dark:text-zinc-400">
                {t.customers.filteredOrdersLabel}:{' '}
                <strong className="text-zinc-900 dark:text-zinc-100">
                  {filteredAnalytics.matchingOrders.toLocaleString('en-BD')}
                </strong>
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">
                {t.customers.unitsSoldLabel}:{' '}
                <strong className="text-emerald-700 dark:text-[#4ade80]">
                  {filteredAnalytics.unitsSold.toLocaleString('en-BD')} pcs
                </strong>
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">
                {t.customers.filteredRevenueLabel}:{' '}
                <strong
                  className={
                    filteredAnalytics.netRevenue < 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-[#4ade80]'
                  }
                >
                  {filteredAnalytics.netRevenue < 0 ? '-' : ''}
                  {formatMoney(Math.abs(filteredAnalytics.netRevenue), 'BDT')}
                </strong>
              </span>
            </div>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {t.customers.deliveryExcludedNote}
            </span>
          </div>

          {selectedCustomers.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-zinc-200 dark:border-[#27272a] text-xs">
              <span className="font-medium text-emerald-700 dark:text-[#4ade80] font-mono tabular-nums">
                {selectedCustomers.length} {t.customers.selectedCountWord}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={Boolean(batchSafetyModal?.loading)}
                  onClick={() => void handleCheckSelectedCustomersSafety()}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                  <span>Check Safety ({selectedCustomers.length})</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={checkingFraudId !== null}
                  onClick={() => void openSelectedPathaoDispatch()}
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Send to Pathao ({selectedCustomers.length})</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const parcelsByCustomer: Record<string, PathaoParcel | null> = {};
                    for (const cust of selectedCustomers) {
                      const p = latestParcelByCustomer[cust.id];
                      parcelsByCustomer[cust.id] = p ? stripNonCloneable(p) : null;
                    }
                    navigate('/receipts', {
                      state: {
                        bulkCustomers: selectedCustomers.map((cust) =>
                          stripNonCloneable(cust)
                        ),
                        parcelsByCustomer,
                      },
                    });
                  }}
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                  <span>Bulk Stickers / Receipts ({selectedCustomers.length})</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    exportCustomersOrdersCsv(selectedCustomers, latestParcelByCustomer, serialById)
                  }
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                  <span>
                    {t.customers.exportSelectedCsv} ({selectedCustomers.length})
                  </span>
                </Button>
                {confirmBulkDelete ? (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 border border-red-300 dark:border-red-500/40">
                    <span className="font-medium text-red-700 dark:text-red-300">
                      Delete {selectedCustomers.length}?
                    </span>
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => void handleBulkDeleteCustomers()}
                      className="font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {bulkDeleting ? 'Deleting...' : t.common.delete}
                    </button>
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => setConfirmBulkDelete(false)}
                      className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                    >
                      {t.common.no}
                    </button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10"
                    onClick={() => setConfirmBulkDelete(true)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedCustomers.length})</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setConfirmBulkDelete(false);
                  }}
                >
                  {t.customers.clearSelection}
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* Customers Directory Table */}
        <Card className="overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 bg-zinc-200 dark:bg-zinc-900 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredCustomers.length === 0 ? (
            <div className="p-10 sm:p-12 text-center">
              <Users className="w-8 h-8 text-zinc-400 dark:text-zinc-600 mx-auto mb-3" />
              <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{t.customers.noCustomersTitle}</p>
              <p className="text-xs text-zinc-500 mt-1">
                {t.customers.noCustomersDesc}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={resetAllFilters}
                  >
                    {t.customers.filterAllOrders}
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingCustomer(null);
                    setModalOpen(true);
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.customers.addFirstCustomer}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile & Tablet Customer Cards (zero horizontal scroll) */}
              <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-4 md:p-4 divide-zinc-200 dark:divide-[#27272a]">
                {filteredCustomers.map((c) => {
                  const fullAddress = [c.address, c.area, c.zone, c.district]
                    .filter(Boolean)
                    .join(', ');
                  const orderTotals = getCustomerOrderTotals(c);
                  const orderItems = orderTotals.items;
                  const deliveryCharge = orderTotals.deliveryCharge;
                  const orderTotal = orderTotals.orderTotal;
                  const netProductRev = getCustomerPaidProductRevenue(c);
                  const currentStatus = normalizeCustomerOrderStatus(c.orderStatus);
                  const hasOrderMeta = Boolean(
                    orderTotals.hasItems ||
                      c.productName ||
                      c.productSize ||
                      deliveryCharge > 0 ||
                      orderTotal > 0 ||
                      c.orderDetails ||
                      c.merchantOrderId ||
                      c.itemType
                  );

                  const serialNo = serialById[c.id] ?? 1;
                  const displayOrderDate = c.orderDate || c.lastOrderDate || '—';
                  const isSelected = selectedIds.has(c.id);
                  const payment = resolveCustomerPayment(c);

                  return (
                    <div
                      key={c.id}
                      className={`p-3.5 sm:p-4 md:rounded-xl md:border md:border-zinc-200 dark:md:border-[#27272a] space-y-3 min-w-0 overflow-hidden transition-colors ${
                        isSelected
                          ? 'bg-[#22c55e]/5 md:border-[#22c55e]/40'
                          : 'md:bg-zinc-50 dark:md:bg-[#121214]'
                      }`}
                    >
                      {/* Serial Number & Order Date First */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-[#27272a]/70">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectOne(c.id)}
                            aria-label={`Select #${serialNo} ${c.name}`}
                            className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] bg-white dark:bg-[#09090b] accent-[#22c55e] cursor-pointer shrink-0"
                          />
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#22c55e]/15 border border-[#22c55e]/30 font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-[#4ade80] shrink-0">
                            #{serialNo}
                          </span>
                          <span className="font-mono tabular-nums text-xs text-zinc-600 dark:text-zinc-300 truncate">
                            {displayOrderDate}
                          </span>
                          {getCustomerProductCount(c) > 1 && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                              {getCustomerProductCount(c)} pcs
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-full">
                          {c.numberOption || 'Call / Phone'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 break-words">{c.name}</p>
                            {c.source === 'website' && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                                Website
                              </span>
                            )}
                            {c.approvalStatus === 'pending_approval' && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                Needs Approval
                              </span>
                            )}
                          </div>
                          {c.email && (
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 break-all mt-0.5">{c.email}</p>
                          )}
                        </div>
                        <div className="shrink-0">
                          <span className="block font-mono tabular-nums text-xs text-emerald-600 dark:text-[#4ade80]">
                            {c.phone}
                          </span>
                        </div>
                      </div>

                      {fullAddress && (
                        <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed break-words">{fullAddress}</p>
                      )}

                      {hasOrderMeta && (
                        <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-1.5 text-xs min-w-0">
                          {orderItems.length > 0 ? (
                            <div className="space-y-1">
                              {orderItems.map((it, idx) => {
                                const variantTag = [it.productColor, it.productSize]
                                  .filter(Boolean)
                                  .join(' · ');
                                return (
                                  <div
                                    key={it.id || idx}
                                    className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
                                  >
                                    <span className="font-medium text-zinc-900 dark:text-zinc-100 break-words min-w-0">
                                      {orderItems.length > 1 ? `${idx + 1}. ` : ''}
                                      {it.productName || 'Order Item'}
                                      {variantTag ? (
                                        <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                                          {' '}
                                          ({variantTag})
                                        </span>
                                      ) : null}
                                    </span>
                                    {(it.quantity > 0 || it.unitPrice > 0) && (
                                      <span className="text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-300 shrink-0">
                                        {it.quantity > 0 ? `${it.quantity} × ` : ''}
                                        {formatMoney(it.unitPrice, 'BDT')}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                              {(deliveryCharge > 0 || orderTotal > 0) && (
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-200 dark:border-[#27272a]/70 text-[11px] font-mono tabular-nums">
                                  {deliveryCharge > 0 ? (
                                    <span className="text-zinc-500 dark:text-zinc-400">
                                      {t.customers.deliveryChargeShort}: +{formatMoney(deliveryCharge, 'BDT')}
                                    </span>
                                  ) : (
                                    <span />
                                  )}
                                  {orderTotal > 0 && (
                                    <span className="text-emerald-700 dark:text-[#4ade80] font-semibold">
                                      COD: {formatMoney(orderTotal, 'BDT')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                              <span className="font-medium text-zinc-900 dark:text-zinc-100 break-words min-w-0">
                                {c.productName || 'Order Item'}
                              </span>
                              {(deliveryCharge > 0 || orderTotal > 0) && (
                                <span className="font-mono tabular-nums text-emerald-700 dark:text-[#4ade80] font-semibold shrink-0">
                                  COD: {formatMoney(orderTotal || deliveryCharge, 'BDT')}
                                </span>
                              )}
                            </div>
                          )}
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono break-words">
                            {c.itemType === 'document' ? 'document' : 'parcel'} ·{' '}
                            {c.itemWeight && c.itemWeight > 0 ? c.itemWeight : 0.5} kg
                            {c.merchantOrderId ? ` · #${c.merchantOrderId}` : ''}
                            {c.storeName ? ` · ${c.storeName}` : ''}
                          </p>
                          {c.orderDetails && (
                            <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed pt-0.5 break-words">
                              {c.orderDetails}
                            </p>
                          )}
                          {c.returnReason && (
                            <p className="text-[11px] text-red-600 dark:text-red-300 leading-relaxed pt-0.5 break-words">
                              Return reason: {c.returnReason}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-2 text-xs min-w-0">
                        <div className="grid grid-cols-2 gap-2">
                          <div className="min-w-0">
                            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">{t.customers.orders}</span>
                            <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 font-medium">
                              {c.totalOrders || 0}
                            </span>
                          </div>
                          <div className="text-right min-w-0">
                            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                              Collected Amount
                            </span>
                            <span
                              className={`font-mono tabular-nums font-semibold break-words ${
                                netProductRev < 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-emerald-700 dark:text-[#4ade80]'
                              }`}
                            >
                              {netProductRev < 0 ? '-' : ''}
                              {formatMoney(Math.abs(netProductRev), 'BDT')}
                            </span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-zinc-200 dark:border-[#27272a]/70 flex flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {payment.isFullPaid ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#22c55e]/15 border border-[#22c55e]/30 text-[11px] font-semibold text-emerald-700 dark:text-[#4ade80]">
                                {t.customers.fullPaidBadge}
                              </span>
                            ) : payment.hasDue ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                {payment.paidAmount > 0
                                  ? t.customers.partialDueBadge
                                  : t.customers.duePendingBadge}
                              </span>
                            ) : null}
                            <span className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-[#4ade80]">
                              {t.customers.paidTkLabel.replace(' (৳)', '')}: {formatMoney(payment.paidAmount, 'BDT')}
                            </span>
                            <span className="text-zinc-400 dark:text-zinc-600">·</span>
                            <span
                              className={`font-mono tabular-nums text-[11px] ${
                                payment.hasDue ? 'text-amber-600 dark:text-amber-300 font-semibold' : 'text-zinc-500 dark:text-zinc-400'
                              }`}
                            >
                              {t.customers.dueTkLabel.replace(' (৳)', '')}: {formatMoney(payment.dueAmount, 'BDT')}
                            </span>
                          </div>

                          {payment.hasDue && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={updatingPaymentId === c.id}
                                onClick={() => {
                                  setPayDueId((prev) => (prev === c.id ? null : c.id));
                                  setPayDueInput(String(payment.dueAmount));
                                }}
                                className="px-2.5 py-1.5 min-h-[34px] text-[11px] font-medium rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                              >
                                {t.customers.payDueBtn}
                              </button>
                              <button
                                type="button"
                                disabled={updatingPaymentId === c.id}
                                onClick={() => void handleMarkFullPaid(c)}
                                className="px-2.5 py-1.5 min-h-[34px] text-[11px] font-semibold rounded-md border border-[#22c55e]/40 bg-[#22c55e]/15 text-emerald-700 dark:text-[#4ade80] hover:bg-[#22c55e]/25 cursor-pointer"
                              >
                                {t.customers.markPaidBtn}
                              </button>
                            </div>
                          )}
                        </div>

                        {payDueId === c.id && payment.hasDue && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={payDueInput}
                              onChange={(e) => setPayDueInput(e.target.value)}
                              placeholder={t.customers.addPaidPlaceholder}
                              className="flex-1 min-w-[110px] px-2.5 py-1.5 min-h-[38px] text-base sm:text-xs font-mono bg-white dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                            />
                            <button
                              type="button"
                              disabled={updatingPaymentId === c.id}
                              onClick={() => void handleApplyPayDue(c)}
                              className="px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg bg-[#22c55e] text-zinc-950 cursor-pointer"
                            >
                              {t.customers.applyPayBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPayDueId(null);
                                setPayDueInput('');
                              }}
                              className="px-2.5 py-1.5 min-h-[38px] text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                            >
                              {t.common.close}
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
                          <label
                            htmlFor={`mobile-order-status-${c.id}`}
                            className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400"
                          >
                            {t.customers.orderStatusLabel}
                          </label>
                          <select
                            id={`mobile-order-status-${c.id}`}
                            value={currentStatus}
                            disabled={updatingStatusId === c.id}
                            onChange={(e) =>
                              void handleQuickStatusChange(
                                c,
                                e.target.value as CustomerOrderStatus
                              )
                            }
                            className={`w-full sm:w-auto sm:min-w-[190px] min-w-0 px-2.5 py-1.5 min-h-[40px] text-base sm:text-xs font-medium rounded-lg border focus:outline-none focus:border-[#22c55e] cursor-pointer ${getOrderStatusSelectStyle(
                              currentStatus
                            )}`}
                          >
                            {CUSTOMER_ORDER_STATUSES.map((st) => (
                              <option key={st.value} value={st.value}>
                                {statusLabels[st.value] || st.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {currentStatus === 'booked' && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30">
                            <label
                              htmlFor={`mobile-booked-date-${c.id}`}
                              className="text-[11px] font-medium text-sky-700 dark:text-sky-300"
                            >
                              {t.customers.bookedDateLabel}
                            </label>
                            <input
                              id={`mobile-booked-date-${c.id}`}
                              type="date"
                              value={c.bookedDate || getTodayDhakaDate()}
                              disabled={updatingStatusId === c.id}
                              onChange={(e) =>
                                void handleQuickBookedDateChange(c, e.target.value)
                              }
                              className="w-full sm:w-auto min-w-0 px-2.5 py-1.5 min-h-[38px] text-base sm:text-xs font-mono bg-white dark:bg-[#09090b] text-sky-700 dark:text-sky-200 border border-sky-500/40 rounded-lg focus:outline-none focus:border-sky-400"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {c.approvalStatus === 'pending_approval' && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="flex-1 min-w-[95px] min-h-[40px]"
                              disabled={approvingId === c.id}
                              onClick={() => void handleApproveWebsiteOrder(c, 'approved')}
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="min-h-[40px] text-red-600 dark:text-red-400"
                              disabled={approvingId === c.id}
                              onClick={() => void handleApproveWebsiteOrder(c, 'rejected')}
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="flex-1 min-w-[120px] min-h-[40px] overflow-hidden"
                          disabled={checkingFraudId === c.id}
                          onClick={() => void initiatePathaoDispatch(c)}
                        >
                          <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                          <span className="truncate">
                            {checkingFraudId === c.id
                              ? 'Checking...'
                              : latestParcelByCustomer[c.id]?.consignmentId
                              ? latestParcelByCustomer[c.id].consignmentId
                              : t.customers.sendToPathaoBtn}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="flex-1 min-w-[100px] min-h-[40px]"
                          onClick={() =>
                            navigate('/receipts', {
                              state: {
                                customer: stripNonCloneable(c),
                                parcel: latestParcelByCustomer[c.id]
                                  ? stripNonCloneable(latestParcelByCustomer[c.id])
                                  : null,
                              },
                            })
                          }
                        >
                          <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                          <span className="truncate">{t.customers.receiptBtn}</span>
                        </Button>
                        <div className="flex items-center gap-2 ml-auto shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleCheckCustomerSafety(c)}
                            aria-label={`Check safety for ${c.name}`}
                            title="Check Pathao & Store Safety"
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-emerald-600 dark:text-[#4ade80] hover:border-emerald-400 rounded-lg cursor-pointer"
                          >
                            <ShieldCheck className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomer(c);
                              setModalOpen(true);
                            }}
                            aria-label={`Edit ${c.name}`}
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-[#4ade80] rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {confirmDeleteId === c.id ? (
                            <div className="inline-flex items-center gap-2 bg-red-500/10 border border-red-500/30 rounded-lg px-2.5 min-h-[40px]">
                              <button
                                type="button"
                                disabled={deletingId === c.id}
                                onClick={() => void handleDeleteCustomer(c)}
                                className="text-xs font-semibold text-red-600 dark:text-red-400 disabled:opacity-50 cursor-pointer"
                              >
                                {t.common.delete}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-zinc-500 dark:text-zinc-400 cursor-pointer"
                              >
                                {t.common.no}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(c.id)}
                              aria-label={`Delete ${c.name}`}
                              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:text-red-600 dark:hover:text-red-400 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Full-Width Customers Table */}
              <div className="hidden lg:block w-full overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#121214] text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      <th className="py-3 pl-4 pr-2 w-9">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          aria-label={t.customers.selectAllVisible}
                          className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] bg-white dark:bg-[#09090b] accent-[#22c55e] cursor-pointer"
                        />
                      </th>
                      <th className="py-3 px-3 whitespace-nowrap">
                        {t.customers.serialNoCol} / {t.customers.orderDateCol}
                      </th>
                      <th className="py-3 px-3">{t.customers.customer} & {t.customers.bdPhone}</th>
                      <th className="py-3 px-3">{t.customers.districtAddress}</th>
                      <th className="py-3 px-3">{t.customers.orderProductCol}</th>
                      <th className="py-3 px-3">{t.customers.orderStatusLabel}</th>
                      <th className="py-3 px-3">{t.customers.paymentCol}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">
                        {t.customers.orders} / Collected Amount
                      </th>
                      <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">{t.common.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-[#27272a] text-sm">
                    {filteredCustomers.map((c) => {
                      const serialNo = serialById[c.id] ?? 1;
                      const displayOrderDate = c.orderDate || c.lastOrderDate || '—';
                      const orderTotals = getCustomerOrderTotals(c);
                      const orderItems = orderTotals.items;
                      const deliveryCharge = orderTotals.deliveryCharge;
                      const orderTotal = orderTotals.orderTotal;
                      const netProductRev = getCustomerPaidProductRevenue(c);
                      const currentStatus = normalizeCustomerOrderStatus(c.orderStatus);
                      const isSelected = selectedIds.has(c.id);
                      const payment = resolveCustomerPayment(c);

                      return (
                        <tr
                          key={c.id}
                          className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors align-top ${
                            isSelected ? 'bg-[#22c55e]/5' : ''
                          }`}
                        >
                          <td className="py-3 pl-4 pr-2 w-9">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOne(c.id)}
                              aria-label={`Select #${serialNo} ${c.name}`}
                              className="mt-0.5 w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] bg-white dark:bg-[#09090b] accent-[#22c55e] cursor-pointer"
                            />
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/30 font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-[#4ade80]">
                              #{serialNo}
                            </span>
                            <p className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                              {displayOrderDate}
                            </p>
                            {getCustomerProductCount(c) > 1 && (
                              <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                                {getCustomerProductCount(c)} pcs
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 min-w-[160px] max-w-[220px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-medium text-zinc-900 dark:text-zinc-100 break-words">{c.name}</p>
                              {c.source === 'website' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                                  Website
                                </span>
                              )}
                              {c.approvalStatus === 'pending_approval' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                  Needs Approval
                                </span>
                              )}
                            </div>
                            <p className="font-mono tabular-nums text-xs text-emerald-600 dark:text-[#4ade80] mt-0.5">
                              {c.phone}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                              {c.numberOption || 'Call / Phone'}
                              {c.email ? ` · ${c.email}` : ''}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-xs text-zinc-700 dark:text-zinc-300 min-w-[160px] max-w-[240px]">
                            {c.address && <p className="line-clamp-2 break-words">{c.address}</p>}
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 break-words">
                              {[c.district, c.zone, c.area].filter(Boolean).join(' · ')}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-xs min-w-[215px] max-w-[300px]">
                            <div className="space-y-1">
                              {orderItems.length > 0 ? (
                                orderItems.map((it, idx) => {
                                  const variantTag = [it.productColor, it.productSize]
                                    .filter(Boolean)
                                    .join(' · ');
                                  return (
                                    <p key={it.id || idx} className="text-zinc-900 dark:text-zinc-100 break-words leading-snug">
                                      <span className="font-medium">
                                        {orderItems.length > 1 ? `${idx + 1}. ` : ''}
                                        {it.productName || 'Order Item'}
                                      </span>
                                      {variantTag ? (
                                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                          {' '}
                                          ({variantTag})
                                        </span>
                                      ) : null}
                                      {it.unitPrice > 0 || it.quantity > 0 ? (
                                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                          {' · '}
                                          {it.quantity > 0 ? `${it.quantity}×` : ''}
                                          {formatMoney(it.unitPrice, 'BDT')}
                                        </span>
                                      ) : null}
                                    </p>
                                  );
                                })
                              ) : c.productName ? (
                                <p className="font-medium text-zinc-900 dark:text-zinc-100 break-words">{c.productName}</p>
                              ) : null}
                              {(deliveryCharge > 0 || orderTotal > 0) && (
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums break-words">
                                  {deliveryCharge > 0
                                    ? `${t.customers.deliveryChargeShort}: +${formatMoney(deliveryCharge, 'BDT')} · `
                                    : ''}
                                  {orderTotal > 0 ? (
                                    <span className="text-emerald-700 dark:text-[#4ade80] font-semibold">
                                      COD: {formatMoney(orderTotal, 'BDT')}
                                    </span>
                                  ) : null}
                                </p>
                              )}
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono break-words">
                                {c.itemType === 'document' ? 'document' : 'parcel'} ·{' '}
                                {c.itemWeight && c.itemWeight > 0 ? c.itemWeight : 0.5} kg
                                {c.merchantOrderId ? ` · #${c.merchantOrderId}` : ''}
                              </p>
                              {c.orderDetails && (
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2 break-words">
                                  {c.orderDetails}
                                </p>
                              )}
                              {c.returnReason && (
                                <p className="text-[11px] text-red-600 dark:text-red-300 break-words">
                                  Return reason: {c.returnReason}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 min-w-[165px]">
                            <div className="space-y-1.5">
                              <select
                                aria-label={`${t.customers.orderStatusLabel} for ${c.name}`}
                                value={currentStatus}
                                disabled={updatingStatusId === c.id}
                                onChange={(e) =>
                                  void handleQuickStatusChange(
                                    c,
                                    e.target.value as CustomerOrderStatus
                                  )
                                }
                                className={`w-full px-2.5 py-1.5 text-xs font-medium rounded-lg border focus:outline-none focus:border-[#22c55e] cursor-pointer ${getOrderStatusSelectStyle(
                                  currentStatus
                                )}`}
                              >
                                {CUSTOMER_ORDER_STATUSES.map((st) => (
                                  <option key={st.value} value={st.value}>
                                    {statusLabels[st.value] || st.label}
                                  </option>
                                ))}
                              </select>
                              {currentStatus === 'booked' && (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-medium text-sky-700 dark:text-sky-300 whitespace-nowrap">
                                    {t.customers.bookedDateLabel}:
                                  </span>
                                  <input
                                    type="date"
                                    aria-label={`${t.customers.bookedDateLabel} for ${c.name}`}
                                    value={c.bookedDate || getTodayDhakaDate()}
                                    disabled={updatingStatusId === c.id}
                                    onChange={(e) =>
                                      void handleQuickBookedDateChange(c, e.target.value)
                                    }
                                    className="px-1.5 py-0.5 text-[11px] font-mono bg-white dark:bg-[#09090b] text-sky-700 dark:text-sky-200 border border-sky-500/40 rounded focus:outline-none focus:border-sky-400"
                                  />
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs whitespace-nowrap">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                {payment.isFullPaid ? (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/30 text-[11px] font-semibold text-emerald-700 dark:text-[#4ade80]">
                                    {t.customers.fullPaidBadge}
                                  </span>
                                ) : payment.hasDue ? (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                    {payment.paidAmount > 0
                                      ? t.customers.partialDueBadge
                                      : t.customers.duePendingBadge}
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">—</span>
                                )}
                              </div>
                              <p className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-[#4ade80]">
                                {t.customers.paidTkLabel.replace(' (৳)', '')}: {formatMoney(payment.paidAmount, 'BDT')}
                              </p>
                              <p
                                className={`font-mono tabular-nums text-[11px] ${
                                  payment.hasDue ? 'text-amber-600 dark:text-amber-300 font-semibold' : 'text-zinc-400 dark:text-zinc-500'
                                }`}
                              >
                                {t.customers.dueTkLabel.replace(' (৳)', '')}: {formatMoney(payment.dueAmount, 'BDT')}
                              </p>
                              {payment.hasDue && (
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  {payDueId === c.id ? (
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={payDueInput}
                                        onChange={(e) => setPayDueInput(e.target.value)}
                                        placeholder={t.customers.addPaidPlaceholder}
                                        className="w-20 px-1.5 py-0.5 text-[11px] font-mono bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded focus:outline-none focus:border-[#22c55e]"
                                      />
                                      <button
                                        type="button"
                                        disabled={updatingPaymentId === c.id}
                                        onClick={() => void handleApplyPayDue(c)}
                                        className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-[#22c55e] text-zinc-950 cursor-pointer"
                                      >
                                        {t.customers.applyPayBtn}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPayDueId(null);
                                          setPayDueInput('');
                                        }}
                                        className="px-1 py-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={updatingPaymentId === c.id}
                                        onClick={() => {
                                          setPayDueId(c.id);
                                          setPayDueInput(String(payment.dueAmount));
                                        }}
                                        className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                                      >
                                        {t.customers.payDueBtn}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={updatingPaymentId === c.id}
                                        onClick={() => void handleMarkFullPaid(c)}
                                        className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-[#22c55e]/40 bg-[#22c55e]/15 text-emerald-700 dark:text-[#4ade80] hover:bg-[#22c55e]/25 cursor-pointer"
                                      >
                                        {t.customers.markPaidBtn}
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <p
                              className={`font-mono tabular-nums font-semibold ${
                                netProductRev < 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-emerald-700 dark:text-[#4ade80]'
                              }`}
                            >
                              {netProductRev < 0 ? '-' : ''}
                              {formatMoney(Math.abs(netProductRev), 'BDT')}
                            </p>
                            <p className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {c.totalOrders || 0} {t.dashboard.ordersWord}
                            </p>
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {c.approvalStatus === 'pending_approval' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={approvingId === c.id}
                                    onClick={() => void handleApproveWebsiteOrder(c, 'approved')}
                                    className="px-2 py-1 text-xs font-semibold rounded-md bg-[#22c55e] text-zinc-950 cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={approvingId === c.id}
                                    onClick={() => void handleApproveWebsiteOrder(c, 'rejected')}
                                    className="px-2 py-1 text-xs font-medium rounded-md border border-red-500/40 text-red-600 dark:text-red-400 cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={checkingFraudId === c.id}
                                onClick={() => void initiatePathaoDispatch(c)}
                                title={
                                  latestParcelByCustomer[c.id]
                                    ? `Courier: ${latestParcelByCustomer[c.id].orderStatus}`
                                    : t.pathao.modalTitle
                                }
                              >
                                <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                                <span className="hidden xl:inline">
                                  {checkingFraudId === c.id
                                    ? 'Checking...'
                                    : latestParcelByCustomer[c.id]?.consignmentId
                                    ? latestParcelByCustomer[c.id].consignmentId
                                    : t.customers.sendToPathaoBtn}
                                </span>
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  navigate('/receipts', {
                                    state: {
                                      customer: stripNonCloneable(c),
                                      parcel: latestParcelByCustomer[c.id]
                                        ? stripNonCloneable(latestParcelByCustomer[c.id])
                                        : null,
                                    },
                                  })
                                }
                                title={t.customers.receiptBtn}
                              >
                                <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                                <span className="hidden xl:inline">{t.customers.receiptBtn}</span>
                              </Button>
                              <button
                                type="button"
                                onClick={() => void handleCheckCustomerSafety(c)}
                                aria-label={`Check safety for ${c.name}`}
                                title="Check Pathao & Store Safety"
                                className="p-1.5 text-emerald-600 dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-[#22c55e]/10 rounded-md cursor-pointer"
                              >
                                <ShieldCheck className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCustomer(c);
                                  setModalOpen(true);
                                }}
                                aria-label={`Edit ${c.name}`}
                                className="p-1.5 text-zinc-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-[#4ade80] rounded-md cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              {confirmDeleteId === c.id ? (
                                <div className="inline-flex items-center gap-1 bg-red-500/10 border border-red-500/30 rounded px-2 py-0.5">
                                  <button
                                    type="button"
                                    disabled={deletingId === c.id}
                                    onClick={() => void handleDeleteCustomer(c)}
                                    className="text-xs font-semibold text-red-600 dark:text-red-400 disabled:opacity-50 cursor-pointer"
                                  >
                                    {t.common.delete}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-xs text-zinc-500 dark:text-zinc-400 cursor-pointer"
                                  >
                                    {t.common.no}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(c.id)}
                                  aria-label={`Delete ${c.name}`}
                                  className="p-1.5 text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>

      {user && (
        <CustomerModal
          open={modalOpen}
          user={user}
          editingCustomer={editingCustomer}
          nextSerialNumber={
            editingCustomer
              ? serialById[editingCustomer.id] || nextSerialNumber
              : nextSerialNumber
          }
          onClose={() => {
            setModalOpen(false);
            setEditingCustomer(null);
          }}
          onSavedAndSendPathao={(savedCustomer) => {
            void initiatePathaoDispatch(savedCustomer);
          }}
        />
      )}

      {user && (
        <CustomerCsvImportModal
          open={csvImportModalOpen}
          user={user}
          onClose={() => setCsvImportModalOpen(false)}
          onImported={(count) =>
            setImportNotice(`Successfully imported ${count} customer order${count === 1 ? '' : 's'} from CSV.`)
          }
        />
      )}

      {user && (
        <PathaoDispatchModal
          open={pathaoModalOpen}
          user={user}
          customer={pathaoCustomer}
          onClose={() => {
            setPathaoModalOpen(false);
            setPathaoCustomer(null);
          }}
          onSuccess={(result) => {
            setSelectedIds(new Set());
            setPathaoNotice(
              result.mode === 'api'
                ? `${t.pathao.dispatchSuccessPrefix} ${result.consignmentId}`
                : t.pathao.queueSuccessMsg
            );
          }}
        />
      )}

      {/* Batch Send Selected Orders to Pathao / Courier Modal */}
      <Modal
        open={batchPathaoOpen}
        onClose={() => {
          if (!batchSubmitting) setBatchPathaoOpen(false);
        }}
        maxWidthClass="max-w-2xl"
        title={`Send ${selectedCustomers.length} Selected Orders to Courier`}
        subtitle={`Automatic phone fraud check uses your ≥${activeFraudThreshold}% delivery ratio gate.`}
      >
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto max-h-[78vh] text-xs">
          {batchError && (
            <div className="border border-red-500/30 bg-red-500/10 rounded-lg p-3 text-red-600 dark:text-red-300">
              {batchError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="batch-courier-integ"
                className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Courier Account
              </label>
              <select
                id="batch-courier-integ"
                value={batchIntegrationId}
                onChange={(e) => setBatchIntegrationId(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              >
                {activeCourierIntegrations.map((integ) => (
                  <option key={integ.id} value={integ.id}>
                    {integ.label} — {COURIER_PROVIDER_LABELS[integ.provider]} ({integ.environment})
                  </option>
                ))}
                {(activeCourierIntegrations.length === 0 ||
                  batchServerStatus?.accountScope === 'default') && (
                  <option value="">Default Pathao Configuration</option>
                )}
              </select>
            </div>

            {batchProvider === 'pathao' && (
              <div>
                <label
                  htmlFor="batch-pathao-store"
                  className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Pathao Pickup Store
                </label>
                {batchStores.length > 0 ? (
                  <select
                    id="batch-pathao-store"
                    value={batchStoreId}
                    onChange={(e) => setBatchStoreId(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                  >
                    {batchStores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name} (#{s.store_id})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="batch-pathao-store"
                    type="number"
                    min="0"
                    value={Number(batchStoreId) > 0 ? batchStoreId : ''}
                    onChange={(e) => setBatchStoreId(e.target.value)}
                    placeholder="Optional Pathao Store ID"
                    className="w-full px-3 py-2 font-mono bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                  />
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span>Selected Orders ({selectedCustomers.length})</span>
              {batchChecksLoading && <span>Checking phone fraud scores...</span>}
            </div>
            <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-xl overflow-hidden">
              {selectedCustomers.map((c) => {
                const totals = getCustomerOrderTotals(c);
                const cod =
                  totals.orderTotal > 0
                    ? Math.max(0, Math.round(totals.orderTotal - Math.max(0, Number(c.paidAmount) || 0)))
                    : Math.round(c.totalSpent || 0);
                const check = batchPhoneChecks[c.id];
                const gate = check
                  ? evaluatePhoneCourierGate(
                      check.successRate,
                      check.hasHistory,
                      activeFraudThreshold
                    )
                  : { shouldWarn: false };
                const approved = batchFraudApprovedIds.has(c.id);

                return (
                  <div
                    key={c.id}
                    className="p-3 bg-zinc-50/70 dark:bg-[#09090b]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {c.name}{' '}
                        <span className="font-mono font-normal text-zinc-500">· {c.phone}</span>
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {formatCustomerOrderItemsSummary(c)} · COD:{' '}
                        <span className="font-mono text-emerald-700 dark:text-[#4ade80]">
                          {formatMoney(cod, 'BDT')}
                        </span>
                      </p>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      {check && gate.shouldWarn ? (
                        <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={approved}
                            onChange={(e) => {
                              setBatchFraudApprovedIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(c.id);
                                else next.delete(c.id);
                                return next;
                              });
                            }}
                            className="w-3.5 h-3.5 accent-[#22c55e]"
                          />
                          <span>
                            {check.successRate}%
                            {check.pathaoStats?.available && check.pathaoStats.processed > 0
                              ? ` (${check.pathaoStats.delivered}/${check.pathaoStats.processed} Pathao)`
                              : ''}{' '}
                            — Approve
                          </span>
                        </label>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-[#22c55e]/10 border border-emerald-200 dark:border-[#22c55e]/30 text-[11px] text-emerald-700 dark:text-[#4ade80]">
                          {check?.pathaoStats?.available && check.pathaoStats.processed > 0
                            ? `${check.pathaoStats.delivered}/${check.pathaoStats.processed} Pathao (${check.pathaoStats.customerRating})`
                            : check?.hasHistory
                            ? `${check.successRate}% OK`
                            : 'Ready'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-zinc-200 dark:border-[#27272a] flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={Boolean(batchSubmitting)}
              onClick={() => setBatchPathaoOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={Boolean(batchSubmitting)}
              onClick={() => void handleRunBatchDispatch('queued')}
            >
              <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>{batchSubmitting === 'queued' ? 'Queueing...' : 'Save Selected to Queue'}</span>
            </Button>
            <Button
              type="button"
              disabled={
                Boolean(batchSubmitting) ||
                batchChecksLoading ||
                (batchProvider === 'pathao' && !batchServerStatus?.configured) ||
                batchProvider === 'custom'
              }
              onClick={() => void handleRunBatchDispatch('api')}
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {batchSubmitting === 'api'
                  ? 'Sending...'
                  : `Send via ${COURIER_PROVIDER_LABELS[batchProvider]}`}
              </span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Courier Phone Fraud Risk Confirmation Modal */}
      <Modal
        open={Boolean(fraudWarningModal)}
        onClose={() => setFraudWarningModal(null)}
        maxWidthClass="max-w-lg"
        title="Courier Success Rate Warning"
        subtitle="Verify with the buyer before sending this parcel to Pathao."
      >
        {fraudWarningModal && (
          <div className="p-4 sm:p-6 space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5 text-amber-800 dark:text-amber-200">
              <p className="font-semibold text-sm flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Success Rate {fraudWarningModal.check.successRate}% (Below {activeFraudThreshold}% Gate)
                </span>
              </p>
              <p className="font-mono text-[11px]">
                Customer: {fraudWarningModal.customer.name} · {fraudWarningModal.customer.phone}
              </p>
            </div>

            <PathaoCustomerRatingCard
              compact
              result={fraudWarningModal.check}
              threshold={activeFraudThreshold}
            />

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setFraudWarningModal(null)}
              >
                Cancel Dispatch
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const nextCustomer = fraudWarningModal.customer;
                  setFraudWarningModal(null);
                  setPathaoCustomer(nextCustomer);
                  setPathaoModalOpen(true);
                }}
              >
                Contacted Buyer — Dispatch Now
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Customer Safety / Pathao Rating Check Modal */}
      <Modal
        open={Boolean(safetyModal)}
        onClose={() => setSafetyModal(null)}
        maxWidthClass="max-w-lg"
        title="Customer Delivery Safety Check"
        subtitle={
          safetyModal
            ? `${safetyModal.customer.name} · ${toLocalBdPhone11(safetyModal.customer.phone)}`
            : ''
        }
      >
        {safetyModal && (
          <div className="p-4 sm:p-6 space-y-4 text-xs">
            {safetyModal.loading ? (
              <div className="py-8 text-center space-y-2 text-zinc-500 dark:text-zinc-400">
                <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
                <p>Checking Pathao network & store history...</p>
              </div>
            ) : safetyModal.error ? (
              <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300">
                {safetyModal.error}
              </div>
            ) : safetyModal.check ? (
              <PathaoCustomerRatingCard
                result={safetyModal.check}
                threshold={activeFraudThreshold}
              />
            ) : null}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-[#27272a]">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSafetyModal(null)}
              >
                Close
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const nextCustomer = safetyModal.customer;
                  setSafetyModal(null);
                  setPathaoCustomer(nextCustomer);
                  setPathaoModalOpen(true);
                }}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Dispatch via Pathao</span>
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk Selected Customers Pathao Safety Check Modal */}
      <Modal
        open={Boolean(batchSafetyModal)}
        onClose={() => {
          batchSafetyRunIdRef.current += 1;
          setBatchSafetyModal(null);
        }}
        maxWidthClass="max-w-3xl"
        title={`Bulk Customer Safety Check (${batchSafetyModal?.completed ?? 0}/${batchSafetyModal?.total ?? 0})`}
        subtitle="Checking Pathao Merchant network history and your EkTally store records for each selected customer."
      >
        {batchSafetyModal && (() => {
          const counts = {
            all: batchSafetyModal.results.length,
            risky: 0,
            safe: 0,
            new: 0,
          };
          const riskyIds = new Set<string>();
          for (const item of batchSafetyModal.results) {
            const cat = classifyBatchSafetyCategory(item.check, activeFraudThreshold);
            if (cat === 'risky') {
              counts.risky += 1;
              riskyIds.add(item.customer.id);
            } else if (cat === 'safe') {
              counts.safe += 1;
            } else if (cat === 'new') {
              counts.new += 1;
            }
          }

          const visibleResults = batchSafetyModal.results.filter((item) => {
            if (batchSafetyModal.filter === 'all') return true;
            return (
              classifyBatchSafetyCategory(item.check, activeFraudThreshold) ===
              batchSafetyModal.filter
            );
          });

          const pct =
            batchSafetyModal.total > 0
              ? Math.round((batchSafetyModal.completed / batchSafetyModal.total) * 100)
              : 100;

          return (
            <div className="p-4 sm:p-6 space-y-4 text-xs flex flex-col max-h-[82vh]">
              {/* Progress Bar & Summary Stats */}
              <div className="space-y-3 shrink-0">
                {batchSafetyModal.loading && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block" />
                        Checking Pathao & store records ({batchSafetyModal.completed} of{' '}
                        {batchSafetyModal.total})...
                      </span>
                      <span className="font-mono">{pct}%</span>
                    </div>
                    <progress
                      value={batchSafetyModal.completed}
                      max={Math.max(1, batchSafetyModal.total)}
                      aria-label="Bulk customer safety check progress"
                      className="w-full h-1.5 rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 [&::-webkit-progress-bar]:bg-zinc-200 dark:[&::-webkit-progress-bar]:bg-zinc-800 [&::-webkit-progress-value]:bg-[#22c55e] [&::-moz-progress-bar]:bg-[#22c55e]"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setBatchSafetyModal((prev) =>
                        prev ? { ...prev, filter: 'all' } : prev
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      batchSafetyModal.filter === 'all'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-[#22c55e]/10'
                        : 'border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b]'
                    }`}
                  >
                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                      Selected Total
                    </span>
                    <strong className="font-mono text-base text-zinc-900 dark:text-zinc-100">
                      {counts.all}
                    </strong>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBatchSafetyModal((prev) =>
                        prev ? { ...prev, filter: 'safe' } : prev
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      batchSafetyModal.filter === 'safe'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-[#22c55e]/15'
                        : 'border-emerald-200/80 dark:border-[#22c55e]/25 bg-emerald-50/40 dark:bg-[#22c55e]/5'
                    }`}
                  >
                    <span className="block text-[10px] text-emerald-700 dark:text-emerald-300">
                      Safe (≥{activeFraudThreshold}%)
                    </span>
                    <strong className="font-mono text-base text-emerald-700 dark:text-[#4ade80]">
                      {counts.safe}
                    </strong>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBatchSafetyModal((prev) =>
                        prev ? { ...prev, filter: 'risky' } : prev
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      batchSafetyModal.filter === 'risky'
                        ? 'border-red-500 bg-red-50 dark:bg-red-500/15'
                        : 'border-red-200/80 dark:border-red-500/25 bg-red-50/40 dark:bg-red-500/5'
                    }`}
                  >
                    <span className="block text-[10px] text-red-700 dark:text-red-300">
                      Risky (&lt;{activeFraudThreshold}%)
                    </span>
                    <strong className="font-mono text-base text-red-600 dark:text-red-400">
                      {counts.risky}
                    </strong>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBatchSafetyModal((prev) =>
                        prev ? { ...prev, filter: 'new' } : prev
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      batchSafetyModal.filter === 'new'
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-500/15'
                        : 'border-sky-200/80 dark:border-sky-500/25 bg-sky-50/40 dark:bg-sky-500/5'
                    }`}
                  >
                    <span className="block text-[10px] text-sky-700 dark:text-sky-300">
                      New / No History
                    </span>
                    <strong className="font-mono text-base text-sky-700 dark:text-sky-300">
                      {counts.new}
                    </strong>
                  </button>
                </div>
              </div>

              {/* Scrollable Results List */}
              <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
                {visibleResults.length === 0 ? (
                  <div className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No customers match this filter.
                  </div>
                ) : (
                  visibleResults.map(({ customer, check, error }) => {
                    const sl = serialById[customer.id] ?? customer.serialNumber;
                    const isChecked = selectedIds.has(customer.id);
                    return (
                      <div
                        key={customer.id}
                        className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-zinc-50/60 dark:bg-[#18181b]/50 p-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(customer.id);
                                  else next.delete(customer.id);
                                  return next;
                                });
                              }}
                              className="w-3.5 h-3.5 accent-[#22c55e] shrink-0"
                            />
                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                              #{sl || '-'}
                            </span>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {customer.name}
                            </span>
                            <span className="text-zinc-500 dark:text-zinc-400 truncate">
                              · {customer.district || 'Dhaka'}
                            </span>
                          </label>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              batchSafetyRunIdRef.current += 1;
                              setBatchSafetyModal(null);
                              setPathaoCustomer(customer);
                              setPathaoModalOpen(true);
                            }}
                          >
                            <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                            <span>Pathao</span>
                          </Button>
                        </div>

                        {error ? (
                          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-600 dark:text-red-300">
                            {customer.phone}: {error}
                          </div>
                        ) : check ? (
                          <PathaoCustomerRatingCard
                            compact
                            result={check}
                            threshold={activeFraudThreshold}
                          />
                        ) : (
                          <div className="rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#09090b] px-3 py-2.5 flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                            <span className="w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block" />
                            <span>Checking {customer.phone}...</span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Modal Footer */}
              {(() => {
                const retryIndices: number[] = [];
                batchSafetyModal.results.forEach((item, idx) => {
                  if (
                    item.error ||
                    item.check?.pathaoStats?.rateLimited ||
                    (item.check?.pathaoStats &&
                      !item.check.pathaoStats.available &&
                      /too many|rate limit|429/i.test(item.check.pathaoStats.error || ''))
                  ) {
                    retryIndices.push(idx);
                  }
                });
                return (
                  <div className="pt-3 border-t border-zinc-200 dark:border-[#27272a] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Tip: Uncheck any customer above or click Unselect Risky before dispatching.
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {!batchSafetyModal.loading && retryIndices.length > 0 && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                          onClick={() => void handleCheckSelectedCustomersSafety(retryIndices)}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Retry Throttled ({retryIndices.length})</span>
                        </Button>
                      )}
                      {counts.risky > 0 && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10"
                          onClick={() => {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              for (const id of riskyIds) next.delete(id);
                              return next;
                            });
                            batchSafetyRunIdRef.current += 1;
                            setBatchSafetyModal(null);
                          }}
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Unselect Risky ({counts.risky})</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          batchSafetyRunIdRef.current += 1;
                          setBatchSafetyModal(null);
                        }}
                      >
                        Close
                      </Button>
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()}
      </Modal>

      {/* Return / Fraud Reason Prompt Modal */}
      <Modal
        open={Boolean(returnPromptModal)}
        onClose={() => setReturnPromptModal(null)}
        maxWidthClass="max-w-md"
        title="Record Return / Fraud Reason"
        subtitle="Add why this parcel was returned or not received so CSV and ledger keep complete history."
      >
        {returnPromptModal && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const target = returnPromptModal;
              setReturnPromptModal(null);
              void executeStatusChange(target.customer, target.nextStatus, target.reason.trim());
            }}
            className="p-4 sm:p-6 space-y-4"
          >
            <div className="text-xs text-zinc-600 dark:text-zinc-300">
              Updating <strong className="text-zinc-900 dark:text-zinc-100">{returnPromptModal.customer.name}</strong> to{' '}
              <strong className="text-red-600 dark:text-red-400">
                {statusLabels[returnPromptModal.nextStatus] || returnPromptModal.nextStatus}
              </strong>
            </div>
            <textarea
              rows={3}
              maxLength={500}
              value={returnPromptModal.reason}
              onChange={(e) =>
                setReturnPromptModal((prev) =>
                  prev ? { ...prev, reason: e.target.value } : null
                )
              }
              placeholder="e.g., Customer phone switched off at gate, refused COD, size mismatch..."
              className="w-full px-3 py-2 text-sm bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
            />
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReturnPromptModal(null)}
              >
                Cancel
              </Button>
              <Button type="submit">Save Status & Reason</Button>
            </div>
          </form>
        )}
      </Modal>
    </DashboardShell>
  );
};
