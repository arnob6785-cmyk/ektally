import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DownloadCloud, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2, Truck, Unlink } from 'lucide-react';
import {
  AppUser,
  Customer,
  CustomerNumberOption,
  CustomerOrderStatus,
  PhoneFraudCheckResult,
  Product,
} from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useMode } from '../../context/ModeContext';
import { usePathaoParcels, useProducts, useSettings } from '../../hooks/useBusinessData';
import {
  dbService,
  PathaoAreaOption,
  PathaoCityOption,
  PathaoOrderBillingResult,
  PathaoPricePlanResult,
  PathaoZoneOption,
} from '../../lib/api/db';
import {
  getAreaSuggestionsForZone,
  getZoneSuggestionsForDistrict,
  parseBdAddressDetails,
} from '../../lib/bdLocations';
import { customerSchema } from '../../lib/validators/schemas';
import {
  BD_DISTRICTS,
  COMMON_APPAREL_COLORS,
  CUSTOMER_NUMBER_OPTIONS,
  CUSTOMER_ORDER_STATUSES,
  convertToBdt,
  formatMoney,
  getCustomerOrderItems,
  getCustomerOrderTotals,
  getTodayDhakaDate,
  isCustomerPaidStatus,
  isCustomerReturnedStatus,
  normalizeCustomerOrderStatus,
  PRODUCT_SIZE_PRESETS,
  resolveCustomerPayment,
} from '../../lib/utils';
import { Button, Input, Modal, Select } from '../ui';
import { SearchableCombobox } from '../ui/SearchableCombobox';
import { PathaoCustomerRatingCard } from '../pathao/PathaoCustomerRatingCard';

interface CustomerModalProps {
  open: boolean;
  user: AppUser;
  editingCustomer: Customer | null;
  nextSerialNumber?: number;
  onClose: () => void;
  onSavedAndSendPathao?: (customer: Customer) => void;
}

interface OrderProductDraft {
  id: string;
  productId: string;
  productName: string;
  productColor: string;
  productSize: string;
  quantity: string;
  unitPrice: string;
}

function createEmptyProductDraft(index: number): OrderProductDraft {
  return {
    id: `item_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    productId: '',
    productName: '',
    productColor: '',
    productSize: '',
    quantity: '1',
    unitPrice: '',
  };
}

function computeSubtotalFromDrafts(rows: OrderProductDraft[]): number {
  return (
    Math.round(
      rows.reduce(
        (sum, row) =>
          sum + Math.max(0, Number(row.quantity) || 0) * Math.max(0, Number(row.unitPrice) || 0),
        0
      ) * 100
    ) / 100
  );
}

function getVariantAvailableQty(product: Product, color: string, size: string): number {
  const variants = product.variants || [];
  if (variants.length === 0) return product.stockQty;
  const matchedVariant = color
    ? variants.find((v) => v.color.trim().toLowerCase() === color.trim().toLowerCase())
    : variants[0];
  if (!matchedVariant) return product.stockQty;
  if (size && Array.isArray(matchedVariant.sizes) && matchedVariant.sizes.length > 0) {
    const matchedSize = matchedVariant.sizes.find(
      (s) => s.size.trim().toLowerCase() === size.trim().toLowerCase()
    );
    if (matchedSize) return matchedSize.quantity;
  }
  if (Array.isArray(matchedVariant.sizes) && matchedVariant.sizes.length > 0) {
    return matchedVariant.sizes.reduce((s, sz) => s + Math.max(0, sz.quantity || 0), 0);
  }
  return matchedVariant.quantity || product.stockQty;
}

export const CustomerModal: React.FC<CustomerModalProps> = ({
  open,
  user,
  editingCustomer,
  nextSerialNumber = 1,
  onClose,
  onSavedAndSendPathao,
}) => {
  const { t } = useLanguage();
  const { activeBusinessId, matchesBusiness } = useMode();
  const { products } = useProducts(user, open);
  const { settings } = useSettings(user, open);
  const { parcels } = usePathaoParcels(user, open);

  const [serialNumber, setSerialNumber] = useState('1');
  const [orderDate, setOrderDate] = useState(getTodayDhakaDate());
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [numberOption, setNumberOption] = useState<CustomerNumberOption>('Call / Phone');
  const [email, setEmail] = useState('');
  const [district, setDistrict] = useState<string>('Dhaka');
  const [zone, setZone] = useState('');
  const [area, setArea] = useState('');
  const [address, setAddress] = useState('');

  const [itemType, setItemType] = useState<'parcel' | 'document'>('parcel');
  const [storeName, setStoreName] = useState('');
  const [merchantOrderId, setMerchantOrderId] = useState('');
  const [itemWeight, setItemWeight] = useState('0.5');
  const [productRows, setProductRows] = useState<OrderProductDraft[]>([
    createEmptyProductDraft(1),
  ]);
  const [deliveryCharge, setDeliveryCharge] = useState('');
  const [actualDeliveryCharge, setActualDeliveryCharge] = useState('');
  const [amountToCollectInput, setAmountToCollectInput] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [dueAmount, setDueAmount] = useState('');
  const [bookedDate, setBookedDate] = useState('');
  const [orderDetails, setOrderDetails] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [orderStatus, setOrderStatus] = useState<CustomerOrderStatus>('pending');
  const [notes, setNotes] = useState('');
  const [recordAsNewOrder, setRecordAsNewOrder] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [checkingPhoneSafety, setCheckingPhoneSafety] = useState(false);
  const [phoneSafetyResult, setPhoneSafetyResult] = useState<PhoneFraudCheckResult | null>(null);
  const [phoneSafetyError, setPhoneSafetyError] = useState<string | null>(null);
  const [detectingAddress, setDetectingAddress] = useState(false);
  const [addressDetectNote, setAddressDetectNote] = useState<string | null>(null);
  const [pathaoCities, setPathaoCities] = useState<PathaoCityOption[]>([]);
  const [pathaoZones, setPathaoZones] = useState<PathaoZoneOption[]>([]);
  const [pathaoAreas, setPathaoAreas] = useState<PathaoAreaOption[]>([]);
  const [pricePlanQuote, setPricePlanQuote] = useState<PathaoPricePlanResult | null>(null);
  const [pricePlanLoading, setPricePlanLoading] = useState(false);
  const [extractConsignmentId, setExtractConsignmentId] = useState('');
  const [extractingPathao, setExtractingPathao] = useState(false);
  const [extractedDetail, setExtractedDetail] = useState<PathaoOrderBillingResult | null>(null);
  const [extractedDeliveryInput, setExtractedDeliveryInput] = useState('');
  const [keepTotalFixedOnDeliveryEdit, setKeepTotalFixedOnDeliveryEdit] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);

  const locationTouchedRef = useRef({ district: false, zone: false, area: false });
  const deliveryTouchedRef = useRef(false);
  const actualDeliveryTouchedRef = useRef(false);
  const detectSeqRef = useRef(0);
  const pricePlanSeqRef = useRef(0);
  const addressDetectTimerRef = useRef<number | null>(null);
  const latestProductRowsRef = useRef(productRows);
  const latestOrderStatusRef = useRef(orderStatus);
  const latestPaidAmountRef = useRef(paidAmount);
  const latestDeliveryChargeRef = useRef(deliveryCharge);
  const latestAmountToCollectRef = useRef(amountToCollectInput);

  latestProductRowsRef.current = productRows;
  latestOrderStatusRef.current = orderStatus;
  latestPaidAmountRef.current = paidAmount;
  latestDeliveryChargeRef.current = deliveryCharge;
  latestAmountToCollectRef.current = amountToCollectInput;

  const linkedParcel = useMemo(() => {
    if (!editingCustomer) return null;
    const byCustId = parcels.find(
      (p) => p.customerId === editingCustomer.id && Boolean(p.consignmentId)
    );
    if (byCustId) return byCustId;
    if (editingCustomer.merchantOrderId) {
      return (
        parcels.find(
          (p) =>
            p.merchantOrderId === editingCustomer.merchantOrderId && Boolean(p.consignmentId)
        ) || null
      );
    }
    return parcels.find((p) => p.customerId === editingCustomer.id) || null;
  }, [editingCustomer, parcels]);

  const businessProducts = useMemo(
    () => products.filter((p) => matchesBusiness(p.businessId)),
    [products, matchesBusiness]
  );

  const productById = useMemo(() => {
    const map: Record<string, Product> = {};
    for (const p of businessProducts) {
      map[p.id] = p;
    }
    return map;
  }, [businessProducts]);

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

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setRecordAsNewOrder(false);
    setCheckingPhoneSafety(false);
    setPhoneSafetyResult(null);
    setPhoneSafetyError(null);
    setDetectingAddress(false);
    setAddressDetectNote(null);
    setPricePlanQuote(null);
    setPricePlanLoading(false);
    setExtractedDetail(null);
    setExtractedDeliveryInput('');
    setExtractError(null);
    setKeepTotalFixedOnDeliveryEdit(Boolean(editingCustomer));
    deliveryTouchedRef.current = Boolean(editingCustomer);
    locationTouchedRef.current = {
      district: Boolean(editingCustomer),
      zone: Boolean(editingCustomer?.zone),
      area: Boolean(editingCustomer?.area),
    };
    if (editingCustomer) {
      setSerialNumber(
        String(
          editingCustomer.serialNumber && editingCustomer.serialNumber > 0
            ? editingCustomer.serialNumber
            : nextSerialNumber
        )
      );
      setOrderDate(
        editingCustomer.orderDate || editingCustomer.lastOrderDate || getTodayDhakaDate()
      );
      setName(editingCustomer.name);
      setPhone(editingCustomer.phone);
      setNumberOption(editingCustomer.numberOption || 'Call / Phone');
      setEmail(editingCustomer.email);
      setDistrict(editingCustomer.district || 'Dhaka');
      setZone(editingCustomer.zone || '');
      setArea(editingCustomer.area || '');
      setAddress(editingCustomer.address);
      setItemType(editingCustomer.itemType === 'document' ? 'document' : 'parcel');
      setStoreName(editingCustomer.storeName || '');
      setMerchantOrderId(editingCustomer.merchantOrderId || '');
      setItemWeight(
        editingCustomer.itemWeight && editingCustomer.itemWeight > 0
          ? String(editingCustomer.itemWeight)
          : '0.5'
      );

      const existingItems = getCustomerOrderItems(editingCustomer);
      if (existingItems.length > 0) {
        setProductRows(
          existingItems.map((it, idx) => ({
            id: it.id || `item_${idx + 1}`,
            productId: it.productId || '',
            productName: it.productName || '',
            productColor: it.productColor || '',
            productSize: it.productSize || '',
            quantity: it.quantity > 0 ? String(it.quantity) : '1',
            unitPrice: it.unitPrice > 0 ? String(it.unitPrice) : '',
          }))
        );
      } else {
        setProductRows([createEmptyProductDraft(1)]);
      }

      const totals = getCustomerOrderTotals(editingCustomer);
      setDeliveryCharge(
        editingCustomer.deliveryCharge !== undefined && editingCustomer.deliveryCharge > 0
          ? String(editingCustomer.deliveryCharge)
          : editingCustomer.deliveryCharge === 0
          ? '0'
          : ''
      );
      const hasExistingActual =
        editingCustomer.actualDeliveryCharge !== undefined &&
        editingCustomer.actualDeliveryCharge !== null &&
        !Number.isNaN(Number(editingCustomer.actualDeliveryCharge));
      setActualDeliveryCharge(
        hasExistingActual ? String(editingCustomer.actualDeliveryCharge) : ''
      );
      actualDeliveryTouchedRef.current = hasExistingActual;
      setAmountToCollectInput(totals.orderTotal > 0 ? String(totals.orderTotal) : '');

      const payment = resolveCustomerPayment(editingCustomer);
      setPaidAmount(
        payment.paidAmount > 0 || editingCustomer.paidAmount !== undefined
          ? String(payment.paidAmount)
          : ''
      );
      setDueAmount(
        payment.dueAmount > 0 || editingCustomer.dueAmount !== undefined
          ? String(payment.dueAmount)
          : ''
      );
      setBookedDate(editingCustomer.bookedDate || '');
      setOrderDetails(editingCustomer.orderDetails || '');
      setReturnReason(editingCustomer.returnReason || '');
      setOrderStatus(normalizeCustomerOrderStatus(editingCustomer.orderStatus));
      setNotes(editingCustomer.notes);
    } else {
      actualDeliveryTouchedRef.current = false;
      setSerialNumber(String(Math.max(1, nextSerialNumber)));
      setOrderDate(getTodayDhakaDate());
      setName('');
      setPhone('');
      setNumberOption('Call / Phone');
      setEmail('');
      setDistrict('Dhaka');
      setZone('');
      setArea('');
      setAddress('');
      setItemType('parcel');
      setStoreName('');
      setMerchantOrderId('');
      setItemWeight('0.5');
      setProductRows([createEmptyProductDraft(1)]);
      setDeliveryCharge('');
      setActualDeliveryCharge('');
      setAmountToCollectInput('');
      setPaidAmount('');
      setDueAmount('');
      setBookedDate('');
      setOrderDetails('');
      setReturnReason('');
      setOrderStatus('pending');
      setNotes('');
    }
  }, [open, editingCustomer, nextSerialNumber]);

  useEffect(() => {
    if (!open) return;
    setExtractConsignmentId(linkedParcel?.consignmentId || '');
  }, [open, linkedParcel?.consignmentId]);

  useEffect(() => {
    if (!open) {
      if (addressDetectTimerRef.current) {
        window.clearTimeout(addressDetectTimerRef.current);
        addressDetectTimerRef.current = null;
      }
      return;
    }
    let cancelled = false;
    void dbService
      .fetchPathaoCities({
        userId: user.uid,
        userEmail: user.email,
        businessId: activeBusinessId,
      })
      .then((list) => {
        if (!cancelled) setPathaoCities(list);
      })
      .catch(() => {
        // Optional Pathao city enrichment
      });
    return () => {
      cancelled = true;
    };
  }, [open, user.uid, user.email, activeBusinessId]);

  const activePathaoCityId = useMemo(() => {
    if (!district.trim() || pathaoCities.length === 0) return 0;
    const norm = district.trim().toLowerCase();
    const aliases =
      norm === 'chattogram'
        ? ['chattogram', 'chittagong']
        : norm === 'cumilla'
        ? ['cumilla', 'comilla']
        : norm === 'bogura'
        ? ['bogura', 'bogra']
        : norm === 'jashore'
        ? ['jashore', 'jessore']
        : norm === 'barishal'
        ? ['barishal', 'barisal']
        : [norm];
    const match =
      pathaoCities.find((c) => aliases.includes(c.city_name.trim().toLowerCase())) ||
      pathaoCities.find((c) =>
        aliases.some((a) => c.city_name.trim().toLowerCase().includes(a))
      );
    return match?.city_id || 0;
  }, [district, pathaoCities]);

  useEffect(() => {
    if (!open || activePathaoCityId <= 0) {
      setPathaoZones([]);
      return;
    }
    let cancelled = false;
    void dbService
      .fetchPathaoZones(activePathaoCityId, {
        userId: user.uid,
        userEmail: user.email,
        businessId: activeBusinessId,
      })
      .then((list) => {
        if (!cancelled) setPathaoZones(list);
      })
      .catch(() => {
        if (!cancelled) setPathaoZones([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activePathaoCityId, user.uid, user.email, activeBusinessId]);

  const activePathaoZoneId = useMemo(() => {
    if (!zone.trim() || pathaoZones.length === 0) return 0;
    const target = zone.trim().toLowerCase();
    const match =
      pathaoZones.find((z) => z.zone_name.trim().toLowerCase() === target) ||
      pathaoZones.find(
        (z) =>
          z.zone_name.trim().toLowerCase().includes(target) ||
          target.includes(z.zone_name.trim().toLowerCase())
      );
    return match?.zone_id || 0;
  }, [zone, pathaoZones]);

  useEffect(() => {
    if (!open || activePathaoZoneId <= 0) {
      setPathaoAreas([]);
      return;
    }
    let cancelled = false;
    void dbService
      .fetchPathaoAreas(activePathaoZoneId, {
        userId: user.uid,
        userEmail: user.email,
        businessId: activeBusinessId,
      })
      .then((list) => {
        if (!cancelled) setPathaoAreas(list);
      })
      .catch(() => {
        if (!cancelled) setPathaoAreas([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activePathaoZoneId, user.uid, user.email, activeBusinessId]);

  const computedTotalQty = useMemo(
    () => productRows.reduce((sum, r) => sum + Math.max(0, Number(r.quantity) || 0), 0),
    [productRows]
  );
  const computedProductSubtotal = useMemo(
    () => computeSubtotalFromDrafts(productRows),
    [productRows]
  );
  const numericDeliveryCharge = Math.max(0, Number(deliveryCharge) || 0);
  const effectiveActualDeliveryCost =
    actualDeliveryCharge.trim() !== ''
      ? Math.max(0, Math.round((Number(actualDeliveryCharge) || 0) * 100) / 100)
      : numericDeliveryCharge;
  const numericAmountToCollect = Math.max(0, Number(amountToCollectInput) || 0);

  // Auto-fetch Pathao delivery quote for new orders (or when manually requested) once City & Zone match
  useEffect(() => {
    if (!open || activePathaoCityId <= 0 || activePathaoZoneId <= 0) {
      setPricePlanQuote(null);
      return;
    }
    const seq = ++pricePlanSeqRef.current;
    const timer = window.setTimeout(() => {
      setPricePlanLoading(true);
      void dbService
        .fetchPathaoPricePlan(
          {
            cityId: activePathaoCityId,
            zoneId: activePathaoZoneId,
            itemType: itemType === 'document' ? 1 : 2,
            deliveryType: 48,
            itemWeight: Math.max(0.1, Number(itemWeight) || 0.5),
            amountToCollect: numericAmountToCollect,
          },
          {
            userId: user.uid,
            userEmail: user.email,
            businessId: activeBusinessId,
          }
        )
        .then((quote) => {
          if (seq !== pricePlanSeqRef.current) return;
          setPricePlanQuote(quote);
          if (!editingCustomer && !actualDeliveryTouchedRef.current && quote.totalFee > 0) {
            setActualDeliveryCharge(String(quote.totalFee));
          }
          const initialCustomerFee = Math.round(quote.price > 0 ? quote.price : quote.totalFee);
          if (
            !editingCustomer &&
            !deliveryTouchedRef.current &&
            latestDeliveryChargeRef.current.trim() === '' &&
            initialCustomerFee > 0
          ) {
            setDeliveryCharge(String(initialCustomerFee));
            const sub = computeSubtotalFromDrafts(latestProductRowsRef.current);
            if (sub > 0) {
              const nextTotal = Math.round((sub + initialCustomerFee) * 100) / 100;
              setAmountToCollectInput(String(nextTotal));
              syncPaymentForOrderTotal(
                nextTotal,
                latestOrderStatusRef.current,
                latestPaidAmountRef.current,
                initialCustomerFee
              );
            } else {
              const cod = Math.max(0, Number(latestAmountToCollectRef.current) || 0);
              if (cod > 0) {
                syncPaymentForOrderTotal(
                  cod,
                  latestOrderStatusRef.current,
                  latestPaidAmountRef.current,
                  initialCustomerFee
                );
              }
            }
          }
        })
        .catch(() => {
          if (seq === pricePlanSeqRef.current) setPricePlanQuote(null);
        })
        .finally(() => {
          if (seq === pricePlanSeqRef.current) setPricePlanLoading(false);
        });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [
    open,
    editingCustomer,
    activePathaoCityId,
    activePathaoZoneId,
    itemType,
    itemWeight,
    numericAmountToCollect,
    user.uid,
    user.email,
    activeBusinessId,
  ]);

  // If product rows have explicit prices, product subtotal = items sum;
  // otherwise derive product revenue = max(0, amountToCollect - deliveryCharge)
  const effectiveProductRevenue =
    computedProductSubtotal > 0
      ? computedProductSubtotal
      : numericAmountToCollect > 0
      ? Math.max(0, Math.round((numericAmountToCollect - numericDeliveryCharge) * 100) / 100)
      : 0;

  const computedOrderTotal =
    computedProductSubtotal > 0
      ? Math.round((computedProductSubtotal + numericDeliveryCharge) * 100) / 100
      : numericAmountToCollect > 0
      ? Math.round(numericAmountToCollect * 100) / 100
      : Math.round(numericDeliveryCharge * 100) / 100;

  const effectiveBillTotal =
    computedOrderTotal > 0 ? computedOrderTotal : Math.max(0, editingCustomer?.totalSpent || 0);

  const syncPaymentForOrderTotal = (
    nextTotal: number,
    nextStatus: CustomerOrderStatus,
    currentPaidStr: string,
    nextDelivery = numericDeliveryCharge
  ) => {
    const bill = nextTotal > 0 ? nextTotal : Math.max(0, editingCustomer?.totalSpent || 0);
    if (isCustomerPaidStatus(nextStatus)) {
      setPaidAmount(bill > 0 ? String(bill) : '0');
      setDueAmount('0');
      return;
    }
    if (nextStatus === 'paid_return') {
      const parsedPaid = Math.max(0, Math.round((Number(currentPaidStr) || 0) * 100) / 100);
      const nextDue = Math.max(0, Math.round((nextDelivery - parsedPaid) * 100) / 100);
      setPaidAmount(String(parsedPaid));
      setDueAmount(String(nextDue));
      return;
    }
    if (isCustomerReturnedStatus(nextStatus)) {
      setPaidAmount('0');
      setDueAmount('0');
      return;
    }
    if (nextStatus === 'due') {
      const parsedPaid = Math.max(0, Number(currentPaidStr) || 0);
      const keepPartial = parsedPaid > 0 && (bill === 0 || parsedPaid < bill - 0.01);
      const clampedPaid = keepPartial ? Math.round(parsedPaid * 100) / 100 : 0;
      const nextDue = Math.max(0, Math.round((bill - clampedPaid) * 100) / 100);
      setPaidAmount(String(clampedPaid));
      setDueAmount(String(nextDue));
      return;
    }
    if (currentPaidStr !== '' && Number(currentPaidStr) > 0) {
      const parsedPaid = Math.max(0, Number(currentPaidStr) || 0);
      if (bill > 0 && parsedPaid >= bill - 0.01) {
        setPaidAmount('0');
        setDueAmount(String(bill));
      } else {
        const clampedPaid = Math.round(parsedPaid * 100) / 100;
        setPaidAmount(String(clampedPaid));
        setDueAmount(String(Math.max(0, Math.round((bill - clampedPaid) * 100) / 100)));
      }
    }
  };

  const handleProductRowUpdate = (
    rowId: string,
    patch: Partial<OrderProductDraft>,
    recalculateTotals = false
  ) => {
    const nextRows = productRows.map((row) =>
      row.id === rowId ? { ...row, ...patch } : row
    );
    setProductRows(nextRows);
    if (recalculateTotals) {
      const nextSubtotal = computeSubtotalFromDrafts(nextRows);
      const nextTotal = Math.round((nextSubtotal + numericDeliveryCharge) * 100) / 100;
      if (nextSubtotal > 0) {
        setAmountToCollectInput(nextTotal > 0 ? String(nextTotal) : '');
        syncPaymentForOrderTotal(nextTotal, orderStatus, paidAmount);
      } else {
        const currentCod = Math.max(0, Number(amountToCollectInput) || 0);
        syncPaymentForOrderTotal(
          currentCod > 0 ? currentCod : numericDeliveryCharge,
          orderStatus,
          paidAmount
        );
      }
    }
  };

  const handleRowInventoryPick = (rowId: string, productId: string) => {
    if (!productId) {
      handleProductRowUpdate(rowId, { productId: '' });
      return;
    }
    const picked = businessProducts.find((p) => p.id === productId);
    if (!picked) return;
    const priceInBdt = convertToBdt(
      picked.sellingPrice,
      picked.currency,
      settings?.usdToBdtRate || 120
    );
    const nextPriceStr = String(Math.round(priceInBdt * 100) / 100);
    const currentRow = productRows.find((r) => r.id === rowId);
    const nextQtyStr =
      !currentRow?.quantity || Number(currentRow.quantity) <= 0 ? '1' : currentRow.quantity;

    const variants = picked.variants || [];
    const firstVariant =
      variants.find((v) =>
        Array.isArray(v.sizes) && v.sizes.length > 0
          ? v.sizes.some((s) => s.quantity > 0)
          : (v.quantity || 0) > 0
      ) || variants[0];
    const firstSize =
      firstVariant && Array.isArray(firstVariant.sizes) && firstVariant.sizes.length > 0
        ? (firstVariant.sizes.find((s) => s.quantity > 0) || firstVariant.sizes[0])?.size || ''
        : '';

    handleProductRowUpdate(
      rowId,
      {
        productId: picked.id,
        productName: picked.name,
        productColor: firstVariant?.color || '',
        productSize: firstSize,
        unitPrice: nextPriceStr,
        quantity: nextQtyStr,
      },
      true
    );
  };

  const handleAddProductRow = () => {
    setProductRows((prev) => [...prev, createEmptyProductDraft(prev.length + 1)]);
  };

  const handleRemoveProductRow = (rowId: string) => {
    if (productRows.length <= 1) return;
    const nextRows = productRows.filter((r) => r.id !== rowId);
    setProductRows(nextRows);
    const nextSubtotal = computeSubtotalFromDrafts(nextRows);
    const nextTotal = Math.round((nextSubtotal + numericDeliveryCharge) * 100) / 100;
    setAmountToCollectInput(nextTotal > 0 ? String(nextTotal) : '');
    syncPaymentForOrderTotal(nextTotal, orderStatus, paidAmount);
  };

  const adjustProductRowsForTargetSubtotal = (
    rows: OrderProductDraft[],
    targetSubtotal: number
  ): OrderProductDraft[] => {
    const safeTarget = Math.max(0, Math.round(targetSubtotal * 100) / 100);
    if (rows.length === 0) {
      return [
        {
          ...createEmptyProductDraft(1),
          quantity: '1',
          unitPrice: String(safeTarget),
        },
      ];
    }
    if (rows.length === 1) {
      const r0 = rows[0];
      const qty = Math.max(1, Number(r0.quantity) || 1);
      const unitPrice = Math.round((safeTarget / qty) * 100) / 100;
      return [
        {
          ...r0,
          quantity: r0.quantity || '1',
          unitPrice: String(unitPrice),
        },
      ];
    }
    const currentSub = computeSubtotalFromDrafts(rows);
    if (currentSub <= 0) {
      const qty0 = Math.max(1, Number(rows[0].quantity) || 1);
      return rows.map((row, idx) =>
        idx === 0
          ? {
              ...row,
              quantity: row.quantity || '1',
              unitPrice: String(Math.round((safeTarget / qty0) * 100) / 100),
            }
          : { ...row, unitPrice: '0' }
      );
    }
    const ratio = safeTarget / currentSub;
    const scaled = rows.map((row) => {
      const qty = Math.max(0, Number(row.quantity) || 0);
      const oldPrice = Math.max(0, Number(row.unitPrice) || 0);
      if (qty <= 0 || oldPrice <= 0) return row;
      const newLine = qty * oldPrice * ratio;
      return {
        ...row,
        unitPrice: String(Math.round((newLine / qty) * 100) / 100),
      };
    });
    const drift = Math.round((safeTarget - computeSubtotalFromDrafts(scaled)) * 100) / 100;
    if (Math.abs(drift) > 0 && Math.abs(drift) <= 1) {
      const adjustIdx = scaled.findIndex((r) => (Number(r.quantity) || 0) === 1);
      if (adjustIdx >= 0) {
        const curUnit = Math.max(0, Number(scaled[adjustIdx].unitPrice) || 0);
        scaled[adjustIdx] = {
          ...scaled[adjustIdx],
          unitPrice: String(Math.max(0, Math.round((curUnit + drift) * 100) / 100)),
        };
      }
    }
    return scaled;
  };

  const applyDeliveryChargeKeepingTotal = (
    nextDeliveryStr: string,
    options?: { setActualToo?: boolean }
  ) => {
    const nextDelivery = Math.max(0, Math.round((Number(nextDeliveryStr) || 0) * 100) / 100);
    const keptTotal =
      numericAmountToCollect > 0
        ? Math.round(numericAmountToCollect * 100) / 100
        : computedOrderTotal;
    const targetProductNet = Math.max(0, Math.round((keptTotal - nextDelivery) * 100) / 100);
    const nextRows = adjustProductRowsForTargetSubtotal(productRows, targetProductNet);

    deliveryTouchedRef.current = true;
    setDeliveryCharge(nextDeliveryStr);
    if (options?.setActualToo) {
      actualDeliveryTouchedRef.current = true;
      setActualDeliveryCharge(String(nextDelivery));
    }
    setProductRows(nextRows);
    setAmountToCollectInput(keptTotal > 0 ? String(keptTotal) : '');
    syncPaymentForOrderTotal(keptTotal, orderStatus, paidAmount, nextDelivery);
  };

  const handleDeliveryChargeChange = (val: string) => {
    deliveryTouchedRef.current = true;
    if (
      keepTotalFixedOnDeliveryEdit &&
      (numericAmountToCollect > 0 || computedOrderTotal > 0)
    ) {
      applyDeliveryChargeKeepingTotal(val);
      return;
    }
    setDeliveryCharge(val);
    const nextDelivery = Math.max(0, Number(val) || 0);
    if (computedProductSubtotal > 0) {
      const nextTotal = Math.round((computedProductSubtotal + nextDelivery) * 100) / 100;
      setAmountToCollectInput(nextTotal > 0 ? String(nextTotal) : '');
      syncPaymentForOrderTotal(nextTotal, orderStatus, paidAmount, nextDelivery);
    } else if (numericAmountToCollect > 0 || orderStatus === 'paid_return') {
      syncPaymentForOrderTotal(numericAmountToCollect, orderStatus, paidAmount, nextDelivery);
    }
  };

  // Bidirectional COD input: entering Amount to Collect & Delivery Charge derives net Product Price
  const handleAmountToCollectChange = (val: string) => {
    setAmountToCollectInput(val);
    const collectNum = Math.max(0, Number(val) || 0);
    const derivedProductNet = Math.max(
      0,
      Math.round((collectNum - numericDeliveryCharge) * 100) / 100
    );

    if (productRows.length === 1) {
      const row0 = productRows[0];
      const qty = Math.max(1, Number(row0.quantity) || 1);
      const derivedUnitPrice =
        derivedProductNet > 0 ? Math.round((derivedProductNet / qty) * 100) / 100 : 0;
      setProductRows([
        {
          ...row0,
          quantity: row0.quantity || '1',
          unitPrice: val.trim() === '' ? '' : String(derivedUnitPrice),
        },
      ]);
    }
    syncPaymentForOrderTotal(collectNum, orderStatus, paidAmount);
  };

  const handleOrderStatusChange = (nextRawStatus: CustomerOrderStatus) => {
    const nextStatus = normalizeCustomerOrderStatus(nextRawStatus);
    const currentPaidNum = Math.max(0, Number(paidAmount) || 0);
    const currentDueNum = Math.max(0, Number(dueAmount) || 0);
    const wasFullPaid =
      isCustomerPaidStatus(orderStatus) ||
      (effectiveBillTotal > 0 &&
        currentPaidNum >= effectiveBillTotal - 0.01 &&
        currentDueNum <= 0.01);

    setOrderStatus(nextStatus);
    if (nextStatus === 'booked' && !bookedDate) {
      setBookedDate(getTodayDhakaDate());
    }

    if (isCustomerPaidStatus(nextStatus)) {
      setPaidAmount(effectiveBillTotal > 0 ? String(effectiveBillTotal) : '0');
      setDueAmount('0');
    } else if (nextStatus === 'paid_return') {
      const nextPaid = wasFullPaid
        ? numericDeliveryCharge
        : Math.round(currentPaidNum * 100) / 100;
      const nextDue = Math.max(0, Math.round((numericDeliveryCharge - nextPaid) * 100) / 100);
      setPaidAmount(String(nextPaid));
      setDueAmount(String(nextDue));
    } else if (isCustomerReturnedStatus(nextStatus)) {
      setPaidAmount('0');
      setDueAmount('0');
    } else if (wasFullPaid || nextStatus === 'due') {
      const keepPartial =
        !wasFullPaid && currentPaidNum > 0 && currentPaidNum < effectiveBillTotal - 0.01;
      const nextPaid = keepPartial ? Math.round(currentPaidNum * 100) / 100 : 0;
      const nextDue = Math.max(0, Math.round((effectiveBillTotal - nextPaid) * 100) / 100);
      setPaidAmount(String(nextPaid));
      setDueAmount(String(nextDue));
    }
  };

  const handleQuickPaymentPreset = (preset: 'full_paid' | 'partial' | 'full_due') => {
    if (preset === 'full_paid') {
      setPaidAmount(effectiveBillTotal > 0 ? String(effectiveBillTotal) : '0');
      setDueAmount('0');
      setOrderStatus('paid_delivered');
    } else if (preset === 'full_due') {
      setPaidAmount('0');
      setDueAmount(effectiveBillTotal > 0 ? String(effectiveBillTotal) : '0');
      setOrderStatus('due');
    } else {
      const currentPaidNum = Number(paidAmount);
      const isAlreadyPartial =
        !Number.isNaN(currentPaidNum) && currentPaidNum > 0 && currentPaidNum < effectiveBillTotal;
      if (!isAlreadyPartial) {
        setPaidAmount('');
        setDueAmount(effectiveBillTotal > 0 ? String(effectiveBillTotal) : '0');
      }
      setOrderStatus('due');
    }
  };

  const handlePaidAmountChange = (val: string) => {
    setPaidAmount(val);
    if (orderStatus === 'paid_return') {
      if (val.trim() === '') {
        setDueAmount(numericDeliveryCharge > 0 ? String(numericDeliveryCharge) : '0');
        return;
      }
      const parsedPaid = Number(val);
      if (Number.isNaN(parsedPaid) || parsedPaid < 0) return;
      const roundedPaid = Math.round(parsedPaid * 100) / 100;
      const nextDue = Math.max(0, Math.round((numericDeliveryCharge - roundedPaid) * 100) / 100);
      setDueAmount(String(nextDue));
      return;
    }
    if (val.trim() === '') {
      if (effectiveBillTotal > 0) {
        setDueAmount(String(effectiveBillTotal));
        setOrderStatus('due');
      } else {
        setDueAmount('');
      }
      return;
    }
    const parsedPaid = Number(val);
    if (Number.isNaN(parsedPaid) || parsedPaid < 0) return;
    if (effectiveBillTotal > 0) {
      const clampedPaid = Math.min(effectiveBillTotal, Math.round(parsedPaid * 100) / 100);
      const nextDue = Math.max(0, Math.round((effectiveBillTotal - clampedPaid) * 100) / 100);
      setDueAmount(String(nextDue));
      setOrderStatus(nextDue <= 0.001 ? 'paid_delivered' : 'due');
    }
  };

  const handleDueAmountChange = (val: string) => {
    setDueAmount(val);
    if (orderStatus === 'paid_return') {
      if (val.trim() === '') {
        setPaidAmount(numericDeliveryCharge > 0 ? String(numericDeliveryCharge) : '0');
        return;
      }
      const parsedDue = Number(val);
      if (Number.isNaN(parsedDue) || parsedDue < 0) return;
      const clampedDue = Math.min(numericDeliveryCharge, Math.round(parsedDue * 100) / 100);
      const nextPaid = Math.max(0, Math.round((numericDeliveryCharge - clampedDue) * 100) / 100);
      setPaidAmount(String(nextPaid));
      return;
    }
    if (val.trim() === '') {
      if (effectiveBillTotal > 0) {
        setPaidAmount(String(effectiveBillTotal));
        setOrderStatus('paid_delivered');
      } else {
        setPaidAmount('');
      }
      return;
    }
    const parsedDue = Number(val);
    if (Number.isNaN(parsedDue) || parsedDue < 0) return;
    if (effectiveBillTotal > 0) {
      const clampedDue = Math.min(effectiveBillTotal, Math.round(parsedDue * 100) / 100);
      const nextPaid = Math.max(0, Math.round((effectiveBillTotal - clampedDue) * 100) / 100);
      setPaidAmount(String(nextPaid));
      setOrderStatus(clampedDue <= 0.001 ? 'paid_delivered' : 'due');
    } else if (parsedDue > 0) {
      setOrderStatus('due');
    }
  };

  const saveCustomerRecord = async (sendToPathao: boolean) => {
    setErrorMsg(null);

    const normalizedItems = productRows
      .map((row) => ({
        id: row.id,
        productId: row.productId.trim(),
        productName: row.productName.trim(),
        productColor: row.productColor.trim(),
        productSize: row.productSize.trim(),
        quantity: Math.max(0, Number(row.quantity) || 0),
        unitPrice: Math.max(0, Number(row.unitPrice) || 0),
      }))
      .filter(
        (row) =>
          row.productId !== '' ||
          row.productName !== '' ||
          row.productColor !== '' ||
          row.productSize !== '' ||
          row.unitPrice > 0
      );

    const totalItemQty = normalizedItems.reduce((sum, it) => sum + it.quantity, 0);
    const itemsSubtotal = computeSubtotalFromDrafts(
      normalizedItems.map((it) => ({
        id: it.id || '',
        productId: it.productId,
        productName: it.productName,
        productColor: it.productColor,
        productSize: it.productSize,
        quantity: String(it.quantity),
        unitPrice: String(it.unitPrice),
      }))
    );
    const resolvedProductNet =
      itemsSubtotal > 0
        ? itemsSubtotal
        : Math.max(0, Math.round((numericAmountToCollect - numericDeliveryCharge) * 100) / 100);

    const aggregateProductName = normalizedItems
      .map((it) => it.productName)
      .filter(Boolean)
      .join(', ')
      .slice(0, 160);
    const aggregateProductSize = normalizedItems
      .map((it) => it.productSize)
      .filter(Boolean)
      .join(', ')
      .slice(0, 40);
    const aggregateUnitPrice =
      normalizedItems.length === 1
        ? normalizedItems[0].unitPrice > 0
          ? normalizedItems[0].unitPrice
          : totalItemQty > 0
          ? Math.round((resolvedProductNet / totalItemQty) * 100) / 100
          : 0
        : totalItemQty > 0
        ? Math.round((resolvedProductNet / totalItemQty) * 100) / 100
        : normalizedItems[0]?.unitPrice || 0;

    const finalAmountToCollect =
      itemsSubtotal > 0
        ? Math.round((itemsSubtotal + numericDeliveryCharge) * 100) / 100
        : numericAmountToCollect > 0
        ? Math.round(numericAmountToCollect * 100) / 100
        : Math.round(numericDeliveryCharge * 100) / 100;

    const parsedActualDelivery =
      actualDeliveryCharge.trim() === ''
        ? null
        : Math.max(0, Math.round((Number(actualDeliveryCharge) || 0) * 100) / 100);

    const parsed = customerSchema.safeParse({
      serialNumber: serialNumber === '' ? Math.max(1, nextSerialNumber) : serialNumber,
      orderDate: orderDate || getTodayDhakaDate(),
      name,
      phone,
      numberOption,
      email,
      district,
      zone,
      area,
      address,
      itemType,
      storeName,
      merchantOrderId,
      itemWeight: itemWeight === '' ? 0.5 : itemWeight,
      productName: aggregateProductName,
      productSize: aggregateProductSize,
      quantity: normalizedItems.length > 0 ? totalItemQty : 1,
      unitPrice: aggregateUnitPrice,
      items: normalizedItems,
      deliveryCharge: deliveryCharge === '' ? 0 : deliveryCharge,
      actualDeliveryCharge: parsedActualDelivery,
      amountToCollect: finalAmountToCollect,
      paidAmount: paidAmount === '' ? 0 : paidAmount,
      dueAmount: dueAmount === '' ? 0 : dueAmount,
      bookedDate: orderStatus === 'booked' ? bookedDate || getTodayDhakaDate() : bookedDate,
      orderDetails,
      returnReason: isCustomerReturnedStatus(orderStatus) ? returnReason.trim() : returnReason.trim(),
      orderStatus: normalizeCustomerOrderStatus(orderStatus),
      source: editingCustomer?.source || 'manual',
      approvalStatus: editingCustomer?.approvalStatus || 'approved',
      externalOrderId: editingCustomer?.externalOrderId || '',
      notes,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message || 'Please check customer details.');
      return;
    }

    setSaving(true);
    try {
      const targetBusinessId = editingCustomer ? editingCustomer.businessId : activeBusinessId;
      const savedId = await dbService.saveCustomer(
        user,
        parsed.data,
        editingCustomer || undefined,
        targetBusinessId,
        editingCustomer ? recordAsNewOrder : undefined
      );

      if (sendToPathao && onSavedAndSendPathao) {
        const normalizedSavedStatus = normalizeCustomerOrderStatus(parsed.data.orderStatus);
        const effDelivery =
          parsed.data.actualDeliveryCharge !== null &&
          parsed.data.actualDeliveryCharge !== undefined
            ? Math.max(0, parsed.data.actualDeliveryCharge)
            : Math.max(0, parsed.data.deliveryCharge);
        const paidReturnNetAfterDelivery =
          Math.round((Math.max(0, parsed.data.paidAmount) - effDelivery) * 100) / 100;
        const orderProductRevenue =
          normalizedSavedStatus === 'unpaid_return' || normalizedSavedStatus === 'no_call'
            ? -effDelivery
            : normalizedSavedStatus === 'paid_return'
            ? Math.abs(paidReturnNetAfterDelivery) <= 0.001
              ? 0
              : paidReturnNetAfterDelivery
            : resolvedProductNet;
        const customerSnapshot: Customer = {
          id: savedId,
          userId: user.uid,
          businessId: targetBusinessId || '',
          serialNumber: parsed.data.serialNumber,
          orderDate: parsed.data.orderDate || getTodayDhakaDate(),
          name: parsed.data.name,
          phone: parsed.data.phone,
          numberOption: parsed.data.numberOption,
          email: parsed.data.email,
          address: parsed.data.address,
          district: parsed.data.district,
          zone: parsed.data.zone,
          area: parsed.data.area,
          itemType: parsed.data.itemType,
          storeName: parsed.data.storeName,
          merchantOrderId: parsed.data.merchantOrderId,
          itemWeight: parsed.data.itemWeight,
          productName: parsed.data.productName,
          productSize: parsed.data.productSize,
          quantity: parsed.data.quantity,
          unitPrice: parsed.data.unitPrice,
          items: parsed.data.items,
          deliveryCharge: parsed.data.deliveryCharge,
          actualDeliveryCharge: parsed.data.actualDeliveryCharge ?? null,
          amountToCollect: parsed.data.amountToCollect,
          paidAmount: parsed.data.paidAmount,
          dueAmount: parsed.data.dueAmount,
          bookedDate: parsed.data.bookedDate,
          orderDetails: parsed.data.orderDetails,
          returnReason: parsed.data.returnReason,
          orderStatus: normalizedSavedStatus,
          source: parsed.data.source,
          approvalStatus: parsed.data.approvalStatus,
          externalOrderId: parsed.data.externalOrderId,
          notes: parsed.data.notes,
          totalOrders: editingCustomer ? editingCustomer.totalOrders || 1 : 1,
          totalSpent: orderProductRevenue,
          lastOrderDate: parsed.data.orderDate || editingCustomer?.lastOrderDate || '',
        };
        onClose();
        onSavedAndSendPathao(customerSnapshot);
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveCustomerRecord(false);
  };

  const previewPaid = Math.max(0, Number(paidAmount) || 0);
  const previewDue = Math.max(0, Number(dueAmount) || 0);
  const previewPaidReturnNet =
    orderStatus === 'paid_return'
      ? Math.round((previewPaid - effectiveActualDeliveryCost) * 100) / 100
      : 0;
  const previewDeliveryDelta =
    actualDeliveryCharge.trim() !== ''
      ? Math.round((numericDeliveryCharge - effectiveActualDeliveryCost) * 100) / 100
      : 0;
  const previewDeliveredRevenue =
    Math.round((effectiveProductRevenue + previewDeliveryDelta) * 100) / 100;

  const handleExtractFromPathao = async () => {
    const cid = extractConsignmentId.trim();
    if (!cid) {
      setExtractError('Enter or link a Pathao Consignment ID first.');
      return;
    }
    setExtractingPathao(true);
    setExtractError(null);
    try {
      const detail = await dbService.fetchPathaoOrderDetail(cid, {
        userId: user.uid,
        userEmail: user.email,
        businessId: activeBusinessId,
        integrationId: linkedParcel?.courierIntegrationId || undefined,
        forceRefresh: true,
      });
      setExtractedDetail(detail);
      if (detail.total_fee > 0) {
        actualDeliveryTouchedRef.current = true;
        setActualDeliveryCharge(String(detail.total_fee));
        setExtractedDeliveryInput(String(detail.total_fee));
      } else {
        setExtractedDeliveryInput('');
      }
    } catch (err) {
      setExtractError(
        err instanceof Error ? err.message : 'Unable to extract delivery cost from Pathao.'
      );
    } finally {
      setExtractingPathao(false);
    }
  };
  const isFullPaidSelected =
    !isCustomerReturnedStatus(orderStatus) &&
    isCustomerPaidStatus(orderStatus) &&
    previewDue <= 0.001 &&
    (previewPaid > 0.001 || effectiveBillTotal === 0);
  const isFullDueSelected =
    orderStatus === 'due' && previewPaid <= 0.001 && (previewDue > 0 || effectiveBillTotal > 0);
  const isPartialSelected =
    !isCustomerReturnedStatus(orderStatus) && previewDue > 0.001 && previewPaid > 0.001;
  const hasAnyProductText = productRows.some((r) => r.productName.trim().length > 0);
  const isDistrictInList = BD_DISTRICTS.includes(district as (typeof BD_DISTRICTS)[number]);

  const districtOptions = useMemo(() => {
    const base = BD_DISTRICTS.map((d) => ({ value: d, label: d }));
    if (district && !isDistrictInList) {
      return [{ value: district, label: district }, ...base];
    }
    return base;
  }, [district, isDistrictInList]);

  const zoneOptions = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const z of pathaoZones) {
      const name = z.zone_name.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    for (const s of getZoneSuggestionsForDistrict(district)) {
      const name = s.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    const list = merged.map((z) => ({ value: z, label: z }));
    if (zone && !seen.has(zone.trim().toLowerCase())) {
      return [{ value: zone, label: zone }, ...list];
    }
    return list;
  }, [district, zone, pathaoZones]);

  const areaOptions = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const a of pathaoAreas) {
      const name = a.area_name.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    for (const s of getAreaSuggestionsForZone(district, zone)) {
      const name = s.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    const list = merged.map((a) => ({ value: a, label: a }));
    if (area && !seen.has(area.trim().toLowerCase())) {
      return [{ value: area, label: area }, ...list];
    }
    return list;
  }, [district, zone, area, pathaoAreas]);

  const applyDetectedAddress = async (rawAddr: string, forceOverwrite = false) => {
    const cleaned = rawAddr.trim();
    if (cleaned.length < 3) return;
    const seq = ++detectSeqRef.current;

    if (forceOverwrite) {
      locationTouchedRef.current = { district: false, zone: false, area: false };
    }

    const applyResolvedFields = (
      nextDistrict: string | null,
      nextZone: string | null,
      nextArea: string | null,
      sourceTag: 'pathao' | 'local'
    ) => {
      let appliedDistrict: string | null = null;
      let appliedZone: string | null = null;
      let appliedArea: string | null = null;

      if (nextDistrict && (forceOverwrite || !locationTouchedRef.current.district)) {
        setDistrict(nextDistrict);
        appliedDistrict = nextDistrict;
      }
      if (nextZone && (forceOverwrite || !locationTouchedRef.current.zone)) {
        setZone(nextZone);
        appliedZone = nextZone;
      }
      if (nextArea && (forceOverwrite || !locationTouchedRef.current.area)) {
        setArea(nextArea);
        appliedArea = nextArea;
      } else if (forceOverwrite && !nextArea && nextZone) {
        setArea('');
      }

      const summaryParts = [appliedDistrict, appliedZone, appliedArea].filter(Boolean);
      if (summaryParts.length > 0) {
        setAddressDetectNote(
          `${sourceTag === 'pathao' ? 'Detected via Pathao' : 'Detected'}: ${summaryParts.join(' → ')}`
        );
      }
    };

    const local = parseBdAddressDetails(cleaned);
    if (local.matched) {
      applyResolvedFields(local.district, local.zone, local.area, 'local');
    }

    setDetectingAddress(true);
    try {
      const remote = await dbService.parseAddressLocation(cleaned, {
        userId: user.uid,
        userEmail: user.email,
        businessId: activeBusinessId,
      });
      if (seq !== detectSeqRef.current) return;
      if (remote.matched) {
        applyResolvedFields(
          remote.district || local.district,
          remote.zone || local.zone,
          remote.area || local.area,
          remote.source === 'pathao' ? 'pathao' : 'local'
        );
      } else if (forceOverwrite && !local.matched) {
        setAddressDetectNote('Could not match a district/zone from this text—please pick from search.');
      }
    } catch {
      if (seq === detectSeqRef.current && forceOverwrite && !local.matched) {
        setAddressDetectNote('Could not match a district/zone from this text—please pick from search.');
      }
    } finally {
      if (seq === detectSeqRef.current) {
        setDetectingAddress(false);
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      fullScreen
      title={editingCustomer ? 'Edit Customer & Order' : 'Add Customer & Order'}
      subtitle="Save customer contact, district & address, linked inventory variants, delivery charge, and Amount to Collect."
    >
      <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 lg:p-8">
          <div className="w-full max-w-[1600px] mx-auto space-y-5">
            {errorMsg && (
              <div className="border border-red-500/30 bg-red-500/10 rounded-lg p-3 text-xs text-red-600 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
              {/* Column 1: Serial, Date, Customer & Delivery Address */}
              <section className="lg:col-span-4 rounded-xl bg-zinc-50 dark:bg-[#18181b]/60 border border-zinc-200 dark:border-[#27272a] p-4 sm:p-5 space-y-4 min-w-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3 rounded-xl bg-white dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]">
                  <Input
                    label={t.customers.serialNoLabel}
                    type="number"
                    required
                    min="1"
                    max="9999999"
                    step="1"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="1"
                    className="font-mono"
                  />
                  <Input
                    label={t.customers.orderDateLabel}
                    type="date"
                    required
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Input
                    label="Customer Full Name *"
                    required
                    maxLength={140}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Nusrat Jahan"
                  />
                  <div className="flex items-end gap-1.5">
                    <div className="flex-1 min-w-0">
                      <Input
                        label="Phone Number *"
                        required
                        maxLength={20}
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          setPhoneSafetyResult(null);
                          setPhoneSafetyError(null);
                        }}
                        placeholder="+88017XXXXXXXX or 017XXXXXXXX"
                        className="font-mono"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="shrink-0 min-h-[38px]"
                      disabled={checkingPhoneSafety || phone.trim().length < 8}
                      onClick={() => {
                        const cleaned = phone.trim();
                        if (cleaned.length < 8) return;
                        setCheckingPhoneSafety(true);
                        setPhoneSafetyError(null);
                        void dbService
                          .checkCourierPhoneScore(cleaned, activeBusinessId)
                          .then((res) => setPhoneSafetyResult(res))
                          .catch((err) =>
                            setPhoneSafetyError(
                              err instanceof Error ? err.message : 'Unable to check customer safety.'
                            )
                          )
                          .finally(() => setCheckingPhoneSafety(false));
                      }}
                      title="Check customer delivery history on Pathao & EkTally"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                      <span>{checkingPhoneSafety ? '...' : 'Check'}</span>
                    </Button>
                  </div>
                  <Select
                    label={t.customers.numberOptionLabel}
                    value={numberOption}
                    onChange={(e) => setNumberOption(e.target.value as CustomerNumberOption)}
                  >
                    {CUSTOMER_NUMBER_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </Select>
                  <SearchableCombobox
                    label={t.customers.locationDistrictLabel}
                    value={district}
                    onChange={(val) => {
                      locationTouchedRef.current.district = true;
                      setDistrict(val || 'Dhaka');
                    }}
                    options={districtOptions}
                    placeholder="Search district..."
                    searchPlaceholder="Type district (e.g. Dhaka, Chattogram)..."
                  />
                  <SearchableCombobox
                    label={t.customers.zoneLabel}
                    value={zone}
                    onChange={(val) => {
                      locationTouchedRef.current.zone = Boolean(val);
                      setZone(val);
                    }}
                    options={zoneOptions}
                    allowCustom
                    placeholder="Search or type zone (e.g. Uttara)..."
                    searchPlaceholder="Type zone or thana..."
                    emptyText="Type any zone/thana name above and click Use"
                  />
                  <SearchableCombobox
                    label={t.customers.areaLabel}
                    value={area}
                    onChange={(val) => {
                      locationTouchedRef.current.area = Boolean(val);
                      setArea(val);
                    }}
                    options={areaOptions}
                    allowCustom
                    placeholder="Search or type area (e.g. Sector 6)..."
                    searchPlaceholder="Type area/sector/road..."
                    emptyText="Type any area name above and click Use"
                  />
                </div>

                {phoneSafetyError && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                    {phoneSafetyError}
                  </div>
                )}

                {phoneSafetyResult && (
                  <PathaoCustomerRatingCard
                    compact
                    result={phoneSafetyResult}
                    threshold={settings?.fraudThresholdPercent ?? 50}
                    onClose={() => setPhoneSafetyResult(null)}
                  />
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="customer-full-address-input"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      {t.customers.locationAddressLabel}
                    </label>
                    <button
                      type="button"
                      disabled={detectingAddress || address.trim().length < 3}
                      onClick={() => void applyDetectedAddress(address, true)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-[#4ade80] hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{detectingAddress ? 'Detecting...' : 'Auto-Detect Region'}</span>
                    </button>
                  </div>
                  <input
                    id="customer-full-address-input"
                    maxLength={240}
                    value={address}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setAddress(nextVal);
                      setAddressDetectNote(null);
                      const quick = parseBdAddressDetails(nextVal);
                      if (quick.matched) {
                        if (quick.district && !locationTouchedRef.current.district) {
                          setDistrict(quick.district);
                        }
                        if (quick.zone && !locationTouchedRef.current.zone) {
                          setZone(quick.zone);
                        }
                        if (quick.area && !locationTouchedRef.current.area) {
                          setArea(quick.area);
                        }
                      }
                      if (addressDetectTimerRef.current) {
                        window.clearTimeout(addressDetectTimerRef.current);
                      }
                      if (nextVal.trim().length >= 6) {
                        addressDetectTimerRef.current = window.setTimeout(() => {
                          void applyDetectedAddress(nextVal, false);
                        }, 550);
                      }
                    }}
                    onBlur={() => {
                      if (addressDetectTimerRef.current) {
                        window.clearTimeout(addressDetectTimerRef.current);
                        addressDetectTimerRef.current = null;
                      }
                      if (address.trim().length >= 6) {
                        void applyDetectedAddress(address, false);
                      }
                    }}
                    placeholder="Paste full address (e.g. House 12, Road 4, Sector 6, Uttara, Dhaka)"
                    className="w-full min-w-0 max-w-full px-3 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e]"
                  />
                  {addressDetectNote && (
                    <p className="text-[11px] text-emerald-700 dark:text-[#4ade80]">
                      {addressDetectNote}
                    </p>
                  )}
                </div>

                <Input
                  label="Email Address (Optional)"
                  type="email"
                  maxLength={140}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="optional@email.com"
                />
              </section>

              {/* Column 2: Linked Products, Variants, Delivery & COD Pricing */}
              <section className="lg:col-span-4 rounded-xl bg-zinc-50 dark:bg-[#18181b]/60 border border-zinc-200 dark:border-[#27272a] p-4 sm:p-5 space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-[#27272a]">
                  <h3 className="text-xs font-semibold text-emerald-700 dark:text-[#4ade80] tracking-wide">
                    {t.customers.orderSectionTitle}
                  </h3>
                  {computedOrderTotal > 0 && (
                    <span className="text-xs font-mono tabular-nums text-zinc-700 dark:text-zinc-200 break-words">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {formatMoney(effectiveProductRevenue, 'BDT')} +{' '}
                        {formatMoney(numericDeliveryCharge, 'BDT')} ={' '}
                      </span>
                      <strong className="text-emerald-700 dark:text-[#4ade80]">
                        {formatMoney(computedOrderTotal, 'BDT')}
                      </strong>
                    </span>
                  )}
                </div>

                {/* Dynamic Multi-Product List */}
                <div className="space-y-3">
                  {productRows.map((row, idx) => {
                    const lineQty = Math.max(0, Number(row.quantity) || 0);
                    const lineUnit = Math.max(0, Number(row.unitPrice) || 0);
                    const lineTotal = Math.round(lineQty * lineUnit * 100) / 100;
                    const linkedProduct = row.productId ? productById[row.productId] : undefined;
                    const variants = linkedProduct?.variants || [];
                    const selectedVariant =
                      variants.find(
                        (v) =>
                          v.color.trim().toLowerCase() === row.productColor.trim().toLowerCase()
                      ) || variants[0];
                    const availableStock = linkedProduct
                      ? getVariantAvailableQty(linkedProduct, row.productColor, row.productSize)
                      : null;

                    return (
                      <div
                        key={row.id}
                        className="p-3 rounded-xl bg-white dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3 min-w-0"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[11px] font-semibold font-mono text-emerald-700 dark:text-[#4ade80]">
                              {t.customers.productRowPrefix} #{idx + 1}
                            </span>
                            {linkedProduct && (
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                  (availableStock ?? 0) > 0
                                    ? 'bg-emerald-50 dark:bg-[#22c55e]/10 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]'
                                    : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400'
                                }`}
                              >
                                Stock: {availableStock}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {lineTotal > 0 && (
                              <span className="text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                                {formatMoney(lineTotal, 'BDT')}
                              </span>
                            )}
                            {linkedProduct && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleProductRowUpdate(row.id, { productId: '' })
                                }
                                title="Unlink from automatic stock deduction"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded cursor-pointer"
                              >
                                <Unlink className="w-2.5 h-2.5" />
                                <span>Unlink</span>
                              </button>
                            )}
                            {productRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveProductRow(row.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-md cursor-pointer"
                                title={t.customers.removeProductRow}
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{t.customers.removeProductRow}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {businessProducts.length > 0 && (
                          <Select
                            label={t.customers.quickPickProduct}
                            value={row.productId}
                            onChange={(e) => handleRowInventoryPick(row.id, e.target.value)}
                          >
                            <option value="">{t.customers.selectFromInventory}</option>
                            {businessProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.sku}) — Stock: {p.stockQty} —{' '}
                                {formatMoney(p.sellingPrice, p.currency)}
                              </option>
                            ))}
                          </Select>
                        )}

                        <Input
                          label={t.customers.productNameLabel}
                          maxLength={160}
                          value={row.productName}
                          onChange={(e) =>
                            handleProductRowUpdate(row.id, { productName: e.target.value })
                          }
                          placeholder="e.g. Premium Cotton Panjabi"
                        />

                        {/* Color Variant Selection */}
                        <div className="space-y-1.5">
                          {variants.length > 0 ? (
                            <Select
                              label={t.customers.productColorLabel}
                              value={row.productColor}
                              onChange={(e) => {
                                const nextColor = e.target.value;
                                const nextVar = variants.find(
                                  (v) =>
                                    v.color.trim().toLowerCase() === nextColor.trim().toLowerCase()
                                );
                                const nextSize =
                                  nextVar && nextVar.sizes?.length
                                    ? (
                                        nextVar.sizes.find((s) => s.quantity > 0) ||
                                        nextVar.sizes[0]
                                      )?.size || row.productSize
                                    : row.productSize;
                                handleProductRowUpdate(row.id, {
                                  productColor: nextColor,
                                  productSize: nextSize,
                                });
                              }}
                            >
                              <option value="">Select Color...</option>
                              {variants.map((v) => {
                                const vQty =
                                  Array.isArray(v.sizes) && v.sizes.length > 0
                                    ? v.sizes.reduce((s, sz) => s + (sz.quantity || 0), 0)
                                    : v.quantity || 0;
                                return (
                                  <option key={v.color} value={v.color}>
                                    {v.color} ({vQty} left)
                                  </option>
                                );
                              })}
                            </Select>
                          ) : (
                            <div className="space-y-1.5">
                              <Input
                                label={`${t.customers.productColorLabel} (Optional)`}
                                maxLength={60}
                                value={row.productColor}
                                onChange={(e) =>
                                  handleProductRowUpdate(row.id, { productColor: e.target.value })
                                }
                                placeholder="e.g. Black, Olive, Navy"
                              />
                              <div className="flex flex-wrap gap-1">
                                {COMMON_APPAREL_COLORS.slice(0, 6).map((clr) => {
                                  const active =
                                    row.productColor.trim().toLowerCase() === clr.toLowerCase();
                                  return (
                                    <button
                                      key={clr}
                                      type="button"
                                      onClick={() =>
                                        handleProductRowUpdate(row.id, {
                                          productColor: active ? '' : clr,
                                        })
                                      }
                                      className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer ${
                                        active
                                          ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                                          : 'bg-zinc-100 dark:bg-[#121214] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a]'
                                      }`}
                                    >
                                      {clr}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Size Input + Live Variant or Preset Buttons */}
                        <div className="space-y-1.5">
                          <Input
                            label={t.customers.productSizeLabel}
                            maxLength={40}
                            value={row.productSize}
                            onChange={(e) =>
                              handleProductRowUpdate(row.id, { productSize: e.target.value })
                            }
                            placeholder="e.g. L, XL, 42, Free Size"
                          />
                          {selectedVariant && selectedVariant.sizes?.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {selectedVariant.sizes.map((sz) => {
                                const active =
                                  row.productSize.trim().toLowerCase() ===
                                  sz.size.trim().toLowerCase();
                                return (
                                  <button
                                    key={sz.size}
                                    type="button"
                                    onClick={() =>
                                      handleProductRowUpdate(row.id, {
                                        productSize: active ? '' : sz.size,
                                      })
                                    }
                                    className={`px-2 py-1 min-h-[32px] sm:min-h-0 text-[11px] font-mono rounded-md border transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                                        : sz.quantity > 0
                                        ? 'bg-zinc-100 dark:bg-[#121214] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:border-zinc-400'
                                        : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-400 dark:text-zinc-600 border-zinc-200 dark:border-[#27272a] line-through'
                                    }`}
                                  >
                                    {sz.size} ({sz.quantity})
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {PRODUCT_SIZE_PRESETS.map((sz) => {
                                const active =
                                  row.productSize.trim().toLowerCase() === sz.toLowerCase();
                                return (
                                  <button
                                    key={sz}
                                    type="button"
                                    onClick={() =>
                                      handleProductRowUpdate(row.id, {
                                        productSize: active ? '' : sz,
                                      })
                                    }
                                    className={`px-2 py-1 min-h-[32px] sm:min-h-0 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                                        : 'bg-zinc-100 dark:bg-[#121214] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:border-zinc-400'
                                    }`}
                                  >
                                    {sz}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <Input
                            label={t.customers.quantityLabel}
                            type="number"
                            min="0"
                            step="1"
                            value={row.quantity}
                            onChange={(e) =>
                              handleProductRowUpdate(
                                row.id,
                                { quantity: e.target.value },
                                true
                              )
                            }
                            placeholder="1"
                            className="font-mono"
                          />
                          <Input
                            label={t.customers.tkPerProductLabel}
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.unitPrice}
                            onChange={(e) =>
                              handleProductRowUpdate(
                                row.id,
                                { unitPrice: e.target.value },
                                true
                              )
                            }
                            placeholder="e.g. 1000"
                            className="font-mono"
                          />
                        </div>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleAddProductRow}
                    className="w-full py-2.5 px-3 rounded-xl border border-dashed border-[#22c55e]/50 bg-[#22c55e]/5 hover:bg-[#22c55e]/10 text-xs font-semibold text-emerald-700 dark:text-[#4ade80] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>{t.customers.addProductRow}</span>
                  </button>

                  {productRows.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-xs font-mono tabular-nums">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {t.customers.totalQtyWord}:{' '}
                        <strong className="text-zinc-900 dark:text-zinc-100">{computedTotalQty}</strong>
                      </span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {t.customers.productsSubtotal}:{' '}
                        <strong className="text-emerald-700 dark:text-[#4ade80]">
                          {formatMoney(computedProductSubtotal, 'BDT')}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  <Select
                    label={t.customers.itemTypeLabel}
                    value={itemType}
                    onChange={(e) =>
                      setItemType(e.target.value === 'document' ? 'document' : 'parcel')
                    }
                  >
                    <option value="parcel">{t.customers.parcelOption}</option>
                    <option value="document">{t.customers.documentOption}</option>
                  </Select>
                  <Input
                    label={t.customers.itemWeightLabel}
                    type="number"
                    min="0.1"
                    max="500"
                    step="0.1"
                    value={itemWeight}
                    onChange={(e) => setItemWeight(e.target.value)}
                    placeholder="0.5"
                    className="font-mono"
                  />
                </div>

                {/* Delivery Charge & Amount to Collect Box */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Delivery Taken from Customer (৳)"
                      type="number"
                      min="0"
                      step="1"
                      value={deliveryCharge}
                      onChange={(e) => handleDeliveryChargeChange(e.target.value)}
                      placeholder="70 or 130"
                      className="font-mono"
                    />
                    <Input
                      label={t.customers.amountToCollectLabel}
                      type="number"
                      min="0"
                      step="1"
                      value={amountToCollectInput}
                      onChange={(e) => handleAmountToCollectChange(e.target.value)}
                      placeholder="COD Total (Product + Delivery)"
                      className="font-mono"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[0, 60, 70, 80, 120, 130, 150].map((fee) => {
                      const active =
                        fee === 0 ? deliveryCharge === '0' : Number(deliveryCharge) === fee;
                      return (
                        <button
                          key={fee}
                          type="button"
                          onClick={() => handleDeliveryChargeChange(String(fee))}
                          className={`px-2.5 py-1 min-h-[32px] sm:min-h-0 text-[11px] font-mono font-medium rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                              : 'bg-zinc-100 dark:bg-[#121214] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:border-zinc-400'
                          }`}
                        >
                          {fee === 0 ? '৳0 (Free)' : `৳${fee}`}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-zinc-200 dark:border-[#27272a] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                        Actual Pathao Courier Cost (Deducted from Revenue)
                      </span>
                      {pricePlanLoading ? (
                        <span className="text-[10px] text-zinc-500">Quoting Pathao...</span>
                      ) : pricePlanQuote && pricePlanQuote.totalFee > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            actualDeliveryTouchedRef.current = true;
                            setActualDeliveryCharge(String(pricePlanQuote.totalFee));
                          }}
                          className="text-[10px] font-mono text-emerald-700 dark:text-[#4ade80] hover:underline cursor-pointer"
                        >
                          Pathao Quote: {formatMoney(pricePlanQuote.totalFee, 'BDT')} (Apply)
                        </button>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={actualDeliveryCharge}
                          onChange={(e) => {
                            actualDeliveryTouchedRef.current = true;
                            setActualDeliveryCharge(e.target.value);
                          }}
                          placeholder={`Blank = same as customer delivery (${formatMoney(numericDeliveryCharge, 'BDT')})`}
                          className="font-mono"
                        />
                      </div>
                      {actualDeliveryCharge !== '' && (
                        <button
                          type="button"
                          onClick={() => {
                            actualDeliveryTouchedRef.current = false;
                            setActualDeliveryCharge('');
                          }}
                          className="px-2.5 py-2 text-[11px] font-medium rounded-lg border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#18181b] cursor-pointer shrink-0"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    {editingCustomer && (
                      <label className="flex items-start gap-2 pt-1 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={keepTotalFixedOnDeliveryEdit}
                          onChange={(e) => setKeepTotalFixedOnDeliveryEdit(e.target.checked)}
                          className="mt-0.5 w-3.5 h-3.5 rounded accent-[#22c55e] shrink-0"
                        />
                        <span>
                          Keep Total Amount ({formatMoney(computedOrderTotal, 'BDT')}) same &amp; adjust Product Price when editing delivery
                        </span>
                      </label>
                    )}

                    {previewDeliveryDelta !== 0 && !isCustomerReturnedStatus(orderStatus) && (
                      <p
                        className={`text-[11px] font-mono ${
                          previewDeliveryDelta > 0
                            ? 'text-emerald-700 dark:text-[#4ade80]'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {previewDeliveryDelta > 0
                          ? `Delivery balance: +${formatMoney(previewDeliveryDelta, 'BDT')} added to revenue`
                          : `Extra courier cost: -${formatMoney(Math.abs(previewDeliveryDelta), 'BDT')} deducted from revenue`}
                      </p>
                    )}
                  </div>

                  {/* Pathao Live Billing Extractor (shown when editing an order) */}
                  {editingCustomer && (
                    <div className="pt-2.5 border-t border-zinc-200 dark:border-[#27272a] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-[#4ade80]">
                          <DownloadCloud className="w-3.5 h-3.5" />
                          <span>Extract Total Delivery &amp; Status from Pathao</span>
                        </span>
                        {linkedParcel?.orderStatus && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-[#18181b] border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300">
                            {linkedParcel.orderStatus}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={extractConsignmentId}
                          onChange={(e) => setExtractConsignmentId(e.target.value)}
                          placeholder="Consignment ID (e.g. DT123456789)"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-zinc-50 dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={extractingPathao || !extractConsignmentId.trim()}
                          onClick={() => void handleExtractFromPathao()}
                          className="shrink-0"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80] ${
                              extractingPathao ? 'animate-spin' : ''
                            }`}
                          />
                          <span>{extractingPathao ? 'Extracting...' : 'Extract from Pathao'}</span>
                        </Button>
                      </div>
                      {extractError && (
                        <p className="text-[11px] text-red-600 dark:text-red-400">
                          {extractError}
                        </p>
                      )}
                      {extractedDetail && (
                        <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-[#22c55e]/10 border border-emerald-200 dark:border-[#22c55e]/30 text-[11px] space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                              Pathao Status: <span className="font-mono">{extractedDetail.order_status}</span>
                            </span>
                            <span className="font-mono font-bold text-emerald-700 dark:text-[#4ade80]">
                              Total Delivery: {formatMoney(extractedDetail.total_fee, 'BDT')}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-zinc-600 dark:text-zinc-300">
                            <span>Delivery: {formatMoney(extractedDetail.delivery_fee, 'BDT')}</span>
                            {extractedDetail.cod_fee > 0 && (
                              <span>COD Fee: {formatMoney(extractedDetail.cod_fee, 'BDT')}</span>
                            )}
                            {extractedDetail.return_fee > 0 && (
                              <span className="text-red-600 dark:text-red-400 font-semibold">
                                Return Fee: {formatMoney(extractedDetail.return_fee, 'BDT')}
                              </span>
                            )}
                            {(extractedDetail.additional_charge || 0) > 0 && (
                              <span>Extra: {formatMoney(extractedDetail.additional_charge || 0, 'BDT')}</span>
                            )}
                            {(extractedDetail.discount || 0) > 0 && (
                              <span>Discount: -{formatMoney(extractedDetail.discount || 0, 'BDT')}</span>
                            )}
                          </div>

                          <div className="pt-2 border-t border-emerald-200/70 dark:border-[#22c55e]/20 space-y-2">
                            <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                              <div className="flex-1 min-w-0">
                                <label
                                  htmlFor="extracted-total-delivery-input"
                                  className="block text-[10px] font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                                >
                                  Set Total Delivery (৳)
                                </label>
                                <input
                                  id="extracted-total-delivery-input"
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={extractedDeliveryInput}
                                  onChange={(e) => setExtractedDeliveryInput(e.target.value)}
                                  placeholder="Total delivery fee"
                                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                                />
                              </div>
                              <button
                                type="button"
                                disabled={extractedDeliveryInput.trim() === ''}
                                onClick={() =>
                                  applyDeliveryChargeKeepingTotal(extractedDeliveryInput, {
                                    setActualToo: true,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-[#22c55e] hover:bg-[#16a34a] text-zinc-950 font-semibold text-[11px] cursor-pointer disabled:opacity-50 shrink-0"
                              >
                                Set Delivery &amp; Adjust Product Price
                              </button>
                            </div>

                            {extractedDeliveryInput.trim() !== '' && (
                              <p className="text-[10px] font-mono text-zinc-700 dark:text-zinc-300">
                                Total stays{' '}
                                <strong>{formatMoney(computedOrderTotal, 'BDT')}</strong> · Delivery →{' '}
                                <strong>
                                  {formatMoney(Math.max(0, Number(extractedDeliveryInput) || 0), 'BDT')}
                                </strong>{' '}
                                · Product Price →{' '}
                                <strong className="text-emerald-700 dark:text-[#4ade80]">
                                  {formatMoney(
                                    Math.max(
                                      0,
                                      Math.round(
                                        (computedOrderTotal -
                                          Math.max(0, Number(extractedDeliveryInput) || 0)) *
                                          100
                                      ) / 100
                                    ),
                                    'BDT'
                                  )}
                                </strong>
                              </p>
                            )}
                          </div>

                          {extractedDetail.mapped_customer_status &&
                            extractedDetail.mapped_customer_status !== orderStatus && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOrderStatusChange(
                                    extractedDetail.mapped_customer_status as CustomerOrderStatus
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold text-[10px] cursor-pointer"
                              >
                                Apply Status:{' '}
                                {statusLabels[extractedDetail.mapped_customer_status] ||
                                  extractedDetail.mapped_customer_status}
                              </button>
                            )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-2 border-t border-zinc-200 dark:border-[#27272a] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="text-zinc-600 dark:text-zinc-400 block">
                        Net Revenue After Actual Delivery
                      </span>
                      <span className="text-[10px] text-emerald-700 dark:text-[#4ade80]">
                        Uses Pathao cost ({formatMoney(effectiveActualDeliveryCost, 'BDT')}) instead of billed fee
                      </span>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-bold text-sm ${
                        ((orderStatus === 'unpaid_return' || orderStatus === 'no_call') &&
                          effectiveActualDeliveryCost > 0) ||
                        (orderStatus === 'paid_return' && previewPaidReturnNet < -0.001) ||
                        (!isCustomerReturnedStatus(orderStatus) && previewDeliveredRevenue < -0.001)
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-700 dark:text-[#4ade80]'
                      }`}
                    >
                      {orderStatus === 'unpaid_return' || orderStatus === 'no_call'
                        ? effectiveActualDeliveryCost > 0
                          ? `-${formatMoney(effectiveActualDeliveryCost, 'BDT')} (Return Delivery Deduction)`
                          : '৳0 (Returned/Fraud)'
                        : orderStatus === 'paid_return'
                        ? previewPaidReturnNet < -0.001
                          ? `-${formatMoney(Math.abs(previewPaidReturnNet), 'BDT')} (Paid Return Due Deduction)`
                          : previewPaidReturnNet > 0.001
                          ? `+${formatMoney(previewPaidReturnNet, 'BDT')} (Paid Return Surplus)`
                          : '৳0 (Paid Return)'
                        : formatMoney(previewDeliveredRevenue, 'BDT')}
                    </span>
                  </div>
                </div>
              </section>

              {/* Column 3: Payment Details, Order Status, Booked Date & Notes */}
              <section className="lg:col-span-4 rounded-xl bg-zinc-50 dark:bg-[#18181b]/60 border border-zinc-200 dark:border-[#27272a] p-4 sm:p-5 space-y-4 min-w-0">
                {/* Paid Tk & Due Tk Payment Details */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      {t.customers.paymentDetailsTitle}
                    </span>
                    {orderStatus === 'paid_return' ? (
                      <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {t.customers.deliveryChargeShort}:{' '}
                        <strong className="text-zinc-900 dark:text-zinc-100">
                          {formatMoney(numericDeliveryCharge, 'BDT')}
                        </strong>
                      </span>
                    ) : (
                      effectiveBillTotal > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {t.customers.orderTotalLabel}:{' '}
                          <strong className="text-zinc-900 dark:text-zinc-100">
                            {formatMoney(effectiveBillTotal, 'BDT')}
                          </strong>
                        </span>
                      )
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuickPaymentPreset('full_paid')}
                      className={`px-2.5 py-2 min-h-[38px] text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        isFullPaidSelected
                          ? 'bg-[#22c55e]/15 border-[#22c55e] text-emerald-700 dark:text-[#4ade80]'
                          : 'bg-zinc-50 dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                      }`}
                    >
                      {t.customers.fullPaidBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickPaymentPreset('partial')}
                      className={`px-2.5 py-2 min-h-[38px] text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        isPartialSelected
                          ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                          : 'bg-zinc-50 dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                      }`}
                    >
                      {t.customers.partialPaidBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickPaymentPreset('full_due')}
                      className={`px-2.5 py-2 min-h-[38px] text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        isFullDueSelected
                          ? 'bg-red-500/15 border-red-500 text-red-600 dark:text-red-400'
                          : 'bg-zinc-50 dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                      }`}
                    >
                      {t.customers.fullDueBtn}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t.customers.paidTkLabel}
                      type="number"
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => handlePaidAmountChange(e.target.value)}
                      placeholder="0"
                      className="font-mono"
                    />
                    <Input
                      label={t.customers.dueTkLabel}
                      type="number"
                      min="0"
                      step="0.01"
                      value={dueAmount}
                      onChange={(e) => handleDueAmountChange(e.target.value)}
                      placeholder="0"
                      className="font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Input
                    label={t.customers.storeNameLabel}
                    maxLength={120}
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="Courier StoreName (optional)"
                  />
                  <Input
                    label={t.customers.merchantOrderIdLabel}
                    maxLength={64}
                    value={merchantOrderId}
                    onChange={(e) => setMerchantOrderId(e.target.value)}
                    placeholder="Optional order reference"
                    className="font-mono"
                  />
                </div>

                <Select
                  label={t.customers.orderStatusLabel}
                  value={orderStatus}
                  onChange={(e) => handleOrderStatusChange(e.target.value as CustomerOrderStatus)}
                >
                  {CUSTOMER_ORDER_STATUSES.map((st) => (
                    <option key={st.value} value={st.value}>
                      {statusLabels[st.value] || st.label}
                    </option>
                  ))}
                </Select>

                {orderStatus === 'booked' && (
                  <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30">
                    <Input
                      label={t.customers.bookedDateLabel}
                      type="date"
                      required
                      value={bookedDate || getTodayDhakaDate()}
                      onChange={(e) => setBookedDate(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                )}

                {isCustomerReturnedStatus(orderStatus) && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 space-y-1.5">
                    <label
                      htmlFor="customer-return-reason"
                      className="block text-xs font-medium text-red-700 dark:text-red-300"
                    >
                      Return / Fraud Reason
                    </label>
                    <textarea
                      id="customer-return-reason"
                      rows={2}
                      maxLength={500}
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="Why was it returned or unreachable? e.g., Wrong size, customer refused call, damaged..."
                      className="w-full min-w-0 px-3 py-2 text-base sm:text-sm bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-red-300 dark:border-red-500/40 rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {t.customers.orderDetailsLabel}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={orderDetails}
                    onChange={(e) => setOrderDetails(e.target.value)}
                    placeholder="Color, courier note, advance paid, or special order details..."
                    className="w-full min-w-0 px-3 py-2 text-base sm:text-sm bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e]"
                  />
                </div>

                {editingCustomer && (hasAnyProductText || computedOrderTotal > 0) && (
                  <label className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={recordAsNewOrder}
                      onChange={(e) => setRecordAsNewOrder(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] bg-white dark:bg-[#09090b] accent-[#22c55e] shrink-0"
                    />
                    <span>{t.customers.recordNewOrderLabel}</span>
                  </label>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {t.customers.specialInstructionLabel}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Special instruction / preferred courier or delivery notes..."
                    className="w-full min-w-0 px-3 py-2 text-base sm:text-sm bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e]"
                  />
                </div>
              </section>
            </div>
          </div>
        </div>

        {/* Sticky Footer Bar */}
        <div className="shrink-0 px-4 py-3 sm:px-6 sm:py-4 border-t border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#121214] flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3">
          <Button
            type="button"
            variant="ghost"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </Button>
          {onSavedAndSendPathao && (
            <Button
              type="button"
              variant="secondary"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 whitespace-normal text-center"
              disabled={saving}
              onClick={() => void saveCustomerRecord(true)}
            >
              <Truck className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0" />
              <span>{t.customers.saveAndSendPathaoBtn}</span>
            </Button>
          )}
          <Button
            type="submit"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            disabled={saving}
          >
            {saving ? 'Saving...' : editingCustomer ? 'Update Customer' : 'Save Customer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
