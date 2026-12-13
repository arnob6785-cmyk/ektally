import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  MapPin,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  AppUser,
  CourierProvider,
  Customer,
  PathaoDeliveryType,
  PathaoItemType,
  PathaoParcel,
  PhoneFraudCheckResult,
} from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useMode } from '../../context/ModeContext';
import { useCourierIntegrations, useSettings } from '../../hooks/useBusinessData';
import {
  dbService,
  PathaoAreaOption,
  PathaoCityOption,
  PathaoPricePlanResult,
  PathaoServerStatus,
  PathaoStoreOption,
  PathaoZoneOption,
} from '../../lib/api/db';
import { BD_ZONES_BY_DISTRICT, parseBdAddressDetails } from '../../lib/bdLocations';
import { evaluatePhoneCourierGate } from '../../lib/businessCalc';
import { pathaoParcelSchema } from '../../lib/validators/schemas';
import {
  BD_DISTRICTS,
  COURIER_PROVIDER_LABELS,
  formatCustomerOrderItemsSummary,
  formatMoney,
  generateSafeId,
  getCustomerOrderTotals,
  toLocalBdPhone11,
} from '../../lib/utils';
import { Button, Input, Modal, Select } from '../ui';
import { SearchableCombobox } from '../ui/SearchableCombobox';
import { PathaoCustomerRatingCard } from './PathaoCustomerRatingCard';

export interface PathaoPrefillSeed {
  merchantOrderId?: string;
  itemDescription: string;
  itemQuantity: number;
  amountToCollect: number;
  itemWeight?: number;
}

interface PathaoDispatchModalProps {
  open: boolean;
  user: AppUser;
  customer?: Customer | null;
  editingParcel?: PathaoParcel | null;
  prefillParcelSeed?: PathaoPrefillSeed | null;
  onClose: () => void;
  onSuccess?: (result: {
    parcelId: string;
    consignmentId: string;
    orderStatus: string;
    mode: 'api' | 'queued';
  }) => void;
}

const DISTRICT_PATHAO_ALIASES: Record<string, string[]> = {
  chattogram: ['chittagong', 'chattogram'],
  bogura: ['bogra', 'bogura'],
  barishal: ['barisal', 'barishal'],
  cumilla: ['comilla', 'cumilla'],
  jashore: ['jessore', 'jashore'],
  "cox's bazar": ['coxs bazar', "cox's bazar", 'coxsbazar'],
  chapainawabganj: ['chapainawabganj', 'chapai nawabganj', 'nawabganj'],
};

function findMatchingCityId(
  districtName: string,
  cities: PathaoCityOption[]
): number {
  const norm = districtName.trim().toLowerCase();
  if (!norm || cities.length === 0) return 0;
  const candidates = DISTRICT_PATHAO_ALIASES[norm] || [norm];
  const exact = cities.find((c) => {
    const cname = c.city_name.trim().toLowerCase();
    return candidates.some((cand) => cname === cand);
  });
  if (exact) return exact.city_id;
  const partial = cities.find((c) => {
    const cname = c.city_name.trim().toLowerCase();
    return candidates.some((cand) => cname.includes(cand) || cand.includes(cname));
  });
  return partial ? partial.city_id : 0;
}

function normalizeRoutingToken(val: string): string {
  return String(val || '')
    .toLowerCase()
    .replace(/['"`’‘&/.,\-_()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitRoutingCandidates(val?: string | null): string[] {
  if (!val) return [];
  const full = normalizeRoutingToken(val);
  const parts = String(val)
    .split(/[&/,]+/)
    .map((p) => normalizeRoutingToken(p))
    .filter((p) => p.length >= 2);
  return Array.from(new Set([full, ...parts].filter((p) => p.length >= 2)));
}

function containsRoutingPhrase(haystackNorm: string, needleNorm: string): boolean {
  if (!haystackNorm || !needleNorm || needleNorm.length < 2) return false;
  const escaped = needleNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i').test(haystackNorm);
}

interface PendingRouteHint {
  zoneId?: number;
  areaId?: number;
  zoneName?: string;
  areaName?: string;
}

function matchZoneFromList(
  zoneList: PathaoZoneOption[],
  pending: PendingRouteHint | null,
  fallbackAddress: string,
  districtName?: string
): PathaoZoneOption | undefined {
  if (zoneList.length === 0) return undefined;
  if (pending?.zoneId && pending.zoneId > 0) {
    const byId = zoneList.find((z) => z.zone_id === pending.zoneId);
    if (byId) return byId;
  }

  const catalogEntries = districtName ? BD_ZONES_BY_DISTRICT[districtName] || [] : [];
  const aliasCands: string[] = [];
  if (pending?.zoneName) {
    const matchedCat = catalogEntries.find(
      (entry) => entry.zone.toLowerCase() === pending.zoneName!.toLowerCase()
    );
    if (matchedCat) {
      aliasCands.push(matchedCat.zone, ...matchedCat.aliases);
    }
  }

  const zoneCands = Array.from(
    new Set([
      ...splitRoutingCandidates(pending?.zoneName),
      ...splitRoutingCandidates(pending?.areaName),
      ...aliasCands.map((a) => normalizeRoutingToken(a)).filter((a) => a.length >= 2),
    ])
  );
  for (const cand of zoneCands) {
    const exact = zoneList.find((z) => normalizeRoutingToken(z.zone_name) === cand);
    if (exact) return exact;
  }
  for (const cand of zoneCands) {
    const partial = zoneList.find((z) => {
      const zn = normalizeRoutingToken(z.zone_name);
      return zn.includes(cand) || cand.includes(zn);
    });
    if (partial) return partial;
  }

  const addrNorm = normalizeRoutingToken(fallbackAddress);
  if (addrNorm) {
    const sorted = [...zoneList].sort((a, b) => b.zone_name.length - a.zone_name.length);
    for (const z of sorted) {
      const zn = normalizeRoutingToken(z.zone_name);
      if (containsRoutingPhrase(addrNorm, zn)) return z;
    }
    for (const z of sorted) {
      const zn = normalizeRoutingToken(z.zone_name);
      const tokens = zn
        .split(' ')
        .filter((w) => w.length >= 3 && !['zone', 'sadar', 'upazila', 'thana', 'city', 'and', 'road', 'sector'].includes(w));
      if (tokens.some((tok) => containsRoutingPhrase(addrNorm, tok))) {
        return z;
      }
    }
  }
  return undefined;
}

function matchAreaFromList(
  areaList: PathaoAreaOption[],
  pending: PendingRouteHint | null,
  fallbackAddress: string
): PathaoAreaOption | undefined {
  if (areaList.length === 0) return undefined;
  if (pending?.areaId && pending.areaId > 0) {
    const byId = areaList.find((a) => a.area_id === pending.areaId);
    if (byId) return byId;
  }

  const areaCands = splitRoutingCandidates(pending?.areaName);
  for (const cand of areaCands) {
    const exact = areaList.find((a) => normalizeRoutingToken(a.area_name) === cand);
    if (exact) return exact;
  }
  for (const cand of areaCands) {
    const partial = areaList.find((a) => {
      const an = normalizeRoutingToken(a.area_name);
      return an.includes(cand) || cand.includes(an);
    });
    if (partial) return partial;
  }

  const addrNorm = normalizeRoutingToken(fallbackAddress);
  if (addrNorm) {
    const sorted = [...areaList].sort((a, b) => b.area_name.length - a.area_name.length);
    for (const a of sorted) {
      const an = normalizeRoutingToken(a.area_name);
      if (containsRoutingPhrase(addrNorm, an)) return a;
    }
  }
  return undefined;
}

export const PathaoDispatchModal: React.FC<PathaoDispatchModalProps> = ({
  open,
  user,
  customer,
  editingParcel,
  prefillParcelSeed,
  onClose,
  onSuccess,
}) => {
  const { t } = useLanguage();
  const { activeBusinessId } = useMode();
  const { integrations } = useCourierIntegrations(user, open);
  const { settings } = useSettings(user, open);

  const targetBusinessId = editingParcel ? editingParcel.businessId : activeBusinessId;
  const fraudThreshold = settings?.fraudThresholdPercent ?? 50;

  const activeIntegrations = useMemo(
    () =>
      integrations.filter(
        (i) =>
          i.isActive &&
          (!i.businessId || !targetBusinessId || i.businessId === targetBusinessId)
      ),
    [integrations, targetBusinessId]
  );

  const [selectedIntegrationId, setSelectedIntegrationId] = useState('');
  const [serverStatus, setServerStatus] = useState<PathaoServerStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const [stores, setStores] = useState<PathaoStoreOption[]>([]);
  const [storesLoading, setStoresLoading] = useState(false);
  const [cities, setCities] = useState<PathaoCityOption[]>([]);
  const [zones, setZones] = useState<PathaoZoneOption[]>([]);
  const [areas, setAreas] = useState<PathaoAreaOption[]>([]);
  const [locationLoading, setLocationLoading] = useState(false);

  const [storeId, setStoreId] = useState('0');
  const [cityId, setCityId] = useState('0');
  const [zoneId, setZoneId] = useState('0');
  const [areaId, setAreaId] = useState('0');
  const [merchantOrderId, setMerchantOrderId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientDistrict, setRecipientDistrict] = useState('Dhaka');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [deliveryType, setDeliveryType] = useState<PathaoDeliveryType>(48);
  const [itemType, setItemType] = useState<PathaoItemType>(2);
  const [itemQuantity, setItemQuantity] = useState('1');
  const [itemWeight, setItemWeight] = useState('0.5');
  const [amountToCollect, setAmountToCollect] = useState('0');
  const [customerDeliveryCharge, setCustomerDeliveryCharge] = useState('');
  const [actualDeliveryCost, setActualDeliveryCost] = useState('');
  const [pricePlanQuote, setPricePlanQuote] = useState<PathaoPricePlanResult | null>(null);
  const [pricePlanLoading, setPricePlanLoading] = useState(false);
  const [itemDescription, setItemDescription] = useState('');
  const [specialInstruction, setSpecialInstruction] = useState('');

  const [submitting, setSubmitting] = useState<'api' | 'queued' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [checkingPhone, setCheckingPhone] = useState(false);
  const [phoneCheck, setPhoneCheck] = useState<PhoneFraudCheckResult | null>(null);
  const [fraudGateWarning, setFraudGateWarning] = useState<PhoneFraudCheckResult | null>(null);
  const [addressDetectNote, setAddressDetectNote] = useState<string | null>(null);

  const pendingDetectedRouteRef = useRef<PendingRouteHint | null>(null);
  const [detectingAddress, setDetectingAddress] = useState(false);
  const routingTouchedRef = useRef(false);
  const autoDetectRanForOpenRef = useRef(false);
  const actualCostEditedManuallyRef = useRef(false);
  const customerDeliveryEditedManuallyRef = useRef(false);
  const hadInitialCustomerDeliveryRef = useRef(false);
  const baseCollectWithoutDeliveryRef = useRef(0);
  const addressDebounceRef = useRef<number | null>(null);
  const detectSeqRef = useRef(0);
  const pricePlanSeqRef = useRef(0);
  const zonesByCityRef = useRef<Record<string, PathaoZoneOption[]>>({});
  const areasByZoneRef = useRef<Record<string, PathaoAreaOption[]>>({});
  const suppressDistrictResetRef = useRef(false);

  const selectedIntegration = useMemo(
    () => activeIntegrations.find((i) => i.id === selectedIntegrationId) || null,
    [activeIntegrations, selectedIntegrationId]
  );

  const activeProvider: CourierProvider = selectedIntegration
    ? selectedIntegration.provider
    : editingParcel?.courierProvider || 'pathao';

  // Reset form fields when modal opens
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSubmitting(null);
    setPhoneCheck(null);
    setFraudGateWarning(null);
    setPricePlanQuote(null);
    setPricePlanLoading(false);
    setAddressDetectNote(null);
    routingTouchedRef.current = Boolean(editingParcel?.zoneId);
    autoDetectRanForOpenRef.current = false;

    const preferredIntegration =
      (editingParcel?.courierIntegrationId &&
        activeIntegrations.find((i) => i.id === editingParcel.courierIntegrationId)) ||
      activeIntegrations.find((i) => i.isDefault) ||
      activeIntegrations[0] ||
      null;

    setSelectedIntegrationId(preferredIntegration?.id || '');

    if (editingParcel) {
      pendingDetectedRouteRef.current = null;
      setStoreId(String(editingParcel.storeId || preferredIntegration?.storeId || 0));
      setCityId(String(editingParcel.cityId || 0));
      setZoneId(String(editingParcel.zoneId || 0));
      setAreaId(String(editingParcel.areaId || 0));
      setMerchantOrderId(editingParcel.merchantOrderId);
      setRecipientName(editingParcel.recipientName);
      setRecipientPhone(toLocalBdPhone11(editingParcel.recipientPhone));
      setRecipientDistrict(editingParcel.recipientDistrict || 'Dhaka');
      setRecipientAddress(editingParcel.recipientAddress);
      setDeliveryType(editingParcel.deliveryType === 12 ? 12 : 48);
      setItemType(editingParcel.itemType === 1 ? 1 : 2);
      setItemQuantity(String(editingParcel.itemQuantity || 1));
      setItemWeight(String(editingParcel.itemWeight || 0.5));
      const parcelCod = Math.round(editingParcel.amountToCollect || 0);
      setAmountToCollect(String(parcelCod));
      const initialFee = Math.max(0, Number(editingParcel.deliveryFee) || 0);
      setCustomerDeliveryCharge('');
      setActualDeliveryCost(initialFee > 0 ? String(initialFee) : '');
      actualCostEditedManuallyRef.current = initialFee > 0;
      customerDeliveryEditedManuallyRef.current = false;
      hadInitialCustomerDeliveryRef.current = false;
      baseCollectWithoutDeliveryRef.current = parcelCod;
      setItemDescription(editingParcel.itemDescription || '');
      setSpecialInstruction(editingParcel.specialInstruction || '');
    } else if (customer) {
      const totals = getCustomerOrderTotals(customer);
      const qty = Math.max(1, Math.round(totals.totalQuantity || customer.quantity || 1));
      const paidAmt = Math.max(0, Number(customer.paidAmount) || 0);
      const computedTotal =
        totals.orderTotal > 0
          ? Math.max(0, Math.round(totals.orderTotal - paidAmt))
          : Math.round(customer.totalSpent || 0);
      const custDelivery = Math.max(0, Number(customer.deliveryCharge) || 0);
      baseCollectWithoutDeliveryRef.current = Math.max(0, computedTotal - custDelivery);

      const composedAddress = [
        customer.address?.trim(),
        customer.area?.trim(),
        customer.zone?.trim(),
        customer.district?.trim(),
      ]
        .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
        .join(', ');
      const composedDesc = formatCustomerOrderItemsSummary(customer).slice(0, 300);

      pendingDetectedRouteRef.current =
        customer.zone || customer.area
          ? {
              zoneName: customer.zone || undefined,
              areaName: customer.area || undefined,
            }
          : null;

      setStoreId(String(preferredIntegration?.storeId || 0));
      setCityId('0');
      setZoneId('0');
      setAreaId('0');
      setMerchantOrderId(
        (customer.merchantOrderId?.trim() || generateSafeId('ORD')).slice(0, 28)
      );
      setRecipientName(customer.name || '');
      setRecipientPhone(toLocalBdPhone11(customer.phone || ''));
      setRecipientDistrict(customer.district || 'Dhaka');
      setRecipientAddress(composedAddress);
      setDeliveryType(48);
      setItemType(customer.itemType === 'document' ? 1 : 2);
      setItemQuantity(String(qty));
      setItemWeight(
        customer.itemWeight && customer.itemWeight > 0 ? String(customer.itemWeight) : '0.5'
      );
      setAmountToCollect(String(Math.max(0, computedTotal)));
      setCustomerDeliveryCharge(custDelivery > 0 ? String(custDelivery) : '');
      const hasExistingActual =
        customer.actualDeliveryCharge !== undefined &&
        customer.actualDeliveryCharge !== null &&
        !Number.isNaN(Number(customer.actualDeliveryCharge));
      setActualDeliveryCost(hasExistingActual ? String(customer.actualDeliveryCharge) : '');
      actualCostEditedManuallyRef.current = hasExistingActual;
      hadInitialCustomerDeliveryRef.current = custDelivery > 0;
      customerDeliveryEditedManuallyRef.current = custDelivery > 0;
      setItemDescription(composedDesc);
      setSpecialInstruction((customer.notes || '').slice(0, 300));
    } else if (prefillParcelSeed) {
      pendingDetectedRouteRef.current = null;
      const seedCod = Math.max(0, Math.round(prefillParcelSeed.amountToCollect || 0));
      baseCollectWithoutDeliveryRef.current = seedCod;
      setStoreId(String(preferredIntegration?.storeId || 0));
      setCityId('0');
      setZoneId('0');
      setAreaId('0');
      setMerchantOrderId(
        (prefillParcelSeed.merchantOrderId?.trim() || generateSafeId('ORD')).slice(0, 28)
      );
      setRecipientName('');
      setRecipientPhone('');
      setRecipientDistrict('Dhaka');
      setRecipientAddress('');
      setDeliveryType(48);
      setItemType(2);
      setItemQuantity(String(Math.max(1, Math.round(prefillParcelSeed.itemQuantity || 1))));
      setItemWeight(
        String(
          prefillParcelSeed.itemWeight && prefillParcelSeed.itemWeight > 0
            ? prefillParcelSeed.itemWeight
            : 0.5
        )
      );
      setAmountToCollect(String(seedCod));
      setCustomerDeliveryCharge('');
      setActualDeliveryCost('');
      actualCostEditedManuallyRef.current = false;
      hadInitialCustomerDeliveryRef.current = false;
      customerDeliveryEditedManuallyRef.current = false;
      setItemDescription((prefillParcelSeed.itemDescription || '').slice(0, 300));
      setSpecialInstruction('');
    } else {
      pendingDetectedRouteRef.current = null;
      baseCollectWithoutDeliveryRef.current = 0;
      setStoreId(String(preferredIntegration?.storeId || 0));
      setCityId('0');
      setZoneId('0');
      setAreaId('0');
      setMerchantOrderId(generateSafeId('ORD').slice(0, 28));
      setRecipientName('');
      setRecipientPhone('');
      setRecipientDistrict('Dhaka');
      setRecipientAddress('');
      setDeliveryType(48);
      setItemType(2);
      setItemQuantity('1');
      setItemWeight('0.5');
      setAmountToCollect('0');
      setCustomerDeliveryCharge('');
      setActualDeliveryCost('');
      actualCostEditedManuallyRef.current = false;
      hadInitialCustomerDeliveryRef.current = false;
      customerDeliveryEditedManuallyRef.current = false;
      setItemDescription('');
      setSpecialInstruction('');
    }
  }, [open, customer, editingParcel, prefillParcelSeed, activeIntegrations.length]);

  // Fetch status, stores & Pathao cities when selected integration / provider changes
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStores([]);
    setCities([]);
    setZones([]);
    setAreas([]);

    if (activeProvider !== 'pathao') {
      setServerStatus(null);
      setStatusLoading(false);
      return;
    }

    setStatusLoading(true);
    const merchantCtx = {
      userId: user.uid,
      userEmail: user.email,
      businessId: targetBusinessId,
      integrationId: selectedIntegrationId || undefined,
    };

    dbService
      .fetchPathaoServerStatus(merchantCtx)
      .then(async (status) => {
        if (!active) return;
        setServerStatus(status);
        if (status.defaultStoreId && !editingParcel?.storeId) {
          setStoreId(String(status.defaultStoreId));
        }
        if (status.configured) {
          setStoresLoading(true);
          setLocationLoading(true);
          const [storeList, cityList] = await Promise.all([
            dbService.fetchPathaoStores(merchantCtx).catch(() => []),
            dbService.fetchPathaoCities(merchantCtx).catch(() => []),
          ]);
          if (!active) return;
          setStores(storeList);
          setCities(cityList);

          if (storeList.length > 0 && (!editingParcel || !editingParcel.storeId)) {
            const preferred =
              storeList.find(
                (s) =>
                  s.store_id === (selectedIntegration?.storeId || status.defaultStoreId)
              ) ||
              storeList.find((s) => s.is_default_store) ||
              storeList[0];
            if (preferred) {
              setStoreId(String(preferred.store_id));
            }
          }

          if (cityList.length > 0 && (!editingParcel || !editingParcel.cityId)) {
            const matchedCity = findMatchingCityId(recipientDistrict, cityList);
            if (matchedCity > 0) {
              setCityId(String(matchedCity));
            }
          }
          setStoresLoading(false);
          setLocationLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setServerStatus({ configured: false, environment: 'production', defaultStoreId: null });
        }
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    open,
    activeProvider,
    selectedIntegrationId,
    selectedIntegration?.storeId,
    editingParcel,
    targetBusinessId,
    user.uid,
    user.email,
  ]);

  // Auto-match Pathao city when user changes District in the modal (preserve saved city/zone on edit or auto-detect)
  useEffect(() => {
    if (!open || activeProvider !== 'pathao' || cities.length === 0) return;
    if (suppressDistrictResetRef.current) {
      suppressDistrictResetRef.current = false;
      return;
    }
    if (editingParcel && Number(cityId) > 0 && Number(cityId) === (editingParcel.cityId || 0)) {
      return;
    }
    const matched = findMatchingCityId(recipientDistrict, cities);
    if (matched > 0 && String(matched) !== cityId) {
      setCityId(String(matched));
      setZoneId('0');
      setAreaId('0');
    }
  }, [recipientDistrict, cities.length]);

  // Fetch Pathao zones when cityId changes
  useEffect(() => {
    const numericCity = Number(cityId) || 0;
    if (!open || activeProvider !== 'pathao' || numericCity <= 0 || !serverStatus?.configured) {
      setZones([]);
      setAreas([]);
      return;
    }
    const cachedZones = zonesByCityRef.current[String(numericCity)];
    if (cachedZones && cachedZones.length > 0) {
      setZones(cachedZones);
      return;
    }
    let active = true;
    dbService
      .fetchPathaoZones(numericCity, {
        userId: user.uid,
        userEmail: user.email,
        businessId: targetBusinessId,
        integrationId: selectedIntegrationId || undefined,
      })
      .then((zoneList) => {
        if (!active) return;
        zonesByCityRef.current[String(numericCity)] = zoneList;
        setZones(zoneList);
        const pending = pendingDetectedRouteRef.current;
        if (pending && Number(zoneId) <= 0) {
          const matchedZone = matchZoneFromList(zoneList, pending, recipientAddress, recipientDistrict);
          if (matchedZone) {
            setZoneId(String(matchedZone.zone_id));
            pending.zoneId = undefined;
            pending.zoneName = undefined;
          }
        }
      })
      .catch(() => {
        if (active) setZones([]);
      });
    return () => {
      active = false;
    };
  }, [
    open,
    activeProvider,
    cityId,
    serverStatus?.configured,
    selectedIntegrationId,
    targetBusinessId,
    user.uid,
    user.email,
  ]);

  // Fetch Pathao areas when zoneId changes
  useEffect(() => {
    const numericZone = Number(zoneId) || 0;
    if (!open || activeProvider !== 'pathao' || numericZone <= 0 || !serverStatus?.configured) {
      setAreas([]);
      return;
    }
    const cachedAreas = areasByZoneRef.current[String(numericZone)];
    if (cachedAreas && cachedAreas.length > 0) {
      setAreas(cachedAreas);
      return;
    }
    let active = true;
    dbService
      .fetchPathaoAreas(numericZone, {
        userId: user.uid,
        userEmail: user.email,
        businessId: targetBusinessId,
        integrationId: selectedIntegrationId || undefined,
      })
      .then((areaList) => {
        if (!active) return;
        areasByZoneRef.current[String(numericZone)] = areaList;
        setAreas(areaList);
        const pending = pendingDetectedRouteRef.current;
        if (pending && Number(areaId) <= 0) {
          const matchedArea = matchAreaFromList(areaList, pending, recipientAddress);
          if (matchedArea) {
            setAreaId(String(matchedArea.area_id));
          }
        }
      })
      .catch(() => {
        if (active) setAreas([]);
      });
    return () => {
      active = false;
    };
  }, [
    open,
    activeProvider,
    zoneId,
    serverStatus?.configured,
    selectedIntegrationId,
    targetBusinessId,
    user.uid,
    user.email,
  ]);

  // Auto-run Pathao address detection on modal open when zone is not yet resolved
  useEffect(() => {
    if (
      !open ||
      editingParcel ||
      activeProvider !== 'pathao' ||
      !serverStatus?.configured ||
      cities.length === 0 ||
      autoDetectRanForOpenRef.current
    ) {
      return;
    }
    if (recipientAddress.trim().length < 3) return;
    if (Number(zoneId) > 0 && Number(areaId) > 0) return;

    autoDetectRanForOpenRef.current = true;
    void handleDetectRoutingFromAddress(false);
  }, [open, editingParcel, activeProvider, serverStatus?.configured, cities.length]);

  // Auto-fetch Pathao delivery cost quote whenever Store / City / Zone / Weight / COD changes
  useEffect(() => {
    if (
      !open ||
      activeProvider !== 'pathao' ||
      !serverStatus?.configured ||
      Number(cityId) <= 0 ||
      Number(zoneId) <= 0
    ) {
      setPricePlanQuote(null);
      return;
    }

    const numericStore = Number(storeId) || serverStatus.defaultStoreId || 0;
    const seq = ++pricePlanSeqRef.current;
    const timer = window.setTimeout(() => {
      setPricePlanLoading(true);
      dbService
        .fetchPathaoPricePlan(
          {
            storeId: numericStore > 0 ? numericStore : undefined,
            cityId: Number(cityId),
            zoneId: Number(zoneId),
            itemType,
            deliveryType,
            itemWeight: Math.max(0.1, Number(itemWeight) || 0.5),
            amountToCollect: Math.max(0, Number(amountToCollect) || 0),
          },
          {
            userId: user.uid,
            userEmail: user.email,
            businessId: targetBusinessId,
            integrationId: selectedIntegrationId || undefined,
          }
        )
        .then((quote) => {
          if (seq !== pricePlanSeqRef.current) return;
          setPricePlanQuote(quote);
          if (!actualCostEditedManuallyRef.current && quote.totalFee > 0) {
            setActualDeliveryCost(String(quote.totalFee));
          }
          const initialCustomerFee = Math.round(quote.price > 0 ? quote.price : quote.totalFee);
          if (
            !customerDeliveryEditedManuallyRef.current &&
            (!customer || !hadInitialCustomerDeliveryRef.current) &&
            (!customerDeliveryCharge || customerDeliveryCharge === '0') &&
            initialCustomerFee > 0
          ) {
            setCustomerDeliveryCharge(String(initialCustomerFee));
            if (customer || prefillParcelSeed) {
              const nextCod = Math.max(
                0,
                Math.round(baseCollectWithoutDeliveryRef.current + initialCustomerFee)
              );
              setAmountToCollect(String(nextCod));
            }
          }
        })
        .catch(() => {
          if (seq === pricePlanSeqRef.current) {
            setPricePlanQuote(null);
          }
        })
        .finally(() => {
          if (seq === pricePlanSeqRef.current) {
            setPricePlanLoading(false);
          }
        });
    }, 260);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    open,
    activeProvider,
    serverStatus?.configured,
    serverStatus?.defaultStoreId,
    storeId,
    cityId,
    zoneId,
    itemType,
    deliveryType,
    itemWeight,
    amountToCollect,
    selectedIntegrationId,
    targetBusinessId,
    user.uid,
    user.email,
  ]);

  const handleRunPhoneCheck = async () => {
    if (!recipientPhone.trim()) return;
    setCheckingPhone(true);
    try {
      const res = await dbService.checkCourierPhoneScore(recipientPhone.trim(), targetBusinessId);
      setPhoneCheck(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to check phone history.');
    } finally {
      setCheckingPhone(false);
    }
  };

  const handleDispatch = async (dispatchMode: 'api' | 'queued', bypassFraudGate = false) => {
    setErrorMsg(null);
    const numericStoreId = Number(storeId) || 0;
    const selectedStore = stores.find((s) => s.store_id === numericStoreId);

    const parsed = pathaoParcelSchema.safeParse({
      customerId: editingParcel ? editingParcel.customerId : customer?.id || '',
      courierProvider: activeProvider,
      courierIntegrationId: selectedIntegrationId,
      merchantOrderId,
      storeId: numericStoreId,
      storeName:
        selectedStore?.store_name ||
        selectedIntegration?.storeName ||
        editingParcel?.storeName ||
        '',
      cityId: Number(cityId) || 0,
      zoneId: Number(zoneId) || 0,
      areaId: Number(areaId) || 0,
      recipientName,
      recipientPhone,
      recipientAddress,
      recipientDistrict,
      deliveryType,
      itemType,
      itemQuantity,
      itemWeight,
      amountToCollect,
      itemDescription,
      specialInstruction,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message || 'Please check parcel details.');
      return;
    }

    if (
      dispatchMode === 'api' &&
      activeProvider === 'pathao' &&
      numericStoreId <= 0 &&
      !serverStatus?.defaultStoreId
    ) {
      setErrorMsg('Select a Pathao Pickup Store before sending live.');
      return;
    }

    if (
      dispatchMode === 'api' &&
      activeProvider === 'pathao' &&
      (parsed.data.cityId <= 0 || parsed.data.zoneId <= 0)
    ) {
      setErrorMsg('Select or auto-detect a Pathao City & Zone before sending live.');
      return;
    }

    if (dispatchMode === 'api' && !bypassFraudGate) {
      try {
        setCheckingPhone(true);
        const score = await dbService.checkCourierPhoneScore(
          parsed.data.recipientPhone,
          targetBusinessId
        );
        setPhoneCheck(score);
        const gate = evaluatePhoneCourierGate(
          score.successRate,
          score.hasHistory,
          fraudThreshold
        );
        if (gate.shouldWarn) {
          setFraudGateWarning(score);
          setCheckingPhone(false);
          return;
        }
      } catch {
        // Proceed if score lookup cannot complete
      } finally {
        setCheckingPhone(false);
      }
    }

    const resolvedActualFee =
      actualDeliveryCost.trim() !== ''
        ? Math.max(0, Math.round((Number(actualDeliveryCost) || 0) * 100) / 100)
        : pricePlanQuote?.totalFee && pricePlanQuote.totalFee > 0
        ? pricePlanQuote.totalFee
        : 0;
    const resolvedCustomerDelivery =
      customerDeliveryCharge.trim() !== ''
        ? Math.max(0, Math.round((Number(customerDeliveryCharge) || 0) * 100) / 100)
        : undefined;
    const matchedZoneName = zones.find((z) => z.zone_id === Number(zoneId))?.zone_name;
    const matchedAreaName = areas.find((a) => a.area_id === Number(areaId))?.area_name;

    setFraudGateWarning(null);
    setSubmitting(dispatchMode);
    try {
      const result = await dbService.dispatchPathaoParcel(user, parsed.data, {
        businessId: targetBusinessId,
        mode: dispatchMode,
        existing: editingParcel || undefined,
        courierIntegrationId: selectedIntegrationId,
        courierProvider: activeProvider,
        estimatedDeliveryFee: resolvedActualFee,
        customerSync: customer?.id
          ? {
              ...(resolvedActualFee > 0 ? { actualDeliveryCharge: resolvedActualFee } : {}),
              ...(resolvedCustomerDelivery !== undefined
                ? {
                    deliveryCharge: resolvedCustomerDelivery,
                    amountToCollect: parsed.data.amountToCollect,
                  }
                : {}),
              ...(recipientDistrict ? { district: recipientDistrict } : {}),
              ...(matchedZoneName ? { zone: matchedZoneName } : {}),
              ...(matchedAreaName ? { area: matchedAreaName } : {}),
            }
          : undefined,
      });
      onSuccess?.({ ...result, mode: dispatchMode });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process courier parcel.');
    } finally {
      setSubmitting(null);
    }
  };

  const canSendLive =
    activeProvider === 'custom'
      ? false
      : activeProvider === 'pathao'
      ? Boolean(serverStatus?.configured)
      : Boolean(selectedIntegration?.isActive);
  const alreadyDispatched =
    editingParcel?.dispatchMode === 'api' && Boolean(editingParcel.consignmentId);
  const isDistrictInList = BD_DISTRICTS.includes(
    recipientDistrict as (typeof BD_DISTRICTS)[number]
  );

  const districtOptions = useMemo(() => {
    const base = BD_DISTRICTS.map((d) => ({ value: d, label: d }));
    if (recipientDistrict && !isDistrictInList) {
      return [{ value: recipientDistrict, label: recipientDistrict }, ...base];
    }
    return base;
  }, [recipientDistrict, isDistrictInList]);

  const cityOptions = useMemo(
    () => [
      { value: '0', label: 'Auto / Select City...' },
      ...cities.map((c) => ({ value: String(c.city_id), label: c.city_name })),
    ],
    [cities]
  );

  const zoneOptions = useMemo(
    () => [
      {
        value: '0',
        label: zones.length > 0 ? 'Select Zone...' : 'Pick City first',
      },
      ...zones.map((z) => ({ value: String(z.zone_id), label: z.zone_name })),
    ],
    [zones]
  );

  const areaOptions = useMemo(
    () => [
      {
        value: '0',
        label: areas.length > 0 ? 'Optional Area...' : 'Pick Zone first',
      },
      ...areas.map((a) => ({ value: String(a.area_id), label: a.area_name })),
    ],
    [areas]
  );

  const handleDetectRoutingFromAddress = async (
    forceOverwrite = true,
    overrideAddress?: string
  ) => {
    const cleaned = (overrideAddress !== undefined ? overrideAddress : recipientAddress).trim();
    if (cleaned.length < 3) return;
    if (!forceOverwrite && routingTouchedRef.current && Number(zoneId) > 0) return;

    const seq = ++detectSeqRef.current;
    setDetectingAddress(true);
    const merchantCtx = {
      userId: user.uid,
      userEmail: user.email,
      businessId: targetBusinessId,
      integrationId: selectedIntegrationId || undefined,
    };

    try {
      const local = parseBdAddressDetails(cleaned);
      const remote = await dbService
        .parseAddressLocation(cleaned, merchantCtx)
        .catch(() => null);

      if (seq !== detectSeqRef.current) return;

      const finalDistrict = remote?.district || local.district || recipientDistrict || '';
      const finalZoneName = remote?.zone || local.zone || customer?.zone || null;
      const finalAreaName = remote?.area || local.area || customer?.area || null;

      if (finalDistrict && finalDistrict !== recipientDistrict) {
        suppressDistrictResetRef.current = true;
        setRecipientDistrict(finalDistrict);
      }

      const routeHint: PendingRouteHint = {
        zoneId: remote?.zoneId || undefined,
        areaId: remote?.areaId || undefined,
        zoneName: finalZoneName || undefined,
        areaName: finalAreaName || undefined,
      };
      pendingDetectedRouteRef.current = routeHint;

      let cityList = cities;
      if (cityList.length === 0 && activeProvider === 'pathao' && serverStatus?.configured) {
        cityList = await dbService.fetchPathaoCities(merchantCtx).catch(() => []);
        if (seq !== detectSeqRef.current) return;
        if (cityList.length > 0) setCities(cityList);
      }

      let targetCityId = remote?.cityId && remote.cityId > 0 ? remote.cityId : 0;
      if (!targetCityId && finalDistrict && cityList.length > 0) {
        targetCityId = findMatchingCityId(finalDistrict, cityList);
      }

      let resolvedZoneName = finalZoneName;
      let resolvedAreaName = finalAreaName;

      if (targetCityId > 0 && activeProvider === 'pathao' && serverStatus?.configured) {
        setCityId(String(targetCityId));
        const cityKey = String(targetCityId);
        let cityZones = zonesByCityRef.current[cityKey];
        if (!cityZones || cityZones.length === 0) {
          cityZones = await dbService.fetchPathaoZones(targetCityId, merchantCtx).catch(() => []);
          if (seq !== detectSeqRef.current) return;
          zonesByCityRef.current[cityKey] = cityZones;
        }
        setZones(cityZones);

        const mz = matchZoneFromList(cityZones, routeHint, cleaned, finalDistrict);
        if (mz) {
          setZoneId(String(mz.zone_id));
          resolvedZoneName = mz.zone_name;

          const zoneKey = String(mz.zone_id);
          let zoneAreas = areasByZoneRef.current[zoneKey];
          if (!zoneAreas || zoneAreas.length === 0) {
            zoneAreas = await dbService.fetchPathaoAreas(mz.zone_id, merchantCtx).catch(() => []);
            if (seq !== detectSeqRef.current) return;
            areasByZoneRef.current[zoneKey] = zoneAreas;
          }
          setAreas(zoneAreas);

          const ma = matchAreaFromList(zoneAreas, routeHint, cleaned);
          if (ma) {
            setAreaId(String(ma.area_id));
            resolvedAreaName = ma.area_name;
          } else {
            setAreaId('0');
          }
          pendingDetectedRouteRef.current = null;
        } else {
          setZoneId('0');
          setAreaId('0');
          setAreas([]);
        }
      }

      const noteParts = [finalDistrict, resolvedZoneName, resolvedAreaName].filter(Boolean);
      if (noteParts.length > 0) {
        setAddressDetectNote(
          `${remote?.source === 'pathao' ? 'Detected via Pathao' : 'Detected'}: ${noteParts.join(' → ')}`
        );
      } else if (forceOverwrite) {
        setAddressDetectNote('Could not auto-match zone from this address—please search manually.');
      }
    } finally {
      if (seq === detectSeqRef.current) {
        setDetectingAddress(false);
      }
    }
  };

  const handleCustomerDeliveryChange = (val: string) => {
    customerDeliveryEditedManuallyRef.current = true;
    setCustomerDeliveryCharge(val);
    const nextDel = Math.max(0, Number(val) || 0);
    if (customer || prefillParcelSeed) {
      const nextCod = Math.max(0, Math.round(baseCollectWithoutDeliveryRef.current + nextDel));
      setAmountToCollect(String(nextCod));
    }
  };

  const handleAmountToCollectEdit = (val: string) => {
    setAmountToCollect(val);
    const nextCod = Math.max(0, Number(val) || 0);
    const currentDel = Math.max(0, Number(customerDeliveryCharge) || 0);
    baseCollectWithoutDeliveryRef.current = Math.max(0, nextCod - currentDel);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingParcel ? t.pathao.modalEditTitle : t.pathao.modalTitle}
      subtitle={t.pathao.modalSubtitle}
      maxWidthClass="max-w-2xl"
    >
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {/* Account Courier Selector */}
        <div className="rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="courier-account-select"
              className="text-xs font-semibold text-zinc-800 dark:text-zinc-200"
            >
              Courier Account (Per User / Business)
            </label>
            <Link
              to="/settings"
              onClick={onClose}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-[#4ade80] hover:underline"
            >
              <Settings className="w-3 h-3" />
              <span>Manage Courier APIs</span>
            </Link>
          </div>
          {activeIntegrations.length > 0 ? (
            <select
              id="courier-account-select"
              value={selectedIntegrationId}
              onChange={(e) => setSelectedIntegrationId(e.target.value)}
              className="w-full px-3 py-2 text-base sm:text-sm bg-white dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
            >
              {activeIntegrations.map((integ) => (
                <option key={integ.id} value={integ.id}>
                  {integ.label} — {COURIER_PROVIDER_LABELS[integ.provider]} (
                  {integ.environment})
                  {integ.isDefault ? ' ★ Default' : ''}
                </option>
              ))}
              {serverStatus?.accountScope === 'default' && (
                <option value="">Server Default Pathao Configuration</option>
              )}
            </select>
          ) : (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              No personal courier API attached to this account yet. Connect Pathao, Steadfast, or RedX in{' '}
              <Link
                to="/settings"
                onClick={onClose}
                className="text-emerald-700 dark:text-[#4ade80] underline font-medium"
              >
                Settings → Courier API Integrations
              </Link>{' '}
              or save to Queue / Bulk CSV below.
            </p>
          )}
        </div>

        {/* Live Connection Status Banner */}
        {!statusLoading && (
          <div
            className={`rounded-lg border p-3 flex items-start gap-2.5 text-xs ${
              canSendLive
                ? 'bg-emerald-50 dark:bg-[#22c55e]/10 border-emerald-200 dark:border-[#22c55e]/30 text-zinc-800 dark:text-zinc-200'
                : 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200'
            }`}
          >
            {canSendLive ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">
                {activeProvider !== 'pathao'
                  ? selectedIntegration
                    ? `${selectedIntegration.label} (${COURIER_PROVIDER_LABELS[activeProvider]})`
                    : COURIER_PROVIDER_LABELS[activeProvider]
                  : serverStatus?.configured
                  ? `${t.pathao.serverConnectedTitle} (${serverStatus.environment})`
                  : t.pathao.serverNotConfiguredTitle}
              </p>
              {activeProvider === 'pathao' &&
                serverStatus?.configured &&
                (serverStatus.merchantLabel ||
                  serverStatus.merchantId ||
                  serverStatus.defaultStoreId) && (
                  <p className="text-[11px] font-mono text-emerald-700 dark:text-[#4ade80] mt-0.5 break-words">
                    {[
                      serverStatus.merchantLabel,
                      serverStatus.merchantId ? `Merchant #${serverStatus.merchantId}` : '',
                      serverStatus.defaultStoreId
                        ? `Store #${serverStatus.defaultStoreId}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              <p className="text-[11px] opacity-85 mt-0.5 leading-relaxed">
                {activeProvider === 'custom'
                  ? 'Custom / Manual courier mode: save parcels to queue and export CSV for offline dispatch.'
                  : activeProvider !== 'pathao'
                  ? `Ready to send live parcels and track status directly using your ${COURIER_PROVIDER_LABELS[activeProvider]} account credentials.`
                  : serverStatus?.configured
                  ? t.pathao.serverConnectedDesc
                  : t.pathao.serverNotConfiguredDesc}
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="border border-red-500/30 bg-red-500/10 rounded-lg p-3 text-xs text-red-600 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          {activeProvider === 'pathao' && (
            stores.length > 0 ? (
              <Select
                label={t.pathao.storeLabel}
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
              >
                {stores.map((s) => (
                  <option key={s.store_id} value={s.store_id}>
                    {s.store_name} (#{s.store_id})
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                label={t.pathao.storeLabel}
                type="number"
                min="0"
                value={Number(storeId) > 0 ? storeId : ''}
                onChange={(e) => setStoreId(e.target.value)}
                placeholder={storesLoading ? t.pathao.loadingStores : 'e.g. 131172 (Store ID)'}
                disabled={storesLoading}
                className="font-mono"
              />
            )
          )}

          <Input
            label={t.pathao.orderIdLabel}
            required
            maxLength={64}
            value={merchantOrderId}
            onChange={(e) => setMerchantOrderId(e.target.value)}
            className="font-mono"
          />

          <Input
            label={t.pathao.recipientNameLabel}
            required
            maxLength={140}
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            placeholder="e.g. Nusrat Jahan"
          />

          <div className="space-y-1.5">
            <div className="flex items-end gap-1.5">
              <div className="flex-1 min-w-0">
                <Input
                  label={t.pathao.recipientPhoneLabel}
                  required
                  maxLength={20}
                  value={recipientPhone}
                  onChange={(e) => {
                    setRecipientPhone(e.target.value);
                    setPhoneCheck(null);
                    setFraudGateWarning(null);
                  }}
                  placeholder="017XXXXXXXX"
                  className="font-mono"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0 min-h-[38px]"
                disabled={checkingPhone || recipientPhone.trim().length < 8}
                onClick={() => void handleRunPhoneCheck()}
                title={`Check phone ratio vs ${fraudThreshold}% gate`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                <span>{checkingPhone ? '...' : 'Check'}</span>
              </Button>
            </div>
          </div>

          {phoneCheck && (
            <div className="sm:col-span-2">
              <PathaoCustomerRatingCard
                compact
                result={phoneCheck}
                threshold={fraudThreshold}
                onClose={() => setPhoneCheck(null)}
              />
            </div>
          )}

          <SearchableCombobox
            label={t.pathao.districtLabel}
            value={recipientDistrict}
            onChange={(val) => setRecipientDistrict(val || 'Dhaka')}
            options={districtOptions}
            placeholder="Search district..."
            searchPlaceholder="Type district name..."
          />

          <Input
            label={t.pathao.codAmountLabel}
            type="number"
            min="0"
            step="1"
            value={amountToCollect}
            onChange={(e) => handleAmountToCollectEdit(e.target.value)}
            className="font-mono"
          />
        </div>

        {/* Dual Delivery Charges: Customer Billed Delivery vs Actual Pathao Courier Cost */}
        <div className="rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>Delivery Fee Breakdown &amp; Revenue Deduction</span>
            </span>
            {pricePlanLoading ? (
              <span className="text-[11px] text-zinc-500">Fetching Pathao rate...</span>
            ) : pricePlanQuote && pricePlanQuote.totalFee > 0 ? (
              <span className="text-[11px] font-mono text-emerald-700 dark:text-[#4ade80]">
                Pathao Quote: {formatMoney(pricePlanQuote.price, 'BDT')} +{' '}
                {formatMoney(pricePlanQuote.codFee, 'BDT')} COD ={' '}
                <strong>{formatMoney(pricePlanQuote.totalFee, 'BDT')}</strong>
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Input
                label="Delivery Taken from Customer (৳)"
                type="number"
                min="0"
                step="1"
                value={customerDeliveryCharge}
                onChange={(e) => handleCustomerDeliveryChange(e.target.value)}
                placeholder="e.g. 80"
                className="font-mono"
              />
              {pricePlanQuote && pricePlanQuote.totalFee > 0 && (
                <button
                  type="button"
                  onClick={() => handleCustomerDeliveryChange(String(pricePlanQuote.price))}
                  className="text-[11px] font-medium text-emerald-700 dark:text-[#4ade80] hover:underline cursor-pointer"
                >
                  Match Pathao Base Rate ({formatMoney(pricePlanQuote.price, 'BDT')})
                </button>
              )}
            </div>

            <div className="space-y-1">
              <Input
                label="Actual Pathao Cost (Deducted from Revenue)"
                type="number"
                min="0"
                step="0.01"
                value={actualDeliveryCost}
                onChange={(e) => {
                  actualCostEditedManuallyRef.current = true;
                  setActualDeliveryCost(e.target.value);
                }}
                placeholder="Auto from Pathao rate"
                className="font-mono"
              />
              {pricePlanQuote && pricePlanQuote.totalFee > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    actualCostEditedManuallyRef.current = false;
                    setActualDeliveryCost(String(pricePlanQuote.totalFee));
                  }}
                  className="text-[11px] font-medium text-emerald-700 dark:text-[#4ade80] hover:underline cursor-pointer"
                >
                  Use Pathao Quote Total ({formatMoney(pricePlanQuote.totalFee, 'BDT')})
                </button>
              )}
            </div>
          </div>

          {(customerDeliveryCharge !== '' || actualDeliveryCost !== '') && (
            <div className="pt-1.5 border-t border-zinc-200 dark:border-[#27272a] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-zinc-500 dark:text-zinc-400">
                Customer delivery adjusts COD total; Actual Pathao cost is deducted from revenue.
              </span>
              {(() => {
                const cDel = Math.max(0, Number(customerDeliveryCharge) || 0);
                const pCost =
                  actualDeliveryCost !== ''
                    ? Math.max(0, Number(actualDeliveryCost) || 0)
                    : pricePlanQuote?.totalFee || 0;
                const delta = Math.round((cDel - pCost) * 100) / 100;
                if (pCost <= 0 && cDel <= 0) return null;
                return (
                  <span
                    className={`font-mono font-semibold ${
                      delta > 0.001
                        ? 'text-emerald-700 dark:text-[#4ade80]'
                        : delta < -0.001
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {delta > 0.001
                      ? `+${formatMoney(delta, 'BDT')} added to revenue`
                      : delta < -0.001
                      ? `-${formatMoney(Math.abs(delta), 'BDT')} deducted from revenue`
                      : 'Delivery cost balanced (৳0 net diff)'}
                  </span>
                );
              })()}
            </div>
          )}
        </div>

        {/* Pathao Live City -> Zone -> Area Selector (optional precision routing) */}
        {activeProvider === 'pathao' && serverStatus?.configured && cities.length > 0 && (
          <div className="rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-emerald-700 dark:text-[#4ade80]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                <span>Pathao Delivery Routing (City → Zone → Area)</span>
              </span>
              {locationLoading && (
                <span className="text-[11px] text-zinc-500">Loading...</span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <SearchableCombobox
                label="Pathao City"
                value={cityId}
                onChange={(val) => {
                  routingTouchedRef.current = true;
                  setCityId(val || '0');
                  setZoneId('0');
                  setAreaId('0');
                }}
                options={cityOptions}
                searchPlaceholder="Search city..."
              />
              <SearchableCombobox
                label="Pathao Zone *"
                value={zoneId}
                disabled={zones.length === 0}
                onChange={(val) => {
                  routingTouchedRef.current = true;
                  setZoneId(val || '0');
                  setAreaId('0');
                }}
                options={zoneOptions}
                searchPlaceholder="Search zone..."
              />
              <SearchableCombobox
                label="Pathao Area"
                value={areaId}
                disabled={areas.length === 0}
                onChange={(val) => {
                  routingTouchedRef.current = true;
                  setAreaId(val || '0');
                }}
                options={areaOptions}
                searchPlaceholder="Search area..."
              />
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {t.pathao.addressLabel}
            </label>
            <button
              type="button"
              disabled={detectingAddress || recipientAddress.trim().length < 3}
              onClick={() => void handleDetectRoutingFromAddress(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-[#4ade80] hover:underline disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>{detectingAddress ? 'Detecting...' : 'Detect City & Zone'}</span>
            </button>
          </div>
          <textarea
            rows={2}
            maxLength={300}
            value={recipientAddress}
            onChange={(e) => {
              const nextVal = e.target.value;
              setRecipientAddress(nextVal);
              setAddressDetectNote(null);
              if (addressDebounceRef.current) {
                window.clearTimeout(addressDebounceRef.current);
              }
              if (nextVal.trim().length >= 6 && (!routingTouchedRef.current || Number(zoneId) <= 0)) {
                addressDebounceRef.current = window.setTimeout(() => {
                  void handleDetectRoutingFromAddress(false, nextVal);
                }, 600);
              }
            }}
            onBlur={() => {
              if (addressDebounceRef.current) {
                window.clearTimeout(addressDebounceRef.current);
                addressDebounceRef.current = null;
              }
              if (recipientAddress.trim().length >= 6 && Number(zoneId) <= 0) {
                void handleDetectRoutingFromAddress(false);
              }
            }}
            placeholder="House 12, Road 4, Block B, Mirpur 10, Dhaka"
            className="w-full px-3 py-2 text-base sm:text-sm bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e]"
          />
          {addressDetectNote && (
            <p className="text-[11px] text-emerald-700 dark:text-[#4ade80]">{addressDetectNote}</p>
          )}
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{t.pathao.addressHint}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Select
            label={t.pathao.deliveryTypeLabel}
            value={String(deliveryType)}
            onChange={(e) => setDeliveryType(Number(e.target.value) === 12 ? 12 : 48)}
          >
            <option value="48">{t.pathao.normalDelivery}</option>
            <option value="12">{t.pathao.onDemandDelivery}</option>
          </Select>

          <Select
            label={t.pathao.itemTypeLabel}
            value={String(itemType)}
            onChange={(e) => setItemType(Number(e.target.value) === 1 ? 1 : 2)}
          >
            <option value="2">{t.pathao.parcelType}</option>
            <option value="1">{t.pathao.documentType}</option>
          </Select>

          <Input
            label={t.pathao.quantityLabel}
            type="number"
            min="1"
            step="1"
            value={itemQuantity}
            onChange={(e) => setItemQuantity(e.target.value)}
            className="font-mono"
          />

          <Input
            label={t.pathao.weightLabel}
            type="number"
            min="0.1"
            max="500"
            step="0.1"
            value={itemWeight}
            onChange={(e) => setItemWeight(e.target.value)}
            className="font-mono"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label={t.pathao.itemDescLabel}
            maxLength={300}
            value={itemDescription}
            onChange={(e) => setItemDescription(e.target.value)}
            placeholder="e.g. Cotton Panjabi · Size: L"
          />
          <Input
            label={t.pathao.instructionLabel}
            maxLength={300}
            value={specialInstruction}
            onChange={(e) => setSpecialInstruction(e.target.value)}
            placeholder="Call customer before delivery..."
          />
        </div>

        {fraudGateWarning && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3.5 space-y-2.5 text-xs">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold text-amber-900 dark:text-amber-200">
                  Phone Delivery Ratio Below {fraudThreshold}% Gate ({fraudGateWarning.successRate}%)
                </p>
                <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                  Contact the buyer before confirming live dispatch.
                </p>
              </div>
            </div>
            <PathaoCustomerRatingCard
              compact
              result={fraudGateWarning}
              threshold={fraudThreshold}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFraudGateWarning(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleDispatch('api', true)}
                disabled={Boolean(submitting)}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Buyer Contacted — Send to Courier</span>
              </Button>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-zinc-200 dark:border-[#27272a] flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3">
          <Button
            type="button"
            variant="ghost"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            onClick={onClose}
            disabled={Boolean(submitting)}
          >
            {t.common.close}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            onClick={() => handleDispatch('queued')}
            disabled={Boolean(submitting)}
          >
            <Truck className="w-4 h-4 text-emerald-600 dark:text-[#4ade80]" />
            <span>
              {submitting === 'queued'
                ? t.common.saving
                : alreadyDispatched
                ? t.common.edit
                : t.pathao.saveQueueDraftBtn}
            </span>
          </Button>
          {!alreadyDispatched && (
            <Button
              type="button"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
              onClick={() => handleDispatch('api')}
              disabled={Boolean(submitting) || checkingPhone || !canSendLive}
              title={
                !canSendLive
                  ? t.pathao.serverNotConfiguredTitle
                  : activeProvider === 'pathao'
                  ? t.pathao.sendToPathaoSubmit
                  : `Send via ${COURIER_PROVIDER_LABELS[activeProvider]}`
              }
            >
              <Send className="w-4 h-4" />
              <span>
                {submitting === 'api'
                  ? t.pathao.sendingBtn
                  : activeProvider === 'pathao'
                  ? t.pathao.sendToPathaoSubmit
                  : `Send via ${COURIER_PROVIDER_LABELS[activeProvider]}`}
              </span>
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
