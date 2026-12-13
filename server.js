var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/lib/pathaoStatus.ts
var pathaoStatus_exports = {};
__export(pathaoStatus_exports, {
  isCustomerStatusTrackable: () => isCustomerStatusTrackable,
  mapPathaoStatusToCustomerStatus: () => mapPathaoStatusToCustomerStatus,
  parsePathaoOrderBillingPayload: () => parsePathaoOrderBillingPayload,
  parsePathaoPricePlanPayload: () => parsePathaoPricePlanPayload
});
function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
function toNum(val) {
  if (val === null || val === void 0 || val === "") return 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}
function firstPositive(...vals) {
  for (const v of vals) {
    const n = toNum(v);
    if (n > 0) return round2(n);
  }
  return 0;
}
function firstNonNegative(...vals) {
  for (const v of vals) {
    if (v === null || v === void 0 || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return round2(n);
  }
  return 0;
}
function isCustomerStatusTrackable(orderStatus) {
  const norm = String(orderStatus || "pending").trim().toLowerCase();
  if (!norm) return true;
  return !FINAL_CUSTOMER_STATUSES.has(norm);
}
function mapPathaoStatusToCustomerStatus(rawStatus, options) {
  const raw = String(rawStatus || "").trim();
  if (!raw) return null;
  const slug = raw.toLowerCase().replace(/[\s-]+/g, "_").replace(/_+/g, "_");
  const currentStatus = String(options?.currentStatus || "").trim().toLowerCase();
  const paidAmount = Math.max(0, Number(options?.paidAmount) || 0);
  if (slug === "delivered" || slug === "delivered_approval_pending" || slug === "payment_invoice_created" || slug === "paid") {
    return "paid_delivered";
  }
  if (slug === "partial_delivery" || slug === "partial_delivered" || slug === "partial_delivery_approval_pending") {
    return "due";
  }
  if (slug === "paid_return" || slug === "paid_returned") {
    return "paid_return";
  }
  if (slug === "return" || slug === "returned" || slug === "return_ongoing" || slug === "return_at_sorting" || slug === "return_in_transit" || slug === "delivery_failed" || slug === "exchange") {
    if (currentStatus === "paid_return" || paidAmount > 1e-3) {
      return "paid_return";
    }
    return "unpaid_return";
  }
  if (slug === "pickup_cancelled" || slug === "cancelled" || slug === "order_cancelled" || slug === "canceled") {
    return "rejected";
  }
  if (slug === "at_the_sorting_hub" || slug === "in_transit" || slug === "received_at_last_mile_hub" || slug === "assigned_for_delivery" || slug === "out_for_delivery" || slug === "transit") {
    return "sent_to_hub";
  }
  if (slug === "pending" || slug === "pickup_requested" || slug === "assigned_for_pickup" || slug === "picked" || slug === "hold" || slug === "on_hold" || slug === "pickup_failed") {
    return "booked";
  }
  return null;
}
function parsePathaoOrderBillingPayload(raw, fallbackConsignmentId = "") {
  const obj = raw && typeof raw === "object" ? raw : {};
  const rawData = obj.data;
  const dataLevel = Array.isArray(rawData) ? rawData[0] || obj : rawData && typeof rawData === "object" ? Array.isArray(rawData.data) ? rawData.data[0] || rawData : rawData : obj;
  const nestedOrder = dataLevel.order && typeof dataLevel.order === "object" ? dataLevel.order : dataLevel;
  const billingObj = nestedOrder.billing && typeof nestedOrder.billing === "object" ? nestedOrder.billing : dataLevel.billing && typeof dataLevel.billing === "object" ? dataLevel.billing : nestedOrder.fee_details && typeof nestedOrder.fee_details === "object" ? nestedOrder.fee_details : nestedOrder.charges && typeof nestedOrder.charges === "object" ? nestedOrder.charges : nestedOrder;
  const invoiceObj = nestedOrder.invoice && typeof nestedOrder.invoice === "object" ? nestedOrder.invoice : {};
  const consignmentId = String(
    nestedOrder.consignment_id ?? dataLevel.consignment_id ?? obj.consignment_id ?? fallbackConsignmentId
  ).trim();
  const orderStatus = String(
    nestedOrder.order_status ?? nestedOrder.status ?? nestedOrder.order_status_text ?? dataLevel.order_status ?? dataLevel.status ?? "Pending"
  ).trim();
  const orderStatusSlug = String(
    nestedOrder.order_status_slug ?? nestedOrder.status_slug ?? dataLevel.order_status_slug ?? ""
  ).trim();
  const deliveryFee = firstPositive(
    billingObj.delivery_fee,
    billingObj.delivery_charge,
    billingObj.order_delivery_fee,
    billingObj.shipping_fee,
    billingObj.base_fee,
    billingObj.price,
    nestedOrder.delivery_fee,
    nestedOrder.delivery_charge,
    nestedOrder.order_delivery_fee,
    nestedOrder.shipping_fee,
    invoiceObj.delivery_fee,
    dataLevel.delivery_fee
  );
  const codFee = firstPositive(
    billingObj.cod_fee,
    billingObj.cod_charge,
    billingObj.cash_on_delivery_fee,
    nestedOrder.cod_fee,
    nestedOrder.cod_charge,
    nestedOrder.cash_on_delivery_fee,
    invoiceObj.cod_fee,
    dataLevel.cod_fee
  );
  const returnFee = firstPositive(
    billingObj.return_fee,
    billingObj.return_charge,
    billingObj.return_delivery_fee,
    billingObj.reverse_delivery_fee,
    nestedOrder.return_fee,
    nestedOrder.return_charge,
    nestedOrder.return_delivery_fee,
    nestedOrder.reverse_delivery_fee,
    invoiceObj.return_fee,
    dataLevel.return_fee
  );
  const additionalCharge = firstPositive(
    billingObj.additional_charge,
    billingObj.extra_charge,
    billingObj.weight_charge,
    billingObj.extra_weight_charge,
    nestedOrder.additional_charge,
    nestedOrder.extra_charge,
    invoiceObj.additional_charge,
    dataLevel.additional_charge
  );
  const discount = firstPositive(
    billingObj.discount,
    billingObj.promo_discount,
    nestedOrder.discount,
    nestedOrder.promo_discount,
    invoiceObj.discount,
    dataLevel.discount
  );
  const explicitTotalFee = firstPositive(
    billingObj.total_fee,
    billingObj.total_charge,
    billingObj.total_delivery_fee,
    billingObj.total_price,
    billingObj.billing_amount,
    billingObj.net_payable,
    nestedOrder.total_fee,
    nestedOrder.total_charge,
    nestedOrder.total_delivery_fee,
    nestedOrder.total_price,
    invoiceObj.total_fee,
    dataLevel.total_fee,
    dataLevel.total_charge
  );
  const forwardWithoutReturn = Math.max(
    0,
    round2(deliveryFee + codFee + additionalCharge - discount)
  );
  const computedTotalFee = Math.max(
    0,
    round2(deliveryFee + codFee + returnFee + additionalCharge - discount)
  );
  const totalFee = explicitTotalFee > 0 ? returnFee > 0 && computedTotalFee > explicitTotalFee + 0.5 && Math.abs(explicitTotalFee - forwardWithoutReturn) <= 0.5 ? computedTotalFee : explicitTotalFee : computedTotalFee;
  const amountToCollect = firstNonNegative(
    nestedOrder.amount_to_collect,
    nestedOrder.cod_amount,
    dataLevel.amount_to_collect
  );
  const collectedAmount = firstNonNegative(
    nestedOrder.collected_amount,
    nestedOrder.cash_collected,
    billingObj.collected_amount,
    dataLevel.collected_amount
  );
  const updatedAt = String(
    nestedOrder.updated_at ?? nestedOrder.updated_date ?? dataLevel.updated_at ?? ""
  ).trim();
  const hasBillingBreakdown = deliveryFee > 0 || codFee > 0 || returnFee > 0 || additionalCharge > 0 || totalFee > 0;
  return {
    consignmentId,
    orderStatus: orderStatus || "Pending",
    orderStatusSlug,
    deliveryFee,
    codFee,
    returnFee,
    additionalCharge,
    discount,
    totalFee,
    amountToCollect,
    collectedAmount,
    updatedAt,
    hasBillingBreakdown
  };
}
function parsePathaoPricePlanPayload(raw, amountToCollect = 0) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const data = obj.data && typeof obj.data === "object" ? obj.data : obj;
  const basePrice = round2(
    firstNonNegative(data.price, data.base_price, data.delivery_fee, data.final_price)
  );
  const discount = round2(firstNonNegative(data.discount));
  const promoDiscount = round2(firstNonNegative(data.promo_discount));
  const additionalCharge = round2(firstNonNegative(data.additional_charge));
  const finalPrice = round2(firstNonNegative(data.final_price));
  const deliveryFee = finalPrice > 0 ? finalPrice : Math.max(0, round2(basePrice - discount - promoDiscount + additionalCharge));
  const price = deliveryFee > 0 ? deliveryFee : basePrice;
  const codPercentage = Math.max(0, toNum(data.cod_percentage));
  const codEnabled = data.cod_enabled === void 0 ? codPercentage > 0 : Boolean(data.cod_enabled);
  const explicitCodFee = firstNonNegative(data.cod_fee, data.cod_charge);
  const safeCollect = Math.max(0, Number(amountToCollect) || 0);
  const codFee = explicitCodFee > 0 ? explicitCodFee : codEnabled && codPercentage > 0 && safeCollect > 0 ? round2(safeCollect * codPercentage / 100) : 0;
  const totalFee = round2(deliveryFee + codFee);
  return {
    price,
    basePrice,
    discount,
    promoDiscount,
    additionalCharge,
    deliveryFee,
    codEnabled,
    codPercentage,
    codFee,
    totalFee
  };
}
var FINAL_CUSTOMER_STATUSES;
var init_pathaoStatus = __esm({
  "src/lib/pathaoStatus.ts"() {
    FINAL_CUSTOMER_STATUSES = /* @__PURE__ */ new Set([
      "paid_delivered",
      "paid_return",
      "unpaid_return",
      "no_call",
      "received",
      "rejected"
    ]);
  }
});

// src/lib/bdLocations.ts
var bdLocations_exports = {};
__export(bdLocations_exports, {
  BD_DISTRICT_ALIASES: () => BD_DISTRICT_ALIASES,
  BD_ZONES_BY_DISTRICT: () => BD_ZONES_BY_DISTRICT,
  getAreaSuggestionsForZone: () => getAreaSuggestionsForZone,
  getZoneSuggestionsForDistrict: () => getZoneSuggestionsForDistrict,
  parseBdAddressDetails: () => parseBdAddressDetails
});
function escapeRegExp(val) {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function containsWholeOrToken(haystackLower, keywordLower) {
  if (!keywordLower) return false;
  const escaped = escapeRegExp(keywordLower);
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
  return re.test(haystackLower);
}
function detectUttaraSectorArea(text2) {
  const m = text2.match(/\b(?:sector|sec|sect)\.?\s*[-:#]?\s*(\d{1,2})\b/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (num >= 1 && num <= 18) {
    return `Sector ${num}`;
  }
  return null;
}
function detectMirpurSectionArea(text2) {
  const m = text2.match(/\bmirpur\s*[-:#]?\s*(\d{1,2})\b/i);
  if (!m) return null;
  const num = Number(m[1]);
  if ([1, 2, 6, 7, 10, 11, 12, 13, 14].includes(num)) {
    return `Mirpur ${num}`;
  }
  return null;
}
function getZoneSuggestionsForDistrict(district) {
  const canonical = BD_DISTRICT_ALIASES[district.trim().toLowerCase()] || district.trim();
  const entries = BD_ZONES_BY_DISTRICT[canonical];
  if (!entries) return [];
  return entries.map((e) => e.zone);
}
function getAreaSuggestionsForZone(district, zone) {
  const canonical = BD_DISTRICT_ALIASES[district.trim().toLowerCase()] || district.trim();
  const entries = BD_ZONES_BY_DISTRICT[canonical];
  if (!entries) return [];
  const zLower = zone.trim().toLowerCase();
  if (!zLower) {
    return entries.flatMap((e) => e.areas);
  }
  const match = entries.find(
    (e) => e.zone.toLowerCase() === zLower || e.zone.toLowerCase().includes(zLower) || e.aliases.some((a) => zLower.includes(a))
  );
  return match ? match.areas : entries.flatMap((e) => e.areas);
}
function parseBdAddressDetails(address) {
  const raw = String(address || "").replace(/['"`’‘]+/g, " ").replace(/\s+/g, " ").trim();
  if (raw.length < 3) {
    return { district: null, zone: null, area: null, matched: false };
  }
  const lower = raw.toLowerCase();
  let detectedDistrict = null;
  const aliasKeys = Object.keys(BD_DISTRICT_ALIASES).sort((a, b) => b.length - a.length);
  for (const key of aliasKeys) {
    if (containsWholeOrToken(lower, key)) {
      detectedDistrict = BD_DISTRICT_ALIASES[key];
      break;
    }
  }
  for (const lm of BD_LANDMARK_OVERRIDES) {
    const sortedKw = [...lm.keywords].sort((a, b) => b.length - a.length);
    if (sortedKw.some((kw) => containsWholeOrToken(lower, kw))) {
      return {
        district: detectedDistrict || lm.district,
        zone: lm.zone,
        area: lm.area,
        matched: true
      };
    }
  }
  const districtNames = detectedDistrict ? [
    detectedDistrict,
    ...Object.keys(BD_ZONES_BY_DISTRICT).filter((d) => d !== detectedDistrict)
  ] : Object.keys(BD_ZONES_BY_DISTRICT);
  let bestScore = -1;
  let bestDistrict = detectedDistrict;
  let detectedZone = null;
  let detectedArea = null;
  for (const distName of districtNames) {
    const entries = BD_ZONES_BY_DISTRICT[distName] || [];
    const distBonus = detectedDistrict === distName ? 50 : 0;
    for (const entry of entries) {
      let matchedArea = null;
      let matchedScore = -1;
      const sortedAreas = [...entry.areas].sort((a, b) => b.length - a.length);
      for (const areaName of sortedAreas) {
        if (containsWholeOrToken(lower, areaName.toLowerCase())) {
          matchedArea = areaName;
          matchedScore = distBonus + 100 + areaName.length;
          break;
        }
      }
      const sortedAliases = [...entry.aliases].sort((a, b) => b.length - a.length);
      for (const alias of sortedAliases) {
        if (containsWholeOrToken(lower, alias)) {
          const aliasScore = distBonus + 80 + alias.length;
          if (aliasScore > matchedScore) {
            matchedScore = aliasScore;
          }
          break;
        }
      }
      if (matchedScore > bestScore) {
        bestScore = matchedScore;
        if (!detectedDistrict) bestDistrict = distName;
        detectedZone = entry.zone;
        detectedArea = matchedArea;
      }
    }
  }
  const uttaraSec = detectUttaraSectorArea(raw);
  if (uttaraSec && (!bestDistrict || bestDistrict === "Dhaka")) {
    bestDistrict = "Dhaka";
    detectedZone = "Uttara";
    detectedArea = uttaraSec;
  }
  const mirpurSec = detectMirpurSectionArea(raw);
  if (mirpurSec && (!bestDistrict || bestDistrict === "Dhaka")) {
    bestDistrict = "Dhaka";
    detectedZone = "Mirpur";
    detectedArea = mirpurSec;
  }
  return {
    district: bestDistrict,
    zone: detectedZone,
    area: detectedArea,
    matched: Boolean(bestDistrict || detectedZone || detectedArea)
  };
}
var BD_DISTRICT_ALIASES, BD_ZONES_BY_DISTRICT, BD_LANDMARK_OVERRIDES;
var init_bdLocations = __esm({
  "src/lib/bdLocations.ts"() {
    BD_DISTRICT_ALIASES = {
      dhaka: "Dhaka",
      dacca: "Dhaka",
      savar: "Dhaka",
      ashulia: "Dhaka",
      keraniganj: "Dhaka",
      keranigonj: "Dhaka",
      dhamrai: "Dhaka",
      gazipur: "Gazipur",
      tongi: "Gazipur",
      joydebpur: "Gazipur",
      joydepur: "Gazipur",
      konabari: "Gazipur",
      kashimpur: "Gazipur",
      kaliakoir: "Gazipur",
      sreepur: "Gazipur",
      mawna: "Gazipur",
      narayanganj: "Narayanganj",
      narayangonj: "Narayanganj",
      siddhirganj: "Narayanganj",
      fatullah: "Narayanganj",
      rupganj: "Narayanganj",
      rupgonj: "Narayanganj",
      sonargaon: "Narayanganj",
      araihazar: "Narayanganj",
      chattogram: "Chattogram",
      chittagong: "Chattogram",
      ctg: "Chattogram",
      bhatiari: "Chattogram",
      sitakunda: "Chattogram",
      hathazari: "Chattogram",
      patiya: "Chattogram",
      fatikchhari: "Chattogram",
      mirsharai: "Chattogram",
      sylhet: "Sylhet",
      cumilla: "Cumilla",
      comilla: "Cumilla",
      rajshahi: "Rajshahi",
      khulna: "Khulna",
      barishal: "Barishal",
      barisal: "Barishal",
      rangpur: "Rangpur",
      mymensingh: "Mymensingh",
      bogura: "Bogura",
      bogra: "Bogura",
      jashore: "Jashore",
      jessore: "Jashore",
      brahmanbaria: "Brahmanbaria",
      bbaria: "Brahmanbaria",
      chandpur: "Chandpur",
      feni: "Feni",
      noakhali: "Noakhali",
      lakshmipur: "Lakshmipur",
      luxmipur: "Lakshmipur",
      laxmipur: "Lakshmipur",
      coxsbazar: "Cox's Bazar",
      "cox's bazar": "Cox's Bazar",
      coxs: "Cox's Bazar",
      tangail: "Tangail",
      narsingdi: "Narsingdi",
      narshingdi: "Narsingdi",
      manikganj: "Manikganj",
      munshiganj: "Munshiganj",
      faridpur: "Faridpur",
      madaripur: "Madaripur",
      gopalganj: "Gopalganj",
      shariatpur: "Shariatpur",
      rajbari: "Rajbari",
      kishoreganj: "Kishoreganj",
      jamalpur: "Jamalpur",
      sherpur: "Sherpur",
      netrokona: "Netrokona",
      pabna: "Pabna",
      sirajganj: "Sirajganj",
      natore: "Natore",
      naogaon: "Naogaon",
      chapainawabganj: "Chapainawabganj",
      chapai: "Chapainawabganj",
      joypurhat: "Joypurhat",
      dinajpur: "Dinajpur",
      thakurgaon: "Thakurgaon",
      panchagarh: "Panchagarh",
      nilphamari: "Nilphamari",
      saidpur: "Nilphamari",
      lalmonirhat: "Lalmonirhat",
      kurigram: "Kurigram",
      gaibandha: "Gaibandha",
      kushtia: "Kushtia",
      jhenaidah: "Jhenaidah",
      magura: "Magura",
      narail: "Narail",
      chuadanga: "Chuadanga",
      meherpur: "Meherpur",
      satkhira: "Satkhira",
      bagerhat: "Bagerhat",
      patuakhali: "Patuakhali",
      bhola: "Bhola",
      pirojpur: "Pirojpur",
      barguna: "Barguna",
      jhalokati: "Jhalokati",
      habiganj: "Habiganj",
      moulvibazar: "Moulvibazar",
      maulvibazar: "Moulvibazar",
      sunamganj: "Sunamganj",
      rangamati: "Rangamati",
      bandarban: "Bandarban",
      khagrachhari: "Khagrachhari",
      khagrachari: "Khagrachhari"
    };
    BD_ZONES_BY_DISTRICT = {
      Dhaka: [
        {
          zone: "Uttara",
          aliases: ["uttara", "uttora", "azampur", "diabari", "abdullahpur", "house building"],
          areas: [
            "Sector 1",
            "Sector 3",
            "Sector 4",
            "Sector 5",
            "Sector 6",
            "Sector 7",
            "Sector 8",
            "Sector 9",
            "Sector 10",
            "Sector 11",
            "Sector 12",
            "Sector 13",
            "Sector 14",
            "Sector 15",
            "Sector 18",
            "Azampur",
            "Diabari",
            "Abdullahpur",
            "Jashimuddin",
            "Rajlokkhi",
            "Uttarkhan",
            "Dakshinkhan"
          ]
        },
        {
          zone: "Mirpur",
          aliases: ["mirpur", "pallabi", "kazipara", "shewrapara", "rupnagar", "kafrul", "kalshi"],
          areas: [
            "Mirpur 1",
            "Mirpur 2",
            "Mirpur 6",
            "Mirpur 7",
            "Mirpur 10",
            "Mirpur 11",
            "Mirpur 12",
            "Mirpur 13",
            "Mirpur 14",
            "DOHS Mirpur",
            "Pallabi",
            "Kazipara",
            "Shewrapara",
            "Rupnagar",
            "Monipur",
            "Pirerbagh",
            "Kalshi",
            "Paikpara"
          ]
        },
        {
          zone: "Dhanmondi",
          aliases: ["dhanmondi", "dhanmandi", "shankar", "jigatola", "zigatola", "kalabagan", "kolabagan"],
          areas: [
            "Dhanmondi 27",
            "Dhanmondi 32",
            "Dhanmondi 15",
            "Jigatola",
            "Shankar",
            "Kalabagan",
            "Lake Circus",
            "Satmasjid Road",
            "Green Road",
            "Sobhanbag"
          ]
        },
        {
          zone: "Mohammadpur",
          aliases: ["mohammadpur", "lalmatia", "adabor", "bosila", "boshila", "tajmahal road", "shyamoli", "shamoly"],
          areas: [
            "Tajmahal Road",
            "Lalmatia",
            "Adabor",
            "Shyamoli",
            "Bosila",
            "Asad Gate",
            "Town Hall",
            "Japan Garden City",
            "Kaderabad Housing",
            "PC Culture Housing"
          ]
        },
        {
          zone: "Gulshan",
          aliases: ["gulshan", "niketan"],
          areas: ["Gulshan 1", "Gulshan 2", "Niketan", "Police Plaza", "Gulshan Circle"]
        },
        {
          zone: "Banani",
          aliases: ["banani", "bonani"],
          areas: ["Banani", "Banani DOHS", "Chairman Bari", "Kemal Ataturk"]
        },
        {
          zone: "Baridhara",
          aliases: ["baridhara", "nadda", "kalachandpur"],
          areas: ["Baridhara Diplomatic", "Baridhara DOHS", "Baridhara J Block", "Nadda", "Kalachandpur"]
        },
        {
          zone: "Bashundhara R/A",
          aliases: ["bashundhara", "basundhara"],
          areas: ["Block A", "Block B", "Block C", "Block D", "Block E", "Block F", "Block G", "Block H", "Block I", "Apollo Road"]
        },
        {
          zone: "Badda & Aftabnagar",
          aliases: ["badda", "aftabnagar", "merul", "satarkul"],
          areas: ["Uttar Badda", "Madhya Badda", "Merul Badda", "Aftabnagar", "Satarkul", "Link Road"]
        },
        {
          zone: "Rampura & Banasree",
          aliases: [
            "rampura",
            "west rampura",
            "east rampura",
            "rampura kacha bazar",
            "banasree",
            "bonosree",
            "bonoshree",
            "ulon",
            "haji para",
            "meradia"
          ],
          areas: [
            "West Rampura",
            "East Rampura",
            "Rampura Kacha Bazar",
            "Rampura",
            "Banasree",
            "Banasree Block A-G",
            "South Banasree",
            "Ulon Road",
            "Haji Para",
            "Meradia",
            "Mahanagar Project"
          ]
        },
        {
          zone: "Khilgaon & Malibagh",
          aliases: ["khilgaon", "malibagh", "moghbazar", "mouchak", "shantinagar", "basabo", "bashabo", "shajahanpur"],
          areas: ["Khilgaon Taltola", "Malibagh", "Mouchak", "Moghbazar", "Shantinagar", "Siddheswari", "Basabo", "Goran"]
        },
        {
          zone: "Motijheel & Paltan",
          aliases: ["motijheel", "paltan", "kakrail", "fakirapool", "kamalapur", "arambagh", "shahbag"],
          areas: ["Motijheel", "Dilkusha", "Purana Paltan", "Naya Paltan", "Kakrail", "Fakirapool", "Kamalapur", "Shahbag"]
        },
        {
          zone: "Tejgaon & Farmgate",
          aliases: ["tejgaon", "farmgate", "karwan bazar", "kawran bazar", "mohakhali", "niketon", "monipuripara"],
          areas: ["Farmgate", "Tejgaon", "Karwan Bazar", "Monipuripara", "Mohakhali", "Mohakhali DOHS", "Indira Road"]
        },
        {
          zone: "Khilkhet & Nikunja",
          aliases: ["khilkhet", "nikunja", "kuril", "airport"],
          areas: ["Nikunja 1", "Nikunja 2", "Khilkhet", "Kuril", "Biswa Road"]
        },
        {
          zone: "Cantonment & Kafrul",
          aliases: ["cantonment", "kochukhet", "kochu khet", "ibrahimpur", "vasantek"],
          areas: ["Dhaka Cantonment", "Kochukhet", "Ibrahimpur", "Kafrul", "Vasantek"]
        },
        {
          zone: "Demra",
          aliases: [
            "demra",
            "matuail",
            "shamsul haque khan",
            "shamsul haque khan school",
            "shamsul haq khan",
            "konapara",
            "sarulia",
            "staff quarter",
            "bamoil",
            "amulia",
            "tushardhara",
            "mriddha bari",
            "mridhabari",
            "dogair",
            "demra bazar"
          ],
          areas: [
            "Demra",
            "Matuail",
            "Konapara",
            "Sarulia",
            "Staff Quarter",
            "Bamoil",
            "Amulia",
            "Tushardhara",
            "Dogair"
          ]
        },
        {
          zone: "Jatrabari",
          aliases: [
            "jatrabari",
            "shonir akhra",
            "shanir akhra",
            "sonir akhra",
            "rayerbag",
            "rayerbagh",
            "dholaipar",
            "sayedabad",
            "saidabad",
            "katherpool",
            "kazla",
            "kajla",
            "jurain",
            "postogola",
            "golapbagh",
            "dania",
            "donia",
            "shyampur"
          ],
          areas: [
            "Jatrabari",
            "Shonir Akhra",
            "Rayerbag",
            "Dholaipar",
            "Sayedabad",
            "Kazla",
            "Jurain",
            "Postogola",
            "Dania",
            "Shyampur"
          ]
        },
        {
          zone: "Wari & Old Dhaka",
          aliases: [
            "wari",
            "old dhaka",
            "puran dhaka",
            "lalbagh",
            "chawkbazar",
            "chawk bazar",
            "islampur",
            "sadarghat",
            "bangshal",
            "bongshal",
            "kotwali",
            "gendaria",
            "sutrapur",
            "narinda",
            "tikatuli",
            "nawabpur",
            "babubazar",
            "mitford",
            "hazaribagh",
            "kamrangirchar"
          ],
          areas: [
            "Wari",
            "Lalbagh",
            "Chawkbazar",
            "Bangshal",
            "Sadarghat",
            "Islampur",
            "Gendaria",
            "Sutrapur",
            "Narinda",
            "Tikatuli",
            "Hazaribagh",
            "Kamrangirchar"
          ]
        },
        {
          zone: "New Market & Azimpur",
          aliases: [
            "new market",
            "azimpur",
            "elephant road",
            "nilkhet",
            "katabon",
            "science lab",
            "palashi",
            "dhaka university",
            "buet"
          ],
          areas: [
            "Azimpur",
            "New Market",
            "Elephant Road",
            "Nilkhet",
            "Katabon",
            "Science Lab",
            "Palashi"
          ]
        },
        {
          zone: "Savar & Ashulia",
          aliases: ["savar", "ashulia", "hemayetpur", "aminbazar", "epz", "zirabo", "jahangirnagar"],
          areas: ["Savar Bazar", "Bank Town", "Hemayetpur", "Ashulia", "Zirabo", "DEPZ", "Aminbazar"]
        },
        {
          zone: "Keraniganj",
          aliases: ["keraniganj", "keranigonj", "arsi nagar", "jinzira", "hasnabad", "konda"],
          areas: ["Keraniganj", "Arshi Nagar", "Jinzira", "Hasnabad"]
        }
      ],
      Chattogram: [
        {
          zone: "Agrabad & Halishahar",
          aliases: ["agrabad", "halishahar", "bandar", "patenga", "epz"],
          areas: ["Agrabad", "Halishahar", "CEPZ", "Patenga", "Choumuhoni", "Barik Building"]
        },
        {
          zone: "Nasirabad & GEC",
          aliases: ["gec", "nasirabad", "khulshi", "2 no gate", "muradpur", "sholoshahar", "panchlaish"],
          areas: ["GEC Circle", "Nasirabad", "Khulshi", "2 No Gate", "Muradpur", "Panchlaish", "O.R. Nizam Road"]
        },
        {
          zone: "A.K. Khan & Pahartali",
          aliases: ["a.k. khan", "ak khan", "a.k khan", "pahartali", "cornelhat", "colonelhat", "alankar", "bhatiari"],
          areas: ["A.K. Khan", "Alankar", "Pahartali", "Colonelhat", "Bhatiari", "Faujdarhat"]
        },
        {
          zone: "Kotwali & Chawkbazar",
          aliases: ["kotwali", "chawkbazar", "chawk bazar", "anderkilla", "new market", "jamalkhan", "lalkhan", "dampara"],
          areas: ["Chawkbazar", "Anderkilla", "Jamalkhan", "Lalkhan Bazar", "Kotwali", "Dampara"]
        },
        {
          zone: "Oxygen & Bayezid",
          aliases: ["oxygen", "bayezid", "baizid", "chandgaon", "bahaddarhat"],
          areas: ["Oxygen", "Bayezid Bostami", "Bahaddarhat", "Chandgaon R/A", "Bakalia"]
        }
      ],
      Gazipur: [
        {
          zone: "Tongi",
          aliases: ["tongi", "cherag ali", "station road", "board bazar", "college gate"],
          areas: ["Tongi", "College Gate", "Cherag Ali", "Board Bazar", "Ershad Nagar"]
        },
        {
          zone: "Gazipur Sadar / Joydebpur",
          aliases: ["joydebpur", "joydepur", "gazipur sadar", "chourasta", "chowrasta", "shib bari"],
          areas: ["Joydebpur", "Gazipur Chowrasta", "Shib Bari", "Rajbari"]
        },
        {
          zone: "Konabari & Kashimpur",
          aliases: ["konabari", "kashimpur", "kaliakoir", "sreepur", "mawna"],
          areas: ["Konabari", "Kashimpur", "Kaliakoir", "Mawna", "Sreepur"]
        }
      ],
      Narayanganj: [
        {
          zone: "Chashara & Sadar",
          aliases: ["chashara", "narayanganj sadar", "bandar", "kalir bazar"],
          areas: ["Chashara", "Kalir Bazar", "Cultured Road", "Khanpur", "Bandar"]
        },
        {
          zone: "Siddhirganj & Fatullah",
          aliases: ["siddhirganj", "signboard", "sanarpar", "fatullah", "jalkuri"],
          areas: ["Signboard", "Sanarpar", "Siddhirganj", "Fatullah", "Jalkuri"]
        }
      ],
      Sylhet: [
        {
          zone: "Sylhet Sadar",
          aliases: ["zindabazar", "amberkhana", "ambarkhana", "shahjalal upashahar", "upashahar", "subidbazar", "tilagor", "kumarpara"],
          areas: ["Zindabazar", "Amberkhana", "Shahjalal Upashahar", "Subidbazar", "Kumarpara", "Tilagor", "Mirabazar"]
        }
      ],
      Cumilla: [
        {
          zone: "Cumilla Sadar",
          aliases: ["kandirpar", "chutura", "chutora", "tomson bridge", "shashongacha", "cumilla sadar", "comilla sadar", "kotbari"],
          areas: ["Kandirpar", "Chutora", "Tomson Bridge", "Shashongacha", "Kotbari", "Ranir Bazar"]
        }
      ],
      Rajshahi: [
        {
          zone: "Rajshahi Sadar",
          aliases: ["shaheb bazar", "saheb bazar", "boalia", "motihar", "talaimari", "padma residential", "upashahar"],
          areas: ["Shaheb Bazar", "Boalia", "Talaimari", "Motihar", "Rajshahi Upashahar", "Laxmipur"]
        }
      ],
      Khulna: [
        {
          zone: "Khulna Sadar",
          aliases: ["shib bari", "shibbari", "sonadanga", "khalishpur", "daulatpur", "gollamari", "nirala"],
          areas: ["Shib Bari", "Sonadanga", "Khalishpur", "Daulatpur", "Gollamari", "Nirala"]
        }
      ],
      Barishal: [
        {
          zone: "Barishal Sadar",
          aliases: ["bazar road", "natullabad", "rupatali", "chawmatha", "bot tala", "battala", "sadar road"],
          areas: ["Sadar Road", "Bazar Road", "Natullabad", "Rupatali", "Chawmatha", "Battala"]
        }
      ],
      Rangpur: [
        {
          zone: "Rangpur Sadar",
          aliases: ["jahaj company", "lalbag", "medical more", "dhap", "shatmatha"],
          areas: ["Jahaj Company More", "Dhap", "Medical More", "Lalbag", "Shatmatha"]
        }
      ],
      Mymensingh: [
        {
          zone: "Mymensingh Sadar",
          aliases: ["ganginar par", "ganginarpar", "charpara", "maskanda", "town hall", "bau"],
          areas: ["Ganginar Par", "Charpara", "Maskanda", "Town Hall", "Kewatkhali"]
        }
      ]
    };
    BD_LANDMARK_OVERRIDES = [
      {
        keywords: ["shamsul haque khan", "shamsul haq khan", "matuail"],
        district: "Dhaka",
        zone: "Demra",
        area: "Matuail"
      },
      {
        keywords: ["konapara", "demra bazar", "sarulia", "staff quarter", "bamoil", "amulia", "tushardhara"],
        district: "Dhaka",
        zone: "Demra",
        area: "Demra"
      },
      {
        keywords: ["shonir akhra", "shanir akhra", "sonir akhra"],
        district: "Dhaka",
        zone: "Jatrabari",
        area: "Shonir Akhra"
      },
      {
        keywords: ["rayerbag", "rayerbagh"],
        district: "Dhaka",
        zone: "Jatrabari",
        area: "Rayerbag"
      },
      {
        keywords: ["dholaipar"],
        district: "Dhaka",
        zone: "Jatrabari",
        area: "Dholaipar"
      }
    ];
  }
});

// server.ts
import "dotenv/config";
import crypto6 from "node:crypto";
import express2 from "express";
import fs3 from "node:fs";
import http from "node:http";
import path3 from "node:path";
import { fileURLToPath } from "node:url";

// server/auth.ts
import crypto3 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "erudite-verbena-4lhpf",
  appId: "1:724644527817:web:99347028e8124b20ee5718",
  apiKey: "AIzaSyBl2-m2Plti0uDdt8g1UA4zQmySQJQvMe8",
  authDomain: "erudite-verbena-4lhpf.firebaseapp.com",
  storageBucket: "erudite-verbena-4lhpf.firebasestorage.app",
  messagingSenderId: "724644527817",
  measurementId: "",
  oAuthClientId: "724644527817-bu39n6rij6rl68gu862sht4ntsaqf8cq.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/lib/firebase-admin.ts
var cachedAuth = null;
var initAttempted = false;
async function verifyFirebaseIdToken(token) {
  if (cachedAuth) {
    try {
      return await cachedAuth.verifyIdToken(token);
    } catch {
      return null;
    }
  }
  if (initAttempted) return null;
  initAttempted = true;
  try {
    const { getApps, initializeApp } = await import("firebase-admin/app");
    const { getAuth } = await import("firebase-admin/auth");
    if (!getApps().length) {
      initializeApp({
        projectId: firebase_applet_config_default.projectId
      });
    }
    cachedAuth = getAuth();
    return await cachedAuth.verifyIdToken(token);
  } catch (err) {
    console.warn("[EkTally Auth] firebase-admin not available or initialization failed:", err);
    return null;
  }
}

// src/db/users.ts
import crypto2 from "node:crypto";
import { eq, sql } from "drizzle-orm";

// src/db/index.ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  activityLogs: () => activityLogs,
  businessPartners: () => businessPartners,
  businesses: () => businesses,
  courierIntegrations: () => courierIntegrations,
  customerReceipts: () => customerReceipts,
  customers: () => customers,
  expenseCategories: () => expenseCategories,
  expenseReceipts: () => expenseReceipts,
  expenseReceiptsRelations: () => expenseReceiptsRelations,
  expenses: () => expenses,
  expensesRelations: () => expensesRelations,
  pathaoParcels: () => pathaoParcels,
  personalLoans: () => personalLoans,
  productPhotos: () => productPhotos,
  productPhotosRelations: () => productPhotosRelations,
  productStockLogs: () => productStockLogs,
  productStockLogsRelations: () => productStockLogsRelations,
  products: () => products,
  productsRelations: () => productsRelations,
  receiptTemplates: () => receiptTemplates,
  userSettings: () => userSettings,
  users: () => users,
  usersRelations: () => usersRelations,
  websiteIntegrations: () => websiteIntegrations
});
import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp
} from "drizzle-orm/pg-core";
var users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  passwordHash: text("password_hash").notNull().default(""),
  authProvider: text("auth_provider").notNull().default("google"),
  isAdmin: boolean("is_admin").notNull().default(false),
  loginCount: integer("login_count").notNull().default(1),
  firstLoginAt: timestamp("first_login_at").defaultNow().notNull(),
  lastLoginAt: timestamp("last_login_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var userSettings = pgTable("user_settings", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().unique().references(() => users.uid, { onDelete: "cascade" }),
  businessName: text("business_name").notNull().default("EkTally"),
  ownerName: text("owner_name").notNull().default("Owner"),
  currencyCode: text("currency_code").notNull().default("BDT"),
  currencySymbol: text("currency_symbol").notNull().default("\u09F3"),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
  usdToBdtRate: doublePrecision("usd_to_bdt_rate").notNull().default(120),
  personalMonthlyBudget: doublePrecision("personal_monthly_budget").notNull().default(35e3),
  address: text("address").notNull().default("Dhaka, Bangladesh"),
  phone: text("phone").notNull().default(""),
  fraudThresholdPercent: doublePrecision("fraud_threshold_percent").notNull().default(50),
  businessesCleared: boolean("businesses_cleared").notNull().default(false),
  categoriesSeeded: boolean("categories_seeded").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var receiptTemplates = pgTable("receipt_templates", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().unique().references(() => users.uid, { onDelete: "cascade" }),
  businessName: text("business_name").notNull().default("My BD Business"),
  businessTagline: text("business_tagline").notNull().default(""),
  businessPhone: text("business_phone").notNull().default(""),
  businessAddress: text("business_address").notNull().default(""),
  memoTitle: text("memo_title").notNull().default("Invoice"),
  logoType: text("logo_type").notNull().default("monogram"),
  logoText: text("logo_text").notNull().default("BD"),
  logoDataUrl: text("logo_data_url").notNull().default(""),
  logoSize: text("logo_size").notNull().default("md"),
  logoPosition: text("logo_position").notNull().default("left"),
  textStyle: text("text_style").notNull().default("modern_sans"),
  fontSizeScale: text("font_size_scale").notNull().default("md"),
  accentColor: text("accent_color").notNull().default("#16a34a"),
  headerBgColor: text("header_bg_color").notNull().default("#ffffff"),
  paperStyle: text("paper_style").notNull().default("a4_clean"),
  footerNote: text("footer_note").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var businesses = pgTable("businesses", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var expenseCategories = pgTable("expense_categories", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  mode: text("mode").notNull(),
  key: text("key").notNull(),
  label: text("label").notNull(),
  photoUrl: text("photo_url").notNull().default(""),
  quantity: doublePrecision("quantity").notNull().default(0),
  unitPrice: doublePrecision("unit_price").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var expenses = pgTable("expenses", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  userEmail: text("user_email").notNull().default(""),
  businessId: text("business_id").notNull().default(""),
  mode: text("mode").notNull().default("business"),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  category: text("category").notNull(),
  amount: doublePrecision("amount").notNull().default(0),
  paidAmount: doublePrecision("paid_amount").notNull().default(0),
  dueAmount: doublePrecision("due_amount").notNull().default(0),
  paymentStatus: text("payment_status").notNull().default("paid"),
  quantity: doublePrecision("quantity").notNull().default(0),
  unitPrice: doublePrecision("unit_price").notNull().default(0),
  currency: text("currency").notNull().default("BDT"),
  date: text("date").notNull(),
  paymentMethod: text("payment_method").notNull().default("Cash"),
  adAccountId: text("ad_account_id").notNull().default(""),
  campaignName: text("campaign_name").notNull().default(""),
  partnerOrAgency: text("partner_or_agency").notNull().default(""),
  modelName: text("model_name").notNull().default(""),
  photographerName: text("photographer_name").notNull().default(""),
  studioName: text("studio_name").notNull().default(""),
  vendorOrCourier: text("vendor_or_courier").notNull().default(""),
  sourceProductId: text("source_product_id").notNull().default(""),
  sourceStockLogId: text("source_stock_log_id").notNull().default(""),
  receiptThumb: text("receipt_thumb").notNull().default(""),
  receiptCount: integer("receipt_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var expenseReceipts = pgTable("expense_receipts", {
  id: text("id").primaryKey(),
  expenseId: text("expense_id").notNull().references(() => expenses.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  fileName: text("file_name").notNull().default("receipt.jpg"),
  mimeType: text("mime_type").notNull().default("image/jpeg"),
  width: integer("width").notNull().default(100),
  height: integer("height").notNull().default(100),
  sizeBytes: integer("size_bytes").notNull().default(1),
  dataUrl: text("data_url").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var products = pgTable("products", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  userEmail: text("user_email").notNull().default(""),
  businessId: text("business_id").notNull().default(""),
  name: text("name").notNull(),
  sku: text("sku").notNull(),
  category: text("category").notNull(),
  purchaseCost: doublePrecision("purchase_cost").notNull().default(0),
  sellingPrice: doublePrecision("selling_price").notNull().default(0),
  currency: text("currency").notNull().default("BDT"),
  stockQty: integer("stock_qty").notNull().default(0),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
  notes: text("notes").notNull().default(""),
  variants: jsonb("variants").$type().notNull().default([]),
  attributes: jsonb("attributes").$type().notNull().default({}),
  thumbnailUrl: text("thumbnail_url").notNull().default(""),
  photoCount: integer("photo_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var productPhotos = pgTable("product_photos", {
  id: text("id").primaryKey(),
  productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  fileName: text("file_name").notNull().default("product.jpg"),
  mimeType: text("mime_type").notNull().default("image/jpeg"),
  caption: text("caption").notNull().default(""),
  width: integer("width").notNull().default(100),
  height: integer("height").notNull().default(100),
  sizeBytes: integer("size_bytes").notNull().default(1),
  dataUrl: text("data_url").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var customers = pgTable("customers", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  businessId: text("business_id").notNull().default(""),
  serialNumber: integer("serial_number").notNull().default(1),
  orderDate: text("order_date").notNull().default(""),
  bookedDate: text("booked_date").notNull().default(""),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  numberOption: text("number_option").notNull().default("Call / Phone"),
  email: text("email").notNull().default(""),
  address: text("address").notNull().default(""),
  district: text("district").notNull().default("Dhaka"),
  zone: text("zone").notNull().default(""),
  area: text("area").notNull().default(""),
  itemType: text("item_type").notNull().default("parcel"),
  storeName: text("store_name").notNull().default(""),
  merchantOrderId: text("merchant_order_id").notNull().default(""),
  itemWeight: doublePrecision("item_weight").notNull().default(0.5),
  productName: text("product_name").notNull().default(""),
  productSize: text("product_size").notNull().default(""),
  quantity: doublePrecision("quantity").notNull().default(1),
  unitPrice: doublePrecision("unit_price").notNull().default(0),
  items: jsonb("items").$type().notNull().default([]),
  deliveryCharge: doublePrecision("delivery_charge").notNull().default(0),
  actualDeliveryCharge: doublePrecision("actual_delivery_charge"),
  amountToCollect: doublePrecision("amount_to_collect").notNull().default(0),
  paidAmount: doublePrecision("paid_amount").notNull().default(0),
  dueAmount: doublePrecision("due_amount").notNull().default(0),
  stockDeductedItems: jsonb("stock_deducted_items").$type().notNull().default([]),
  orderDetails: text("order_details").notNull().default(""),
  orderStatus: text("order_status").notNull().default("pending"),
  returnReason: text("return_reason").notNull().default(""),
  source: text("source").notNull().default("manual"),
  approvalStatus: text("approval_status").notNull().default("approved"),
  externalOrderId: text("external_order_id").notNull().default(""),
  notes: text("notes").notNull().default(""),
  totalOrders: integer("total_orders").notNull().default(0),
  totalSpent: doublePrecision("total_spent").notNull().default(0),
  lastOrderDate: text("last_order_date").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var businessPartners = pgTable("business_partners", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  businessId: text("business_id").notNull().default(""),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  sharePercent: doublePrecision("share_percent").notNull().default(0),
  investedAmount: doublePrecision("invested_amount").notNull().default(0),
  paidAmount: doublePrecision("paid_amount").notNull().default(0),
  dueAmount: doublePrecision("due_amount").notNull().default(0),
  currency: text("currency").notNull().default("BDT"),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var personalLoans = pgTable("personal_loans", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  direction: text("direction").notNull().default("given"),
  personName: text("person_name").notNull(),
  phone: text("phone").notNull().default(""),
  amount: doublePrecision("amount").notNull().default(0),
  paidAmount: doublePrecision("paid_amount").notNull().default(0),
  currency: text("currency").notNull().default("BDT"),
  date: text("date").notNull(),
  dueDate: text("due_date").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var pathaoParcels = pgTable("pathao_parcels", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  businessId: text("business_id").notNull().default(""),
  customerId: text("customer_id").notNull().default(""),
  merchantOrderId: text("merchant_order_id").notNull().default(""),
  consignmentId: text("consignment_id").notNull().default(""),
  storeId: integer("store_id").notNull().default(0),
  storeName: text("store_name").notNull().default(""),
  courierProvider: text("courier_provider").notNull().default("pathao"),
  courierIntegrationId: text("courier_integration_id").notNull().default(""),
  cityId: integer("city_id").notNull().default(0),
  zoneId: integer("zone_id").notNull().default(0),
  areaId: integer("area_id").notNull().default(0),
  recipientName: text("recipient_name").notNull(),
  recipientPhone: text("recipient_phone").notNull().default(""),
  recipientAddress: text("recipient_address").notNull().default(""),
  recipientDistrict: text("recipient_district").notNull().default("Dhaka"),
  deliveryType: integer("delivery_type").notNull().default(48),
  itemType: integer("item_type").notNull().default(2),
  itemQuantity: integer("item_quantity").notNull().default(1),
  itemWeight: doublePrecision("item_weight").notNull().default(0.5),
  amountToCollect: doublePrecision("amount_to_collect").notNull().default(0),
  deliveryFee: doublePrecision("delivery_fee").notNull().default(0),
  itemDescription: text("item_description").notNull().default(""),
  specialInstruction: text("special_instruction").notNull().default(""),
  orderStatus: text("order_status").notNull().default("Queued (Draft)"),
  dispatchMode: text("dispatch_mode").notNull().default("queued"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var courierIntegrations = pgTable("courier_integrations", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  businessId: text("business_id").notNull().default(""),
  provider: text("provider").notNull().default("pathao"),
  label: text("label").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  environment: text("environment").notNull().default("production"),
  baseUrl: text("base_url").notNull().default("https://api-hermes.pathao.com"),
  merchantId: text("merchant_id").notNull().default(""),
  storeId: integer("store_id").notNull().default(0),
  storeName: text("store_name").notNull().default(""),
  clientId: text("client_id").notNull().default(""),
  clientSecret: text("client_secret").notNull().default(""),
  username: text("username").notNull().default(""),
  password: text("password").notNull().default(""),
  apiKey: text("api_key").notNull().default(""),
  apiSecret: text("api_secret").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var productStockLogs = pgTable("product_stock_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  businessId: text("business_id").notNull().default(""),
  productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  productName: text("product_name").notNull(),
  sku: text("sku").notNull().default(""),
  variantColor: text("variant_color").notNull().default(""),
  variantSize: text("variant_size").notNull().default(""),
  changeType: text("change_type").notNull().default("restock"),
  quantityDelta: integer("quantity_delta").notNull().default(0),
  previousQty: integer("previous_qty").notNull().default(0),
  newQty: integer("new_qty").notNull().default(0),
  unitCost: doublePrecision("unit_cost").notNull().default(0),
  date: text("date").notNull().default(""),
  referenceId: text("reference_id").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull()
});
var customerReceipts = pgTable("customer_receipts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  userEmail: text("user_email").notNull().default(""),
  businessId: text("business_id").notNull().default(""),
  receiptNumber: text("receipt_number").notNull(),
  issueDate: text("issue_date").notNull(),
  issueTime: text("issue_time").notNull().default(""),
  memoTitle: text("memo_title").notNull().default("Invoice"),
  status: text("status").notNull().default("paid"),
  paymentMethod: text("payment_method").notNull().default("Cash"),
  businessName: text("business_name").notNull().default("My BD Business"),
  businessTagline: text("business_tagline").notNull().default(""),
  businessPhone: text("business_phone").notNull().default(""),
  businessAddress: text("business_address").notNull().default(""),
  logoType: text("logo_type").notNull().default("monogram"),
  logoText: text("logo_text").notNull().default("BD"),
  logoDataUrl: text("logo_data_url").notNull().default(""),
  logoSize: text("logo_size").notNull().default("md"),
  logoPosition: text("logo_position").notNull().default("left"),
  textStyle: text("text_style").notNull().default("modern_sans"),
  fontSizeScale: text("font_size_scale").notNull().default("md"),
  accentColor: text("accent_color").notNull().default("#16a34a"),
  headerBgColor: text("header_bg_color").notNull().default("#ffffff"),
  paperStyle: text("paper_style").notNull().default("a4_clean"),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull().default(""),
  customerEmail: text("customer_email").notNull().default(""),
  customerAddress: text("customer_address").notNull().default(""),
  customerDistrict: text("customer_district").notNull().default("Dhaka"),
  deliveryZone: text("delivery_zone").notNull().default("inside_dhaka"),
  courierName: text("courier_name").notNull().default(""),
  items: jsonb("items").$type().notNull().default([]),
  currency: text("currency").notNull().default("BDT"),
  subtotal: doublePrecision("subtotal").notNull().default(0),
  deliveryCharge: doublePrecision("delivery_charge").notNull().default(0),
  discountAmount: doublePrecision("discount_amount").notNull().default(0),
  vatPercent: doublePrecision("vat_percent").notNull().default(0),
  vatAmount: doublePrecision("vat_amount").notNull().default(0),
  grandTotal: doublePrecision("grand_total").notNull().default(0),
  paidAmount: doublePrecision("paid_amount").notNull().default(0),
  dueAmount: doublePrecision("due_amount").notNull().default(0),
  footerNote: text("footer_note").notNull().default(""),
  isCourierSticker: boolean("is_courier_sticker").notNull().default(false),
  pathaoConsignmentId: text("pathao_consignment_id").notNull().default(""),
  pathaoOrderId: text("pathao_order_id").notNull().default(""),
  recipientZone: text("recipient_zone").notNull().default(""),
  recipientArea: text("recipient_area").notNull().default(""),
  itemQuantity: integer("item_quantity").notNull().default(1),
  itemWeight: doublePrecision("item_weight").notNull().default(0.5),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var websiteIntegrations = pgTable("website_integrations", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  businessId: text("business_id").notNull().default(""),
  name: text("name").notNull(),
  platform: text("platform").notNull().default("woocommerce"),
  websiteUrl: text("website_url").notNull().default(""),
  webhookTokenHash: text("webhook_token_hash").notNull(),
  webhookTokenPreview: text("webhook_token_preview").notNull().default(""),
  autoApprove: boolean("auto_approve").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  orderCount: integer("order_count").notNull().default(0),
  lastOrderAt: text("last_order_at").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var activityLogs = pgTable("activity_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.uid, { onDelete: "cascade" }),
  actorEmail: text("actor_email").notNull().default(""),
  businessId: text("business_id").notNull().default(""),
  mode: text("mode").notNull().default("business"),
  action: text("action").notNull(),
  summary: text("summary").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  amount: doublePrecision("amount").notNull().default(0),
  currency: text("currency").notNull().default("BDT"),
  createdAt: timestamp("created_at").defaultNow().notNull()
});
var usersRelations = relations(users, ({ many, one }) => ({
  settings: one(userSettings, {
    fields: [users.uid],
    references: [userSettings.userId]
  }),
  receiptTemplate: one(receiptTemplates, {
    fields: [users.uid],
    references: [receiptTemplates.userId]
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
  activityLogs: many(activityLogs)
}));
var expensesRelations = relations(expenses, ({ one, many }) => ({
  user: one(users, {
    fields: [expenses.userId],
    references: [users.uid]
  }),
  receipts: many(expenseReceipts)
}));
var expenseReceiptsRelations = relations(expenseReceipts, ({ one }) => ({
  expense: one(expenses, {
    fields: [expenseReceipts.expenseId],
    references: [expenses.id]
  })
}));
var productsRelations = relations(products, ({ one, many }) => ({
  user: one(users, {
    fields: [products.userId],
    references: [users.uid]
  }),
  photos: many(productPhotos),
  stockLogs: many(productStockLogs)
}));
var productPhotosRelations = relations(productPhotos, ({ one }) => ({
  product: one(products, {
    fields: [productPhotos.productId],
    references: [products.id]
  })
}));
var productStockLogsRelations = relations(productStockLogs, ({ one }) => ({
  product: one(products, {
    fields: [productStockLogs.productId],
    references: [products.id]
  })
}));

// src/db/mockDb.ts
import {
  getTableColumns,
  getTableName,
  is,
  SQL
} from "drizzle-orm";
var mockTables = global._ektallyMockTables ??= /* @__PURE__ */ new Map();
var mockSeq = global._ektallyMockSeq ??= /* @__PURE__ */ new Map();
function getRows(tableName) {
  let list = mockTables.get(tableName);
  if (!list) {
    list = [];
    mockTables.set(tableName, list);
  }
  return list;
}
function nextSerial(tableName) {
  const next = (mockSeq.get(tableName) ?? 0) + 1;
  mockSeq.set(tableName, next);
  return next;
}
function cloneValue(val) {
  if (val instanceof Date) return new Date(val.getTime());
  if (Array.isArray(val)) return val.map(cloneValue);
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cloneValue(v);
    }
    return out;
  }
  return val;
}
function getSqlNameToJsKeyMap(table) {
  const map = /* @__PURE__ */ new Map();
  const cols = getTableColumns(table);
  for (const [jsKey, col] of Object.entries(cols)) {
    map.set(col.name, jsKey);
    map.set(jsKey, jsKey);
  }
  return map;
}
function applyColumnDefaults(table, input, allocSerial = nextSerial) {
  const tableName = getTableName(table);
  const cols = getTableColumns(table);
  const row = {};
  for (const [jsKey, col] of Object.entries(cols)) {
    const provided = input[jsKey];
    if (provided !== void 0) {
      row[jsKey] = cloneValue(provided);
      continue;
    }
    if (col.primary && col.dataType === "number" && col.hasDefault) {
      row[jsKey] = allocSerial(tableName);
      continue;
    }
    if (col.hasDefault) {
      if (col.dataType === "date") {
        row[jsKey] = /* @__PURE__ */ new Date();
      } else if (col.default !== void 0 && !is(col.default, SQL)) {
        row[jsKey] = cloneValue(col.default);
      } else {
        row[jsKey] = void 0;
      }
    }
  }
  return row;
}
function extractEqConditions(expr, sqlToJs) {
  if (!expr || !is(expr, SQL)) return [];
  const chunks = expr.queryChunks || [];
  const nested = [];
  let colName = null;
  let hasParam = false;
  let paramVal = void 0;
  for (const chunk of chunks) {
    if (is(chunk, SQL)) {
      nested.push(...extractEqConditions(chunk, sqlToJs));
    } else if (chunk && typeof chunk === "object") {
      const ctorName = chunk.constructor?.name || "";
      if ("name" in chunk && "table" in chunk && typeof chunk.name === "string") {
        colName = chunk.name;
      } else if (ctorName === "Param" || "value" in chunk && "encoder" in chunk) {
        hasParam = true;
        paramVal = chunk.value;
      }
    }
  }
  if (colName && hasParam) {
    const jsKey = sqlToJs.get(colName) || colName;
    nested.push({ jsKey, value: paramVal });
  }
  return nested;
}
function matchesWhere(row, expr, sqlToJs) {
  if (!expr) return true;
  const conds = extractEqConditions(expr, sqlToJs);
  if (conds.length === 0) return true;
  return conds.every(({ jsKey, value }) => row[jsKey] === value);
}
function extractOrderBy(orderExprs, sqlToJs) {
  const rules = [];
  for (const expr of orderExprs) {
    if (!expr || !is(expr, SQL)) continue;
    const chunks = expr.queryChunks || [];
    let colName = null;
    let isDesc = false;
    for (const chunk of chunks) {
      if (chunk && typeof chunk === "object") {
        if ("name" in chunk && "table" in chunk && typeof chunk.name === "string") {
          colName = chunk.name;
        } else if ("value" in chunk) {
          const val = chunk.value;
          const text2 = Array.isArray(val) ? val.join("") : String(val || "");
          if (text2.toLowerCase().includes("desc")) isDesc = true;
        }
      }
    }
    if (colName) {
      rules.push({ jsKey: sqlToJs.get(colName) || colName, desc: isDesc });
    }
  }
  return rules;
}
function compareValues(a, b) {
  const va = a instanceof Date ? a.getTime() : a;
  const vb = b instanceof Date ? b.getTime() : b;
  if (va === vb) return 0;
  if (va === void 0 || va === null) return -1;
  if (vb === void 0 || vb === null) return 1;
  if (typeof va === "number" && typeof vb === "number") return va - vb;
  return String(va).localeCompare(String(vb));
}
function applyPatch(row, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === void 0) continue;
    if (is(v, SQL)) {
      if (k === "loginCount") {
        const cur = Number(row[k]) || 0;
        row[k] = Math.min(1e6, cur + 1);
      }
    } else {
      row[k] = cloneValue(v);
    }
  }
}
function getConflictKeys(table, target) {
  const cols = getTableColumns(table);
  const sqlToJs = getSqlNameToJsKeyMap(table);
  if (target) {
    const arr = Array.isArray(target) ? target : [target];
    const keys = [];
    for (const item of arr) {
      if (item && typeof item === "object" && "name" in item) {
        const name = String(item.name);
        keys.push(sqlToJs.get(name) || name);
      }
    }
    if (keys.length > 0) return keys;
  }
  const uniqueKeys = [];
  for (const [jsKey, col] of Object.entries(cols)) {
    if (col.primary || col.isUnique) uniqueKeys.push(jsKey);
  }
  return uniqueKeys;
}
function createInMemoryDb() {
  console.warn("[AI Studio] PostgreSQL not configured \u2014 using in-memory database mock (data resets on restart).");
  return {
    execute: async () => ({ rows: [] }),
    select: () => ({
      from: (table) => {
        const tableName = getTableName(table);
        const sqlToJs = getSqlNameToJsKeyMap(table);
        let whereExpr = void 0;
        let orderExprs = [];
        let limitCount = void 0;
        const runSelect = async () => {
          let rows = getRows(tableName).filter((r) => matchesWhere(r, whereExpr, sqlToJs));
          const orderRules = extractOrderBy(orderExprs, sqlToJs);
          if (orderRules.length > 0) {
            rows = [...rows].sort((a, b) => {
              for (const rule of orderRules) {
                const cmp = compareValues(a[rule.jsKey], b[rule.jsKey]);
                if (cmp !== 0) return rule.desc ? -cmp : cmp;
              }
              return 0;
            });
          }
          if (typeof limitCount === "number") {
            rows = rows.slice(0, limitCount);
          }
          return rows.map((r) => cloneValue(r));
        };
        const chain = {
          where: (expr) => {
            whereExpr = expr;
            return chain;
          },
          orderBy: (...exprs) => {
            orderExprs = exprs;
            return chain;
          },
          limit: (n) => {
            limitCount = n;
            return chain;
          },
          then: (onfulfilled, onrejected) => runSelect().then(onfulfilled, onrejected)
        };
        return chain;
      }
    }),
    insert: (table) => {
      const tableName = getTableName(table);
      return {
        values: (input) => {
          const items = Array.isArray(input) ? input : [input];
          let conflictMode = "none";
          let conflictTarget = void 0;
          let conflictSet = void 0;
          const runInsert = async () => {
            const tableRows = getRows(tableName);
            const resultRows = [];
            const conflictKeys = getConflictKeys(table, conflictTarget);
            for (const rawItem of items) {
              const candidate = applyColumnDefaults(table, rawItem);
              const existingIdx = conflictKeys.length > 0 ? tableRows.findIndex(
                (existing) => conflictKeys.some(
                  (k) => candidate[k] !== void 0 && existing[k] === candidate[k]
                )
              ) : -1;
              if (existingIdx >= 0) {
                if (conflictMode === "nothing") {
                  continue;
                }
                if (conflictMode === "update" && conflictSet) {
                  applyPatch(tableRows[existingIdx], conflictSet);
                  resultRows.push(cloneValue(tableRows[existingIdx]));
                  continue;
                }
                tableRows[existingIdx] = candidate;
                resultRows.push(cloneValue(candidate));
              } else {
                tableRows.push(candidate);
                resultRows.push(cloneValue(candidate));
              }
            }
            return resultRows;
          };
          const chain = {
            onConflictDoNothing: (opts) => {
              conflictMode = "nothing";
              conflictTarget = opts?.target;
              return chain;
            },
            onConflictDoUpdate: (opts) => {
              conflictMode = "update";
              conflictTarget = opts.target;
              conflictSet = opts.set;
              return chain;
            },
            returning: () => runInsert(),
            then: (onfulfilled, onrejected) => runInsert().then(onfulfilled, onrejected)
          };
          return chain;
        }
      };
    },
    update: (table) => {
      const tableName = getTableName(table);
      const sqlToJs = getSqlNameToJsKeyMap(table);
      return {
        set: (patch) => {
          let whereExpr = void 0;
          const runUpdate = async () => {
            const tableRows = getRows(tableName);
            const updated = [];
            for (const row of tableRows) {
              if (matchesWhere(row, whereExpr, sqlToJs)) {
                applyPatch(row, patch);
                updated.push(cloneValue(row));
              }
            }
            return updated;
          };
          const chain = {
            where: (expr) => {
              whereExpr = expr;
              return chain;
            },
            returning: () => runUpdate(),
            then: (onfulfilled, onrejected) => runUpdate().then(onfulfilled, onrejected)
          };
          return chain;
        }
      };
    },
    delete: (table) => {
      const tableName = getTableName(table);
      const sqlToJs = getSqlNameToJsKeyMap(table);
      let whereExpr = void 0;
      const runDelete = async () => {
        const tableRows = getRows(tableName);
        const kept = [];
        const deleted = [];
        for (const row of tableRows) {
          if (matchesWhere(row, whereExpr, sqlToJs)) {
            deleted.push(cloneValue(row));
          } else {
            kept.push(row);
          }
        }
        mockTables.set(tableName, kept);
        return deleted;
      };
      const chain = {
        where: (expr) => {
          whereExpr = expr;
          return chain;
        },
        returning: () => runDelete(),
        then: (onfulfilled, onrejected) => runDelete().then(onfulfilled, onrejected)
      };
      return chain;
    }
  };
}

// src/db/sqliteDb.ts
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { getTableColumns as getTableColumns2, getTableName as getTableName2 } from "drizzle-orm";
var require2 = createRequire(import.meta.url);
function resolveDataDir() {
  const configured = (process.env.DATA_DIR || "").trim();
  const dir = configured ? path.resolve(configured) : path.resolve(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function encodeValueForJson(val) {
  if (val instanceof Date) {
    return { __ektallyDate: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return val.map(encodeValueForJson);
  }
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== void 0) {
        out[k] = encodeValueForJson(v);
      }
    }
    return out;
  }
  return val;
}
function decodeValueFromJson(val) {
  if (Array.isArray(val)) {
    return val.map(decodeValueFromJson);
  }
  if (val && typeof val === "object") {
    const record = val;
    const keys = Object.keys(record);
    if (keys.length === 1 && typeof record.__ektallyDate === "string") {
      const parsed = new Date(record.__ektallyDate);
      return Number.isNaN(parsed.getTime()) ? record.__ektallyDate : parsed;
    }
    const out = {};
    for (const k of keys) {
      out[k] = decodeValueFromJson(record[k]);
    }
    return out;
  }
  return val;
}
function serializeRow(row) {
  return JSON.stringify(encodeValueForJson(row));
}
function deserializeRow(payloadJson) {
  try {
    const parsed = JSON.parse(payloadJson);
    const decoded = decodeValueFromJson(parsed);
    return decoded && typeof decoded === "object" && !Array.isArray(decoded) ? decoded : {};
  } catch {
    return {};
  }
}
function getRowPrimaryId(table, row) {
  const cols = getTableColumns2(table);
  for (const [jsKey, col] of Object.entries(cols)) {
    if (col.primary && row[jsKey] !== void 0 && row[jsKey] !== null) {
      return String(row[jsKey]);
    }
  }
  if (row.id !== void 0 && row.id !== null) return String(row.id);
  return crypto.randomUUID();
}
var USER_SCOPED_TABLES = [
  "user_settings",
  "receipt_templates",
  "businesses",
  "expense_categories",
  "expenses",
  "expense_receipts",
  "products",
  "product_photos",
  "customers",
  "business_partners",
  "personal_loans",
  "pathao_parcels",
  "courier_integrations",
  "product_stock_logs",
  "customer_receipts",
  "website_integrations",
  "activity_logs"
];
function createSqliteDb() {
  const sqliteMod = require2("node:sqlite");
  const dataDir = resolveDataDir();
  const dbPath = path.join(dataDir, "ektally.sqlite");
  const sqlite = new sqliteMod.DatabaseSync(dbPath);
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS ektally_records (
      table_name TEXT NOT NULL,
      row_id TEXT NOT NULL,
      row_order INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (table_name, row_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ektally_records_table_order
      ON ektally_records (table_name, row_order);
    CREATE TABLE IF NOT EXISTS ektally_sequences (
      table_name TEXT PRIMARY KEY,
      last_val INTEGER NOT NULL DEFAULT 0
    );
  `);
  const selectByTableStmt = sqlite.prepare(
    "SELECT row_id, row_order, payload_json FROM ektally_records WHERE table_name = ? ORDER BY row_order ASC"
  );
  const upsertRecordStmt = sqlite.prepare(
    `INSERT INTO ektally_records (table_name, row_id, row_order, payload_json)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(table_name, row_id) DO UPDATE SET payload_json = excluded.payload_json`
  );
  const deleteRecordStmt = sqlite.prepare(
    "DELETE FROM ektally_records WHERE table_name = ? AND row_id = ?"
  );
  const nextSeqStmt = sqlite.prepare(
    `INSERT INTO ektally_sequences (table_name, last_val)
     VALUES (?, 1)
     ON CONFLICT(table_name) DO UPDATE SET last_val = last_val + 1
     RETURNING last_val`
  );
  function nextSequence(key) {
    const res = nextSeqStmt.get(key);
    return Number(res?.last_val ?? 1);
  }
  function loadTableRecords(tableName) {
    const rawRows = selectByTableStmt.all(tableName);
    return rawRows.map((entry) => ({
      rowId: String(entry.row_id),
      rowOrder: Number(entry.row_order),
      row: deserializeRow(String(entry.payload_json))
    }));
  }
  function withWriteLock(fn) {
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      sqlite.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        sqlite.exec("ROLLBACK");
      } catch {
      }
      throw err;
    }
  }
  function cascadeDeleteChildren(parentTable, deletedRows) {
    if (deletedRows.length === 0) return;
    if (parentTable === "expenses") {
      const expenseIds = new Set(deletedRows.map((r) => String(r.id || "")).filter(Boolean));
      if (expenseIds.size > 0) {
        for (const rec of loadTableRecords("expense_receipts")) {
          if (expenseIds.has(String(rec.row.expenseId || ""))) {
            deleteRecordStmt.run("expense_receipts", rec.rowId);
          }
        }
      }
    } else if (parentTable === "products") {
      const productIds = new Set(deletedRows.map((r) => String(r.id || "")).filter(Boolean));
      if (productIds.size > 0) {
        for (const childTable of ["product_photos", "product_stock_logs"]) {
          for (const rec of loadTableRecords(childTable)) {
            if (productIds.has(String(rec.row.productId || ""))) {
              deleteRecordStmt.run(childTable, rec.rowId);
            }
          }
        }
      }
    } else if (parentTable === "users") {
      const userUids = new Set(deletedRows.map((r) => String(r.uid || "")).filter(Boolean));
      if (userUids.size > 0) {
        for (const childTable of USER_SCOPED_TABLES) {
          for (const rec of loadTableRecords(childTable)) {
            if (userUids.has(String(rec.row.userId || ""))) {
              deleteRecordStmt.run(childTable, rec.rowId);
            }
          }
        }
      }
    }
  }
  const db2 = {
    execute: async () => ({ rows: [] }),
    select: () => ({
      from: (table) => {
        const tableName = getTableName2(table);
        const sqlToJs = getSqlNameToJsKeyMap(table);
        let whereExpr = void 0;
        let orderExprs = [];
        let limitCount = void 0;
        const runSelect = async () => {
          let rows = loadTableRecords(tableName).map((r) => r.row).filter((r) => matchesWhere(r, whereExpr, sqlToJs));
          const orderRules = extractOrderBy(orderExprs, sqlToJs);
          if (orderRules.length > 0) {
            rows = [...rows].sort((a, b) => {
              for (const rule of orderRules) {
                const cmp = compareValues(a[rule.jsKey], b[rule.jsKey]);
                if (cmp !== 0) return rule.desc ? -cmp : cmp;
              }
              return 0;
            });
          }
          if (typeof limitCount === "number") {
            rows = rows.slice(0, limitCount);
          }
          return rows.map((r) => cloneValue(r));
        };
        const chain = {
          where: (expr) => {
            whereExpr = expr;
            return chain;
          },
          orderBy: (...exprs) => {
            orderExprs = exprs;
            return chain;
          },
          limit: (n) => {
            limitCount = n;
            return chain;
          },
          then: (onfulfilled, onrejected) => runSelect().then(onfulfilled, onrejected)
        };
        return chain;
      }
    }),
    insert: (table) => {
      const tableName = getTableName2(table);
      return {
        values: (input) => {
          const items = Array.isArray(input) ? input : [input];
          let conflictMode = "none";
          let conflictTarget = void 0;
          let conflictSet = void 0;
          const runInsert = async () => withWriteLock(() => {
            const existingRecords = loadTableRecords(tableName);
            const resultRows = [];
            const conflictKeys = getConflictKeys(table, conflictTarget);
            for (const rawItem of items) {
              const candidatePreview = applyColumnDefaults(table, rawItem, () => 0);
              const existingRec = conflictKeys.length > 0 ? existingRecords.find(
                (rec) => conflictKeys.some(
                  (k) => candidatePreview[k] !== void 0 && rec.row[k] === candidatePreview[k]
                )
              ) : void 0;
              if (existingRec) {
                if (conflictMode === "nothing") {
                  continue;
                }
                if (conflictMode === "update" && conflictSet) {
                  applyPatch(existingRec.row, conflictSet);
                  upsertRecordStmt.run(
                    tableName,
                    existingRec.rowId,
                    existingRec.rowOrder,
                    serializeRow(existingRec.row)
                  );
                  resultRows.push(cloneValue(existingRec.row));
                  continue;
                }
                const replacement = applyColumnDefaults(
                  table,
                  rawItem,
                  () => Number(existingRec.row.id) || nextSequence(tableName)
                );
                if (replacement.id === void 0 && existingRec.row.id !== void 0) {
                  replacement.id = existingRec.row.id;
                }
                existingRec.row = replacement;
                upsertRecordStmt.run(
                  tableName,
                  existingRec.rowId,
                  existingRec.rowOrder,
                  serializeRow(replacement)
                );
                resultRows.push(cloneValue(replacement));
              } else {
                const candidate = applyColumnDefaults(table, rawItem, nextSequence);
                const rowId = getRowPrimaryId(table, candidate);
                const rowOrder = nextSequence(`__order:${tableName}`);
                upsertRecordStmt.run(
                  tableName,
                  rowId,
                  rowOrder,
                  serializeRow(candidate)
                );
                existingRecords.push({ rowId, rowOrder, row: candidate });
                resultRows.push(cloneValue(candidate));
              }
            }
            return resultRows;
          });
          const chain = {
            onConflictDoNothing: (opts) => {
              conflictMode = "nothing";
              conflictTarget = opts?.target;
              return chain;
            },
            onConflictDoUpdate: (opts) => {
              conflictMode = "update";
              conflictTarget = opts.target;
              conflictSet = opts.set;
              return chain;
            },
            returning: () => runInsert(),
            then: (onfulfilled, onrejected) => runInsert().then(onfulfilled, onrejected)
          };
          return chain;
        }
      };
    },
    update: (table) => {
      const tableName = getTableName2(table);
      const sqlToJs = getSqlNameToJsKeyMap(table);
      return {
        set: (patch) => {
          let whereExpr = void 0;
          const runUpdate = async () => withWriteLock(() => {
            const records = loadTableRecords(tableName);
            const updated = [];
            for (const rec of records) {
              if (matchesWhere(rec.row, whereExpr, sqlToJs)) {
                applyPatch(rec.row, patch);
                upsertRecordStmt.run(
                  tableName,
                  rec.rowId,
                  rec.rowOrder,
                  serializeRow(rec.row)
                );
                updated.push(cloneValue(rec.row));
              }
            }
            return updated;
          });
          const chain = {
            where: (expr) => {
              whereExpr = expr;
              return chain;
            },
            returning: () => runUpdate(),
            then: (onfulfilled, onrejected) => runUpdate().then(onfulfilled, onrejected)
          };
          return chain;
        }
      };
    },
    delete: (table) => {
      const tableName = getTableName2(table);
      const sqlToJs = getSqlNameToJsKeyMap(table);
      let whereExpr = void 0;
      const runDelete = async () => withWriteLock(() => {
        const records = loadTableRecords(tableName);
        const deleted = [];
        for (const rec of records) {
          if (matchesWhere(rec.row, whereExpr, sqlToJs)) {
            deleteRecordStmt.run(tableName, rec.rowId);
            deleted.push(cloneValue(rec.row));
          }
        }
        cascadeDeleteChildren(tableName, deleted);
        return deleted;
      });
      const chain = {
        where: (expr) => {
          whereExpr = expr;
          return chain;
        },
        returning: () => runDelete(),
        then: (onfulfilled, onrejected) => runDelete().then(onfulfilled, onrejected)
      };
      return chain;
    }
  };
  return {
    db: db2,
    dbPath
  };
}

// src/db/index.ts
var isDatabaseConfigured = Boolean(
  process.env.DATABASE_URL || process.env.SQL_HOST && process.env.SQL_USER && process.env.SQL_DB_NAME
);
var createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(
      process.env.DATABASE_URL ? {
        connectionString: process.env.DATABASE_URL,
        max: 10,
        idleTimeoutMillis: 3e4,
        connectionTimeoutMillis: 15e3
      } : {
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
        max: 10,
        idleTimeoutMillis: 3e4,
        connectionTimeoutMillis: 15e3
      }
    );
    global._postgresPool.on("error", (err) => {
      console.warn("PostgreSQL idle client connection notice:", err.message);
    });
  }
  return global._postgresPool;
};
var storageBackend = "memory";
var sqliteDbPath = null;
var db;
function initLocalFallbackDb() {
  try {
    const sqliteRes = createSqliteDb();
    storageBackend = "sqlite";
    sqliteDbPath = sqliteRes.dbPath;
    console.info(`[EkTally DB] Using persistent SQLite database at ${sqliteRes.dbPath}`);
    return sqliteRes.db;
  } catch (sqliteErr) {
    console.warn("[EkTally DB] SQLite initialization failed \u2014 falling back to in-memory database:", sqliteErr);
    storageBackend = "memory";
    return createInMemoryDb();
  }
}
if (isDatabaseConfigured) {
  try {
    const pool = createPool();
    db = drizzle(pool, { schema: schema_exports });
    storageBackend = "postgres";
    console.info("[EkTally DB] Connected to PostgreSQL database.");
  } catch (err) {
    console.warn("[EkTally DB] PostgreSQL initialization failed \u2014 switching to local storage:", err);
    db = initLocalFallbackDb();
  }
} else {
  db = initLocalFallbackDb();
}

// src/db/users.ts
function normalizeAuthEmail(email) {
  return email.trim().toLowerCase().slice(0, 254);
}
async function getOrCreateUser(input) {
  try {
    const cleanEmail = normalizeAuthEmail(input.email);
    const cleanName = (input.displayName?.trim() || cleanEmail.split("@")[0] || "Owner").slice(0, 120);
    const cleanPhoto = (input.photoUrl || "").slice(0, 8e4);
    const now = /* @__PURE__ */ new Date();
    const result = await db.insert(users).values({
      uid: input.uid,
      email: cleanEmail,
      displayName: cleanName,
      photoUrl: cleanPhoto,
      passwordHash: "",
      authProvider: "google",
      isAdmin: Boolean(input.isAdmin),
      loginCount: 1,
      firstLoginAt: now,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now
    }).onConflictDoUpdate({
      target: users.uid,
      set: {
        email: cleanEmail,
        isAdmin: Boolean(input.isAdmin),
        updatedAt: now
      }
    }).returning();
    return result[0];
  } catch (error) {
    console.error("Database query failed in getOrCreateUser:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function getUserByEmailInDb(email) {
  try {
    const cleanEmail = normalizeAuthEmail(email);
    if (!cleanEmail) return null;
    const rows = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error("Database query failed in getUserByEmailInDb:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function getUserByUidInDb(uid) {
  try {
    const cleanUid = uid.trim();
    if (!cleanUid) return null;
    const rows = await db.select().from(users).where(eq(users.uid, cleanUid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error("Database query failed in getUserByUidInDb:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function createPasswordUserInDb(input) {
  try {
    const cleanEmail = normalizeAuthEmail(input.email);
    const cleanName = (input.displayName.trim() || cleanEmail.split("@")[0] || "Owner").slice(0, 120);
    const uid = `usr_${crypto2.randomUUID().replace(/-/g, "")}`;
    const now = /* @__PURE__ */ new Date();
    const [created] = await db.insert(users).values({
      uid,
      email: cleanEmail,
      displayName: cleanName,
      photoUrl: "",
      passwordHash: input.passwordHash,
      authProvider: "password",
      isAdmin: Boolean(input.isAdmin),
      loginCount: 1,
      firstLoginAt: now,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now
    }).returning();
    return created;
  } catch (error) {
    console.error("Database query failed in createPasswordUserInDb:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function updateUserPasswordHashInDb(uid, passwordHash) {
  try {
    const now = /* @__PURE__ */ new Date();
    const [updated] = await db.update(users).set({
      passwordHash,
      authProvider: "password",
      updatedAt: now
    }).where(eq(users.uid, uid)).returning();
    return updated ?? null;
  } catch (error) {
    console.error("Database query failed in updateUserPasswordHashInDb:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function recordUserLoginInDb(uid, incrementLoginCount = true) {
  try {
    const now = /* @__PURE__ */ new Date();
    await db.update(users).set({
      ...incrementLoginCount ? {
        loginCount: sql`LEAST(1000000, ${users.loginCount} + 1)`,
        lastLoginAt: now
      } : {},
      updatedAt: now
    }).where(eq(users.uid, uid));
  } catch (error) {
    console.error("Database query failed in recordUserLoginInDb:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function updateUserProfileInDb(uid, displayName, photoUrl) {
  try {
    const now = /* @__PURE__ */ new Date();
    const [updated] = await db.update(users).set({
      displayName: displayName.trim().slice(0, 120),
      photoUrl: photoUrl.slice(0, 8e4),
      updatedAt: now
    }).where(eq(users.uid, uid)).returning();
    return updated;
  } catch (error) {
    console.error("Database query failed in updateUserProfileInDb:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

// server/auth.ts
var DEFAULT_ADMIN_EMAILS = ["shihabahmmed700@gmail.com"];
var SESSION_COOKIE_NAME = "ektally_session";
var TOKEN_PREFIX = "ekt1.";
function getSessionSigningSecret() {
  const envSecret = (process.env.AUTH_SESSION_SECRET || process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) return envSecret;
  if (!global._ektallySessionSecret) {
    const rawDataDir = (process.env.DATA_DIR || "").trim();
    const dataDir = rawDataDir ? path2.resolve(rawDataDir) : path2.resolve(process.cwd(), "data");
    const secretFile = path2.join(dataDir, ".session_secret");
    try {
      fs2.mkdirSync(dataDir, { recursive: true });
      if (fs2.existsSync(secretFile)) {
        const stored = fs2.readFileSync(secretFile, "utf8").trim();
        if (stored.length >= 32) {
          global._ektallySessionSecret = stored;
          return stored;
        }
      }
      const generated = crypto3.randomBytes(32).toString("hex");
      fs2.writeFileSync(secretFile, generated, { encoding: "utf8", mode: 384 });
      global._ektallySessionSecret = generated;
    } catch {
      global._ektallySessionSecret = crypto3.randomBytes(32).toString("hex");
    }
  }
  return global._ektallySessionSecret;
}
function isAdminEmail(email) {
  if (!email) return false;
  const configured = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const allowed = configured.length > 0 ? configured : DEFAULT_ADMIN_EMAILS;
  return allowed.includes(email.trim().toLowerCase());
}
function isSafeId(id) {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}
function assertSafeId(id, label = "identifier") {
  const clean = String(id || "").trim();
  if (!isSafeId(clean)) {
    throw new Error(`Invalid ${label}.`);
  }
  return clean;
}
var SCRYPT_N = 16384;
var SCRYPT_R = 8;
var SCRYPT_P = 1;
var SCRYPT_KEYLEN = 64;
async function hashPassword(password) {
  const salt = crypto3.randomBytes(16).toString("hex");
  const derived = await new Promise((resolve, reject) => {
    crypto3.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}
async function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith("scrypt$")) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 6) return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
    return false;
  }
  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const derived = await new Promise((resolve, reject) => {
      crypto3.scrypt(password, salt, expectedBuf.length, { N: n, r, p }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (derived.length !== expectedBuf.length) return false;
    return crypto3.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}
function signSessionToken(input, ttlSeconds = 60 * 60 * 12) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const payload = {
    uid: input.uid,
    email: normalizeAuthEmail(input.email),
    iat: nowSec,
    exp: nowSec + ttlSeconds
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto3.createHmac("sha256", getSessionSigningSecret()).update(encodedPayload).digest("base64url");
  return `${TOKEN_PREFIX}${encodedPayload}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const rest = token.slice(TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf(".");
  if (dotIdx <= 0) return null;
  const encodedPayload = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;
  const expectedSig = crypto3.createHmac("sha256", getSessionSigningSecret()).update(encodedPayload).digest("base64url");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  const providedBuf = Buffer.from(providedSig, "utf8");
  if (expectedBuf.length !== providedBuf.length || !crypto3.timingSafeEqual(expectedBuf, providedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    );
    const nowSec = Math.floor(Date.now() / 1e3);
    if (!parsed.uid || !parsed.email || typeof parsed.exp !== "number" || parsed.exp <= nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function isHttpsRequest(req) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  return req.secure || forwardedProto.includes("https");
}
function setSessionCookie(res, req, token, maxAgeSeconds) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${Math.max(60, Math.floor(maxAgeSeconds))}`,
    "HttpOnly",
    secure ? "SameSite=None" : "SameSite=Lax"
  ];
  if (secure) {
    parts.push("Secure", "Partitioned");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function clearSessionCookie(res, req) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    secure ? "SameSite=None" : "SameSite=Lax"
  ];
  if (secure) {
    parts.push("Secure", "Partitioned");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function parseSessionCookie(req) {
  const raw = String(req.headers.cookie || "");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}
var rateLimitMap = global._ektallyRateLimitMap ??= /* @__PURE__ */ new Map();
var loginFailMap = global._ektallyLoginFailMap ??= /* @__PURE__ */ new Map();
function getClientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0]?.trim();
  return fwd || req.ip || req.socket?.remoteAddress || "unknown";
}
function checkAuthRateLimit(key, maxRequests = 25, windowMs = 15 * 60 * 1e3) {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1e3))
    };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}
function isLoginLocked(ip, email) {
  const key = `${ip}::${normalizeAuthEmail(email)}`;
  const now = Date.now();
  const entry = loginFailMap.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1e3))
    };
  }
  if (entry.resetAt <= now) {
    loginFailMap.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}
function recordFailedLoginAttempt(ip, email) {
  const key = `${ip}::${normalizeAuthEmail(email)}`;
  const now = Date.now();
  const windowMs = 15 * 60 * 1e3;
  const entry = loginFailMap.get(key);
  if (!entry || entry.resetAt <= now) {
    loginFailMap.set(key, { count: 1, lockedUntil: 0, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
  if (entry.count >= 8) {
    entry.lockedUntil = now + 10 * 60 * 1e3;
  }
}
function clearFailedLoginAttempts(ip, email) {
  loginFailMap.delete(`${ip}::${normalizeAuthEmail(email)}`);
}
function enforceCsrfHeader(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }
  const hasBearer = String(req.headers.authorization || "").toLowerCase().startsWith("bearer ");
  const requestedWith = String(req.headers["x-requested-with"] || "").trim();
  if (hasBearer) {
    next();
    return;
  }
  if (requestedWith !== "XMLHttpRequest") {
    res.status(403).json({
      error: "Missing required security header (X-Requested-With)."
    });
    return;
  }
  const origin = String(req.headers.origin || "").trim();
  const expectedHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0]?.trim().toLowerCase();
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== expectedHost) {
        res.status(403).json({ error: "Cross-origin mutation rejected." });
        return;
      }
    } catch {
      res.status(403).json({ error: "Invalid request origin." });
      return;
    }
  }
  next();
}
async function resolveAuthUserFromRequest(req) {
  const authHeader = String(req.headers.authorization || "").trim();
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const cookieToken = parseSessionCookie(req) || "";
  const token = bearerToken || cookieToken;
  if (!token) return null;
  if (token.startsWith(TOKEN_PREFIX)) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const dbUser2 = await getUserByUidInDb(payload.uid);
    if (!dbUser2) return null;
    const adminFlag2 = Boolean(dbUser2.isAdmin || isAdminEmail(dbUser2.email));
    return {
      uid: dbUser2.uid,
      email: dbUser2.email,
      displayName: dbUser2.displayName,
      photoURL: dbUser2.photoUrl,
      isAdmin: adminFlag2,
      emailVerified: true,
      authProvider: dbUser2.authProvider === "password" ? "password" : "google"
    };
  }
  const decoded = await verifyFirebaseIdToken(token);
  if (!decoded) return null;
  const email = normalizeAuthEmail(decoded.email || `${decoded.uid}@firebase.local`);
  const adminFlag = isAdminEmail(email);
  const dbUser = await getOrCreateUser({
    uid: decoded.uid,
    email,
    displayName: decoded.name || "",
    photoUrl: decoded.picture || "",
    isAdmin: adminFlag
  });
  return {
    uid: dbUser.uid,
    email: dbUser.email,
    displayName: dbUser.displayName,
    photoURL: dbUser.photoUrl,
    isAdmin: Boolean(dbUser.isAdmin || adminFlag),
    emailVerified: Boolean(decoded.email_verified ?? true),
    authProvider: dbUser.passwordHash ? "password" : "google"
  };
}
async function requireAuth(req, res, next) {
  try {
    const authed = await resolveAuthUserFromRequest(req);
    if (!authed) {
      res.status(401).json({ error: "Unauthorized: Missing or invalid session." });
      return;
    }
    req.authUser = authed;
    next();
  } catch (err) {
    console.error("Error verifying authentication:", err);
    res.status(401).json({ error: "Unauthorized: Invalid token" });
  }
}
function requireAdmin(req, res, next) {
  const authed = req.authUser;
  if (!authed) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (!authed.isAdmin) {
    res.status(403).json({ error: "Admin access required." });
    return;
  }
  next();
}

// server/pathaoRating.ts
var PATHAO_STATS_CACHE_TTL_MS = 15 * 60 * 1e3;
var PATHAO_STATS_CACHE_MAX = 1e3;
var PATHAO_MIN_REQUEST_GAP_MS = 850;
var pathaoPanelTokenCache = /* @__PURE__ */ new Map();
var inFlightTokenRequests = /* @__PURE__ */ new Map();
var pathaoStatsCache = /* @__PURE__ */ new Map();
var inFlightPhoneStatsRequests = /* @__PURE__ */ new Map();
var accountLookupQueues = /* @__PURE__ */ new Map();
var accountLastRequestAt = /* @__PURE__ */ new Map();
var accountCooldownUntil = /* @__PURE__ */ new Map();
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function getCachedPathaoStats(cacheKey) {
  const entry = pathaoStatsCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    pathaoStatsCache.delete(cacheKey);
    return null;
  }
  return { ...entry.stats, cached: true };
}
function setCachedPathaoStats(cacheKey, stats) {
  if (!stats.available) return;
  if (pathaoStatsCache.size >= PATHAO_STATS_CACHE_MAX) {
    const oldestKey = pathaoStatsCache.keys().next().value;
    if (oldestKey) pathaoStatsCache.delete(oldestKey);
  }
  pathaoStatsCache.set(cacheKey, {
    stats: { ...stats },
    expiresAt: Date.now() + PATHAO_STATS_CACHE_TTL_MS
  });
}
async function enqueueAccountLookup(accountKey, task) {
  const prev = accountLookupQueues.get(accountKey) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  accountLookupQueues.set(accountKey, chained);
  await prev;
  try {
    const now = Date.now();
    const cooldown = accountCooldownUntil.get(accountKey) || 0;
    const lastReq = accountLastRequestAt.get(accountKey) || 0;
    const earliestNext = Math.max(cooldown, lastReq + PATHAO_MIN_REQUEST_GAP_MS);
    if (earliestNext > now) {
      await sleep(earliestNext - now);
    }
    accountLastRequestAt.set(accountKey, Date.now());
    return await task();
  } finally {
    release();
    if (accountLookupQueues.get(accountKey) === chained) {
      accountLookupQueues.delete(accountKey);
    }
  }
}
function toNumberOrNull(val) {
  if (val === null || val === void 0 || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}
function formatPathaoRatingLabel(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  if (lower === "excellent_customer" || lower === "excellent") return "Excellent";
  if (lower === "good_customer" || lower === "good") return "Good";
  if (lower === "moderate_customer" || lower === "moderate") return "Moderate";
  if (lower === "average_customer" || lower === "average") return "Average";
  if (lower === "risky_customer" || lower === "risky" || lower === "high_risk") return "Risky";
  if (lower === "new_customer" || lower === "new") return "New Customer";
  return s.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}
function derivePathaoRiskLevel(processed, delivered, returned, successRate, customerRating) {
  const ratingLower = customerRating.toLowerCase();
  if (processed > 0 && successRate !== null) {
    if (successRate < 50 || processed >= 3 && returned > delivered) {
      return "risky";
    }
    if (successRate < 75) {
      return "moderate";
    }
    return "safe";
  }
  if (ratingLower.includes("risk") || ratingLower.includes("bad") || ratingLower.includes("fraud")) {
    return "risky";
  }
  if (ratingLower.includes("moderate") || ratingLower.includes("average")) {
    return "moderate";
  }
  if (ratingLower.includes("excellent") || ratingLower.includes("good")) {
    return "safe";
  }
  if (ratingLower.includes("new")) {
    return "new";
  }
  return "unknown";
}
function parsePathaoUserSuccessPayload(rawJson) {
  const obj = rawJson && typeof rawJson === "object" ? rawJson : {};
  const root = obj.data && typeof obj.data === "object" ? obj.data : obj;
  const customerObj = root.customer && typeof root.customer === "object" ? root.customer : root;
  const processedRaw = toNumberOrNull(customerObj.total_delivery) ?? toNumberOrNull(customerObj.processed) ?? toNumberOrNull(customerObj.total_orders) ?? toNumberOrNull(customerObj.total) ?? toNumberOrNull(root.total_delivery) ?? toNumberOrNull(root.processed) ?? 0;
  const deliveredRaw = toNumberOrNull(customerObj.successful_delivery) ?? toNumberOrNull(customerObj.delivered) ?? toNumberOrNull(customerObj.success_delivery) ?? toNumberOrNull(customerObj.success) ?? toNumberOrNull(root.successful_delivery) ?? toNumberOrNull(root.delivered) ?? 0;
  const returnedExplicit = toNumberOrNull(customerObj.cancelled_delivery) ?? toNumberOrNull(customerObj.returned) ?? toNumberOrNull(customerObj.return_delivery) ?? toNumberOrNull(customerObj.failed_delivery) ?? toNumberOrNull(root.cancelled_delivery) ?? toNumberOrNull(root.returned);
  const processed = Math.max(0, Math.round(processedRaw));
  const delivered = Math.max(0, Math.round(deliveredRaw));
  const returned = returnedExplicit !== null ? Math.max(0, Math.round(returnedExplicit)) : processed > delivered ? processed - delivered : 0;
  const effectiveProcessed = Math.max(processed, delivered + returned);
  const rawRating = root.customer_rating ?? customerObj.customer_rating ?? root.rating ?? customerObj.rating ?? (typeof root.data_type === "string" && root.data_type !== "rating" ? root.data_type : "");
  const customerRating = formatPathaoRatingLabel(rawRating) || (effectiveProcessed === 0 ? "New Customer" : delivered / effectiveProcessed >= 0.85 ? "Excellent" : delivered / effectiveProcessed >= 0.7 ? "Good" : delivered / effectiveProcessed >= 0.5 ? "Moderate" : "Risky");
  const explicitRate = toNumberOrNull(root.success_rate) ?? toNumberOrNull(customerObj.success_rate) ?? toNumberOrNull(root.fraud_score);
  const successRate = effectiveProcessed > 0 ? Math.round(delivered / effectiveProcessed * 100) : explicitRate !== null && explicitRate >= 0 && explicitRate <= 100 ? Math.round(explicitRate) : null;
  const riskLevel = derivePathaoRiskLevel(
    effectiveProcessed,
    delivered,
    returned,
    successRate,
    customerRating
  );
  const rawMsg = String(
    root.message ?? customerObj.message ?? root.description ?? ""
  ).trim();
  const isGenericMsg = !rawMsg || /^success(ful)?$/i.test(rawMsg) || /^ok$/i.test(rawMsg);
  let note = isGenericMsg ? void 0 : rawMsg;
  if (!note) {
    if (riskLevel === "risky" && effectiveProcessed > 0) {
      note = `High return risk on Pathao (${delivered} delivered vs ${returned} returned). Call and confirm or take advance delivery charge.`;
    } else if (riskLevel === "safe" && effectiveProcessed > 0) {
      note = "This customer has a clean delivery track record on Pathao.";
    } else if (effectiveProcessed === 0) {
      note = "No prior deliveries found in Pathao network yet.";
    } else if (riskLevel === "moderate") {
      note = "Mixed delivery history on Pathao. Confirm order by phone before dispatching.";
    }
  }
  return {
    available: true,
    processed: effectiveProcessed,
    delivered,
    returned,
    successRate,
    customerRating,
    riskLevel,
    ...note ? { note } : {}
  };
}
async function fetchWithTimeout(url, init, timeoutMs = 7e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}
async function getPathaoPanelToken(creds, preferredKind = "merchant_panel", forceRefresh = false) {
  const cacheKey = `${preferredKind}::${creds.username.toLowerCase()}::${creds.clientId || ""}`;
  const cached = pathaoPanelTokenCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return { accessToken: cached.accessToken, kind: cached.kind };
  }
  const existingInFlight = !forceRefresh ? inFlightTokenRequests.get(cacheKey) : void 0;
  if (existingInFlight) {
    return existingInFlight;
  }
  const work = (async () => {
    if (preferredKind === "merchant_panel") {
      const res = await fetchWithTimeout("https://merchant.pathao.com/api/v1/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Origin: "https://merchant.pathao.com",
          Referer: "https://merchant.pathao.com/"
        },
        body: JSON.stringify({
          username: creds.username,
          password: creds.password
        })
      });
      const json = await res.json().catch(() => ({}));
      const nested = json.data && typeof json.data === "object" ? json.data : {};
      const token = String(
        json.access_token || nested.access_token || json.token || nested.token || ""
      ).trim();
      const expiresInSec = Number(json.expires_in || nested.expires_in || 3600);
      if (res.ok && token) {
        pathaoPanelTokenCache.set(cacheKey, {
          accessToken: token,
          kind: "merchant_panel",
          expiresAt: Date.now() + Math.max(120, expiresInSec - 120) * 1e3
        });
        return { accessToken: token, kind: "merchant_panel" };
      }
      throw new Error(String(json.message || `Pathao login failed (HTTP ${res.status}).`));
    }
    if (!creds.clientId || !creds.clientSecret) {
      throw new Error("Pathao Client ID and Client Secret are missing.");
    }
    const hermesRes = await fetchWithTimeout(
      "https://api-hermes.pathao.com/aladdin/api/v1/issue-token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          username: creds.username,
          password: creds.password,
          grant_type: "password"
        })
      }
    );
    const hermesJson = await hermesRes.json().catch(() => ({}));
    const hermesToken = String(hermesJson.access_token || "").trim();
    const hermesExpires = Number(hermesJson.expires_in || 3600);
    if (hermesRes.ok && hermesToken) {
      pathaoPanelTokenCache.set(cacheKey, {
        accessToken: hermesToken,
        kind: "hermes_oauth",
        expiresAt: Date.now() + Math.max(120, hermesExpires - 120) * 1e3
      });
      return { accessToken: hermesToken, kind: "hermes_oauth" };
    }
    throw new Error(
      String(hermesJson.message || `Pathao OAuth token failed (HTTP ${hermesRes.status}).`)
    );
  })().finally(() => {
    if (inFlightTokenRequests.get(cacheKey) === work) {
      inFlightTokenRequests.delete(cacheKey);
    }
  });
  inFlightTokenRequests.set(cacheKey, work);
  return work;
}
function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const asNum = Number(headerVal.trim());
  if (Number.isFinite(asNum) && asNum > 0) {
    return Math.min(12e3, Math.round(asNum * 1e3));
  }
  return null;
}
async function queryPathaoUserSuccess(phone11, accessToken) {
  const res = await fetchWithTimeout("https://merchant.pathao.com/api/v1/user/success", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      Origin: "https://merchant.pathao.com",
      Referer: "https://merchant.pathao.com/"
    },
    body: JSON.stringify({ phone: phone11 })
  });
  const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, retryAfterMs, data };
}
async function lookupPathaoCustomerStats(phone11, creds) {
  if (!/^01[3-9]\d{8}$/.test(phone11)) {
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: "",
      riskLevel: "unknown",
      error: "Enter a valid 11-digit BD mobile number (01XXXXXXXXX)."
    };
  }
  if (!creds || !creds.username || !creds.password) {
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: "",
      riskLevel: "unknown",
      error: "Connect your Pathao account (with merchant email & password) in Courier APIs to check Pathao network history."
    };
  }
  if (creds.environment === "sandbox") {
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: "",
      riskLevel: "unknown",
      error: "Pathao sandbox accounts do not provide live customer rating history. Switch to Production in Courier APIs."
    };
  }
  const accountKey = creds.username.trim().toLowerCase();
  const statsCacheKey = `${accountKey}::${phone11}`;
  const cached = getCachedPathaoStats(statsCacheKey);
  if (cached) {
    return cached;
  }
  const existingInFlight = inFlightPhoneStatsRequests.get(statsCacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }
  const work = enqueueAccountLookup(accountKey, async () => {
    const cachedAfterWait = getCachedPathaoStats(statsCacheKey);
    if (cachedAfterWait) {
      return cachedAfterWait;
    }
    const attempts = creds.clientId && creds.clientSecret ? ["merchant_panel", "hermes_oauth"] : ["merchant_panel"];
    let lastError = "Unable to retrieve Pathao customer rating.";
    let wasRateLimited = false;
    for (const kind of attempts) {
      try {
        let auth = await getPathaoPanelToken(creds, kind, false);
        let resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
        if (resp.status === 401 || resp.status === 400) {
          auth = await getPathaoPanelToken(creds, kind, true);
          resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
        }
        let retryAttempt = 0;
        while (resp.status === 429 && retryAttempt < 2) {
          wasRateLimited = true;
          const waitMs = Math.min(8e3, resp.retryAfterMs ?? 2500 * (retryAttempt + 1));
          accountCooldownUntil.set(accountKey, Date.now() + waitMs);
          await sleep(waitMs);
          accountLastRequestAt.set(accountKey, Date.now());
          resp = await queryPathaoUserSuccess(phone11, auth.accessToken);
          retryAttempt += 1;
        }
        if (resp.ok) {
          const parsed = parsePathaoUserSuccessPayload(resp.data);
          setCachedPathaoStats(statsCacheKey, parsed);
          return parsed;
        }
        if (resp.status === 429) {
          wasRateLimited = true;
          accountCooldownUntil.set(accountKey, Date.now() + 4500);
          lastError = "Pathao rate limit reached (Too Many Requests). Please wait a few seconds and retry.";
          break;
        }
        const msg = String(resp.data.message || `Pathao returned HTTP ${resp.status}`);
        lastError = msg;
      } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
      }
    }
    return {
      available: false,
      processed: 0,
      delivered: 0,
      returned: 0,
      successRate: null,
      customerRating: "",
      riskLevel: "unknown",
      error: lastError,
      ...wasRateLimited ? { rateLimited: true } : {}
    };
  }).finally(() => {
    if (inFlightPhoneStatsRequests.get(statsCacheKey) === work) {
      inFlightPhoneStatsRequests.delete(statsCacheKey);
    }
  });
  inFlightPhoneStatsRequests.set(statsCacheKey, work);
  return work;
}
async function lookupPathaoConsignmentPortalDetail(consignmentId, creds, options) {
  const cleanId = String(consignmentId || "").trim();
  if (!cleanId || !creds || !creds.username || !creds.password) {
    return null;
  }
  if (creds.environment === "sandbox") {
    return null;
  }
  const { parsePathaoOrderBillingPayload: parsePathaoOrderBillingPayload2 } = await Promise.resolve().then(() => (init_pathaoStatus(), pathaoStatus_exports));
  const accountKey = creds.username.trim().toLowerCase();
  return enqueueAccountLookup(accountKey, async () => {
    try {
      let auth = await getPathaoPanelToken(
        creds,
        "merchant_panel",
        Boolean(options?.forceRefresh)
      );
      const queryPortalUrl = async (url, token) => {
        const res = await fetchWithTimeout(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
            Origin: "https://merchant.pathao.com",
            Referer: "https://merchant.pathao.com/"
          }
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
      };
      const candidateUrls = [
        `https://merchant.pathao.com/api/v1/orders/${encodeURIComponent(cleanId)}`,
        `https://merchant.pathao.com/api/v1/orders/${encodeURIComponent(cleanId)}/details`,
        `https://merchant.pathao.com/api/v1/orders?search=${encodeURIComponent(cleanId)}`
      ];
      let bestParsed = null;
      for (const url of candidateUrls) {
        let resp = await queryPortalUrl(url, auth.accessToken);
        if (resp.status === 401) {
          auth = await getPathaoPanelToken(creds, "merchant_panel", true);
          resp = await queryPortalUrl(url, auth.accessToken);
        }
        if (!resp.ok) continue;
        let payloadForParse = resp.data;
        const innerData = resp.data?.data;
        const searchRows = Array.isArray(innerData) ? innerData : innerData && typeof innerData === "object" && Array.isArray(innerData.data) ? innerData.data : null;
        if (searchRows && searchRows.length > 0) {
          const matchedRow = searchRows.find((row) => {
            if (!row || typeof row !== "object") return false;
            const cid = String(row.consignment_id || "").trim();
            return cid.toLowerCase() === cleanId.toLowerCase();
          });
          payloadForParse = matchedRow || searchRows[0];
        }
        const parsed = parsePathaoOrderBillingPayload2(payloadForParse, cleanId);
        if (!bestParsed || parsed.hasBillingBreakdown && !bestParsed.hasBillingBreakdown || parsed.totalFee > bestParsed.totalFee && parsed.hasBillingBreakdown) {
          bestParsed = parsed;
        }
        if (bestParsed.hasBillingBreakdown && bestParsed.deliveryFee > 0) {
          break;
        }
      }
      return bestParsed;
    } catch {
      return null;
    }
  });
}

// server/routes.ts
import crypto5 from "node:crypto";
import express from "express";
import { z as z2 } from "zod";

// src/lib/receiptSizing.ts
var FONT_SCALE_MIN = 75;
var FONT_SCALE_MAX = 185;
var LOGO_SCALE_MIN = 60;
var LOGO_SCALE_MAX = 180;
function isValidFontSizeValue(val) {
  const clean = String(val || "").trim().toLowerCase();
  if (clean === "sm" || clean === "md" || clean === "lg" || clean === "xl") {
    return true;
  }
  if (/^\d{2,3}$/.test(clean)) {
    const num = Number(clean);
    return num >= FONT_SCALE_MIN && num <= FONT_SCALE_MAX;
  }
  return false;
}
function isValidLogoSizeValue(val) {
  const clean = String(val || "").trim().toLowerCase();
  if (clean === "sm" || clean === "md" || clean === "lg" || clean === "xl") {
    return true;
  }
  if (/^\d{2,3}$/.test(clean)) {
    const num = Number(clean);
    return num >= LOGO_SCALE_MIN && num <= LOGO_SCALE_MAX;
  }
  return false;
}

// src/db/ledger.ts
import crypto4 from "node:crypto";
import { and, desc, eq as eq2 } from "drizzle-orm";
var BUSINESS_EXPENSE_CATEGORIES = {
  facebook_ads: "Facebook & Meta Ads",
  marketing_promo: "Marketing & Influencers",
  photoshoot_model: "Photoshoot & Model Costs",
  operations_packaging: "Packaging & Courier",
  raw_materials: "Raw Materials & Stock",
  rent_utilities: "Rent & Office Utilities"
};
var PERSONAL_EXPENSE_CATEGORIES = {
  groceries_bazaar: "Groceries & Bazaar",
  bills_utilities: "Bills & Utilities",
  transportation: "Transportation & CNG/Uber",
  personal_shopping: "Personal Shopping",
  family_health: "Family & Healthcare",
  dining_out: "Dining & Tea/Coffee"
};
function generateServerId(prefix) {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 14) || "id";
  return `${cleanPrefix}_${Date.now()}_${crypto4.randomBytes(4).toString("hex")}`;
}
function wrapDbError(label, error) {
  console.error(`Database query failed (${label}):`, error);
  throw new Error("Database query failed. Please try again later.", { cause: error });
}
async function appendActivityLogInDb(entry) {
  try {
    const id = generateServerId("log");
    await db.insert(activityLogs).values({
      id,
      userId: entry.userId,
      actorEmail: (entry.actorEmail || "user@ektally.local").slice(0, 254),
      businessId: (entry.mode === "business" ? entry.businessId || "" : "").slice(0, 128),
      mode: entry.mode,
      action: entry.action,
      summary: entry.summary.trim().slice(0, 240) || "Updated record",
      entityType: entry.entityType,
      entityId: entry.entityId,
      amount: Math.max(0, Math.min(999999999, Math.round((Number(entry.amount) || 0) * 100) / 100)),
      currency: entry.currency,
      createdAt: /* @__PURE__ */ new Date()
    });
    return await listActivityLogsInDb(entry.userId);
  } catch (error) {
    wrapDbError("appendActivityLogInDb", error);
  }
}
async function listActivityLogsInDb(uid) {
  try {
    return await db.select().from(activityLogs).where(eq2(activityLogs.userId, uid)).orderBy(desc(activityLogs.createdAt)).limit(200);
  } catch (error) {
    wrapDbError("listActivityLogsInDb", error);
  }
}
async function ensureWorkspaceDefaultsInDb(user, defaults) {
  try {
    const now = /* @__PURE__ */ new Date();
    const existingSettingsRows = await db.select().from(userSettings).where(eq2(userSettings.userId, user.uid)).limit(1);
    let settingsRow = existingSettingsRows[0];
    if (!settingsRow) {
      const bizName = (defaults?.businessName?.trim() || "EkTally").slice(0, 140);
      const ownerName = (defaults?.ownerName?.trim() || user.displayName?.trim() || user.email.split("@")[0] || "Owner").slice(0, 120);
      const inserted = await db.insert(userSettings).values({
        id: user.uid,
        userId: user.uid,
        businessName: bizName,
        ownerName,
        currencyCode: "BDT",
        currencySymbol: "\u09F3",
        lowStockThreshold: 5,
        usdToBdtRate: 120,
        personalMonthlyBudget: 35e3,
        address: "Dhaka, Bangladesh",
        phone: "",
        businessesCleared: false,
        categoriesSeeded: false,
        createdAt: now,
        updatedAt: now
      }).onConflictDoNothing().returning();
      settingsRow = inserted[0] || (await db.select().from(userSettings).where(eq2(userSettings.userId, user.uid)).limit(1))[0];
    }
    const existingBusinesses = await db.select().from(businesses).where(eq2(businesses.userId, user.uid));
    if (existingBusinesses.length === 0 && !settingsRow.businessesCleared) {
      const bizName = (defaults?.businessName?.trim() || settingsRow.businessName?.trim() || "EkTally").slice(0, 140);
      await db.insert(businesses).values({
        id: `biz_default_${user.uid}`.slice(0, 128),
        userId: user.uid,
        name: bizName,
        isDefault: true,
        createdAt: now,
        updatedAt: now
      }).onConflictDoNothing();
    }
    if (!settingsRow.categoriesSeeded) {
      const existingCats = await db.select().from(expenseCategories).where(eq2(expenseCategories.userId, user.uid));
      const existingKeys = new Set(existingCats.map((c) => `${c.mode}:${c.key}`));
      const toInsert = [];
      for (const [key, label] of Object.entries(BUSINESS_EXPENSE_CATEGORIES)) {
        if (existingKeys.has(`business:${key}`)) continue;
        toInsert.push({
          id: `${user.uid}_business_${key}`.slice(0, 128),
          userId: user.uid,
          mode: "business",
          key,
          label,
          photoUrl: "",
          quantity: 0,
          unitPrice: 0,
          createdAt: now,
          updatedAt: now
        });
      }
      for (const [key, label] of Object.entries(PERSONAL_EXPENSE_CATEGORIES)) {
        if (existingKeys.has(`personal:${key}`)) continue;
        toInsert.push({
          id: `${user.uid}_personal_${key}`.slice(0, 128),
          userId: user.uid,
          mode: "personal",
          key,
          label,
          photoUrl: "",
          quantity: 0,
          unitPrice: 0,
          createdAt: now,
          updatedAt: now
        });
      }
      if (toInsert.length > 0) {
        await db.insert(expenseCategories).values(toInsert).onConflictDoNothing();
      }
      await db.update(userSettings).set({ categoriesSeeded: true, updatedAt: now }).where(eq2(userSettings.userId, user.uid));
    }
    return await getWorkspaceSnapshotInDb(user.uid);
  } catch (error) {
    wrapDbError("ensureWorkspaceDefaultsInDb", error);
  }
}
function sanitizeCourierIntegrationRow(row) {
  const secretSource = row.apiKey || row.clientSecret || row.password || "";
  const tail = secretSource.length >= 4 ? `\u2022\u2022\u2022\u2022${secretSource.slice(-4)}` : secretSource ? "\u2022\u2022\u2022\u2022" : "";
  return {
    id: row.id,
    userId: row.userId,
    businessId: row.businessId,
    provider: row.provider,
    label: row.label,
    isDefault: row.isDefault,
    isActive: row.isActive,
    environment: row.environment,
    baseUrl: row.baseUrl,
    merchantId: row.merchantId,
    storeId: row.storeId,
    storeName: row.storeName,
    clientId: row.clientId,
    username: row.username,
    hasClientSecret: Boolean(row.clientSecret),
    hasPassword: Boolean(row.password),
    hasApiKey: Boolean(row.apiKey),
    hasApiSecret: Boolean(row.apiSecret),
    maskedKeyTail: tail,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
function sanitizeWebsiteIntegrationRow(row) {
  return {
    id: row.id,
    userId: row.userId,
    businessId: row.businessId,
    name: row.name,
    platform: row.platform,
    websiteUrl: row.websiteUrl,
    webhookTokenPreview: row.webhookTokenPreview,
    autoApprove: row.autoApprove,
    isActive: row.isActive,
    orderCount: row.orderCount,
    lastOrderAt: row.lastOrderAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
async function getWorkspaceSnapshotInDb(uid) {
  try {
    const [
      userRows,
      settingsRows,
      templateRows,
      bizRows,
      catRows,
      expRows,
      prodRows,
      stockLogRows,
      custRows,
      partnerRows,
      loanRows,
      parcelRows,
      courierRows,
      receiptRows,
      websiteRows,
      logRows
    ] = await Promise.all([
      db.select().from(users).where(eq2(users.uid, uid)).limit(1),
      db.select().from(userSettings).where(eq2(userSettings.userId, uid)).limit(1),
      db.select().from(receiptTemplates).where(eq2(receiptTemplates.userId, uid)).limit(1),
      db.select().from(businesses).where(eq2(businesses.userId, uid)),
      db.select().from(expenseCategories).where(eq2(expenseCategories.userId, uid)),
      db.select().from(expenses).where(eq2(expenses.userId, uid)),
      db.select().from(products).where(eq2(products.userId, uid)),
      db.select().from(productStockLogs).where(eq2(productStockLogs.userId, uid)).orderBy(desc(productStockLogs.createdAt)).limit(300),
      db.select().from(customers).where(eq2(customers.userId, uid)),
      db.select().from(businessPartners).where(eq2(businessPartners.userId, uid)),
      db.select().from(personalLoans).where(eq2(personalLoans.userId, uid)),
      db.select().from(pathaoParcels).where(eq2(pathaoParcels.userId, uid)),
      db.select().from(courierIntegrations).where(eq2(courierIntegrations.userId, uid)),
      db.select().from(customerReceipts).where(eq2(customerReceipts.userId, uid)),
      db.select().from(websiteIntegrations).where(eq2(websiteIntegrations.userId, uid)),
      db.select().from(activityLogs).where(eq2(activityLogs.userId, uid)).orderBy(desc(activityLogs.createdAt)).limit(200)
    ]);
    const userRow = userRows[0];
    const profile = userRow ? {
      id: userRow.uid,
      userId: userRow.uid,
      displayName: userRow.displayName,
      photoUrl: userRow.photoUrl,
      createdAt: userRow.createdAt,
      updatedAt: userRow.updatedAt
    } : null;
    return {
      settings: settingsRows[0] ?? null,
      profile,
      receiptTemplate: templateRows[0] ?? null,
      businesses: bizRows,
      expenseCategories: catRows,
      expenses: expRows,
      products: prodRows,
      productStockLogs: stockLogRows,
      customers: custRows,
      businessPartners: partnerRows,
      personalLoans: loanRows,
      pathaoParcels: parcelRows,
      courierIntegrations: courierRows.map(sanitizeCourierIntegrationRow),
      customerReceipts: receiptRows,
      websiteIntegrations: websiteRows.map(sanitizeWebsiteIntegrationRow),
      activityLogs: logRows
    };
  } catch (error) {
    wrapDbError("getWorkspaceSnapshotInDb", error);
  }
}
async function listBusinessesInDb(uid) {
  try {
    return await db.select().from(businesses).where(eq2(businesses.userId, uid));
  } catch (error) {
    wrapDbError("listBusinessesInDb", error);
  }
}
async function createBusinessInDb(uid, name) {
  try {
    const cleanName = name.trim().slice(0, 140);
    const existingList = await db.select().from(businesses).where(eq2(businesses.userId, uid));
    if (existingList.some((b) => b.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      const err = new Error("A business with this name already exists.");
      err.status = 409;
      throw err;
    }
    const now = /* @__PURE__ */ new Date();
    const [created] = await db.insert(businesses).values({
      id: generateServerId("biz"),
      userId: uid,
      name: cleanName,
      isDefault: existingList.length === 0,
      createdAt: now,
      updatedAt: now
    }).returning();
    const [settingsRow] = await db.select().from(userSettings).where(eq2(userSettings.userId, uid)).limit(1);
    let updatedSettings = settingsRow ?? null;
    if (settingsRow?.businessesCleared) {
      const [s] = await db.update(userSettings).set({ businessName: cleanName, businessesCleared: false, updatedAt: now }).where(eq2(userSettings.userId, uid)).returning();
      updatedSettings = s ?? updatedSettings;
    }
    const nextBusinesses = await listBusinessesInDb(uid);
    return { created, businesses: nextBusinesses, settings: updatedSettings };
  } catch (error) {
    if (error?.status) throw error;
    wrapDbError("createBusinessInDb", error);
  }
}
async function renameBusinessInDb(uid, bizId, name) {
  try {
    const cleanName = name.trim().slice(0, 140);
    const existingList = await db.select().from(businesses).where(eq2(businesses.userId, uid));
    const target = existingList.find((b) => b.id === bizId);
    if (!target) {
      const err = new Error("Business not found.");
      err.status = 404;
      throw err;
    }
    if (existingList.some(
      (b) => b.id !== bizId && b.name.trim().toLowerCase() === cleanName.toLowerCase()
    )) {
      const err = new Error("A business with this name already exists.");
      err.status = 409;
      throw err;
    }
    const now = /* @__PURE__ */ new Date();
    await db.update(businesses).set({ name: cleanName, updatedAt: now }).where(and(eq2(businesses.id, bizId), eq2(businesses.userId, uid)));
    if (target.isDefault) {
      await db.update(userSettings).set({ businessName: cleanName, updatedAt: now }).where(eq2(userSettings.userId, uid));
    }
    const [nextBusinesses, settingsRows] = await Promise.all([
      listBusinessesInDb(uid),
      db.select().from(userSettings).where(eq2(userSettings.userId, uid)).limit(1)
    ]);
    return { businesses: nextBusinesses, settings: settingsRows[0] ?? null };
  } catch (error) {
    if (error?.status) throw error;
    wrapDbError("renameBusinessInDb", error);
  }
}
async function deleteBusinessInDb(uid, bizId) {
  try {
    const existingList = await db.select().from(businesses).where(eq2(businesses.userId, uid));
    const target = existingList.find((b) => b.id === bizId);
    if (!target) {
      const [settingsRows] = await Promise.all([
        db.select().from(userSettings).where(eq2(userSettings.userId, uid)).limit(1)
      ]);
      return { businesses: existingList, settings: settingsRows[0] ?? null };
    }
    const now = /* @__PURE__ */ new Date();
    await db.delete(businesses).where(and(eq2(businesses.id, bizId), eq2(businesses.userId, uid)));
    const remaining = await listBusinessesInDb(uid);
    const nextName = (remaining[0]?.name || "EkTally").trim().slice(0, 140) || "EkTally";
    const [settingsRow] = await db.select().from(userSettings).where(eq2(userSettings.userId, uid)).limit(1);
    let nextSettings = settingsRow ?? null;
    if (settingsRow && (target.isDefault || settingsRow.businessName === target.name || remaining.length === 0)) {
      const [updated] = await db.update(userSettings).set({
        businessName: nextName,
        businessesCleared: remaining.length === 0,
        updatedAt: now
      }).where(eq2(userSettings.userId, uid)).returning();
      nextSettings = updated ?? nextSettings;
    } else if (remaining.length === 0) {
      await db.update(userSettings).set({ businessesCleared: true, updatedAt: now }).where(eq2(userSettings.userId, uid));
    }
    return { businesses: remaining, settings: nextSettings };
  } catch (error) {
    wrapDbError("deleteBusinessInDb", error);
  }
}
async function listExpenseCategoriesInDb(uid) {
  try {
    return await db.select().from(expenseCategories).where(eq2(expenseCategories.userId, uid));
  } catch (error) {
    wrapDbError("listExpenseCategoriesInDb", error);
  }
}
async function createExpenseCategoryInDb(input) {
  try {
    const now = /* @__PURE__ */ new Date();
    const [category] = await db.insert(expenseCategories).values({
      id: generateServerId("cat"),
      userId: input.uid,
      mode: input.mode,
      key: input.key,
      label: input.label,
      photoUrl: input.photoUrl,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      createdAt: now,
      updatedAt: now
    }).returning();
    await db.update(userSettings).set({ categoriesSeeded: true, updatedAt: now }).where(eq2(userSettings.userId, input.uid));
    const all = await listExpenseCategoriesInDb(input.uid);
    return { category, expenseCategories: all };
  } catch (error) {
    wrapDbError("createExpenseCategoryInDb", error);
  }
}
async function updateExpenseCategoryInDb(uid, catId, updates) {
  try {
    await db.update(expenseCategories).set({
      ...updates.label !== void 0 ? { label: updates.label } : {},
      ...updates.photoUrl !== void 0 ? { photoUrl: updates.photoUrl } : {},
      ...updates.quantity !== void 0 ? { quantity: updates.quantity } : {},
      ...updates.unitPrice !== void 0 ? { unitPrice: updates.unitPrice } : {},
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and(eq2(expenseCategories.id, catId), eq2(expenseCategories.userId, uid)));
    return await listExpenseCategoriesInDb(uid);
  } catch (error) {
    wrapDbError("updateExpenseCategoryInDb", error);
  }
}
async function deleteExpenseCategoryInDb(uid, catId) {
  try {
    await db.delete(expenseCategories).where(and(eq2(expenseCategories.id, catId), eq2(expenseCategories.userId, uid)));
    return await listExpenseCategoriesInDb(uid);
  } catch (error) {
    wrapDbError("deleteExpenseCategoryInDb", error);
  }
}
async function restoreDefaultExpenseCategoriesInDb(uid, mode) {
  try {
    const defaults = mode === "business" ? BUSINESS_EXPENSE_CATEGORIES : PERSONAL_EXPENSE_CATEGORIES;
    const existing = await db.select().from(expenseCategories).where(and(eq2(expenseCategories.userId, uid), eq2(expenseCategories.mode, mode)));
    const existingKeys = new Set(existing.map((c) => c.key));
    const now = /* @__PURE__ */ new Date();
    const toInsert = [];
    for (const [key, label] of Object.entries(defaults)) {
      if (existingKeys.has(key)) continue;
      toInsert.push({
        id: `${uid}_${mode}_${key}`.slice(0, 128),
        userId: uid,
        mode,
        key,
        label,
        photoUrl: "",
        quantity: 0,
        unitPrice: 0,
        createdAt: now,
        updatedAt: now
      });
    }
    if (toInsert.length > 0) {
      await db.insert(expenseCategories).values(toInsert).onConflictDoNothing();
    }
    await db.update(userSettings).set({ categoriesSeeded: true, updatedAt: now }).where(eq2(userSettings.userId, uid));
    return await listExpenseCategoriesInDb(uid);
  } catch (error) {
    wrapDbError("restoreDefaultExpenseCategoriesInDb", error);
  }
}
async function listExpensesInDb(uid) {
  try {
    return await db.select().from(expenses).where(eq2(expenses.userId, uid));
  } catch (error) {
    wrapDbError("listExpensesInDb", error);
  }
}
async function getExpenseByIdInDb(uid, expenseId) {
  try {
    const rows = await db.select().from(expenses).where(and(eq2(expenses.id, expenseId), eq2(expenses.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getExpenseByIdInDb", error);
  }
}
async function listExpenseReceiptsInDb(uid, expenseId) {
  try {
    return await db.select().from(expenseReceipts).where(and(eq2(expenseReceipts.expenseId, expenseId), eq2(expenseReceipts.userId, uid)));
  } catch (error) {
    wrapDbError("listExpenseReceiptsInDb", error);
  }
}
async function upsertExpenseWithReceiptsInDb(input) {
  try {
    const { expenseRow, isUpdate, newReceipts, removedReceiptIds } = input;
    if (isUpdate) {
      await db.update(expenses).set({ ...expenseRow, createdAt: void 0 }).where(and(eq2(expenses.id, expenseRow.id), eq2(expenses.userId, expenseRow.userId)));
    } else {
      await db.insert(expenses).values(expenseRow);
    }
    for (const rid of removedReceiptIds) {
      await db.delete(expenseReceipts).where(and(eq2(expenseReceipts.id, rid), eq2(expenseReceipts.userId, expenseRow.userId)));
    }
    if (newReceipts.length > 0) {
      await db.insert(expenseReceipts).values(newReceipts);
    }
    return await listExpensesInDb(expenseRow.userId);
  } catch (error) {
    wrapDbError("upsertExpenseWithReceiptsInDb", error);
  }
}
async function updateExpensePaymentInDb(uid, expenseId, payment) {
  try {
    await db.update(expenses).set({
      paidAmount: payment.paidAmount,
      dueAmount: payment.dueAmount,
      paymentStatus: payment.paymentStatus,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and(eq2(expenses.id, expenseId), eq2(expenses.userId, uid)));
    return await listExpensesInDb(uid);
  } catch (error) {
    wrapDbError("updateExpensePaymentInDb", error);
  }
}
async function deleteExpenseInDb(uid, expenseId) {
  try {
    await db.delete(expenses).where(and(eq2(expenses.id, expenseId), eq2(expenses.userId, uid)));
    return await listExpensesInDb(uid);
  } catch (error) {
    wrapDbError("deleteExpenseInDb", error);
  }
}
async function listProductsInDb(uid) {
  try {
    return await db.select().from(products).where(eq2(products.userId, uid));
  } catch (error) {
    wrapDbError("listProductsInDb", error);
  }
}
async function getProductByIdInDb(uid, productId) {
  try {
    const rows = await db.select().from(products).where(and(eq2(products.id, productId), eq2(products.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getProductByIdInDb", error);
  }
}
async function listProductPhotosInDb(uid, productId) {
  try {
    return await db.select().from(productPhotos).where(and(eq2(productPhotos.productId, productId), eq2(productPhotos.userId, uid)));
  } catch (error) {
    wrapDbError("listProductPhotosInDb", error);
  }
}
async function upsertProductWithPhotosInDb(input) {
  try {
    const { productRow, isUpdate, newPhotos, captionUpdates, removedPhotoIds } = input;
    if (isUpdate) {
      await db.update(products).set({ ...productRow, createdAt: void 0 }).where(and(eq2(products.id, productRow.id), eq2(products.userId, productRow.userId)));
    } else {
      await db.insert(products).values(productRow);
    }
    for (const pid of removedPhotoIds) {
      await db.delete(productPhotos).where(and(eq2(productPhotos.id, pid), eq2(productPhotos.userId, productRow.userId)));
    }
    for (const upd of captionUpdates) {
      await db.update(productPhotos).set({ caption: upd.caption, updatedAt: /* @__PURE__ */ new Date() }).where(and(eq2(productPhotos.id, upd.id), eq2(productPhotos.userId, productRow.userId)));
    }
    if (newPhotos.length > 0) {
      await db.insert(productPhotos).values(newPhotos);
    }
    return await listProductsInDb(productRow.userId);
  } catch (error) {
    wrapDbError("upsertProductWithPhotosInDb", error);
  }
}
async function listProductStockLogsInDb(uid) {
  try {
    return await db.select().from(productStockLogs).where(eq2(productStockLogs.userId, uid)).orderBy(desc(productStockLogs.createdAt)).limit(300);
  } catch (error) {
    wrapDbError("listProductStockLogsInDb", error);
  }
}
async function appendProductStockLogInDb(entry) {
  try {
    const id = generateServerId("stkl");
    await db.insert(productStockLogs).values({
      id,
      userId: entry.userId,
      businessId: (entry.businessId || "").slice(0, 128),
      productId: entry.productId,
      productName: entry.productName.slice(0, 200),
      sku: (entry.sku || "").slice(0, 60),
      variantColor: (entry.variantColor || "").slice(0, 60),
      variantSize: (entry.variantSize || "").slice(0, 32),
      changeType: entry.changeType,
      quantityDelta: Math.round(entry.quantityDelta),
      previousQty: Math.max(0, Math.round(entry.previousQty)),
      newQty: Math.max(0, Math.round(entry.newQty)),
      unitCost: Math.max(0, Math.round((Number(entry.unitCost) || 0) * 100) / 100),
      date: entry.date.slice(0, 10),
      referenceId: (entry.referenceId || "").slice(0, 128),
      notes: (entry.notes || "").slice(0, 400),
      createdAt: /* @__PURE__ */ new Date()
    });
    return id;
  } catch (error) {
    wrapDbError("appendProductStockLogInDb", error);
  }
}
function sumVariantsStock(variants) {
  return variants.reduce((sum, v) => {
    if (Array.isArray(v.sizes) && v.sizes.length > 0) {
      return sum + v.sizes.reduce((s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)), 0);
    }
    return sum + Math.max(0, Math.round(Number(v.quantity) || 0));
  }, 0);
}
async function adjustProductStockInDb(uid, productId, stockQty, dateStr) {
  try {
    const existing = await getProductByIdInDb(uid, productId);
    const prevQty = Number(existing?.stockQty) || 0;
    const nextQty = Math.max(0, Math.round(stockQty));
    await db.update(products).set({ stockQty: nextQty, updatedAt: /* @__PURE__ */ new Date() }).where(and(eq2(products.id, productId), eq2(products.userId, uid)));
    if (existing && nextQty !== prevQty) {
      await appendProductStockLogInDb({
        userId: uid,
        businessId: existing.businessId || "",
        productId,
        productName: existing.name,
        sku: existing.sku,
        changeType: "manual_adjust",
        quantityDelta: nextQty - prevQty,
        previousQty: prevQty,
        newQty: nextQty,
        unitCost: Number(existing.purchaseCost) || 0,
        date: (dateStr || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)).slice(0, 10),
        notes: "Manual stock adjustment"
      });
    }
    const [nextProducts, nextStockLogs] = await Promise.all([
      listProductsInDb(uid),
      listProductStockLogsInDb(uid)
    ]);
    return { products: nextProducts, productStockLogs: nextStockLogs };
  } catch (error) {
    wrapDbError("adjustProductStockInDb", error);
  }
}
async function restockProductInDb(uid, productId, input) {
  try {
    const existing = await getProductByIdInDb(uid, productId);
    if (!existing) {
      return null;
    }
    const qtyAdd = Math.max(1, Math.round(input.quantityAdded));
    const prevTotal = Math.max(0, Number(existing.stockQty) || 0);
    const variants = Array.isArray(existing.variants) ? JSON.parse(JSON.stringify(existing.variants)) : [];
    const targetColor = (input.variantColor || "").trim();
    const targetSize = (input.variantSize || "").trim();
    let nextTotal = prevTotal + qtyAdd;
    if (variants.length > 0 && targetColor) {
      let colorVariant = variants.find(
        (v) => v.color.trim().toLowerCase() === targetColor.toLowerCase()
      );
      if (!colorVariant) {
        colorVariant = { color: targetColor, sizes: [], quantity: 0 };
        variants.push(colorVariant);
      }
      if (targetSize) {
        if (!Array.isArray(colorVariant.sizes)) colorVariant.sizes = [];
        const sizeObj = colorVariant.sizes.find(
          (s) => s.size.trim().toLowerCase() === targetSize.toLowerCase()
        );
        if (sizeObj) {
          sizeObj.quantity = Math.max(0, Math.round(Number(sizeObj.quantity) || 0)) + qtyAdd;
        } else {
          colorVariant.sizes.push({ size: targetSize, quantity: qtyAdd });
        }
        colorVariant.quantity = colorVariant.sizes.reduce(
          (s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)),
          0
        );
      } else {
        colorVariant.quantity = Math.max(0, Math.round(Number(colorVariant.quantity) || 0)) + qtyAdd;
      }
      nextTotal = sumVariantsStock(variants);
    }
    const nextPurchaseCost = input.unitCost !== void 0 && input.unitCost >= 0 ? Math.round(input.unitCost * 100) / 100 : Number(existing.purchaseCost) || 0;
    await db.update(products).set({
      stockQty: nextTotal,
      variants,
      purchaseCost: nextPurchaseCost,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and(eq2(products.id, productId), eq2(products.userId, uid)));
    const stockLogId = await appendProductStockLogInDb({
      userId: uid,
      businessId: existing.businessId || "",
      productId,
      productName: existing.name,
      sku: existing.sku,
      variantColor: targetColor,
      variantSize: targetSize,
      changeType: "restock",
      quantityDelta: qtyAdd,
      previousQty: prevTotal,
      newQty: nextTotal,
      unitCost: nextPurchaseCost,
      date: input.date.slice(0, 10),
      notes: input.notes || "Restocked inventory"
    });
    const [nextProducts, nextStockLogs] = await Promise.all([
      listProductsInDb(uid),
      listProductStockLogsInDb(uid)
    ]);
    return {
      product: { ...existing, stockQty: nextTotal, purchaseCost: nextPurchaseCost },
      stockLogId,
      products: nextProducts,
      productStockLogs: nextStockLogs
    };
  } catch (error) {
    wrapDbError("restockProductInDb", error);
  }
}
async function reconcileCustomerOrderInventoryInDb(input) {
  try {
    const NON_STOCK_STATUSES = /* @__PURE__ */ new Set(["paid_return", "unpaid_return", "rejected", "no_call"]);
    const normalizedStatus = String(input.orderStatus || "pending").trim().toLowerCase();
    const shouldHoldStock = !NON_STOCK_STATUSES.has(normalizedStatus);
    const makeKey = (productId, color = "", size = "") => `${productId}::${color.trim().toLowerCase()}::${size.trim().toLowerCase()}`;
    const desiredMap = /* @__PURE__ */ new Map();
    if (shouldHoldStock) {
      for (const item of input.orderItems) {
        const pid = String(item.productId || "").trim();
        const qty = Math.max(0, Math.round(Number(item.quantity) || 0));
        if (!pid || qty <= 0) continue;
        const color = String(item.productColor || "").trim();
        const size = String(item.productSize || "").trim();
        const key = makeKey(pid, color, size);
        const existing = desiredMap.get(key);
        if (existing) {
          existing.quantity += qty;
        } else {
          desiredMap.set(key, {
            productId: pid,
            productColor: color,
            productSize: size,
            quantity: qty
          });
        }
      }
    }
    const oldMap = /* @__PURE__ */ new Map();
    for (const oldItem of Array.isArray(input.oldDeducted) ? input.oldDeducted : []) {
      const pid = String(oldItem.productId || "").trim();
      const qty = Math.max(0, Math.round(Number(oldItem.quantity) || 0));
      if (!pid || qty <= 0) continue;
      const color = String(oldItem.productColor || "").trim();
      const size = String(oldItem.productSize || "").trim();
      const key = makeKey(pid, color, size);
      const existing = oldMap.get(key);
      if (existing) {
        existing.quantity += qty;
      } else {
        oldMap.set(key, {
          productId: pid,
          productColor: color,
          productSize: size,
          quantity: qty
        });
      }
    }
    const allKeys = /* @__PURE__ */ new Set([...oldMap.keys(), ...desiredMap.keys()]);
    const actualDeducted = [];
    for (const key of allKeys) {
      const oldEntry = oldMap.get(key);
      const desiredEntry = desiredMap.get(key);
      const oldQty = oldEntry?.quantity || 0;
      const desiredQty = desiredEntry?.quantity || 0;
      const pid = (desiredEntry || oldEntry).productId;
      const color = (desiredEntry || oldEntry).productColor || "";
      const size = (desiredEntry || oldEntry).productSize || "";
      if (oldQty === desiredQty) {
        if (desiredQty > 0) {
          actualDeducted.push({ productId: pid, productColor: color, productSize: size, quantity: desiredQty });
        }
        continue;
      }
      const product = await getProductByIdInDb(input.uid, pid);
      if (!product) {
        continue;
      }
      const deltaStock = oldQty - desiredQty;
      const prevTotal = Math.max(0, Number(product.stockQty) || 0);
      const variants = Array.isArray(product.variants) ? JSON.parse(JSON.stringify(product.variants)) : [];
      let nextTotal = Math.max(0, prevTotal + deltaStock);
      if (variants.length > 0 && color) {
        const colorVar = variants.find(
          (v) => v.color.trim().toLowerCase() === color.toLowerCase()
        );
        if (colorVar) {
          if (size && Array.isArray(colorVar.sizes) && colorVar.sizes.length > 0) {
            const sizeObj = colorVar.sizes.find(
              (s) => s.size.trim().toLowerCase() === size.toLowerCase()
            );
            if (sizeObj) {
              sizeObj.quantity = Math.max(
                0,
                Math.round(Number(sizeObj.quantity) || 0) + deltaStock
              );
              colorVar.quantity = colorVar.sizes.reduce(
                (s, sz) => s + Math.max(0, Math.round(Number(sz.quantity) || 0)),
                0
              );
            }
          } else {
            colorVar.quantity = Math.max(
              0,
              Math.round(Number(colorVar.quantity) || 0) + deltaStock
            );
          }
          nextTotal = sumVariantsStock(variants);
        }
      }
      await db.update(products).set({
        stockQty: nextTotal,
        variants,
        updatedAt: /* @__PURE__ */ new Date()
      }).where(and(eq2(products.id, pid), eq2(products.userId, input.uid)));
      await appendProductStockLogInDb({
        userId: input.uid,
        businessId: input.businessId || product.businessId || "",
        productId: pid,
        productName: product.name,
        sku: product.sku,
        variantColor: color,
        variantSize: size,
        changeType: deltaStock < 0 ? "order_deduct" : "order_restore",
        quantityDelta: nextTotal - prevTotal,
        previousQty: prevTotal,
        newQty: nextTotal,
        unitCost: Number(product.purchaseCost) || 0,
        date: input.orderDate.slice(0, 10),
        referenceId: input.customerId,
        notes: deltaStock < 0 ? `Order stock deducted (${input.customerName})` : `Order stock restored (${input.customerName} \xB7 ${normalizedStatus})`
      });
      if (desiredQty > 0) {
        actualDeducted.push({
          productId: pid,
          productColor: color,
          productSize: size,
          quantity: desiredQty
        });
      }
    }
    const [nextProducts, nextStockLogs] = await Promise.all([
      listProductsInDb(input.uid),
      listProductStockLogsInDb(input.uid)
    ]);
    return {
      nextDeductedItems: actualDeducted,
      products: nextProducts,
      productStockLogs: nextStockLogs
    };
  } catch (error) {
    wrapDbError("reconcileCustomerOrderInventoryInDb", error);
  }
}
async function deleteProductInDb(uid, productId) {
  try {
    await db.delete(products).where(and(eq2(products.id, productId), eq2(products.userId, uid)));
    return await listProductsInDb(uid);
  } catch (error) {
    wrapDbError("deleteProductInDb", error);
  }
}
async function listCustomersInDb(uid) {
  try {
    return await db.select().from(customers).where(eq2(customers.userId, uid));
  } catch (error) {
    wrapDbError("listCustomersInDb", error);
  }
}
async function getCustomerByIdInDb(uid, customerId) {
  try {
    const rows = await db.select().from(customers).where(and(eq2(customers.id, customerId), eq2(customers.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getCustomerByIdInDb", error);
  }
}
async function upsertCustomerInDb(customerRow, isUpdate) {
  try {
    if (isUpdate) {
      await db.update(customers).set({ ...customerRow, createdAt: void 0 }).where(and(eq2(customers.id, customerRow.id), eq2(customers.userId, customerRow.userId)));
    } else {
      await db.insert(customers).values(customerRow);
    }
    return await listCustomersInDb(customerRow.userId);
  } catch (error) {
    wrapDbError("upsertCustomerInDb", error);
  }
}
async function updateCustomerFieldsInDb(uid, customerId, fields) {
  try {
    await db.update(customers).set({ ...fields, updatedAt: /* @__PURE__ */ new Date() }).where(and(eq2(customers.id, customerId), eq2(customers.userId, uid)));
    return await listCustomersInDb(uid);
  } catch (error) {
    wrapDbError("updateCustomerFieldsInDb", error);
  }
}
async function deleteCustomerInDb(uid, customerId) {
  try {
    await db.delete(customers).where(and(eq2(customers.id, customerId), eq2(customers.userId, uid)));
    return await listCustomersInDb(uid);
  } catch (error) {
    wrapDbError("deleteCustomerInDb", error);
  }
}
async function listPartnersInDb(uid) {
  try {
    return await db.select().from(businessPartners).where(eq2(businessPartners.userId, uid));
  } catch (error) {
    wrapDbError("listPartnersInDb", error);
  }
}
async function getPartnerByIdInDb(uid, partnerId) {
  try {
    const rows = await db.select().from(businessPartners).where(and(eq2(businessPartners.id, partnerId), eq2(businessPartners.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getPartnerByIdInDb", error);
  }
}
async function upsertPartnerInDb(row, isUpdate) {
  try {
    if (isUpdate) {
      await db.update(businessPartners).set({ ...row, createdAt: void 0 }).where(and(eq2(businessPartners.id, row.id), eq2(businessPartners.userId, row.userId)));
    } else {
      await db.insert(businessPartners).values(row);
    }
  } catch (error) {
    wrapDbError("upsertPartnerInDb", error);
  }
}
async function recomputePartnerSharesInDb(uid, businessId) {
  try {
    const all = await db.select().from(businessPartners).where(and(eq2(businessPartners.userId, uid), eq2(businessPartners.businessId, businessId || "")));
    if (all.length === 0) return [];
    const totalPaid = all.reduce((sum, p) => {
      const pPaid = Number(p.paidAmount) > 0 ? Number(p.paidAmount) : Math.max(0, (Number(p.investedAmount) || 0) - (Number(p.dueAmount) || 0));
      return sum + Math.max(0, pPaid);
    }, 0);
    const now = /* @__PURE__ */ new Date();
    for (const p of all) {
      const pPaid = Number(p.paidAmount) > 0 ? Number(p.paidAmount) : Math.max(0, (Number(p.investedAmount) || 0) - (Number(p.dueAmount) || 0));
      const share = totalPaid > 0 ? Math.round(pPaid / totalPaid * 1e4) / 100 : 0;
      await db.update(businessPartners).set({ sharePercent: share, paidAmount: Math.max(0, pPaid), updatedAt: now }).where(and(eq2(businessPartners.id, p.id), eq2(businessPartners.userId, uid)));
    }
    return await listPartnersInDb(uid);
  } catch (error) {
    wrapDbError("recomputePartnerSharesInDb", error);
  }
}
async function deletePartnerInDb(uid, partnerId) {
  try {
    const target = await getPartnerByIdInDb(uid, partnerId);
    await db.delete(businessPartners).where(and(eq2(businessPartners.id, partnerId), eq2(businessPartners.userId, uid)));
    if (target) {
      await recomputePartnerSharesInDb(uid, target.businessId || "");
    }
    return await listPartnersInDb(uid);
  } catch (error) {
    wrapDbError("deletePartnerInDb", error);
  }
}
async function listLoansInDb(uid) {
  try {
    return await db.select().from(personalLoans).where(eq2(personalLoans.userId, uid));
  } catch (error) {
    wrapDbError("listLoansInDb", error);
  }
}
async function getLoanByIdInDb(uid, loanId) {
  try {
    const rows = await db.select().from(personalLoans).where(and(eq2(personalLoans.id, loanId), eq2(personalLoans.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getLoanByIdInDb", error);
  }
}
async function upsertLoanInDb(row, isUpdate) {
  try {
    if (isUpdate) {
      await db.update(personalLoans).set({ ...row, createdAt: void 0 }).where(and(eq2(personalLoans.id, row.id), eq2(personalLoans.userId, row.userId)));
    } else {
      await db.insert(personalLoans).values(row);
    }
  } catch (error) {
    wrapDbError("upsertLoanInDb", error);
  }
}
async function deleteLoanInDb(uid, loanId) {
  try {
    await db.delete(personalLoans).where(and(eq2(personalLoans.id, loanId), eq2(personalLoans.userId, uid)));
    return await listLoansInDb(uid);
  } catch (error) {
    wrapDbError("deleteLoanInDb", error);
  }
}
async function listCourierIntegrationsInDb(uid) {
  try {
    const rows = await db.select().from(courierIntegrations).where(eq2(courierIntegrations.userId, uid));
    return rows.map(sanitizeCourierIntegrationRow);
  } catch (error) {
    wrapDbError("listCourierIntegrationsInDb", error);
  }
}
async function getCourierIntegrationRawInDb(uid, integrationId) {
  try {
    const rows = await db.select().from(courierIntegrations).where(and(eq2(courierIntegrations.id, integrationId), eq2(courierIntegrations.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getCourierIntegrationRawInDb", error);
  }
}
async function resolveActiveCourierIntegrationInDb(uid, opts) {
  try {
    const all = await db.select().from(courierIntegrations).where(eq2(courierIntegrations.userId, uid));
    if (all.length === 0) return null;
    if (opts.integrationId) {
      const exact = all.find((c) => c.id === opts.integrationId && c.isActive);
      if (exact) return exact;
    }
    const active = all.filter((c) => c.isActive);
    const candidates = opts.provider ? active.filter((c) => c.provider === opts.provider) : active;
    if (candidates.length === 0) return null;
    if (opts.businessId) {
      const bizDefault = candidates.find(
        (c) => c.businessId === opts.businessId && c.isDefault
      );
      if (bizDefault) return bizDefault;
      const bizAny = candidates.find((c) => c.businessId === opts.businessId);
      if (bizAny) return bizAny;
    }
    return candidates.find((c) => c.isDefault && !c.businessId) || candidates.find((c) => c.isDefault) || candidates[0] || null;
  } catch (error) {
    wrapDbError("resolveActiveCourierIntegrationInDb", error);
  }
}
async function upsertCourierIntegrationInDb(row, isUpdate) {
  try {
    if (row.isDefault) {
      await db.update(courierIntegrations).set({ isDefault: false, updatedAt: /* @__PURE__ */ new Date() }).where(
        and(
          eq2(courierIntegrations.userId, row.userId),
          eq2(courierIntegrations.businessId, row.businessId || "")
        )
      );
    }
    if (isUpdate) {
      await db.update(courierIntegrations).set({ ...row, createdAt: void 0 }).where(
        and(
          eq2(courierIntegrations.id, row.id),
          eq2(courierIntegrations.userId, row.userId)
        )
      );
    } else {
      await db.insert(courierIntegrations).values(row);
    }
    return await listCourierIntegrationsInDb(row.userId);
  } catch (error) {
    wrapDbError("upsertCourierIntegrationInDb", error);
  }
}
async function deleteCourierIntegrationInDb(uid, integrationId) {
  try {
    await db.delete(courierIntegrations).where(
      and(
        eq2(courierIntegrations.id, integrationId),
        eq2(courierIntegrations.userId, uid)
      )
    );
    return await listCourierIntegrationsInDb(uid);
  } catch (error) {
    wrapDbError("deleteCourierIntegrationInDb", error);
  }
}
async function listPathaoParcelsInDb(uid) {
  try {
    return await db.select().from(pathaoParcels).where(eq2(pathaoParcels.userId, uid));
  } catch (error) {
    wrapDbError("listPathaoParcelsInDb", error);
  }
}
async function getPathaoParcelByIdInDb(uid, parcelId) {
  try {
    const rows = await db.select().from(pathaoParcels).where(and(eq2(pathaoParcels.id, parcelId), eq2(pathaoParcels.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getPathaoParcelByIdInDb", error);
  }
}
async function upsertPathaoParcelInDb(row, isUpdate) {
  try {
    if (isUpdate) {
      await db.update(pathaoParcels).set({ ...row, createdAt: void 0 }).where(and(eq2(pathaoParcels.id, row.id), eq2(pathaoParcels.userId, row.userId)));
    } else {
      await db.insert(pathaoParcels).values(row);
    }
    return await listPathaoParcelsInDb(row.userId);
  } catch (error) {
    wrapDbError("upsertPathaoParcelInDb", error);
  }
}
async function updatePathaoParcelStatusInDb(uid, parcelId, orderStatus, deliveryFee) {
  try {
    const patch = {
      orderStatus,
      updatedAt: /* @__PURE__ */ new Date()
    };
    if (typeof deliveryFee === "number" && Number.isFinite(deliveryFee) && deliveryFee >= 0) {
      patch.deliveryFee = Math.round(deliveryFee * 100) / 100;
    }
    await db.update(pathaoParcels).set(patch).where(and(eq2(pathaoParcels.id, parcelId), eq2(pathaoParcels.userId, uid)));
    return await listPathaoParcelsInDb(uid);
  } catch (error) {
    wrapDbError("updatePathaoParcelStatusInDb", error);
  }
}
async function deletePathaoParcelInDb(uid, parcelId) {
  try {
    await db.delete(pathaoParcels).where(and(eq2(pathaoParcels.id, parcelId), eq2(pathaoParcels.userId, uid)));
    return await listPathaoParcelsInDb(uid);
  } catch (error) {
    wrapDbError("deletePathaoParcelInDb", error);
  }
}
async function saveSettingsInDb(input) {
  try {
    const now = /* @__PURE__ */ new Date();
    const [saved] = await db.insert(userSettings).values({
      id: input.uid,
      userId: input.uid,
      businessName: input.businessName,
      ownerName: input.ownerName,
      currencyCode: input.currencyCode,
      currencySymbol: input.currencySymbol,
      lowStockThreshold: input.lowStockThreshold,
      usdToBdtRate: input.usdToBdtRate,
      personalMonthlyBudget: input.personalMonthlyBudget,
      address: input.address,
      phone: input.phone,
      createdAt: now,
      updatedAt: now
    }).onConflictDoUpdate({
      target: userSettings.userId,
      set: {
        businessName: input.businessName,
        ownerName: input.ownerName,
        currencyCode: input.currencyCode,
        currencySymbol: input.currencySymbol,
        lowStockThreshold: input.lowStockThreshold,
        usdToBdtRate: input.usdToBdtRate,
        personalMonthlyBudget: input.personalMonthlyBudget,
        address: input.address,
        phone: input.phone,
        updatedAt: now
      }
    }).returning();
    return saved;
  } catch (error) {
    wrapDbError("saveSettingsInDb", error);
  }
}
async function saveReceiptTemplateInDb(input) {
  try {
    const [saved] = await db.insert(receiptTemplates).values(input).onConflictDoUpdate({
      target: receiptTemplates.userId,
      set: {
        businessName: input.businessName,
        businessTagline: input.businessTagline,
        businessPhone: input.businessPhone,
        businessAddress: input.businessAddress,
        memoTitle: input.memoTitle,
        logoType: input.logoType,
        logoText: input.logoText,
        logoDataUrl: input.logoDataUrl,
        logoSize: input.logoSize,
        logoPosition: input.logoPosition,
        textStyle: input.textStyle,
        fontSizeScale: input.fontSizeScale,
        accentColor: input.accentColor,
        headerBgColor: input.headerBgColor,
        paperStyle: input.paperStyle,
        footerNote: input.footerNote,
        updatedAt: input.updatedAt
      }
    }).returning();
    return saved;
  } catch (error) {
    wrapDbError("saveReceiptTemplateInDb", error);
  }
}
async function listCustomerReceiptsInDb(uid) {
  try {
    return await db.select().from(customerReceipts).where(eq2(customerReceipts.userId, uid));
  } catch (error) {
    wrapDbError("listCustomerReceiptsInDb", error);
  }
}
async function getCustomerReceiptByIdInDb(uid, receiptId) {
  try {
    const rows = await db.select().from(customerReceipts).where(and(eq2(customerReceipts.id, receiptId), eq2(customerReceipts.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getCustomerReceiptByIdInDb", error);
  }
}
async function upsertCustomerReceiptInDb(row, isUpdate) {
  try {
    if (isUpdate) {
      await db.update(customerReceipts).set({ ...row, createdAt: void 0 }).where(and(eq2(customerReceipts.id, row.id), eq2(customerReceipts.userId, row.userId)));
    } else {
      await db.insert(customerReceipts).values(row);
    }
    return await listCustomerReceiptsInDb(row.userId);
  } catch (error) {
    wrapDbError("upsertCustomerReceiptInDb", error);
  }
}
async function deleteCustomerReceiptInDb(uid, receiptId) {
  try {
    await db.delete(customerReceipts).where(and(eq2(customerReceipts.id, receiptId), eq2(customerReceipts.userId, uid)));
    return await listCustomerReceiptsInDb(uid);
  } catch (error) {
    wrapDbError("deleteCustomerReceiptInDb", error);
  }
}
async function updateFraudThresholdInDb(uid, thresholdPercent) {
  try {
    const clamped = Math.max(1, Math.min(100, Math.round(thresholdPercent * 100) / 100));
    const [updated] = await db.update(userSettings).set({ fraudThresholdPercent: clamped, updatedAt: /* @__PURE__ */ new Date() }).where(eq2(userSettings.userId, uid)).returning();
    return updated ?? null;
  } catch (error) {
    wrapDbError("updateFraudThresholdInDb", error);
  }
}
async function insertExpenseBatchInDb(uid, rows) {
  try {
    if (rows.length > 0) {
      await db.insert(expenses).values(rows);
    }
    return await listExpensesInDb(uid);
  } catch (error) {
    wrapDbError("insertExpenseBatchInDb", error);
  }
}
async function listWebsiteIntegrationsInDb(uid) {
  try {
    const rows = await db.select().from(websiteIntegrations).where(eq2(websiteIntegrations.userId, uid));
    return rows.map(sanitizeWebsiteIntegrationRow);
  } catch (error) {
    wrapDbError("listWebsiteIntegrationsInDb", error);
  }
}
async function getWebsiteIntegrationByIdPublicInDb(integrationId) {
  try {
    const rows = await db.select().from(websiteIntegrations).where(eq2(websiteIntegrations.id, integrationId)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getWebsiteIntegrationByIdPublicInDb", error);
  }
}
async function getWebsiteIntegrationOwnedInDb(uid, integrationId) {
  try {
    const rows = await db.select().from(websiteIntegrations).where(and(eq2(websiteIntegrations.id, integrationId), eq2(websiteIntegrations.userId, uid))).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError("getWebsiteIntegrationOwnedInDb", error);
  }
}
async function upsertWebsiteIntegrationInDb(row, isUpdate) {
  try {
    if (isUpdate) {
      await db.update(websiteIntegrations).set({ ...row, createdAt: void 0 }).where(
        and(eq2(websiteIntegrations.id, row.id), eq2(websiteIntegrations.userId, row.userId))
      );
    } else {
      await db.insert(websiteIntegrations).values(row);
    }
    return await listWebsiteIntegrationsInDb(row.userId);
  } catch (error) {
    wrapDbError("upsertWebsiteIntegrationInDb", error);
  }
}
async function bumpWebsiteIntegrationOrderCountInDb(integrationId, orderDateIso) {
  try {
    const existing = await getWebsiteIntegrationByIdPublicInDb(integrationId);
    if (!existing) return;
    await db.update(websiteIntegrations).set({
      orderCount: (Number(existing.orderCount) || 0) + 1,
      lastOrderAt: orderDateIso,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq2(websiteIntegrations.id, integrationId));
  } catch (error) {
    wrapDbError("bumpWebsiteIntegrationOrderCountInDb", error);
  }
}
async function deleteWebsiteIntegrationInDb(uid, integrationId) {
  try {
    await db.delete(websiteIntegrations).where(and(eq2(websiteIntegrations.id, integrationId), eq2(websiteIntegrations.userId, uid)));
    return await listWebsiteIntegrationsInDb(uid);
  } catch (error) {
    wrapDbError("deleteWebsiteIntegrationInDb", error);
  }
}
async function findPathaoParcelForLookupInDb(uid, params) {
  try {
    const rows = await db.select().from(pathaoParcels).where(eq2(pathaoParcels.userId, uid));
    if (params.consignmentId) {
      const target = params.consignmentId.trim().toLowerCase();
      const match = rows.find((p) => p.consignmentId.trim().toLowerCase() === target);
      if (match) return match;
    }
    if (params.merchantOrderId) {
      const target = params.merchantOrderId.trim().toLowerCase();
      const match = rows.find((p) => p.merchantOrderId.trim().toLowerCase() === target);
      if (match) return match;
    }
    if (params.customerId) {
      const target = params.customerId.trim();
      const matching = rows.filter((p) => p.customerId === target);
      if (matching.length > 0) {
        matching.sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
        return matching[0];
      }
    }
    return null;
  } catch (error) {
    wrapDbError("findPathaoParcelForLookupInDb", error);
  }
}
async function getAdminOverviewInDb() {
  try {
    const [allUsers, allSettings, allBusinesses] = await Promise.all([
      db.select().from(users),
      db.select().from(userSettings),
      db.select().from(businesses)
    ]);
    const settingsByUid = new Map(allSettings.map((s) => [s.userId, s]));
    const directory = allUsers.map((u) => ({
      id: u.uid,
      userId: u.uid,
      email: u.email,
      displayName: u.displayName,
      businessName: settingsByUid.get(u.uid)?.businessName || "EkTally",
      loginCount: u.loginCount,
      firstLoginAt: u.firstLoginAt,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt
    }));
    return {
      directory,
      settings: allSettings,
      businesses: allBusinesses
    };
  } catch (error) {
    wrapDbError("getAdminOverviewInDb", error);
  }
}

// src/lib/validators/schemas.ts
import { z } from "zod";

// src/lib/utils.ts
var BUSINESS_EXPENSE_CATEGORIES2 = {
  facebook_ads: "Facebook & Meta Ads",
  marketing_promo: "Marketing & Influencers",
  photoshoot_model: "Photoshoot & Model Costs",
  operations_packaging: "Packaging & Courier",
  raw_materials: "Raw Materials & Stock",
  rent_utilities: "Rent & Office Utilities"
};
var PERSONAL_EXPENSE_CATEGORIES2 = {
  groceries_bazaar: "Groceries & Bazaar",
  bills_utilities: "Bills & Utilities",
  transportation: "Transportation & CNG/Uber",
  personal_shopping: "Personal Shopping",
  family_health: "Family & Healthcare",
  dining_out: "Dining & Tea/Coffee"
};
var EXPENSE_CATEGORY_LABELS = {
  ...BUSINESS_EXPENSE_CATEGORIES2,
  ...PERSONAL_EXPENSE_CATEGORIES2
};
var BD_CARRIER_PHONE_REGEX = /^(?:\+?88)?01[3-9]\d{8}$/;
function normalizeBdPhone(raw) {
  const compact = raw.replace(/[\s\-()]/g, "");
  if (!compact) return "";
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
function isValidBdPhone(raw) {
  const compact = raw.replace(/[\s\-()]/g, "");
  return BD_CARRIER_PHONE_REGEX.test(compact);
}

// src/lib/validators/schemas.ts
var loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z.string().min(1, "Password is required.").max(128),
  rememberMe: z.boolean().default(true)
});
var registerSchema = z.object({
  displayName: z.string().trim().min(2, "Your name is required.").max(120),
  businessName: z.string().trim().min(2, "Business or workspace name is required.").max(140),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128).regex(/(?=.*[A-Za-z])(?=.*\d)/, "Password must include at least one letter and one number."),
  confirmPassword: z.string()
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"]
});
var expenseSchema = z.object({
  mode: z.enum(["business", "personal"]),
  title: z.string().trim().min(1, "Expense title is required.").max(200),
  description: z.string().trim().max(4e3).default(""),
  category: z.string().trim().min(1, "Expense category is required.").max(64).regex(/^[a-zA-Z0-9_-]+$/, "Invalid category key format."),
  amount: z.coerce.number().min(0, "Amount cannot be negative.").max(999999999),
  paidAmount: z.coerce.number().min(0, "Paid amount cannot be negative.").max(999999999).optional(),
  dueAmount: z.coerce.number().min(0, "Due amount cannot be negative.").max(999999999).optional(),
  paymentStatus: z.enum(["paid", "partial", "due"]).optional(),
  quantity: z.coerce.number().min(0, "Quantity cannot be negative.").max(9999999).default(0),
  unitPrice: z.coerce.number().min(0, "Per piece price cannot be negative.").max(999999999).default(0),
  currency: z.enum(["BDT", "USD"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  paymentMethod: z.enum(["bKash", "Nagad", "Rocket", "Bank Transfer", "Cash", "Card"]),
  adAccountId: z.string().trim().max(120).default(""),
  campaignName: z.string().trim().max(160).default(""),
  partnerOrAgency: z.string().trim().max(160).default(""),
  modelName: z.string().trim().max(120).default(""),
  photographerName: z.string().trim().max(120).default(""),
  studioName: z.string().trim().max(120).default(""),
  vendorOrCourier: z.string().trim().max(160).default(""),
  sourceProductId: z.string().trim().max(128).default(""),
  sourceStockLogId: z.string().trim().max(128).default("")
}).refine(
  (data) => data.paidAmount === void 0 || data.paidAmount <= data.amount + 0.01,
  {
    message: "Paid amount cannot exceed total expense amount.",
    path: ["paidAmount"]
  }
).refine(
  (data) => data.dueAmount === void 0 || data.dueAmount <= data.amount + 0.01,
  {
    message: "Due amount cannot exceed total expense amount.",
    path: ["dueAmount"]
  }
);
var expenseImportRowSchema = z.object({
  mode: z.enum(["business", "personal"]).default("business"),
  title: z.string().trim().min(1, "Expense title is required.").max(200),
  description: z.string().trim().max(4e3).default(""),
  category: z.string().trim().min(1).max(64).default("operations_packaging"),
  amount: z.coerce.number().min(0).max(999999999),
  paidAmount: z.coerce.number().min(0).max(999999999).optional(),
  dueAmount: z.coerce.number().min(0).max(999999999).optional(),
  paymentStatus: z.enum(["paid", "partial", "due"]).optional(),
  quantity: z.coerce.number().min(0).max(9999999).default(0),
  unitPrice: z.coerce.number().min(0).max(999999999).default(0),
  currency: z.enum(["BDT", "USD"]).default("BDT"),
  date: z.string().trim().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD date format."),
  paymentMethod: z.enum(["bKash", "Nagad", "Rocket", "Bank Transfer", "Cash", "Card"]).default("Cash"),
  adAccountId: z.string().trim().max(120).default(""),
  campaignName: z.string().trim().max(160).default(""),
  partnerOrAgency: z.string().trim().max(160).default(""),
  modelName: z.string().trim().max(120).default(""),
  photographerName: z.string().trim().max(120).default(""),
  studioName: z.string().trim().max(120).default(""),
  vendorOrCourier: z.string().trim().max(160).default("")
});
var expenseImportBatchSchema = z.object({
  businessId: z.string().max(128).optional(),
  rows: z.array(expenseImportRowSchema).min(1, "Select at least 1 expense row to import.").max(500)
});
var expenseCategorySchema = z.object({
  mode: z.enum(["business", "personal"]),
  label: z.string().trim().min(1, "Category name is required.").max(60, "Category name must be 60 characters or fewer."),
  photoUrl: z.string().max(8e4).default(""),
  quantity: z.coerce.number().min(0, "Quantity cannot be negative.").max(9999999).default(0),
  unitPrice: z.coerce.number().min(0, "Per piece price cannot be negative.").max(999999999).default(0)
});
var productSizeStockSchema = z.object({
  size: z.string().trim().min(1).max(32),
  quantity: z.coerce.number().int("Size quantity must be a whole number.").min(0).max(999999)
});
var productColorVariantSchema = z.object({
  id: z.string().trim().max(64).optional(),
  color: z.string().trim().min(1, "Color name is required.").max(60),
  hex: z.string().trim().max(20).optional(),
  sizes: z.array(productSizeStockSchema).max(40).default([]),
  quantity: z.coerce.number().int().min(0).max(999999).optional()
});
var productAttributesSchema = z.object({
  brand: z.string().trim().max(100).optional(),
  fabricOrMaterial: z.string().trim().max(120).optional(),
  fitOrStyle: z.string().trim().max(120).optional(),
  shadeOrFlavor: z.string().trim().max(120).optional(),
  volumeOrWeight: z.string().trim().max(80).optional(),
  expiryDate: z.string().trim().max(32).optional(),
  modelCode: z.string().trim().max(80).optional(),
  warrantyMonths: z.coerce.number().int().min(0).max(240).optional(),
  dimensions: z.string().trim().max(120).optional()
}).default({});
var productSchema = z.object({
  name: z.string().trim().min(1, "Product name is required.").max(200),
  sku: z.string().trim().min(1, "SKU code is required.").max(60).regex(/^[a-zA-Z0-9_-]+$/, "SKU can only contain letters, numbers, hyphens, and underscores."),
  category: z.string().trim().min(1, "Category is required.").max(80),
  purchaseCost: z.coerce.number().min(0, "Purchase cost cannot be negative.").max(999999999),
  sellingPrice: z.coerce.number().min(0, "Selling price cannot be negative.").max(999999999),
  currency: z.enum(["BDT", "USD"]),
  stockQty: z.coerce.number().int("Stock quantity must be a whole number.").min(0).max(9999999),
  lowStockThreshold: z.coerce.number().int().min(0).max(99999),
  notes: z.string().trim().max(4e3).default(""),
  variants: z.array(productColorVariantSchema).max(40).default([]),
  attributes: productAttributesSchema,
  logInitialExpense: z.boolean().optional().default(true),
  initialExpensePaymentStatus: z.enum(["paid", "partial", "due"]).optional().default("paid"),
  initialExpensePaidAmount: z.coerce.number().min(0).max(999999999).optional()
});
var productRestockSchema = z.object({
  quantityAdded: z.coerce.number().int("Restock quantity must be a whole number.").min(1, "Restock quantity must be at least 1.").max(9999999),
  variantColor: z.string().trim().max(60).default(""),
  variantSize: z.string().trim().max(32).default(""),
  unitCost: z.coerce.number().min(0, "Unit cost cannot be negative.").max(999999999).optional(),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD restock date format."),
  notes: z.string().trim().max(400).default(""),
  logExpense: z.boolean().optional().default(true),
  expensePaymentStatus: z.enum(["paid", "partial", "due"]).optional().default("paid"),
  expensePaidAmount: z.coerce.number().min(0).max(999999999).optional()
});
var customerOrderItemSchema = z.object({
  id: z.string().trim().max(64).optional(),
  productId: z.string().trim().max(128).optional().default(""),
  productName: z.string().trim().max(160).default(""),
  productColor: z.string().trim().max(60).optional().default(""),
  productSize: z.string().trim().max(40).default(""),
  quantity: z.coerce.number().min(0, "Quantity cannot be negative.").max(99999).default(1),
  unitPrice: z.coerce.number().min(0, "Tk per product cannot be negative.").max(999999999).default(0)
});
var customerSchema = z.object({
  serialNumber: z.coerce.number().int("Serial number must be a whole number.").min(1, "Serial number must be at least 1.").max(9999999).default(1),
  orderDate: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD order date format.").default(""),
  name: z.string().trim().min(1, "Customer name is required.").max(140),
  phone: z.string().trim().refine((val) => isValidBdPhone(val), {
    message: "Enter a valid Bangladeshi carrier phone number (+8801XXXXXXXXX or 01XXXXXXXXX)."
  }).transform((val) => normalizeBdPhone(val)),
  numberOption: z.enum(["Call / Phone", "WhatsApp", "bKash", "Nagad", "Rocket", "Alternate"]).default("Call / Phone"),
  email: z.string().trim().max(140).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address.").default(""),
  address: z.string().trim().max(240).default(""),
  district: z.string().trim().max(80).default("Dhaka"),
  zone: z.string().trim().max(80).default(""),
  area: z.string().trim().max(80).default(""),
  itemType: z.enum(["parcel", "document"]).default("parcel"),
  storeName: z.string().trim().max(120).default(""),
  merchantOrderId: z.string().trim().max(64).refine(
    (v) => !v || /^[a-zA-Z0-9_-]+$/.test(v),
    "Order ID can only contain letters, numbers, hyphens, and underscores."
  ).default(""),
  itemWeight: z.coerce.number().min(0.1, "Weight must be at least 0.1 kg.").max(500, "Weight cannot exceed 500 kg.").default(0.5),
  productName: z.string().trim().max(160).default(""),
  productSize: z.string().trim().max(40).default(""),
  quantity: z.coerce.number().min(0, "Quantity cannot be negative.").max(99999).default(1),
  unitPrice: z.coerce.number().min(0, "Tk per product cannot be negative.").max(999999999).default(0),
  items: z.array(customerOrderItemSchema).max(30).optional(),
  deliveryCharge: z.coerce.number().min(0, "Delivery charge cannot be negative.").max(999999999).default(0),
  actualDeliveryCharge: z.union([z.null(), z.coerce.number().min(0, "Actual delivery cost cannot be negative.").max(999999999)]).optional(),
  amountToCollect: z.coerce.number().min(0, "Amount to collect cannot be negative.").max(999999999).default(0),
  paidAmount: z.coerce.number().min(0, "Paid Tk cannot be negative.").max(999999999).default(0),
  dueAmount: z.coerce.number().min(0, "Due Tk cannot be negative.").max(999999999).default(0),
  bookedDate: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD booked date format.").default(""),
  orderDetails: z.string().trim().max(500).default(""),
  orderStatus: z.enum([
    "pending",
    "packed",
    "sent_to_hub",
    "booked",
    "due",
    "paid_delivered",
    "paid_return",
    "unpaid_return",
    "no_call",
    "received",
    "rejected"
  ]).default("pending"),
  returnReason: z.string().trim().max(500).default(""),
  source: z.enum(["manual", "csv", "website"]).default("manual"),
  approvalStatus: z.enum(["approved", "pending_approval", "rejected"]).default("approved"),
  externalOrderId: z.string().trim().max(120).default(""),
  notes: z.string().trim().max(1e3).default("")
});
var customerImportRowSchema = z.object({
  serialNumber: z.coerce.number().int().min(0).max(9999999).optional().default(0),
  orderDate: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD order date format.").default(""),
  bookedDate: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD booked date format.").default(""),
  name: z.string().trim().min(1, "Customer name is required.").max(140),
  phone: z.string().trim().refine((val) => isValidBdPhone(val), {
    message: "Invalid BD phone (+8801XXXXXXXXX or 01XXXXXXXXX)."
  }).transform((val) => normalizeBdPhone(val)),
  numberOption: z.enum(["Call / Phone", "WhatsApp", "bKash", "Nagad", "Rocket", "Alternate"]).default("Call / Phone"),
  email: z.string().trim().max(140).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address.").default(""),
  address: z.string().trim().max(240).default(""),
  district: z.string().trim().max(80).default("Dhaka"),
  zone: z.string().trim().max(80).default(""),
  area: z.string().trim().max(80).default(""),
  itemType: z.enum(["parcel", "document"]).default("parcel"),
  storeName: z.string().trim().max(120).default(""),
  merchantOrderId: z.string().trim().max(64).transform((val) => val.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64)).default(""),
  itemWeight: z.coerce.number().min(0.1).max(500).default(0.5),
  productName: z.string().trim().max(160).default(""),
  productColor: z.string().trim().max(60).default(""),
  productSize: z.string().trim().max(40).default(""),
  quantity: z.coerce.number().min(1).max(99999).default(1),
  unitPrice: z.coerce.number().min(0).max(999999999).default(0),
  items: z.array(customerOrderItemSchema).max(30).optional(),
  deliveryCharge: z.coerce.number().min(0).max(999999999).default(0),
  actualDeliveryCharge: z.union([z.literal(""), z.null(), z.coerce.number().min(0).max(999999999)]).optional(),
  amountToCollect: z.coerce.number().min(0).max(999999999).default(0),
  paidAmount: z.coerce.number().min(0).max(999999999).optional(),
  dueAmount: z.coerce.number().min(0).max(999999999).optional(),
  orderStatus: z.enum([
    "pending",
    "packed",
    "sent_to_hub",
    "booked",
    "due",
    "paid_delivered",
    "paid_return",
    "unpaid_return",
    "no_call",
    "received",
    "rejected"
  ]).default("pending"),
  returnReason: z.string().trim().max(500).default(""),
  orderDetails: z.string().trim().max(500).default(""),
  notes: z.string().trim().max(1e3).default("")
});
var customerImportBatchSchema = z.object({
  businessId: z.string().max(128).optional(),
  rows: z.array(customerImportRowSchema).min(1, "Select at least 1 customer row to import.").max(500)
});
var settingsSchema = z.object({
  businessName: z.string().trim().min(1, "Business name is required.").max(140),
  ownerName: z.string().trim().min(1, "Owner name is required.").max(120),
  currencyCode: z.enum(["BDT", "USD"]),
  lowStockThreshold: z.coerce.number().int().min(0).max(1e4),
  usdToBdtRate: z.coerce.number().min(1).max(1e4),
  personalMonthlyBudget: z.coerce.number().min(0).max(999999999),
  address: z.string().trim().max(240).default(""),
  phone: z.string().trim().max(40).refine((v) => !v || isValidBdPhone(v), {
    message: "Enter a valid Bangladeshi phone number (+8801XXXXXXXXX) or leave blank."
  }).transform((v) => v ? normalizeBdPhone(v) : "").default("")
});
var businessProfileSchema = z.object({
  name: z.string().trim().min(1, "Business name is required.").max(140, "Business name must be 140 characters or fewer.")
});
var businessPartnerSchema = z.object({
  name: z.string().trim().min(1, "Partner name is required.").max(140),
  phone: z.string().trim().max(40).default(""),
  sharePercent: z.coerce.number().min(0, "Share % cannot be negative.").max(100, "Share % cannot exceed 100.").default(0),
  investedAmount: z.coerce.number().min(0, "Invested amount cannot be negative.").max(999999999).default(0),
  paidAmount: z.coerce.number().min(0, "Paid amount cannot be negative.").max(999999999).optional(),
  dueAmount: z.coerce.number().min(0, "Due amount cannot be negative.").max(999999999).default(0),
  currency: z.enum(["BDT", "USD"]).default("BDT"),
  notes: z.string().trim().max(1e3).default("")
}).refine(
  (data) => data.paidAmount === void 0 || data.paidAmount <= data.investedAmount + 0.01,
  {
    message: "Paid amount cannot exceed total investment amount.",
    path: ["paidAmount"]
  }
);
var personalLoanSchema = z.object({
  direction: z.enum(["given", "taken"]),
  personName: z.string().trim().min(1, "Person name is required.").max(140),
  phone: z.string().trim().max(40).default(""),
  amount: z.coerce.number().min(0.01, "Loan amount must be greater than 0.").max(999999999),
  paidAmount: z.coerce.number().min(0, "Repaid amount cannot be negative.").max(999999999).default(0),
  currency: z.enum(["BDT", "USD"]).default("BDT"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  dueDate: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD due date format.").default(""),
  notes: z.string().trim().max(1e3).default("")
}).refine((data) => data.paidAmount <= data.amount, {
  message: "Repaid amount cannot exceed total loan amount.",
  path: ["paidAmount"]
});
var pathaoParcelSchema = z.object({
  customerId: z.string().trim().max(128).default(""),
  courierProvider: z.enum(["pathao", "steadfast", "redx", "custom"]).default("pathao"),
  courierIntegrationId: z.string().trim().max(128).default(""),
  merchantOrderId: z.string().trim().min(1, "Merchant order ID is required.").max(64).regex(/^[a-zA-Z0-9_-]+$/, "Order ID can only contain letters, numbers, hyphens, and underscores."),
  storeId: z.coerce.number().int().min(0).max(99999999).default(0),
  storeName: z.string().trim().max(120).default(""),
  cityId: z.coerce.number().int().min(0).max(99999999).default(0),
  zoneId: z.coerce.number().int().min(0).max(99999999).default(0),
  areaId: z.coerce.number().int().min(0).max(99999999).default(0),
  recipientName: z.string().trim().min(1, "Customer name is required.").max(140),
  recipientPhone: z.string().trim().refine((val) => isValidBdPhone(val), {
    message: "Enter a valid Bangladeshi phone number (01XXXXXXXXX or +8801XXXXXXXXX)."
  }).transform((val) => {
    const normalized = normalizeBdPhone(val);
    return normalized.startsWith("+880") ? normalized.slice(3) : normalized;
  }),
  recipientAddress: z.string().trim().min(10, "Full delivery address (at least 10 characters, including area/thana) is required.").max(300),
  recipientDistrict: z.string().trim().max(80).default("Dhaka"),
  deliveryType: z.union([z.literal(48), z.literal(12)]).default(48),
  itemType: z.union([z.literal(2), z.literal(1)]).default(2),
  itemQuantity: z.coerce.number().int().min(1, "Quantity must be at least 1.").max(99999).default(1),
  itemWeight: z.coerce.number().min(0.1, "Weight must be at least 0.1 kg.").max(500, "Weight cannot exceed 500 kg.").default(0.5),
  amountToCollect: z.coerce.number().min(0, "COD amount cannot be negative.").max(999999999).default(0),
  itemDescription: z.string().trim().max(300).default(""),
  specialInstruction: z.string().trim().max(300).default("")
});
var courierIntegrationSchema = z.object({
  provider: z.enum(["pathao", "steadfast", "redx", "custom"]),
  label: z.string().trim().min(1, "Account label is required.").max(100),
  businessId: z.string().trim().max(128).default(""),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  environment: z.enum(["production", "sandbox"]).default("production"),
  baseUrl: z.string().trim().max(240).default(""),
  merchantId: z.string().trim().max(100).default(""),
  storeId: z.coerce.number().int().min(0).max(99999999).default(0),
  storeName: z.string().trim().max(120).default(""),
  clientId: z.string().trim().max(200).default(""),
  clientSecret: z.string().trim().max(500).default(""),
  username: z.string().trim().max(200).default(""),
  password: z.string().trim().max(300).default(""),
  apiKey: z.string().trim().max(500).default(""),
  apiSecret: z.string().trim().max(500).default("")
});
var receiptLineItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required.").max(160),
  sku: z.string().trim().max(60).default(""),
  qty: z.coerce.number().min(1, "Quantity must be at least 1.").max(99999),
  unitPrice: z.coerce.number().min(0).max(999999999),
  total: z.coerce.number().min(0).max(999999999)
});
var receiptTemplateBaseObject = z.object({
  businessName: z.string().trim().max(140).default(""),
  businessTagline: z.string().trim().max(160).default(""),
  businessPhone: z.string().trim().max(40).default(""),
  businessAddress: z.string().trim().max(240).default(""),
  memoTitle: z.string().trim().min(1, "Memo / Receipt title is required.").max(60),
  logoType: z.enum(["monogram", "uploaded", "minimal_text"]),
  logoText: z.string().trim().max(8).default("BD"),
  logoDataUrl: z.string().max(8e4).default(""),
  logoSize: z.string().trim().max(16).refine(isValidLogoSizeValue, "Choose a valid logo size preset or percentage (60\u2013180%)."),
  logoPosition: z.enum(["left", "center", "right"]),
  textStyle: z.enum([
    "modern_sans",
    "classic_serif",
    "mono_thermal",
    "editorial_display",
    "compact_grotesk",
    "bangla_clean"
  ]),
  fontSizeScale: z.string().trim().max(16).refine(isValidFontSizeValue, "Choose a valid font scale preset or percentage (75\u2013185%)."),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid 6-digit hex accent color."),
  headerBgColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid 6-digit hex header background color."),
  paperStyle: z.enum([
    "a4_clean",
    "a5_half",
    "pos_thermal",
    "thermal_58mm",
    "sticker_4x6",
    "sticker_3x2",
    "sticker_2x3",
    "dark_luxury"
  ]),
  footerNote: z.string().trim().max(400).default("")
});
function hasBrandNameOrLogo(data) {
  const hasName = data.businessName.trim().length > 0;
  const hasUploadedLogo = data.logoType === "uploaded" && data.logoDataUrl.trim().length > 0;
  const hasMonogram = data.logoType === "monogram" && data.logoText.trim().length > 0;
  return hasName || hasUploadedLogo || hasMonogram;
}
var receiptTemplateSchema = receiptTemplateBaseObject.superRefine((data, ctx) => {
  if (!hasBrandNameOrLogo(data)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["businessName"],
      message: "Business name is required unless a business logo is set."
    });
  }
});
var customerReceiptSchema = receiptTemplateBaseObject.extend({
  receiptNumber: z.string().trim().min(1, "Receipt number is required.").max(50).regex(/^[a-zA-Z0-9_-]+$/, "Receipt number can only contain letters, numbers, hyphens, and underscores."),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  issueTime: z.string().trim().max(30).default(""),
  status: z.enum(["paid", "partial", "cod", "unpaid"]),
  paymentMethod: z.enum([
    "Cash on Delivery",
    "bKash",
    "Nagad",
    "Rocket",
    "Bank Transfer",
    "Cash",
    "Card"
  ]),
  customerName: z.string().trim().min(1, "Customer name is required.").max(140),
  customerPhone: z.string().trim().max(40).refine((v) => !v || isValidBdPhone(v), {
    message: "Use a valid BD carrier phone (+8801XXXXXXXXX) or leave blank."
  }).transform((v) => v ? normalizeBdPhone(v) : "").default(""),
  customerEmail: z.string().trim().max(140).default(""),
  customerAddress: z.string().trim().max(240).default(""),
  customerDistrict: z.string().trim().max(80).default("Dhaka"),
  deliveryZone: z.enum(["inside_dhaka", "outside_dhaka", "pickup"]),
  courierName: z.string().trim().max(80).default(""),
  items: z.array(receiptLineItemSchema).min(1, "Add at least 1 item to generate a receipt.").max(30),
  currency: z.enum(["BDT", "USD"]),
  subtotal: z.coerce.number().min(0).max(999999999),
  deliveryCharge: z.coerce.number().min(0).max(999999999),
  discountAmount: z.coerce.number().min(0).max(999999999),
  vatPercent: z.coerce.number().min(0).max(100),
  vatAmount: z.coerce.number().min(0).max(999999999),
  grandTotal: z.coerce.number().min(0).max(999999999),
  paidAmount: z.coerce.number().min(0).max(999999999),
  dueAmount: z.coerce.number().min(0).max(999999999),
  isCourierSticker: z.boolean().optional().default(false),
  pathaoConsignmentId: z.string().trim().max(100).default(""),
  pathaoOrderId: z.string().trim().max(100).default(""),
  recipientZone: z.string().trim().max(80).default(""),
  recipientArea: z.string().trim().max(80).default(""),
  itemQuantity: z.coerce.number().int().min(1).max(99999).default(1),
  itemWeight: z.coerce.number().min(0.1).max(500).default(0.5)
}).superRefine((data, ctx) => {
  if (!hasBrandNameOrLogo(data)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["businessName"],
      message: "Business name is required unless a business logo is set."
    });
  }
});
var userProfileSchema = z.object({
  displayName: z.string().trim().min(2, "Your name is required.").max(120, "Name must be 120 characters or fewer."),
  photoUrl: z.string().max(8e4).default("")
});
var changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(128),
  newPassword: z.string().min(8, "Password must be at least 8 characters.").max(128).regex(/(?=.*[A-Za-z])(?=.*\d)/, "Password must include at least one letter and one number."),
  confirmPassword: z.string().min(1, "Please confirm your new password.").max(128)
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"]
}).refine((data) => data.currentPassword !== data.newPassword, {
  message: "New password must be different from your current password.",
  path: ["newPassword"]
});
var resetPasswordWithCodeSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  resetCode: z.string().trim().min(4, "Enter the reset code provided by your admin.").max(32),
  newPassword: z.string().min(6, "Password must be at least 6 characters.").max(128),
  confirmPassword: z.string().min(1, "Please confirm your new password.").max(128)
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"]
});
var websiteIntegrationSchema = z.object({
  name: z.string().trim().min(1, "Website store name is required.").max(120),
  businessId: z.string().trim().max(128).default(""),
  platform: z.enum(["woocommerce", "shopify", "custom_webhook"]).default("woocommerce"),
  websiteUrl: z.string().trim().max(240).refine((v) => !v || /^https?:\/\//i.test(v), "Website URL must start with http:// or https://").default(""),
  autoApprove: z.boolean().default(false),
  isActive: z.boolean().default(true)
});
var websiteOrderWebhookSchema = z.object({
  externalOrderId: z.string().trim().max(120).optional().default(""),
  customerName: z.string().trim().min(1, "Customer name is required.").max(140),
  phone: z.string().trim().refine((val) => isValidBdPhone(val), {
    message: "Valid BD phone number (+8801XXXXXXXXX or 01XXXXXXXXX) is required."
  }).transform((val) => normalizeBdPhone(val)),
  email: z.string().trim().max(140).optional().default(""),
  address: z.string().trim().max(240).optional().default(""),
  district: z.string().trim().max(80).optional().default("Dhaka"),
  zone: z.string().trim().max(80).optional().default(""),
  area: z.string().trim().max(80).optional().default(""),
  orderDate: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD order date format.").optional().default(""),
  deliveryCharge: z.coerce.number().min(0).max(999999999).optional().default(0),
  paidAmount: z.coerce.number().min(0).max(999999999).optional().default(0),
  items: z.array(
    z.object({
      productId: z.string().trim().max(128).optional().default(""),
      productName: z.string().trim().min(1).max(160),
      productColor: z.string().trim().max(60).optional().default(""),
      productSize: z.string().trim().max(40).optional().default(""),
      quantity: z.coerce.number().min(1).max(99999).default(1),
      unitPrice: z.coerce.number().min(0).max(999999999).default(0)
    })
  ).min(1, "At least one order item is required.").max(30),
  orderDetails: z.string().trim().max(500).optional().default(""),
  notes: z.string().trim().max(1e3).optional().default("")
});
var fraudThresholdSchema = z.object({
  fraudThresholdPercent: z.coerce.number().min(1).max(100)
});
var phoneCheckSchema = z.object({
  phone: z.string().trim().min(8).max(32),
  businessId: z.string().trim().max(128).optional()
});

// server/routes.ts
function getTodayDhakaDate() {
  const now = /* @__PURE__ */ new Date();
  const dhaka = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
  const y = dhaka.getFullYear();
  const m = String(dhaka.getMonth() + 1).padStart(2, "0");
  const d = String(dhaka.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function clampMoney(n) {
  return Math.max(0, Math.min(999999999, Math.round((Number(n) || 0) * 100) / 100));
}
function resolveExpensePaymentServer(input) {
  const total = clampMoney(input.amount);
  if (input.paidAmount === void 0 && input.dueAmount === void 0 && input.paymentStatus === void 0) {
    return { paidAmount: total, dueAmount: 0, paymentStatus: "paid" };
  }
  let paid;
  let due;
  if (input.paidAmount !== void 0 && !Number.isNaN(Number(input.paidAmount))) {
    paid = Math.max(0, Math.min(total, clampMoney(input.paidAmount)));
    due = Math.max(0, Math.round((total - paid) * 100) / 100);
  } else if (input.dueAmount !== void 0 && !Number.isNaN(Number(input.dueAmount))) {
    due = Math.max(0, Math.min(total, clampMoney(input.dueAmount)));
    paid = Math.max(0, Math.round((total - due) * 100) / 100);
  } else if (input.paymentStatus === "due") {
    paid = 0;
    due = total;
  } else {
    paid = total;
    due = 0;
  }
  const paymentStatus = due <= 1e-3 ? "paid" : paid <= 1e-3 ? "due" : "partial";
  return { paidAmount: paid, dueAmount: due, paymentStatus };
}
var CUSTOMER_ORDER_STATUS_ENUM = [
  "pending",
  "packed",
  "sent_to_hub",
  "booked",
  "due",
  "paid_delivered",
  "paid_return",
  "unpaid_return",
  "no_call",
  "received",
  "rejected"
];
var RETURN_STATUS_SET = /* @__PURE__ */ new Set(["paid_return", "unpaid_return", "rejected", "no_call"]);
function normalizeOrderStatusServer(status) {
  const s = String(status || "pending").trim().toLowerCase();
  if (s === "received") return "paid_delivered";
  if (s === "rejected") return "unpaid_return";
  if (s === "pending" || s === "packed" || s === "sent_to_hub" || s === "booked" || s === "due" || s === "paid_delivered" || s === "paid_return" || s === "unpaid_return" || s === "no_call") {
    return s;
  }
  return "pending";
}
function formatOrderStatusLabelServer(status, bookedDate) {
  switch (normalizeOrderStatusServer(status)) {
    case "packed":
      return "Packed";
    case "sent_to_hub":
      return "Sent to Hub";
    case "booked":
      return bookedDate ? `Booked (${bookedDate})` : "Booked";
    case "due":
      return "Due";
    case "paid_delivered":
      return "Paid / Delivered";
    case "paid_return":
      return "Paid / Return";
    case "unpaid_return":
      return "Unpaid Return";
    case "no_call":
      return "Not Receive Call (Fraud)";
    default:
      return "Pending";
  }
}
function resolveCourierBaseUrlServer(provider, environment, rawCustomUrl) {
  if (provider === "pathao") {
    return environment === "sandbox" ? "https://courier-api-sandbox.pathao.com" : "https://api-hermes.pathao.com";
  }
  if (provider === "steadfast") {
    return "https://portal.packzy.com/api/v1";
  }
  if (provider === "redx") {
    return environment === "sandbox" ? "https://sandbox.redx.com.bd/v1.0.0-beta" : "https://openapi.redx.com.bd/v1.0.0-beta";
  }
  const trimmed = String(rawCustomUrl || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return "";
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}
function getCustomerOrderTotalsServer(customer) {
  const rawItems = Array.isArray(customer.items) ? customer.items : [];
  const normalizedItems = rawItems.filter((entry) => Boolean(entry && typeof entry === "object")).map((entry) => ({
    productId: String(entry.productId || "").trim(),
    productName: String(entry.productName || "").trim(),
    productColor: String(entry.productColor || "").trim(),
    productSize: String(entry.productSize || "").trim(),
    quantity: Math.max(0, Math.min(99999, Number(entry.quantity) || 0)),
    unitPrice: clampMoney(entry.unitPrice)
  })).filter(
    (item) => item.productId !== "" || item.productName !== "" || item.productColor !== "" || item.productSize !== "" || item.unitPrice > 0 || item.quantity > 0
  );
  const deliveryCharge = Math.max(0, Number(customer.deliveryCharge) || 0);
  const explicitCollect = Math.max(0, Number(customer.amountToCollect) || 0);
  if (normalizedItems.length > 0) {
    const itemsSubtotal = Math.round(
      normalizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100
    ) / 100;
    const totalQuantity = normalizedItems.reduce((sum, item) => sum + item.quantity, 0);
    const productSubtotal2 = itemsSubtotal > 0 ? itemsSubtotal : explicitCollect > 0 ? Math.max(0, Math.round((explicitCollect - deliveryCharge) * 100) / 100) : 0;
    const orderTotal = explicitCollect > 0 && itemsSubtotal === 0 ? Math.round(explicitCollect * 100) / 100 : Math.round((productSubtotal2 + deliveryCharge) * 100) / 100;
    return {
      items: normalizedItems,
      totalQuantity,
      productSubtotal: productSubtotal2,
      orderTotal
    };
  }
  const qty = Math.max(0, Number(customer.quantity) || 0);
  const unitPrice = Math.max(0, Number(customer.unitPrice) || 0);
  const legacySub = Math.round(qty * unitPrice * 100) / 100;
  const productSubtotal = legacySub > 0 ? legacySub : explicitCollect > 0 ? Math.max(0, Math.round((explicitCollect - deliveryCharge) * 100) / 100) : 0;
  return {
    items: [],
    totalQuantity: qty,
    productSubtotal,
    orderTotal: explicitCollect > 0 && legacySub === 0 ? Math.round(explicitCollect * 100) / 100 : Math.round((productSubtotal + deliveryCharge) * 100) / 100
  };
}
function resolveCustomerPaymentServer(customer) {
  const totals = getCustomerOrderTotalsServer(customer);
  const currentOrderTotal = totals.orderTotal;
  const deliveryCharge = Math.max(0, Number(customer.deliveryCharge) || 0);
  const spentFallback = Math.max(0, Math.round((Number(customer.totalSpent) || 0) * 100) / 100) + (totals.productSubtotal > 0 ? 0 : deliveryCharge);
  const baseTotal = currentOrderTotal > 0 ? currentOrderTotal : spentFallback;
  const orderStatus = normalizeOrderStatusServer(customer.orderStatus);
  if (orderStatus === "paid_return") {
    const hasExplicitPaid2 = customer.paidAmount !== void 0 && !Number.isNaN(Number(customer.paidAmount));
    const paidAmount2 = hasExplicitPaid2 ? clampMoney(customer.paidAmount) : 0;
    const dueAmount2 = Math.max(0, Math.round((deliveryCharge - paidAmount2) * 100) / 100);
    return { billTotal: deliveryCharge, paidAmount: paidAmount2, dueAmount: dueAmount2 };
  }
  if (RETURN_STATUS_SET.has(orderStatus)) {
    return { billTotal: baseTotal, paidAmount: 0, dueAmount: 0 };
  }
  const hasExplicitPaid = customer.paidAmount !== void 0 && !Number.isNaN(Number(customer.paidAmount));
  const hasExplicitDue = customer.dueAmount !== void 0 && !Number.isNaN(Number(customer.dueAmount));
  let paidAmount = 0;
  let dueAmount = 0;
  if (hasExplicitPaid || hasExplicitDue) {
    paidAmount = hasExplicitPaid ? clampMoney(customer.paidAmount) : 0;
    dueAmount = hasExplicitDue ? clampMoney(customer.dueAmount) : Math.max(0, Math.round((baseTotal - paidAmount) * 100) / 100);
    if (paidAmount === 0 && dueAmount === 0 && baseTotal > 0) {
      if (orderStatus === "paid_delivered") paidAmount = baseTotal;
      else if (orderStatus === "due") dueAmount = baseTotal;
    } else if (orderStatus !== "paid_delivered" && baseTotal > 0 && dueAmount <= 1e-3 && paidAmount >= baseTotal - 1e-3) {
      paidAmount = 0;
      dueAmount = baseTotal;
    }
  } else if (orderStatus === "paid_delivered") {
    paidAmount = baseTotal;
  } else if (orderStatus === "due") {
    dueAmount = baseTotal;
  }
  const billTotal = Math.max(baseTotal, Math.round((paidAmount + dueAmount) * 100) / 100);
  return { billTotal, paidAmount, dueAmount };
}
var stagedAssetSchema = z2.object({
  id: z2.string().max(128).optional(),
  fileName: z2.string().max(200).default("asset.jpg"),
  mimeType: z2.enum(["image/jpeg", "image/webp", "image/png"]).default("image/jpeg"),
  caption: z2.string().max(300).optional().default(""),
  width: z2.coerce.number().int().min(1).max(8e3).default(100),
  height: z2.coerce.number().int().min(1).max(8e3).default(100),
  sizeBytes: z2.coerce.number().int().min(1).max(8e5).default(1),
  dataUrl: z2.string().max(75e4).default(""),
  thumbDataUrl: z2.string().max(9e4).optional(),
  isExisting: z2.boolean().optional()
});
function createApiRouter() {
  const router = express.Router();
  router.use(enforceCsrfHeader);
  router.get("/auth/me", async (req, res) => {
    try {
      const authed = await resolveAuthUserFromRequest(req);
      if (!authed) {
        res.json({ user: null, isAdmin: false });
        return;
      }
      res.json({
        user: {
          uid: authed.uid,
          email: authed.email,
          displayName: authed.displayName,
          photoURL: authed.photoURL,
          emailVerified: authed.emailVerified,
          authProvider: authed.authProvider
        },
        isAdmin: Boolean(authed.isAdmin)
      });
    } catch {
      res.json({ user: null, isAdmin: false });
    }
  });
  router.post("/auth/register", async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const rate = checkAuthRateLimit(`register:${ip}`, 12, 15 * 60 * 1e3);
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.retryAfterSec));
        res.status(429).json({
          error: "Too many signup attempts. Please wait a few minutes and try again."
        });
        return;
      }
      const parsed = registerSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid registration details."
        });
        return;
      }
      const cleanEmail = normalizeAuthEmail(parsed.data.email);
      const existing = await getUserByEmailInDb(cleanEmail);
      if (existing) {
        res.status(409).json({
          error: "An account with this email already exists. Please sign in instead.",
          code: "auth/email-already-in-use"
        });
        return;
      }
      const passwordHash = await hashPassword(parsed.data.password);
      const adminFlag = isAdminEmail(cleanEmail);
      const created = await createPasswordUserInDb({
        email: cleanEmail,
        displayName: parsed.data.displayName,
        passwordHash,
        isAdmin: adminFlag
      });
      await ensureWorkspaceDefaultsInDb(
        {
          uid: created.uid,
          email: created.email,
          displayName: created.displayName
        },
        {
          businessName: parsed.data.businessName,
          ownerName: parsed.data.displayName
        }
      );
      const ttlSeconds = 60 * 60 * 24 * 7;
      const token = signSessionToken({ uid: created.uid, email: created.email }, ttlSeconds);
      setSessionCookie(res, req, token, ttlSeconds);
      res.status(201).json({
        token,
        user: {
          uid: created.uid,
          email: created.email,
          displayName: created.displayName,
          photoURL: created.photoUrl,
          emailVerified: true,
          authProvider: "password"
        },
        isAdmin: Boolean(created.isAdmin || adminFlag)
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/auth/login", async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const rate = checkAuthRateLimit(`login:${ip}`, 30, 15 * 60 * 1e3);
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.retryAfterSec));
        res.status(429).json({
          error: "Too many sign-in attempts. Please wait a few minutes and try again.",
          code: "auth/too-many-requests"
        });
        return;
      }
      const parsed = loginSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Enter a valid email and password."
        });
        return;
      }
      const cleanEmail = normalizeAuthEmail(parsed.data.email);
      const lock = isLoginLocked(ip, cleanEmail);
      if (lock.locked) {
        res.setHeader("Retry-After", String(lock.retryAfterSec));
        res.status(429).json({
          error: "Too many failed sign-in attempts. Please wait 10 minutes before trying again.",
          code: "auth/too-many-requests"
        });
        return;
      }
      const dbUser = await getUserByEmailInDb(cleanEmail);
      const passwordOk = dbUser && dbUser.passwordHash ? await verifyPassword(parsed.data.password, dbUser.passwordHash) : false;
      if (!dbUser || !passwordOk) {
        recordFailedLoginAttempt(ip, cleanEmail);
        res.status(401).json({
          error: "Invalid email or password.",
          code: "auth/invalid-credential"
        });
        return;
      }
      clearFailedLoginAttempts(ip, cleanEmail);
      await recordUserLoginInDb(dbUser.uid, true);
      const ttlSeconds = parsed.data.rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 12;
      const token = signSessionToken({ uid: dbUser.uid, email: dbUser.email }, ttlSeconds);
      setSessionCookie(res, req, token, ttlSeconds);
      const adminFlag = Boolean(dbUser.isAdmin || isAdminEmail(dbUser.email));
      res.json({
        token,
        user: {
          uid: dbUser.uid,
          email: dbUser.email,
          displayName: dbUser.displayName,
          photoURL: dbUser.photoUrl,
          emailVerified: true,
          authProvider: "password"
        },
        isAdmin: adminFlag
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/auth/change-password", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const ip = getClientIp(req);
      const rate = checkAuthRateLimit(`chgpw:${ip}:${authed.uid}`, 10, 15 * 60 * 1e3);
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.retryAfterSec));
        res.status(429).json({ error: "Too many password change attempts. Please wait and try again." });
        return;
      }
      const parsed = changePasswordSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Check your password entries."
        });
        return;
      }
      const dbUser = await getUserByUidInDb(authed.uid);
      if (!dbUser || !dbUser.passwordHash) {
        res.status(400).json({
          error: "Password change is unavailable for Google sign-in accounts."
        });
        return;
      }
      const currentOk = await verifyPassword(parsed.data.currentPassword, dbUser.passwordHash);
      if (!currentOk) {
        res.status(401).json({ error: "Current password is incorrect." });
        return;
      }
      const newHash = await hashPassword(parsed.data.newPassword);
      await updateUserPasswordHashInDb(authed.uid, newHash);
      const ttlSeconds = 60 * 60 * 24 * 7;
      const token = signSessionToken({ uid: dbUser.uid, email: dbUser.email }, ttlSeconds);
      setSessionCookie(res, req, token, ttlSeconds);
      res.json({ ok: true, token });
    } catch (err) {
      next(err);
    }
  });
  router.post("/auth/logout", (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });
  router.put("/auth/profile", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const bodySchema = z2.object({
        displayName: z2.string().trim().min(2, "Your name is required.").max(120),
        photoUrl: z2.string().max(9e4).optional().default("")
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid profile data." });
        return;
      }
      const cleanName = parsed.data.displayName.trim().slice(0, 120);
      const cleanPhoto = (parsed.data.photoUrl || "").slice(0, 8e4);
      const updated = await updateUserProfileInDb(authed.uid, cleanName, cleanPhoto);
      res.json({
        profile: {
          id: authed.uid,
          userId: authed.uid,
          displayName: updated?.displayName || cleanName,
          photoUrl: updated?.photoUrl ?? cleanPhoto,
          createdAt: updated?.createdAt,
          updatedAt: updated?.updatedAt
        }
      });
    } catch (err) {
      next(err);
    }
  });
  router.get("/auth/is-admin", requireAuth, (req, res) => {
    const authed = req.authUser;
    res.json({ isAdmin: Boolean(authed.isAdmin || isAdminEmail(authed.email)) });
  });
  router.post("/workspace/bootstrap", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const bodySchema = z2.object({
        businessName: z2.string().trim().max(140).optional(),
        ownerName: z2.string().trim().max(120).optional(),
        recordLogin: z2.boolean().optional()
      });
      const parsed = bodySchema.safeParse(req.body || {});
      const defaults = parsed.success ? parsed.data : void 0;
      if (defaults?.recordLogin) {
        await recordUserLoginInDb(authed.uid, true);
      }
      const workspace = await ensureWorkspaceDefaultsInDb(authed, defaults);
      res.json({
        workspace,
        isAdmin: Boolean(authed.isAdmin || isAdminEmail(authed.email))
      });
    } catch (err) {
      next(err);
    }
  });
  router.get("/workspace/all", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const workspace = await ensureWorkspaceDefaultsInDb(authed);
      res.json({ workspace });
    } catch (err) {
      next(err);
    }
  });
  router.post("/businesses", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = z2.object({ name: z2.string().trim().min(1).max(140) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Business name is required." });
        return;
      }
      const result = await createBusinessInDb(authed.uid, parsed.data.name);
      res.status(201).json(result);
    } catch (err) {
      const custom = err;
      if (custom.status) {
        res.status(custom.status).json({ error: custom.message });
        return;
      }
      next(err);
    }
  });
  router.put("/businesses/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const bizId = assertSafeId(req.params.id, "business ID");
      const parsed = z2.object({ name: z2.string().trim().min(1).max(140) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Business name is required." });
        return;
      }
      const result = await renameBusinessInDb(authed.uid, bizId, parsed.data.name);
      res.json(result);
    } catch (err) {
      const custom = err;
      if (custom.status) {
        res.status(custom.status).json({ error: custom.message });
        return;
      }
      next(err);
    }
  });
  router.delete("/businesses/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const bizId = assertSafeId(req.params.id, "business ID");
      const result = await deleteBusinessInDb(authed.uid, bizId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });
  router.post("/expense-categories", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        mode: z2.enum(["business", "personal"]),
        label: z2.string().trim().min(1).max(60),
        photoUrl: z2.string().max(9e4).optional().default(""),
        quantity: z2.coerce.number().min(0).max(9999999).optional().default(0),
        unitPrice: z2.coerce.number().min(0).max(999999999).optional().default(0)
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid category data." });
        return;
      }
      const cleanLabel = parsed.data.label.trim().slice(0, 60);
      const slug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
      const key = `cat_${slug || "item"}_${crypto5.randomBytes(2).toString("hex")}`;
      const result = await createExpenseCategoryInDb({
        uid: authed.uid,
        mode: parsed.data.mode,
        key,
        label: cleanLabel,
        photoUrl: (parsed.data.photoUrl || "").slice(0, 8e4),
        quantity: Math.max(0, Math.min(9999999, Math.round(parsed.data.quantity * 100) / 100)),
        unitPrice: clampMoney(parsed.data.unitPrice)
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });
  router.put("/expense-categories/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const catId = assertSafeId(req.params.id, "category ID");
      const schema = z2.object({
        label: z2.string().trim().min(1).max(60).optional(),
        photoUrl: z2.string().max(9e4).optional(),
        quantity: z2.coerce.number().min(0).max(9999999).optional(),
        unitPrice: z2.coerce.number().min(0).max(999999999).optional()
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid category update." });
        return;
      }
      const list = await updateExpenseCategoryInDb(authed.uid, catId, {
        ...parsed.data.label !== void 0 ? { label: parsed.data.label.trim().slice(0, 60) } : {},
        ...parsed.data.photoUrl !== void 0 ? { photoUrl: parsed.data.photoUrl.slice(0, 8e4) } : {},
        ...parsed.data.quantity !== void 0 ? { quantity: Math.max(0, Math.min(9999999, Math.round(parsed.data.quantity * 100) / 100)) } : {},
        ...parsed.data.unitPrice !== void 0 ? { unitPrice: clampMoney(parsed.data.unitPrice) } : {}
      });
      res.json({ expenseCategories: list });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/expense-categories/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const catId = assertSafeId(req.params.id, "category ID");
      const list = await deleteExpenseCategoryInDb(authed.uid, catId);
      res.json({ expenseCategories: list });
    } catch (err) {
      next(err);
    }
  });
  router.post("/expense-categories/restore-defaults", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = z2.object({ mode: z2.enum(["business", "personal"]) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid mode." });
        return;
      }
      const list = await restoreDefaultExpenseCategoriesInDb(authed.uid, parsed.data.mode);
      res.json({ expenseCategories: list });
    } catch (err) {
      next(err);
    }
  });
  router.get("/expenses/:id/receipts", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const expenseId = assertSafeId(req.params.id, "expense ID");
      const receipts = await listExpenseReceiptsInDb(authed.uid, expenseId);
      res.json({ receipts });
    } catch (err) {
      next(err);
    }
  });
  router.post("/expenses/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        existingId: z2.string().max(128).optional(),
        businessId: z2.string().max(128).optional(),
        values: z2.object({
          mode: z2.enum(["business", "personal"]),
          title: z2.string().trim().min(1).max(200),
          description: z2.string().trim().max(4e3).default(""),
          category: z2.string().trim().min(1).max(64),
          amount: z2.coerce.number().min(0).max(999999999),
          paidAmount: z2.coerce.number().min(0).max(999999999).optional(),
          dueAmount: z2.coerce.number().min(0).max(999999999).optional(),
          paymentStatus: z2.enum(["paid", "partial", "due"]).optional(),
          quantity: z2.coerce.number().min(0).max(9999999).default(0),
          unitPrice: z2.coerce.number().min(0).max(999999999).default(0),
          currency: z2.enum(["BDT", "USD"]),
          date: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          paymentMethod: z2.enum(["bKash", "Nagad", "Rocket", "Bank Transfer", "Cash", "Card"]),
          adAccountId: z2.string().trim().max(120).default(""),
          campaignName: z2.string().trim().max(160).default(""),
          partnerOrAgency: z2.string().trim().max(160).default(""),
          modelName: z2.string().trim().max(120).default(""),
          photographerName: z2.string().trim().max(120).default(""),
          studioName: z2.string().trim().max(120).default(""),
          vendorOrCourier: z2.string().trim().max(160).default(""),
          sourceProductId: z2.string().trim().max(128).optional(),
          sourceStockLogId: z2.string().trim().max(128).optional()
        }),
        receipts: z2.array(stagedAssetSchema).max(10).default([]),
        removedReceiptIds: z2.array(z2.string().max(128)).max(20).default([])
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid expense data." });
        return;
      }
      const { existingId, businessId, values, receipts, removedReceiptIds } = parsed.data;
      const expenseId = existingId ? assertSafeId(existingId, "expense ID") : generateServerId("exp");
      const now = /* @__PURE__ */ new Date();
      const existing = existingId ? await getExpenseByIdInDb(authed.uid, expenseId) : null;
      const thumb = receipts.find((r) => r.thumbDataUrl)?.thumbDataUrl || (receipts.length > 0 ? existing?.receiptThumb || "" : "");
      const resolvedBusinessId = values.mode === "business" ? (businessId !== void 0 ? businessId : existing?.businessId || "").slice(0, 128) : "";
      const amountRounded = clampMoney(values.amount);
      const payment = resolveExpensePaymentServer({
        amount: amountRounded,
        paidAmount: values.paidAmount,
        dueAmount: values.dueAmount,
        paymentStatus: values.paymentStatus
      });
      const newReceipts = receipts.slice(0, 10).filter((asset) => !asset.isExisting).map((asset) => ({
        id: generateServerId("rcp"),
        expenseId,
        userId: authed.uid,
        fileName: asset.fileName.slice(0, 200) || "receipt.jpg",
        mimeType: asset.mimeType,
        width: Math.max(1, Math.min(8e3, Math.round(asset.width))),
        height: Math.max(1, Math.min(8e3, Math.round(asset.height))),
        sizeBytes: Math.max(1, Math.min(7e5, asset.dataUrl.length)),
        dataUrl: asset.dataUrl.slice(0, 7e5),
        createdAt: now,
        updatedAt: now
      }));
      const safeRemovedIds = removedReceiptIds.map((rid) => assertSafeId(rid, "receipt ID"));
      const nextExpenses = await upsertExpenseWithReceiptsInDb({
        expenseRow: {
          id: expenseId,
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: resolvedBusinessId,
          mode: values.mode,
          title: values.title.trim().slice(0, 200),
          description: values.description.trim().slice(0, 4e3),
          category: values.category,
          amount: amountRounded,
          paidAmount: payment.paidAmount,
          dueAmount: payment.dueAmount,
          paymentStatus: payment.paymentStatus,
          quantity: Math.max(0, Math.min(9999999, Math.round((values.quantity || 0) * 100) / 100)),
          unitPrice: clampMoney(values.unitPrice),
          currency: values.currency,
          date: values.date,
          paymentMethod: values.paymentMethod,
          adAccountId: values.adAccountId.trim().slice(0, 120),
          campaignName: values.campaignName.trim().slice(0, 160),
          partnerOrAgency: values.partnerOrAgency.trim().slice(0, 160),
          modelName: values.modelName.trim().slice(0, 120),
          photographerName: values.photographerName.trim().slice(0, 120),
          studioName: values.studioName.trim().slice(0, 120),
          vendorOrCourier: values.vendorOrCourier.trim().slice(0, 160),
          sourceProductId: (values.sourceProductId ?? existing?.sourceProductId ?? "").slice(0, 128),
          sourceStockLogId: (values.sourceStockLogId ?? existing?.sourceStockLogId ?? "").slice(0, 128),
          receiptThumb: thumb.slice(0, 8e4),
          receiptCount: Math.min(10, receipts.length),
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        isUpdate: Boolean(existing),
        newReceipts,
        removedReceiptIds: safeRemovedIds
      });
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: values.mode,
        businessId: resolvedBusinessId,
        action: existing ? "expense_updated" : "expense_created",
        summary: `${existing ? "Updated" : "Logged"} ${values.mode} expense: ${values.title.trim().slice(0, 200)}`,
        entityType: "expense",
        entityId: expenseId,
        amount: amountRounded,
        currency: values.currency
      });
      res.json({ expenseId, expenses: nextExpenses, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.post("/expenses/import", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = expenseImportBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid expense CSV batch." });
        return;
      }
      const now = /* @__PURE__ */ new Date();
      const resolvedBusinessId = (parsed.data.businessId || "").slice(0, 128);
      let totalImportedAmount = 0;
      const rowsToInsert = parsed.data.rows.map((row) => {
        const amountRounded = clampMoney(row.amount);
        totalImportedAmount = Math.round((totalImportedAmount + amountRounded) * 100) / 100;
        const payment = resolveExpensePaymentServer({
          amount: amountRounded,
          paidAmount: row.paidAmount,
          dueAmount: row.dueAmount,
          paymentStatus: row.paymentStatus
        });
        return {
          id: generateServerId("exp"),
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: row.mode === "business" ? resolvedBusinessId : "",
          mode: row.mode,
          title: row.title.trim().slice(0, 200),
          description: row.description.trim().slice(0, 4e3),
          category: row.category.trim().slice(0, 64),
          amount: amountRounded,
          paidAmount: payment.paidAmount,
          dueAmount: payment.dueAmount,
          paymentStatus: payment.paymentStatus,
          quantity: Math.max(0, Math.min(9999999, Math.round((row.quantity || 0) * 100) / 100)),
          unitPrice: clampMoney(row.unitPrice),
          currency: row.currency,
          date: row.date,
          paymentMethod: row.paymentMethod,
          adAccountId: row.adAccountId.trim().slice(0, 120),
          campaignName: row.campaignName.trim().slice(0, 160),
          partnerOrAgency: row.partnerOrAgency.trim().slice(0, 160),
          modelName: row.modelName.trim().slice(0, 120),
          photographerName: row.photographerName.trim().slice(0, 120),
          studioName: row.studioName.trim().slice(0, 120),
          vendorOrCourier: row.vendorOrCourier.trim().slice(0, 160),
          sourceProductId: "",
          sourceStockLogId: "",
          receiptThumb: "",
          receiptCount: 0,
          createdAt: now,
          updatedAt: now
        };
      });
      const nextExpenses = await insertExpenseBatchInDb(authed.uid, rowsToInsert);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: resolvedBusinessId,
        action: "expense_created",
        summary: `Imported ${rowsToInsert.length} expense(s) via CSV`,
        entityType: "expense",
        entityId: "",
        amount: totalImportedAmount,
        currency: "BDT"
      });
      res.json({
        importedCount: rowsToInsert.length,
        expenses: nextExpenses,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/expenses/:id/payment", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const expenseId = assertSafeId(req.params.id, "expense ID");
      const parsed = z2.object({ nextPaidAmount: z2.coerce.number().min(0).max(999999999) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid payment amount." });
        return;
      }
      const target = await getExpenseByIdInDb(authed.uid, expenseId);
      if (!target) {
        res.status(404).json({ error: "Expense not found." });
        return;
      }
      const payment = resolveExpensePaymentServer({
        amount: Number(target.amount) || 0,
        paidAmount: parsed.data.nextPaidAmount
      });
      const nextExpenses = await updateExpensePaymentInDb(authed.uid, expenseId, payment);
      const statusNote = payment.paymentStatus === "paid" ? "marked fully paid" : payment.paymentStatus === "partial" ? `partial paid (${payment.paidAmount} paid, ${payment.dueAmount} due)` : `marked due (${payment.dueAmount} due)`;
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: target.mode || "business",
        businessId: target.businessId || "",
        action: "expense_updated",
        summary: `Expense "${target.title}" ${statusNote}`,
        entityType: "expense",
        entityId: expenseId,
        amount: payment.paidAmount,
        currency: target.currency || "BDT"
      });
      res.json({ expenses: nextExpenses, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/expenses/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const expenseId = assertSafeId(req.params.id, "expense ID");
      const target = await getExpenseByIdInDb(authed.uid, expenseId);
      const nextExpenses = await deleteExpenseInDb(authed.uid, expenseId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: target.mode || "business",
          businessId: target.businessId || "",
          action: "expense_deleted",
          summary: `Deleted expense: ${target.title}`,
          entityType: "expense",
          entityId: expenseId,
          amount: Number(target.amount) || 0,
          currency: target.currency || "BDT"
        });
      }
      res.json({ expenses: nextExpenses, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.get("/products/:id/photos", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const productId = assertSafeId(req.params.id, "product ID");
      const photos = await listProductPhotosInDb(authed.uid, productId);
      res.json({ photos });
    } catch (err) {
      next(err);
    }
  });
  router.post("/products/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        existingId: z2.string().max(128).optional(),
        businessId: z2.string().max(128).optional(),
        values: z2.object({
          name: z2.string().trim().min(1).max(200),
          sku: z2.string().trim().min(1).max(60),
          category: z2.string().trim().min(1).max(80),
          purchaseCost: z2.coerce.number().min(0).max(999999999),
          sellingPrice: z2.coerce.number().min(0).max(999999999),
          currency: z2.enum(["BDT", "USD"]),
          stockQty: z2.coerce.number().int().min(0).max(9999999),
          lowStockThreshold: z2.coerce.number().int().min(0).max(99999),
          notes: z2.string().trim().max(4e3).default(""),
          variants: z2.array(
            z2.object({
              id: z2.string().trim().max(64).optional(),
              color: z2.string().trim().min(1).max(60),
              hex: z2.string().trim().max(20).optional(),
              sizes: z2.array(
                z2.object({
                  size: z2.string().trim().min(1).max(32),
                  quantity: z2.coerce.number().int().min(0).max(999999)
                })
              ).max(40).default([]),
              quantity: z2.coerce.number().int().min(0).max(999999).optional()
            })
          ).max(40).default([]),
          attributes: z2.object({
            brand: z2.string().trim().max(100).optional(),
            fabricOrMaterial: z2.string().trim().max(120).optional(),
            fitOrStyle: z2.string().trim().max(120).optional(),
            shadeOrFlavor: z2.string().trim().max(120).optional(),
            volumeOrWeight: z2.string().trim().max(80).optional(),
            expiryDate: z2.string().trim().max(32).optional(),
            modelCode: z2.string().trim().max(80).optional(),
            warrantyMonths: z2.coerce.number().int().min(0).max(240).optional(),
            dimensions: z2.string().trim().max(120).optional()
          }).default({}),
          logInitialExpense: z2.boolean().optional().default(true),
          initialExpensePaymentStatus: z2.enum(["paid", "partial", "due"]).optional().default("paid"),
          initialExpensePaidAmount: z2.coerce.number().min(0).max(999999999).optional()
        }),
        photos: z2.array(stagedAssetSchema).max(20).default([]),
        removedPhotoIds: z2.array(z2.string().max(128)).max(30).default([])
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid product data." });
        return;
      }
      const { existingId, businessId, values, photos, removedPhotoIds } = parsed.data;
      const productId = existingId ? assertSafeId(existingId, "product ID") : generateServerId("prd");
      const now = /* @__PURE__ */ new Date();
      const existing = existingId ? await getProductByIdInDb(authed.uid, productId) : null;
      const captionUpdates = [];
      const newPhotos = [];
      for (const photo of photos.slice(0, 20)) {
        if (photo.isExisting && photo.id) {
          captionUpdates.push({
            id: assertSafeId(photo.id, "photo ID"),
            caption: (photo.caption || "").trim().slice(0, 300)
          });
        } else {
          newPhotos.push({
            id: generateServerId("pph"),
            productId,
            userId: authed.uid,
            fileName: photo.fileName.slice(0, 200) || "product.jpg",
            mimeType: photo.mimeType,
            caption: (photo.caption || "").trim().slice(0, 300),
            width: Math.max(1, Math.min(8e3, Math.round(photo.width))),
            height: Math.max(1, Math.min(8e3, Math.round(photo.height))),
            sizeBytes: Math.max(1, Math.min(7e5, photo.dataUrl.length)),
            dataUrl: photo.dataUrl.slice(0, 7e5),
            createdAt: now,
            updatedAt: now
          });
        }
      }
      const thumb = photos.find((p) => p.thumbDataUrl)?.thumbDataUrl || (photos.length > 0 ? existing?.thumbnailUrl || "" : "");
      const resolvedBusinessId = (businessId !== void 0 ? businessId : existing?.businessId || "").slice(0, 128);
      const purchaseCost = clampMoney(values.purchaseCost);
      const sanitizedVariants = (values.variants || []).map((v, idx) => {
        const sizes = (v.sizes || []).map((sz) => ({
          size: sz.size.trim().slice(0, 32),
          quantity: Math.max(0, Math.round(Number(sz.quantity) || 0))
        }));
        const colorQty = sizes.length > 0 ? sizes.reduce((sum, sz) => sum + sz.quantity, 0) : Math.max(0, Math.round(Number(v.quantity) || 0));
        return {
          id: (v.id || `var_${idx + 1}`).slice(0, 64),
          color: v.color.trim().slice(0, 60),
          hex: (v.hex || "").trim().slice(0, 20),
          sizes,
          quantity: colorQty
        };
      }).filter((v) => v.color !== "");
      const variantsTotalStock = sanitizedVariants.reduce(
        (sum, v) => sum + (v.quantity || 0),
        0
      );
      const stockQty = sanitizedVariants.length > 0 ? variantsTotalStock : Math.max(0, Math.round(values.stockQty));
      const cleanName = values.name.trim().slice(0, 200);
      const cleanSku = values.sku.trim().slice(0, 60);
      const nextProducts = await upsertProductWithPhotosInDb({
        productRow: {
          id: productId,
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: resolvedBusinessId,
          name: cleanName,
          sku: cleanSku,
          category: values.category.trim().slice(0, 80),
          purchaseCost,
          sellingPrice: clampMoney(values.sellingPrice),
          currency: values.currency,
          stockQty,
          lowStockThreshold: Math.max(0, Math.round(values.lowStockThreshold)),
          notes: values.notes.trim().slice(0, 4e3),
          variants: sanitizedVariants,
          attributes: values.attributes || {},
          thumbnailUrl: thumb.slice(0, 8e4),
          photoCount: Math.min(20, photos.length),
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        isUpdate: Boolean(existing),
        newPhotos,
        captionUpdates,
        removedPhotoIds: removedPhotoIds.map((pid) => assertSafeId(pid, "photo ID"))
      });
      const prevStock = Number(existing?.stockQty) || 0;
      let nextExpenses = void 0;
      if (!existing && stockQty > 0) {
        const stockLogId = await appendProductStockLogInDb({
          userId: authed.uid,
          businessId: resolvedBusinessId,
          productId,
          productName: cleanName,
          sku: cleanSku,
          changeType: "initial",
          quantityDelta: stockQty,
          previousQty: 0,
          newQty: stockQty,
          unitCost: purchaseCost,
          date: getTodayDhakaDate(),
          notes: "Initial stock created"
        });
        const initialInventoryTotal = clampMoney(stockQty * purchaseCost);
        if (values.logInitialExpense !== false && initialInventoryTotal > 0) {
          const payment = resolveExpensePaymentServer({
            amount: initialInventoryTotal,
            paidAmount: values.initialExpensePaidAmount,
            paymentStatus: values.initialExpensePaymentStatus
          });
          nextExpenses = await upsertExpenseWithReceiptsInDb({
            expenseRow: {
              id: generateServerId("exp"),
              userId: authed.uid,
              userEmail: authed.email.slice(0, 254),
              businessId: resolvedBusinessId,
              mode: "business",
              title: `Stock Purchase: ${cleanName} (${cleanSku})`.slice(0, 200),
              description: `Auto-added from initial inventory (${stockQty} pcs \xD7 ${purchaseCost} ${values.currency}). Edit Paid/Due anytime.`,
              category: "raw_materials",
              amount: initialInventoryTotal,
              paidAmount: payment.paidAmount,
              dueAmount: payment.dueAmount,
              paymentStatus: payment.paymentStatus,
              quantity: stockQty,
              unitPrice: purchaseCost,
              currency: values.currency,
              date: getTodayDhakaDate(),
              paymentMethod: "Cash",
              adAccountId: "",
              campaignName: "",
              partnerOrAgency: "",
              modelName: "",
              photographerName: "",
              studioName: "",
              vendorOrCourier: "",
              sourceProductId: productId,
              sourceStockLogId: stockLogId || "",
              receiptThumb: "",
              receiptCount: 0,
              createdAt: now,
              updatedAt: now
            },
            isUpdate: false,
            newReceipts: [],
            removedReceiptIds: []
          });
        }
      } else if (existing && stockQty !== prevStock) {
        await appendProductStockLogInDb({
          userId: authed.uid,
          businessId: resolvedBusinessId,
          productId,
          productName: cleanName,
          sku: cleanSku,
          changeType: "manual_adjust",
          quantityDelta: stockQty - prevStock,
          previousQty: prevStock,
          newQty: stockQty,
          unitCost: purchaseCost,
          date: getTodayDhakaDate(),
          notes: "Stock updated from product form"
        });
      }
      const [nextStockLogs, logs] = await Promise.all([
        listProductStockLogsInDb(authed.uid),
        appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: resolvedBusinessId,
          action: existing ? "product_updated" : "product_created",
          summary: `${existing ? "Updated" : "Added"} product ${cleanSku}: ${cleanName} (${stockQty} units)`,
          entityType: "product",
          entityId: productId,
          amount: purchaseCost * stockQty,
          currency: values.currency
        })
      ]);
      res.json({
        productId,
        products: nextProducts,
        productStockLogs: nextStockLogs,
        ...nextExpenses ? { expenses: nextExpenses } : {},
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/products/:id/restock", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const productId = assertSafeId(req.params.id, "product ID");
      const parsed = z2.object({
        quantityAdded: z2.coerce.number().int().min(1).max(9999999),
        variantColor: z2.string().trim().max(60).default(""),
        variantSize: z2.string().trim().max(32).default(""),
        unitCost: z2.coerce.number().min(0).max(999999999).optional(),
        date: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        notes: z2.string().trim().max(400).default(""),
        logExpense: z2.boolean().optional().default(true),
        expensePaymentStatus: z2.enum(["paid", "partial", "due"]).optional().default("paid"),
        expensePaidAmount: z2.coerce.number().min(0).max(999999999).optional()
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid restock request." });
        return;
      }
      const result = await restockProductInDb(authed.uid, productId, parsed.data);
      if (!result) {
        res.status(404).json({ error: "Product not found." });
        return;
      }
      const variantTag = [parsed.data.variantColor, parsed.data.variantSize].filter(Boolean).join(" / ");
      const effectiveUnitCost = Number(result.product.purchaseCost) || 0;
      const restockCostTotal = clampMoney(effectiveUnitCost * parsed.data.quantityAdded);
      let nextExpenses = void 0;
      if (parsed.data.logExpense !== false && restockCostTotal > 0) {
        const now = /* @__PURE__ */ new Date();
        const payment = resolveExpensePaymentServer({
          amount: restockCostTotal,
          paidAmount: parsed.data.expensePaidAmount,
          paymentStatus: parsed.data.expensePaymentStatus
        });
        nextExpenses = await upsertExpenseWithReceiptsInDb({
          expenseRow: {
            id: generateServerId("exp"),
            userId: authed.uid,
            userEmail: authed.email.slice(0, 254),
            businessId: result.product.businessId || "",
            mode: "business",
            title: `Restock: ${result.product.name}${variantTag ? ` (${variantTag})` : ""}`.slice(0, 200),
            description: `Auto-added from inventory restock (+${parsed.data.quantityAdded} pcs \xD7 ${effectiveUnitCost} ${result.product.currency})${parsed.data.notes ? ` \xB7 ${parsed.data.notes}` : ""}`.slice(0, 4e3),
            category: "raw_materials",
            amount: restockCostTotal,
            paidAmount: payment.paidAmount,
            dueAmount: payment.dueAmount,
            paymentStatus: payment.paymentStatus,
            quantity: parsed.data.quantityAdded,
            unitPrice: effectiveUnitCost,
            currency: result.product.currency || "BDT",
            date: parsed.data.date,
            paymentMethod: "Cash",
            adAccountId: "",
            campaignName: "",
            partnerOrAgency: "",
            modelName: "",
            photographerName: "",
            studioName: "",
            vendorOrCourier: "",
            sourceProductId: productId,
            sourceStockLogId: result.stockLogId || "",
            receiptThumb: "",
            receiptCount: 0,
            createdAt: now,
            updatedAt: now
          },
          isUpdate: false,
          newReceipts: [],
          removedReceiptIds: []
        });
      }
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: result.product.businessId || "",
        action: "product_restocked",
        summary: `Restocked +${parsed.data.quantityAdded} units of ${result.product.sku}: ${result.product.name}${variantTag ? ` (${variantTag})` : ""}`,
        entityType: "product",
        entityId: productId,
        amount: restockCostTotal,
        currency: result.product.currency || "BDT"
      });
      res.json({
        products: result.products,
        productStockLogs: result.productStockLogs,
        ...nextExpenses ? { expenses: nextExpenses } : {},
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/products/:id/stock", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const productId = assertSafeId(req.params.id, "product ID");
      const parsed = z2.object({ newStockQty: z2.coerce.number().min(0).max(9999999) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid stock quantity." });
        return;
      }
      const target = await getProductByIdInDb(authed.uid, productId);
      if (!target) {
        res.status(404).json({ error: "Product not found." });
        return;
      }
      const cleanQty = Math.max(0, Math.min(9999999, Math.round(parsed.data.newStockQty)));
      const stockResult = await adjustProductStockInDb(
        authed.uid,
        productId,
        cleanQty,
        getTodayDhakaDate()
      );
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: target.businessId || "",
        action: "product_updated",
        summary: `Adjusted stock for ${target.sku} (${target.name}) to ${cleanQty} units`,
        entityType: "product",
        entityId: productId,
        amount: (Number(target.purchaseCost) || 0) * cleanQty,
        currency: target.currency || "BDT"
      });
      res.json({
        products: stockResult.products,
        productStockLogs: stockResult.productStockLogs,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/products/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const productId = assertSafeId(req.params.id, "product ID");
      const target = await getProductByIdInDb(authed.uid, productId);
      const nextProducts = await deleteProductInDb(authed.uid, productId);
      const [nextStockLogs, snap] = await Promise.all([
        listProductStockLogsInDb(authed.uid),
        getWorkspaceSnapshotInDb(authed.uid)
      ]);
      let logs = snap.activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: target.businessId || "",
          action: "product_deleted",
          summary: `Removed product ${target.sku}: ${target.name}`,
          entityType: "product",
          entityId: productId,
          amount: (Number(target.purchaseCost) || 0) * (Number(target.stockQty) || 0),
          currency: target.currency || "BDT"
        });
      }
      res.json({ products: nextProducts, productStockLogs: nextStockLogs, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.post("/customers/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        existingId: z2.string().max(128).optional(),
        businessId: z2.string().max(128).optional(),
        recordOrder: z2.boolean().optional(),
        values: z2.object({
          serialNumber: z2.coerce.number().int().min(1).max(9999999).default(1),
          orderDate: z2.string().max(20).default(""),
          bookedDate: z2.string().max(20).default(""),
          name: z2.string().trim().min(1).max(140),
          phone: z2.string().trim().min(5).max(30),
          numberOption: z2.enum(["Call / Phone", "WhatsApp", "bKash", "Nagad", "Rocket", "Alternate"]).default("Call / Phone"),
          email: z2.string().trim().max(140).default(""),
          address: z2.string().trim().max(240).default(""),
          district: z2.string().trim().max(80).default("Dhaka"),
          zone: z2.string().trim().max(80).default(""),
          area: z2.string().trim().max(80).default(""),
          itemType: z2.enum(["parcel", "document"]).default("parcel"),
          storeName: z2.string().trim().max(120).default(""),
          merchantOrderId: z2.string().trim().max(64).default(""),
          itemWeight: z2.coerce.number().min(0.1).max(500).default(0.5),
          productName: z2.string().trim().max(160).default(""),
          productSize: z2.string().trim().max(40).default(""),
          quantity: z2.coerce.number().min(0).max(99999).default(1),
          unitPrice: z2.coerce.number().min(0).max(999999999).default(0),
          items: z2.array(
            z2.object({
              id: z2.string().trim().max(64).optional(),
              productId: z2.string().trim().max(128).optional().default(""),
              productName: z2.string().trim().max(160).default(""),
              productColor: z2.string().trim().max(60).optional().default(""),
              productSize: z2.string().trim().max(40).default(""),
              quantity: z2.coerce.number().min(0).max(99999).default(1),
              unitPrice: z2.coerce.number().min(0).max(999999999).default(0)
            })
          ).max(30).optional(),
          deliveryCharge: z2.coerce.number().min(0).max(999999999).default(0),
          actualDeliveryCharge: z2.union([z2.literal(""), z2.null(), z2.coerce.number().min(0).max(999999999)]).optional(),
          amountToCollect: z2.coerce.number().min(0).max(999999999).default(0),
          paidAmount: z2.coerce.number().min(0).max(999999999).default(0),
          dueAmount: z2.coerce.number().min(0).max(999999999).default(0),
          orderDetails: z2.string().trim().max(500).default(""),
          orderStatus: z2.enum(CUSTOMER_ORDER_STATUS_ENUM).default("pending"),
          returnReason: z2.string().trim().max(500).default(""),
          source: z2.enum(["manual", "csv", "website"]).default("manual"),
          approvalStatus: z2.enum(["approved", "pending_approval", "rejected"]).default("approved"),
          externalOrderId: z2.string().trim().max(120).default(""),
          notes: z2.string().trim().max(1e3).default("")
        })
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid customer data." });
        return;
      }
      const { existingId, businessId, recordOrder, values } = parsed.data;
      const customerId = existingId ? assertSafeId(existingId, "customer ID") : generateServerId("cst");
      const now = /* @__PURE__ */ new Date();
      const existing = existingId ? await getCustomerByIdInDb(authed.uid, customerId) : null;
      const resolvedBusinessId = (businessId !== void 0 ? businessId : existing?.businessId || "").slice(0, 128);
      const sanitizedItems = (values.items || []).map((item, idx) => ({
        id: (item.id || `item_${idx + 1}`).slice(0, 64),
        productId: (item.productId || "").trim().slice(0, 128),
        productName: item.productName.trim().slice(0, 160),
        productColor: (item.productColor || "").trim().slice(0, 60),
        productSize: item.productSize.trim().slice(0, 40),
        quantity: Math.max(0, Math.min(99999, Number(item.quantity) || 0)),
        unitPrice: clampMoney(item.unitPrice)
      })).filter(
        (item) => item.productId !== "" || item.productName !== "" || item.productColor !== "" || item.productSize !== "" || item.unitPrice > 0 || item.quantity > 0
      );
      const deliveryCharge = clampMoney(values.deliveryCharge);
      const explicitAmountToCollect = clampMoney(values.amountToCollect);
      let quantity = Math.max(0, Math.min(99999, Number(values.quantity) || 0));
      let unitPrice = clampMoney(values.unitPrice);
      let resolvedProductName = values.productName.trim().slice(0, 160);
      let resolvedProductSize = values.productSize.trim().slice(0, 40);
      let productSubtotal = Math.round(quantity * unitPrice * 100) / 100;
      if (sanitizedItems.length > 0) {
        quantity = sanitizedItems.reduce((sum, item) => sum + item.quantity, 0);
        const itemsSubtotal = Math.round(
          sanitizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100
        ) / 100;
        if (itemsSubtotal > 0) {
          productSubtotal = itemsSubtotal;
        } else if (explicitAmountToCollect > 0) {
          productSubtotal = Math.max(
            0,
            Math.round((explicitAmountToCollect - deliveryCharge) * 100) / 100
          );
        } else {
          productSubtotal = 0;
        }
        unitPrice = sanitizedItems.length === 1 ? sanitizedItems[0].unitPrice > 0 ? sanitizedItems[0].unitPrice : quantity > 0 ? Math.round(productSubtotal / quantity * 100) / 100 : 0 : quantity > 0 ? Math.round(productSubtotal / quantity * 100) / 100 : sanitizedItems[0].unitPrice;
        const namesSummary = sanitizedItems.map((item) => item.productName).filter(Boolean).join(", ");
        if (namesSummary) {
          resolvedProductName = namesSummary.slice(0, 160);
        }
        const sizesSummary = sanitizedItems.map((item) => item.productSize).filter(Boolean).join(", ");
        if (sizesSummary) {
          resolvedProductSize = sizesSummary.slice(0, 40);
        }
      } else if (productSubtotal === 0 && explicitAmountToCollect > 0) {
        productSubtotal = Math.max(
          0,
          Math.round((explicitAmountToCollect - deliveryCharge) * 100) / 100
        );
      }
      const resolvedAmountToCollect = explicitAmountToCollect > 0 && productSubtotal === 0 ? explicitAmountToCollect : Math.round((productSubtotal + deliveryCharge) * 100) / 100;
      const canonicalStatus = normalizeOrderStatusServer(values.orderStatus);
      const isReturned = RETURN_STATUS_SET.has(canonicalStatus);
      const hasOrderInfo = Boolean(
        resolvedProductName || sanitizedItems.length > 0 || productSubtotal > 0 || deliveryCharge > 0 || resolvedAmountToCollect > 0
      );
      const serialNumber = Math.max(
        1,
        Math.min(
          9999999,
          Math.round(Number(values.serialNumber) || Number(existing?.serialNumber) || 1)
        )
      );
      const resolvedOrderDate = (values.orderDate || "").trim().slice(0, 10) || existing?.orderDate || existing?.lastOrderDate || getTodayDhakaDate();
      const baseOrders = existing ? Number(existing.totalOrders) || 0 : 0;
      const baseSpent = existing ? Number(existing.totalSpent) || 0 : 0;
      const effectiveNewRevenue = isReturned ? 0 : productSubtotal;
      let nextOrders = baseOrders;
      let nextSpent = baseSpent;
      if (!existing) {
        nextOrders = hasOrderInfo ? 1 : 0;
        nextSpent = hasOrderInfo ? effectiveNewRevenue : 0;
      } else if (recordOrder && hasOrderInfo) {
        nextOrders = Math.min(999999, baseOrders + 1);
        nextSpent = Math.min(
          999999999,
          Math.round((baseSpent + effectiveNewRevenue) * 100) / 100
        );
      } else {
        nextOrders = baseOrders === 0 && hasOrderInfo ? 1 : baseOrders;
        if (baseOrders <= 1) {
          nextSpent = effectiveNewRevenue;
        } else {
          const oldTotals = getCustomerOrderTotalsServer(
            existing
          );
          const wasReturned = RETURN_STATUS_SET.has(
            normalizeOrderStatusServer(existing.orderStatus)
          );
          const oldOrderRevenue = wasReturned ? 0 : oldTotals.productSubtotal;
          nextSpent = Math.max(
            0,
            Math.min(
              999999999,
              Math.round((baseSpent - oldOrderRevenue + effectiveNewRevenue) * 100) / 100
            )
          );
        }
      }
      const nextLastOrderDate = recordOrder && hasOrderInfo ? resolvedOrderDate : existing ? existing.lastOrderDate || resolvedOrderDate : resolvedOrderDate;
      const itemWeight = Math.max(
        0.1,
        Math.min(500, Math.round((Number(values.itemWeight) || 0.5) * 100) / 100)
      );
      let paidAmount = clampMoney(values.paidAmount);
      let dueAmount = clampMoney(values.dueAmount);
      const referenceTotal = resolvedAmountToCollect > 0 ? resolvedAmountToCollect : nextSpent;
      if (canonicalStatus === "paid_return") {
        dueAmount = Math.max(0, Math.round((deliveryCharge - paidAmount) * 100) / 100);
      } else if (isReturned) {
        paidAmount = 0;
        dueAmount = 0;
      } else if (canonicalStatus === "paid_delivered" && paidAmount === 0 && dueAmount === 0 && referenceTotal > 0) {
        paidAmount = referenceTotal;
        dueAmount = 0;
      } else if (canonicalStatus === "due" && dueAmount <= 1e-3 && referenceTotal > 0) {
        if (paidAmount >= referenceTotal - 0.01) {
          paidAmount = 0;
        }
        dueAmount = Math.max(0, Math.round((referenceTotal - paidAmount) * 100) / 100);
      } else if (canonicalStatus !== "paid_delivered" && existing && normalizeOrderStatusServer(existing.orderStatus) === "paid_delivered" && paidAmount >= referenceTotal - 0.01 && referenceTotal > 0) {
        paidAmount = 0;
        dueAmount = referenceTotal;
      }
      const resolvedBookedDate = canonicalStatus === "booked" ? (values.bookedDate || "").trim().slice(0, 10) || existing?.bookedDate || getTodayDhakaDate() : (values.bookedDate || "").trim().slice(0, 10);
      const cleanName = values.name.trim().slice(0, 140);
      const cleanPhone = values.phone.trim().slice(0, 20);
      const resolvedApprovalStatus = values.approvalStatus || existing?.approvalStatus || "approved";
      const resolvedSource = values.source || existing?.source || "manual";
      const resolvedExternalOrderId = (values.externalOrderId || existing?.externalOrderId || "").slice(0, 120);
      const invResult = await reconcileCustomerOrderInventoryInDb({
        uid: authed.uid,
        businessId: resolvedBusinessId,
        customerId,
        customerName: cleanName,
        orderStatus: resolvedApprovalStatus === "approved" ? canonicalStatus : "rejected",
        orderDate: resolvedOrderDate,
        oldDeducted: Array.isArray(existing?.stockDeductedItems) ? existing.stockDeductedItems : [],
        orderItems: resolvedApprovalStatus === "approved" ? sanitizedItems : []
      });
      const resolvedActualDeliveryCharge = values.actualDeliveryCharge === void 0 ? existing?.actualDeliveryCharge ?? null : values.actualDeliveryCharge === "" || values.actualDeliveryCharge === null ? null : clampMoney(values.actualDeliveryCharge);
      const nextCustomers = await upsertCustomerInDb(
        {
          id: customerId,
          userId: authed.uid,
          businessId: resolvedBusinessId,
          serialNumber,
          orderDate: resolvedOrderDate,
          bookedDate: resolvedBookedDate,
          name: cleanName,
          phone: cleanPhone,
          numberOption: values.numberOption,
          email: values.email.trim().slice(0, 140),
          address: values.address.trim().slice(0, 240),
          district: values.district.trim().slice(0, 80) || "Dhaka",
          zone: (values.zone || "").trim().slice(0, 80),
          area: (values.area || "").trim().slice(0, 80),
          itemType: values.itemType === "document" ? "document" : "parcel",
          storeName: (values.storeName || "").trim().slice(0, 120),
          merchantOrderId: (values.merchantOrderId || "").trim().slice(0, 64),
          itemWeight,
          productName: resolvedProductName,
          productSize: resolvedProductSize,
          quantity,
          unitPrice,
          items: sanitizedItems,
          deliveryCharge,
          actualDeliveryCharge: resolvedActualDeliveryCharge,
          amountToCollect: resolvedAmountToCollect,
          paidAmount,
          dueAmount,
          stockDeductedItems: invResult.nextDeductedItems,
          orderDetails: values.orderDetails.trim().slice(0, 500),
          orderStatus: canonicalStatus,
          returnReason: (values.returnReason || "").trim().slice(0, 500),
          source: resolvedSource,
          approvalStatus: resolvedApprovalStatus,
          externalOrderId: resolvedExternalOrderId,
          notes: values.notes.trim().slice(0, 1e3),
          totalOrders: nextOrders,
          totalSpent: nextSpent,
          lastOrderDate: nextLastOrderDate,
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        Boolean(existing)
      );
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: resolvedBusinessId,
        action: existing ? "customer_updated" : "customer_created",
        summary: `${existing ? "Updated" : "Added"} order: ${cleanName} (${cleanPhone})${resolvedProductName ? ` \xB7 ${resolvedProductName}` : ""}`,
        entityType: "customer",
        entityId: customerId,
        amount: effectiveNewRevenue,
        currency: "BDT"
      });
      res.json({
        customerId,
        customers: nextCustomers,
        products: invResult.products,
        productStockLogs: invResult.productStockLogs,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/customers/import", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const BD_PHONE_RE = /^(?:\+?88)?01[3-9]\d{8}$/;
      const normalizeBdPhoneServer = (raw) => {
        const compact = raw.replace(/[\s\-()]/g, "");
        if (/^01[3-9]\d{8}$/.test(compact)) return `+88${compact}`;
        if (/^8801[3-9]\d{8}$/.test(compact)) return `+${compact}`;
        if (/^\+8801[3-9]\d{8}$/.test(compact)) return compact;
        return raw.trim();
      };
      const rowSchema = z2.object({
        serialNumber: z2.coerce.number().int().min(0).max(9999999).optional().default(0),
        orderDate: z2.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v)).default(""),
        bookedDate: z2.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v)).default(""),
        name: z2.string().trim().min(1).max(140),
        phone: z2.string().trim().refine((v) => BD_PHONE_RE.test(v.replace(/[\s\-()]/g, "")), "Invalid BD phone").transform((v) => normalizeBdPhoneServer(v)),
        numberOption: z2.enum(["Call / Phone", "WhatsApp", "bKash", "Nagad", "Rocket", "Alternate"]).default("Call / Phone"),
        email: z2.string().trim().max(140).default(""),
        address: z2.string().trim().max(240).default(""),
        district: z2.string().trim().max(80).default("Dhaka"),
        zone: z2.string().trim().max(80).default(""),
        area: z2.string().trim().max(80).default(""),
        itemType: z2.enum(["parcel", "document"]).default("parcel"),
        storeName: z2.string().trim().max(120).default(""),
        merchantOrderId: z2.string().trim().max(64).default(""),
        itemWeight: z2.coerce.number().min(0.1).max(500).default(0.5),
        productName: z2.string().trim().max(160).default(""),
        productColor: z2.string().trim().max(60).default(""),
        productSize: z2.string().trim().max(40).default(""),
        quantity: z2.coerce.number().min(1).max(99999).default(1),
        unitPrice: z2.coerce.number().min(0).max(999999999).default(0),
        items: z2.array(
          z2.object({
            id: z2.string().trim().max(64).optional(),
            productId: z2.string().trim().max(128).optional().default(""),
            productName: z2.string().trim().max(160).default(""),
            productColor: z2.string().trim().max(60).optional().default(""),
            productSize: z2.string().trim().max(40).default(""),
            quantity: z2.coerce.number().min(0).max(99999).default(1),
            unitPrice: z2.coerce.number().min(0).max(999999999).default(0)
          })
        ).max(30).optional(),
        deliveryCharge: z2.coerce.number().min(0).max(999999999).default(0),
        actualDeliveryCharge: z2.union([z2.literal(""), z2.null(), z2.coerce.number().min(0).max(999999999)]).optional(),
        amountToCollect: z2.coerce.number().min(0).max(999999999).default(0),
        paidAmount: z2.coerce.number().min(0).max(999999999).optional(),
        dueAmount: z2.coerce.number().min(0).max(999999999).optional(),
        orderStatus: z2.enum(CUSTOMER_ORDER_STATUS_ENUM).default("pending"),
        returnReason: z2.string().trim().max(500).default(""),
        orderDetails: z2.string().trim().max(500).default(""),
        notes: z2.string().trim().max(1e3).default("")
      });
      const batchSchema = z2.object({
        businessId: z2.string().max(128).optional(),
        rows: z2.array(rowSchema).min(1).max(500)
      });
      const parsed = batchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid customer CSV import batch."
        });
        return;
      }
      const resolvedBusinessId = (parsed.data.businessId || "").slice(0, 128);
      const existingCustomers = await listCustomersInDb(authed.uid);
      const matchingBusiness = existingCustomers.filter(
        (c) => (c.businessId || "") === resolvedBusinessId
      );
      let serialCursor = matchingBusiness.reduce((max, c) => Math.max(max, Number(c.serialNumber) || 0), 0) + 1;
      const now = /* @__PURE__ */ new Date();
      const todayDhaka = getTodayDhakaDate();
      let nextCustomers = existingCustomers;
      let totalImportedRevenue = 0;
      for (const row of parsed.data.rows) {
        const customerId = generateServerId("cst");
        const serialNumber = row.serialNumber && row.serialNumber > 0 ? row.serialNumber : serialCursor++;
        if (serialNumber >= serialCursor) {
          serialCursor = serialNumber + 1;
        }
        const resolvedOrderDate = (row.orderDate || "").trim().slice(0, 10) || todayDhaka;
        const deliveryCharge = clampMoney(row.deliveryCharge);
        const explicitCollect = clampMoney(row.amountToCollect);
        const explicitItems = Array.isArray(row.items) && row.items.length > 0 ? row.items.map((it, idx) => ({
          id: (it.id || `item_${idx + 1}`).slice(0, 64),
          productId: (it.productId || "").trim().slice(0, 128),
          productName: it.productName.trim().slice(0, 160),
          productColor: (it.productColor || "").trim().slice(0, 60),
          productSize: it.productSize.trim().slice(0, 40),
          quantity: Math.max(1, Math.min(99999, Math.round(Number(it.quantity) || 1))),
          unitPrice: clampMoney(it.unitPrice)
        })) : null;
        let qty = Math.max(1, Math.min(99999, Math.round(Number(row.quantity) || 1)));
        let unitPrice = clampMoney(row.unitPrice);
        let productSubtotal = Math.round(qty * unitPrice * 100) / 100;
        let cleanProductName = row.productName.trim().slice(0, 160);
        const cleanColor = row.productColor.trim().slice(0, 60);
        let cleanSize = row.productSize.trim().slice(0, 40);
        if (explicitItems) {
          qty = explicitItems.reduce((s, it) => s + it.quantity, 0);
          productSubtotal = Math.round(
            explicitItems.reduce((s, it) => s + it.quantity * it.unitPrice, 0) * 100
          ) / 100;
          unitPrice = qty > 0 ? Math.round(productSubtotal / qty * 100) / 100 : 0;
          if (!cleanProductName) {
            cleanProductName = explicitItems.map((i) => i.productName).filter(Boolean).join(", ").slice(0, 160);
          }
          if (!cleanSize) {
            cleanSize = explicitItems.map((i) => i.productSize).filter(Boolean).join(", ").slice(0, 40);
          }
        } else if (productSubtotal === 0 && explicitCollect > 0) {
          productSubtotal = Math.max(
            0,
            Math.round((explicitCollect - deliveryCharge) * 100) / 100
          );
          unitPrice = Math.round(productSubtotal / qty * 100) / 100;
        }
        const resolvedAmountToCollect = explicitCollect > 0 && productSubtotal === 0 ? explicitCollect : Math.round((productSubtotal + deliveryCharge) * 100) / 100;
        const canonicalStatus = normalizeOrderStatusServer(row.orderStatus);
        const isReturned = RETURN_STATUS_SET.has(canonicalStatus);
        const netRevenue = isReturned ? 0 : productSubtotal;
        totalImportedRevenue = Math.round((totalImportedRevenue + netRevenue) * 100) / 100;
        const items = explicitItems ? explicitItems : cleanProductName || cleanColor || cleanSize || unitPrice > 0 ? [
          {
            id: "item_1",
            productId: "",
            productName: cleanProductName,
            productColor: cleanColor,
            productSize: cleanSize,
            quantity: qty,
            unitPrice
          }
        ] : [];
        const hasOrderInfo = Boolean(
          items.length > 0 || deliveryCharge > 0 || resolvedAmountToCollect > 0
        );
        let paidAmount = row.paidAmount !== void 0 ? clampMoney(row.paidAmount) : 0;
        let dueAmount = row.dueAmount !== void 0 ? clampMoney(row.dueAmount) : 0;
        if (canonicalStatus === "paid_return") {
          dueAmount = Math.max(0, Math.round((deliveryCharge - paidAmount) * 100) / 100);
        } else if (isReturned) {
          paidAmount = 0;
          dueAmount = 0;
        } else if (canonicalStatus === "paid_delivered") {
          paidAmount = resolvedAmountToCollect > 0 ? resolvedAmountToCollect : netRevenue;
          dueAmount = 0;
        } else if (row.paidAmount === void 0 && row.dueAmount === void 0) {
          paidAmount = 0;
          dueAmount = resolvedAmountToCollect;
        }
        const resolvedBookedDate = row.bookedDate.trim().slice(0, 10) || (canonicalStatus === "booked" ? resolvedOrderDate : "");
        nextCustomers = await upsertCustomerInDb(
          {
            id: customerId,
            userId: authed.uid,
            businessId: resolvedBusinessId,
            serialNumber,
            orderDate: resolvedOrderDate,
            bookedDate: resolvedBookedDate,
            name: row.name.trim().slice(0, 140),
            phone: row.phone.trim().slice(0, 20),
            numberOption: row.numberOption,
            email: row.email.trim().slice(0, 140),
            address: row.address.trim().slice(0, 240),
            district: row.district.trim().slice(0, 80) || "Dhaka",
            zone: row.zone.trim().slice(0, 80),
            area: row.area.trim().slice(0, 80),
            itemType: row.itemType === "document" ? "document" : "parcel",
            storeName: row.storeName.trim().slice(0, 120),
            merchantOrderId: row.merchantOrderId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64),
            itemWeight: Math.max(0.1, Math.min(500, Math.round((Number(row.itemWeight) || 0.5) * 100) / 100)),
            productName: cleanProductName,
            productSize: cleanSize,
            quantity: qty,
            unitPrice,
            items,
            deliveryCharge,
            actualDeliveryCharge: row.actualDeliveryCharge === void 0 || row.actualDeliveryCharge === null || row.actualDeliveryCharge === "" ? null : clampMoney(row.actualDeliveryCharge),
            amountToCollect: resolvedAmountToCollect,
            paidAmount,
            dueAmount,
            stockDeductedItems: [],
            orderDetails: row.orderDetails.trim().slice(0, 500),
            orderStatus: canonicalStatus,
            returnReason: row.returnReason.trim().slice(0, 500),
            source: "csv",
            approvalStatus: "approved",
            externalOrderId: "",
            notes: row.notes.trim().slice(0, 1e3),
            totalOrders: hasOrderInfo ? 1 : 0,
            totalSpent: hasOrderInfo ? netRevenue : 0,
            lastOrderDate: resolvedOrderDate,
            createdAt: now,
            updatedAt: now
          },
          false
        );
      }
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: resolvedBusinessId,
        action: "customer_created",
        summary: `Imported ${parsed.data.rows.length} customer(s) via CSV`,
        entityType: "customer",
        entityId: "",
        amount: totalImportedRevenue,
        currency: "BDT"
      });
      res.json({
        importedCount: parsed.data.rows.length,
        customers: nextCustomers,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/customers/:id/increment-metrics", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const customerId = assertSafeId(req.params.id, "customer ID");
      const parsed = z2.object({
        orderAmount: z2.coerce.number().min(0).max(999999999),
        orderDate: z2.string().trim().min(4).max(20)
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid order metrics." });
        return;
      }
      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: "Customer not found." });
        return;
      }
      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        totalOrders: Math.min(999999, (Number(target.totalOrders) || 0) + 1),
        totalSpent: Math.min(
          999999999,
          Math.round(((Number(target.totalSpent) || 0) + Math.max(0, parsed.data.orderAmount)) * 100) / 100
        ),
        lastOrderDate: parsed.data.orderDate.slice(0, 10)
      });
      res.json({ customers: nextCustomers });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/customers/:id/status", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const customerId = assertSafeId(req.params.id, "customer ID");
      const parsed = z2.object({
        orderStatus: z2.enum(CUSTOMER_ORDER_STATUS_ENUM),
        bookedDate: z2.string().max(20).optional(),
        returnReason: z2.string().trim().max(500).optional(),
        actualDeliveryCharge: z2.union([z2.null(), z2.coerce.number().min(0).max(999999999)]).optional()
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid order status." });
        return;
      }
      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: "Customer not found." });
        return;
      }
      const canonicalStatus = normalizeOrderStatusServer(parsed.data.orderStatus);
      const oldStatus = normalizeOrderStatusServer(target.orderStatus);
      const { bookedDate, returnReason, actualDeliveryCharge } = parsed.data;
      const currentPayment = resolveCustomerPaymentServer(target);
      const targetTotals = getCustomerOrderTotalsServer(target);
      const wasFullPaid = oldStatus === "paid_delivered" || currentPayment.billTotal > 0 && currentPayment.paidAmount >= currentPayment.billTotal - 0.01 && currentPayment.dueAmount <= 0.01;
      let nextPaid = currentPayment.paidAmount;
      let nextDue = currentPayment.dueAmount;
      if (canonicalStatus === "paid_delivered") {
        if (currentPayment.billTotal > 0) {
          nextPaid = currentPayment.billTotal;
          nextDue = 0;
        }
      } else if (canonicalStatus === "paid_return") {
        const targetDelivery = Math.max(0, Number(target.deliveryCharge) || 0);
        nextPaid = wasFullPaid ? targetDelivery : currentPayment.paidAmount;
        nextDue = Math.max(0, Math.round((targetDelivery - nextPaid) * 100) / 100);
      } else if (RETURN_STATUS_SET.has(canonicalStatus)) {
        nextPaid = 0;
        nextDue = 0;
      } else if (wasFullPaid || canonicalStatus === "due" && nextDue <= 1e-3) {
        nextPaid = 0;
        nextDue = currentPayment.billTotal;
      }
      const resolvedBookedDate = canonicalStatus === "booked" ? (bookedDate || target.bookedDate || getTodayDhakaDate()).trim().slice(0, 10) : target.bookedDate || "";
      const wasReturned = RETURN_STATUS_SET.has(normalizeOrderStatusServer(target.orderStatus));
      const nowReturned = RETURN_STATUS_SET.has(canonicalStatus);
      let nextTotalSpent = Number(target.totalSpent) || 0;
      if ((target.totalOrders || 0) <= 1) {
        nextTotalSpent = nowReturned ? 0 : targetTotals.productSubtotal;
      } else if (wasReturned && !nowReturned) {
        nextTotalSpent = Math.round((nextTotalSpent + targetTotals.productSubtotal) * 100) / 100;
      } else if (!wasReturned && nowReturned) {
        nextTotalSpent = Math.max(0, Math.round((nextTotalSpent - targetTotals.productSubtotal) * 100) / 100);
      }
      const invResult = await reconcileCustomerOrderInventoryInDb({
        uid: authed.uid,
        businessId: target.businessId || "",
        customerId,
        customerName: target.name,
        orderStatus: canonicalStatus,
        orderDate: target.orderDate || getTodayDhakaDate(),
        oldDeducted: Array.isArray(target.stockDeductedItems) ? target.stockDeductedItems : [],
        orderItems: targetTotals.items
      });
      const resolvedReturnReason = returnReason !== void 0 ? returnReason.slice(0, 500) : target.returnReason || "";
      const updateFields = {
        orderStatus: canonicalStatus,
        paidAmount: clampMoney(nextPaid),
        dueAmount: clampMoney(nextDue),
        bookedDate: resolvedBookedDate,
        returnReason: resolvedReturnReason,
        totalSpent: nextTotalSpent,
        stockDeductedItems: invResult.nextDeductedItems
      };
      if (actualDeliveryCharge !== void 0) {
        updateFields.actualDeliveryCharge = actualDeliveryCharge === null ? null : clampMoney(actualDeliveryCharge);
      }
      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, updateFields);
      const statusLabel = formatOrderStatusLabelServer(canonicalStatus, resolvedBookedDate);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: target.businessId || "",
        action: "customer_updated",
        summary: `Order status (${statusLabel}): ${target.name} (${target.phone})`,
        entityType: "customer",
        entityId: customerId,
        amount: 0,
        currency: "BDT"
      });
      res.json({
        customers: nextCustomers,
        products: invResult.products,
        productStockLogs: invResult.productStockLogs,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/customers/bulk-apply-pathao", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const itemSchema = z2.object({
        customerId: z2.string().trim().min(1).max(128),
        orderStatus: z2.enum(CUSTOMER_ORDER_STATUS_ENUM),
        actualDeliveryCharge: z2.union([z2.null(), z2.coerce.number().min(0).max(999999999)]).optional(),
        returnReason: z2.string().trim().max(500).optional()
      });
      const batchSchema = z2.object({
        updates: z2.array(itemSchema).min(1).max(200)
      });
      const parsed = batchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || "Invalid Pathao status batch."
        });
        return;
      }
      let appliedCount = 0;
      let latestCustomers = await listCustomersInDb(authed.uid);
      let latestProducts = await listProductsInDb(authed.uid);
      let latestStockLogs = await listProductStockLogsInDb(authed.uid);
      let businessIdForLog = "";
      for (const entry of parsed.data.updates) {
        const safeId = assertSafeId(entry.customerId, "customer ID");
        const target = await getCustomerByIdInDb(authed.uid, safeId);
        if (!target) continue;
        if (!businessIdForLog && target.businessId) {
          businessIdForLog = target.businessId;
        }
        const canonicalStatus = normalizeOrderStatusServer(entry.orderStatus);
        const oldStatus = normalizeOrderStatusServer(target.orderStatus);
        const currentPayment = resolveCustomerPaymentServer(target);
        const targetTotals = getCustomerOrderTotalsServer(target);
        const wasFullPaid = oldStatus === "paid_delivered" || currentPayment.billTotal > 0 && currentPayment.paidAmount >= currentPayment.billTotal - 0.01 && currentPayment.dueAmount <= 0.01;
        let nextPaid = currentPayment.paidAmount;
        let nextDue = currentPayment.dueAmount;
        if (canonicalStatus === "paid_delivered") {
          if (currentPayment.billTotal > 0) {
            nextPaid = currentPayment.billTotal;
            nextDue = 0;
          }
        } else if (canonicalStatus === "paid_return") {
          const targetDelivery = Math.max(0, Number(target.deliveryCharge) || 0);
          nextPaid = wasFullPaid ? targetDelivery : currentPayment.paidAmount;
          nextDue = Math.max(0, Math.round((targetDelivery - nextPaid) * 100) / 100);
        } else if (RETURN_STATUS_SET.has(canonicalStatus)) {
          nextPaid = 0;
          nextDue = 0;
        } else if (wasFullPaid || canonicalStatus === "due" && nextDue <= 1e-3) {
          nextPaid = 0;
          nextDue = currentPayment.billTotal;
        }
        const resolvedBookedDate = canonicalStatus === "booked" ? target.bookedDate || getTodayDhakaDate() : target.bookedDate || "";
        const wasReturned = RETURN_STATUS_SET.has(oldStatus);
        const nowReturned = RETURN_STATUS_SET.has(canonicalStatus);
        let nextTotalSpent = Number(target.totalSpent) || 0;
        if ((target.totalOrders || 0) <= 1) {
          nextTotalSpent = nowReturned ? 0 : targetTotals.productSubtotal;
        } else if (wasReturned && !nowReturned) {
          nextTotalSpent = Math.round((nextTotalSpent + targetTotals.productSubtotal) * 100) / 100;
        } else if (!wasReturned && nowReturned) {
          nextTotalSpent = Math.max(0, Math.round((nextTotalSpent - targetTotals.productSubtotal) * 100) / 100);
        }
        const invResult = await reconcileCustomerOrderInventoryInDb({
          uid: authed.uid,
          businessId: target.businessId || "",
          customerId: safeId,
          customerName: target.name,
          orderStatus: canonicalStatus,
          orderDate: target.orderDate || getTodayDhakaDate(),
          oldDeducted: Array.isArray(target.stockDeductedItems) ? target.stockDeductedItems : [],
          orderItems: targetTotals.items
        });
        latestProducts = invResult.products;
        latestStockLogs = invResult.productStockLogs;
        const updateFields = {
          orderStatus: canonicalStatus,
          paidAmount: clampMoney(nextPaid),
          dueAmount: clampMoney(nextDue),
          bookedDate: resolvedBookedDate,
          totalSpent: nextTotalSpent,
          stockDeductedItems: invResult.nextDeductedItems
        };
        if (entry.returnReason !== void 0) {
          updateFields.returnReason = entry.returnReason.slice(0, 500);
        }
        if (entry.actualDeliveryCharge !== void 0) {
          updateFields.actualDeliveryCharge = entry.actualDeliveryCharge === null ? null : clampMoney(entry.actualDeliveryCharge);
        }
        latestCustomers = await updateCustomerFieldsInDb(authed.uid, safeId, updateFields);
        appliedCount += 1;
      }
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: businessIdForLog,
        action: "customer_updated",
        summary: `Synced ${appliedCount} order${appliedCount === 1 ? "" : "s"} from Pathao Courier`,
        entityType: "customer",
        entityId: "",
        amount: 0,
        currency: "BDT"
      });
      res.json({
        appliedCount,
        customers: latestCustomers,
        products: latestProducts,
        productStockLogs: latestStockLogs,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/customers/:id/approval", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const customerId = assertSafeId(req.params.id, "customer ID");
      const parsed = z2.object({ approvalStatus: z2.enum(["approved", "rejected"]) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid approval status." });
        return;
      }
      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: "Order not found." });
        return;
      }
      const isApproved = parsed.data.approvalStatus === "approved";
      const targetTotals = getCustomerOrderTotalsServer(target);
      const nextStatus = isApproved ? normalizeOrderStatusServer(target.orderStatus) : "unpaid_return";
      const invResult = await reconcileCustomerOrderInventoryInDb({
        uid: authed.uid,
        businessId: target.businessId || "",
        customerId,
        customerName: target.name,
        orderStatus: isApproved ? nextStatus : "rejected",
        orderDate: target.orderDate || getTodayDhakaDate(),
        oldDeducted: Array.isArray(target.stockDeductedItems) ? target.stockDeductedItems : [],
        orderItems: isApproved ? targetTotals.items : []
      });
      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        approvalStatus: parsed.data.approvalStatus,
        orderStatus: nextStatus,
        stockDeductedItems: invResult.nextDeductedItems
      });
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: target.businessId || "",
        action: "website_order_approved",
        summary: `${isApproved ? "Approved" : "Rejected"} website order: ${target.name} (${target.phone})`,
        entityType: "website",
        entityId: customerId,
        amount: isApproved ? targetTotals.productSubtotal : 0,
        currency: "BDT"
      });
      res.json({
        customers: nextCustomers,
        products: invResult.products,
        productStockLogs: invResult.productStockLogs,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/customers/:id/booked-date", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const customerId = assertSafeId(req.params.id, "customer ID");
      const parsed = z2.object({ bookedDate: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Use YYYY-MM-DD booked date format." });
        return;
      }
      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: "Customer not found." });
        return;
      }
      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        bookedDate: parsed.data.bookedDate
      });
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: target.businessId || "",
        action: "customer_updated",
        summary: `Booked date (${parsed.data.bookedDate}): ${target.name} (${target.phone})`,
        entityType: "customer",
        entityId: customerId,
        amount: 0,
        currency: "BDT"
      });
      res.json({ customers: nextCustomers, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/customers/:id/payment", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const customerId = assertSafeId(req.params.id, "customer ID");
      const parsed = z2.object({
        nextPaidAmount: z2.coerce.number().min(0).max(999999999),
        nextDueAmount: z2.coerce.number().min(0).max(999999999).optional()
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid payment values." });
        return;
      }
      const target = await getCustomerByIdInDb(authed.uid, customerId);
      if (!target) {
        res.status(404).json({ error: "Customer not found." });
        return;
      }
      const targetStatus = normalizeOrderStatusServer(target.orderStatus);
      const currentPayment = resolveCustomerPaymentServer(target);
      const clampedPaid = clampMoney(parsed.data.nextPaidAmount);
      const targetDelivery = Math.max(0, Number(target.deliveryCharge) || 0);
      const billTotal = targetStatus === "paid_return" ? targetDelivery : Math.max(currentPayment.billTotal, clampedPaid);
      const resolvedDue = parsed.data.nextDueAmount !== void 0 ? clampMoney(parsed.data.nextDueAmount) : Math.max(0, Math.round((billTotal - clampedPaid) * 100) / 100);
      const nextStatus = targetStatus === "paid_return" ? "paid_return" : resolvedDue <= 1e-3 ? "paid_delivered" : "due";
      const nextCustomers = await updateCustomerFieldsInDb(authed.uid, customerId, {
        paidAmount: clampedPaid,
        dueAmount: resolvedDue,
        orderStatus: nextStatus
      });
      const addedPaid = Math.max(0, Math.round((clampedPaid - currentPayment.paidAmount) * 100) / 100);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: target.businessId || "",
        action: "customer_updated",
        summary: resolvedDue <= 1e-3 ? `Customer paid full Tk: ${target.name} (Paid \u09F3${clampedPaid})` : `Updated customer payment: ${target.name} (Paid \u09F3${clampedPaid}, Due \u09F3${resolvedDue})`,
        entityType: "customer",
        entityId: customerId,
        amount: addedPaid,
        currency: "BDT"
      });
      res.json({ customers: nextCustomers, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/customers/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const customerId = assertSafeId(req.params.id, "customer ID");
      const target = await getCustomerByIdInDb(authed.uid, customerId);
      let productsAfter = void 0;
      let stockLogsAfter = void 0;
      if (target && Array.isArray(target.stockDeductedItems) && target.stockDeductedItems.length > 0) {
        const invResult = await reconcileCustomerOrderInventoryInDb({
          uid: authed.uid,
          businessId: target.businessId || "",
          customerId,
          customerName: target.name,
          orderStatus: "unpaid_return",
          orderDate: getTodayDhakaDate(),
          oldDeducted: target.stockDeductedItems,
          orderItems: []
        });
        productsAfter = invResult.products;
        stockLogsAfter = invResult.productStockLogs;
      }
      const nextCustomers = await deleteCustomerInDb(authed.uid, customerId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: target.businessId || "",
          action: "customer_deleted",
          summary: `Removed customer: ${target.name} (${target.phone})`,
          entityType: "customer",
          entityId: customerId,
          amount: 0,
          currency: "BDT"
        });
      }
      res.json({
        customers: nextCustomers,
        ...productsAfter ? { products: productsAfter } : {},
        ...stockLogsAfter ? { productStockLogs: stockLogsAfter } : {},
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/couriers/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        existingId: z2.string().max(128).optional(),
        clearSecrets: z2.boolean().optional(),
        values: z2.object({
          provider: z2.enum(["pathao", "steadfast", "redx", "custom"]),
          label: z2.string().trim().min(1).max(100),
          businessId: z2.string().trim().max(128).default(""),
          isDefault: z2.boolean().default(false),
          isActive: z2.boolean().default(true),
          environment: z2.enum(["production", "sandbox"]).default("production"),
          baseUrl: z2.string().trim().max(240).default(""),
          merchantId: z2.string().trim().max(100).default(""),
          storeId: z2.coerce.number().int().min(0).max(99999999).default(0),
          storeName: z2.string().trim().max(120).default(""),
          clientId: z2.string().trim().max(200).default(""),
          clientSecret: z2.string().trim().max(500).default(""),
          username: z2.string().trim().max(200).default(""),
          password: z2.string().trim().max(300).default(""),
          apiKey: z2.string().trim().max(500).default(""),
          apiSecret: z2.string().trim().max(500).default("")
        })
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid courier settings." });
        return;
      }
      const { existingId, clearSecrets, values } = parsed.data;
      const courierId = existingId ? assertSafeId(existingId, "courier ID") : generateServerId("cour");
      const existing = existingId ? await getCourierIntegrationRawInDb(authed.uid, courierId) : null;
      const now = /* @__PURE__ */ new Date();
      const resolvedBaseUrl = resolveCourierBaseUrlServer(
        values.provider,
        values.environment,
        values.baseUrl
      );
      const clientSecret = values.clientSecret || (clearSecrets ? "" : existing?.clientSecret || "");
      const password = values.password || (clearSecrets ? "" : existing?.password || "");
      const apiKey = values.apiKey || (clearSecrets ? "" : existing?.apiKey || "");
      const apiSecret = values.apiSecret || (clearSecrets ? "" : existing?.apiSecret || "");
      const courierIntegrations2 = await upsertCourierIntegrationInDb(
        {
          id: courierId,
          userId: authed.uid,
          businessId: values.businessId.slice(0, 128),
          provider: values.provider,
          label: values.label.trim().slice(0, 100),
          isDefault: values.isDefault,
          isActive: values.isActive,
          environment: values.environment,
          baseUrl: resolvedBaseUrl,
          merchantId: values.merchantId.trim().slice(0, 100),
          storeId: Math.max(0, Math.round(Number(values.storeId) || 0)),
          storeName: values.storeName.trim().slice(0, 120),
          clientId: values.clientId.trim().slice(0, 200),
          clientSecret: clientSecret.slice(0, 500),
          username: values.username.trim().slice(0, 200),
          password: password.slice(0, 300),
          apiKey: apiKey.slice(0, 500),
          apiSecret: apiSecret.slice(0, 500),
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        Boolean(existing)
      );
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: values.businessId.slice(0, 128),
        action: "courier_updated",
        summary: `${existing ? "Updated" : "Connected"} ${values.provider.toUpperCase()} courier: ${values.label}`,
        entityType: "courier",
        entityId: courierId,
        amount: 0,
        currency: "BDT"
      });
      const integration = courierIntegrations2.find((c) => c.id === courierId) || courierIntegrations2[0];
      res.json({ courierId, integration, courierIntegrations: courierIntegrations2, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/couriers/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const courierId = assertSafeId(req.params.id, "courier ID");
      const existing = await getCourierIntegrationRawInDb(authed.uid, courierId);
      const courierIntegrations2 = await deleteCourierIntegrationInDb(authed.uid, courierId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (existing) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: existing.businessId || "",
          action: "courier_updated",
          summary: `Removed ${existing.provider.toUpperCase()} courier: ${existing.label}`,
          entityType: "courier",
          entityId: courierId,
          amount: 0,
          currency: "BDT"
        });
      }
      res.json({ courierIntegrations: courierIntegrations2, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  const partnerEntrySchema = z2.object({
    name: z2.string().trim().min(1).max(140),
    phone: z2.string().trim().max(40).default(""),
    sharePercent: z2.coerce.number().min(0).max(100).default(0),
    investedAmount: z2.coerce.number().min(0).max(999999999).default(0),
    paidAmount: z2.coerce.number().min(0).max(999999999).optional(),
    dueAmount: z2.coerce.number().min(0).max(999999999).default(0),
    currency: z2.enum(["BDT", "USD"]).default("BDT"),
    notes: z2.string().trim().max(1e3).default("")
  });
  router.post("/partners/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = z2.object({
        existingId: z2.string().max(128).optional(),
        businessId: z2.string().max(128).optional(),
        entries: z2.array(partnerEntrySchema).min(1).max(50)
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid partner data." });
        return;
      }
      const now = /* @__PURE__ */ new Date();
      const { existingId, businessId, entries } = parsed.data;
      const savedIds = [];
      const touchedBusinesses = /* @__PURE__ */ new Set();
      for (const values of entries) {
        const partnerId = existingId && entries.length === 1 ? assertSafeId(existingId, "partner ID") : generateServerId("prt");
        savedIds.push(partnerId);
        const existing = existingId ? await getPartnerByIdInDb(authed.uid, partnerId) : null;
        const resolvedBusinessId = (businessId !== void 0 ? businessId : existing?.businessId || "").slice(0, 128);
        touchedBusinesses.add(resolvedBusinessId);
        const cleanName = values.name.trim().slice(0, 140);
        const investedAmount = clampMoney(values.investedAmount);
        let paidAmount;
        let dueAmount;
        if (values.paidAmount !== void 0 && !Number.isNaN(Number(values.paidAmount))) {
          paidAmount = Math.min(investedAmount, clampMoney(values.paidAmount));
          dueAmount = Math.max(0, Math.round((investedAmount - paidAmount) * 100) / 100);
        } else {
          dueAmount = Math.min(investedAmount, clampMoney(values.dueAmount));
          paidAmount = Math.max(0, Math.round((investedAmount - dueAmount) * 100) / 100);
        }
        await upsertPartnerInDb(
          {
            id: partnerId,
            userId: authed.uid,
            businessId: resolvedBusinessId,
            name: cleanName,
            phone: values.phone.trim().slice(0, 40),
            sharePercent: Math.max(
              0,
              Math.min(100, Math.round((Number(values.sharePercent) || 0) * 100) / 100)
            ),
            investedAmount,
            paidAmount,
            dueAmount,
            currency: values.currency,
            notes: values.notes.trim().slice(0, 1e3),
            createdAt: existing?.createdAt || now,
            updatedAt: now
          },
          Boolean(existing)
        );
        await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: resolvedBusinessId,
          action: existing ? "partner_updated" : "partner_created",
          summary: `${existing ? "Updated" : "Added"} partner ${cleanName} (Paid: ${paidAmount}, Due: ${dueAmount})`,
          entityType: "partner",
          entityId: partnerId,
          amount: paidAmount,
          currency: values.currency
        });
      }
      for (const biz of touchedBusinesses) {
        await recomputePartnerSharesInDb(authed.uid, biz);
      }
      const [nextPartners, snap] = await Promise.all([
        listPartnersInDb(authed.uid),
        getWorkspaceSnapshotInDb(authed.uid)
      ]);
      res.json({
        partnerIds: savedIds,
        businessPartners: nextPartners,
        activityLogs: snap.activityLogs
      });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/partners/:id/payment", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const partnerId = assertSafeId(req.params.id, "partner ID");
      const parsed = z2.object({ nextPaidAmount: z2.coerce.number().min(0).max(999999999) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid payment amount." });
        return;
      }
      const target = await getPartnerByIdInDb(authed.uid, partnerId);
      if (!target) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      const invested = clampMoney(target.investedAmount);
      const paid = Math.min(invested, clampMoney(parsed.data.nextPaidAmount));
      const due = Math.max(0, Math.round((invested - paid) * 100) / 100);
      await upsertPartnerInDb(
        {
          ...target,
          paidAmount: paid,
          dueAmount: due,
          updatedAt: /* @__PURE__ */ new Date()
        },
        true
      );
      const nextPartners = await recomputePartnerSharesInDb(authed.uid, target.businessId || "");
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: target.businessId || "",
        action: "partner_updated",
        summary: `Partner "${target.name}" payment updated (Paid ${paid}, Due ${due})`,
        entityType: "partner",
        entityId: partnerId,
        amount: paid,
        currency: target.currency || "BDT"
      });
      res.json({ businessPartners: nextPartners, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/partners/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const partnerId = assertSafeId(req.params.id, "partner ID");
      const target = await getPartnerByIdInDb(authed.uid, partnerId);
      const nextPartners = await deletePartnerInDb(authed.uid, partnerId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: target.businessId || "",
          action: "partner_deleted",
          summary: `Removed partner: ${target.name}`,
          entityType: "partner",
          entityId: partnerId,
          amount: Number(target.investedAmount) || 0,
          currency: target.currency || "BDT"
        });
      }
      res.json({ businessPartners: nextPartners, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  const loanEntrySchema = z2.object({
    direction: z2.enum(["given", "taken"]),
    personName: z2.string().trim().min(1).max(140),
    phone: z2.string().trim().max(40).default(""),
    amount: z2.coerce.number().min(0.01).max(999999999),
    paidAmount: z2.coerce.number().min(0).max(999999999).default(0),
    currency: z2.enum(["BDT", "USD"]).default("BDT"),
    date: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z2.string().trim().max(20).default(""),
    notes: z2.string().trim().max(1e3).default("")
  });
  router.post("/loans/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = z2.object({
        existingId: z2.string().max(128).optional(),
        entries: z2.array(loanEntrySchema).min(1).max(50)
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid loan data." });
        return;
      }
      const now = /* @__PURE__ */ new Date();
      const { existingId, entries } = parsed.data;
      const loanIds = [];
      for (const values of entries) {
        const loanId = existingId && entries.length === 1 ? assertSafeId(existingId, "loan ID") : generateServerId("lon");
        loanIds.push(loanId);
        const existing = existingId ? await getLoanByIdInDb(authed.uid, loanId) : null;
        const amount = clampMoney(values.amount);
        const paidAmount = Math.min(amount, clampMoney(values.paidAmount));
        const personName = values.personName.trim().slice(0, 140) || "Unnamed Person";
        await upsertLoanInDb(
          {
            id: loanId,
            userId: authed.uid,
            direction: values.direction,
            personName,
            phone: values.phone.trim().slice(0, 40),
            amount,
            paidAmount,
            currency: values.currency,
            date: values.date,
            dueDate: values.dueDate.trim().slice(0, 10),
            notes: values.notes.trim().slice(0, 1e3),
            createdAt: existing?.createdAt || now,
            updatedAt: now
          },
          Boolean(existing)
        );
        const directionLabel = values.direction === "given" ? "Lent to" : "Borrowed from";
        await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "personal",
          businessId: "",
          action: existing ? "loan_updated" : "loan_created",
          summary: `${existing ? "Updated" : directionLabel} ${personName} (${amount} ${values.currency})`,
          entityType: "loan",
          entityId: loanId,
          amount,
          currency: values.currency
        });
      }
      const [nextLoans, snap] = await Promise.all([
        listLoansInDb(authed.uid),
        getWorkspaceSnapshotInDb(authed.uid)
      ]);
      res.json({
        loanIds,
        personalLoans: nextLoans,
        activityLogs: snap.activityLogs
      });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/loans/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const loanId = assertSafeId(req.params.id, "loan ID");
      const target = await getLoanByIdInDb(authed.uid, loanId);
      const nextLoans = await deleteLoanInDb(authed.uid, loanId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "personal",
          businessId: "",
          action: "loan_deleted",
          summary: `Deleted personal loan (${target.direction === "given" ? "Lent to" : "Borrowed from"} ${target.personName})`,
          entityType: "loan",
          entityId: loanId,
          amount: Number(target.amount) || 0,
          currency: target.currency || "BDT"
        });
      }
      res.json({ personalLoans: nextLoans, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.post("/pathao-parcels/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        existingId: z2.string().max(128).optional(),
        businessId: z2.string().max(128).optional(),
        parcel: z2.object({
          customerId: z2.string().max(128).default(""),
          courierProvider: z2.enum(["pathao", "steadfast", "redx", "custom"]).default("pathao"),
          courierIntegrationId: z2.string().max(128).default(""),
          merchantOrderId: z2.string().max(64).default(""),
          consignmentId: z2.string().max(80).default(""),
          storeId: z2.coerce.number().int().min(0).default(0),
          storeName: z2.string().max(120).default(""),
          cityId: z2.coerce.number().int().min(0).default(0),
          zoneId: z2.coerce.number().int().min(0).default(0),
          areaId: z2.coerce.number().int().min(0).default(0),
          recipientName: z2.string().trim().min(1).max(140),
          recipientPhone: z2.string().trim().max(25),
          recipientAddress: z2.string().trim().max(300),
          recipientDistrict: z2.string().trim().max(80).default("Dhaka"),
          deliveryType: z2.union([z2.literal(48), z2.literal(12)]).default(48),
          itemType: z2.union([z2.literal(2), z2.literal(1)]).default(2),
          itemQuantity: z2.coerce.number().int().min(1).max(99999).default(1),
          itemWeight: z2.coerce.number().min(0.1).max(500).default(0.5),
          amountToCollect: z2.coerce.number().min(0).max(999999999).default(0),
          deliveryFee: z2.coerce.number().min(0).max(999999).default(0),
          itemDescription: z2.string().max(300).default(""),
          specialInstruction: z2.string().max(300).default(""),
          orderStatus: z2.string().max(80).default("Queued (Draft)"),
          dispatchMode: z2.enum(["api", "queued"]).default("queued")
        }),
        customerSync: z2.object({
          actualDeliveryCharge: z2.union([z2.null(), z2.coerce.number().min(0).max(999999999)]).optional(),
          deliveryCharge: z2.coerce.number().min(0).max(999999999).optional(),
          amountToCollect: z2.coerce.number().min(0).max(999999999).optional(),
          district: z2.string().trim().max(80).optional(),
          zone: z2.string().trim().max(80).optional(),
          area: z2.string().trim().max(80).optional()
        }).optional()
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid parcel data." });
        return;
      }
      const { existingId, businessId, parcel, customerSync } = parsed.data;
      const parcelId = existingId ? assertSafeId(existingId, "parcel ID") : generateServerId("pth");
      const now = /* @__PURE__ */ new Date();
      const existing = existingId ? await getPathaoParcelByIdInDb(authed.uid, parcelId) : null;
      const resolvedBusinessId = (businessId !== void 0 ? businessId : existing?.businessId || "").slice(0, 128);
      const nextParcels = await upsertPathaoParcelInDb(
        {
          id: parcelId,
          userId: authed.uid,
          businessId: resolvedBusinessId,
          ...parcel,
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        Boolean(existing)
      );
      let nextCustomers;
      if (parcel.customerId && customerSync) {
        const safeCustomerId = assertSafeId(parcel.customerId, "customer ID");
        const targetCustomer = await getCustomerByIdInDb(authed.uid, safeCustomerId);
        if (targetCustomer) {
          const customerUpdates = {};
          if (customerSync.actualDeliveryCharge !== void 0) {
            customerUpdates.actualDeliveryCharge = customerSync.actualDeliveryCharge === null ? null : clampMoney(customerSync.actualDeliveryCharge);
          }
          if (customerSync.deliveryCharge !== void 0) {
            const nextCustDelivery = clampMoney(customerSync.deliveryCharge);
            customerUpdates.deliveryCharge = nextCustDelivery;
            const cTotals = getCustomerOrderTotalsServer(
              targetCustomer
            );
            const nextBill = cTotals.productSubtotal > 0 ? Math.round((cTotals.productSubtotal + nextCustDelivery) * 100) / 100 : customerSync.amountToCollect !== void 0 ? clampMoney(customerSync.amountToCollect) : nextCustDelivery;
            customerUpdates.amountToCollect = nextBill;
            const canonStatus = normalizeOrderStatusServer(targetCustomer.orderStatus);
            if (!RETURN_STATUS_SET.has(canonStatus)) {
              const paid = Math.max(0, Number(targetCustomer.paidAmount) || 0);
              if (canonStatus === "paid_delivered") {
                customerUpdates.paidAmount = nextBill;
                customerUpdates.dueAmount = 0;
              } else {
                customerUpdates.dueAmount = Math.max(
                  0,
                  Math.round((nextBill - paid) * 100) / 100
                );
              }
            }
          }
          if (customerSync.district) {
            customerUpdates.district = customerSync.district.slice(0, 80);
          }
          if (customerSync.zone) {
            customerUpdates.zone = customerSync.zone.slice(0, 80);
          }
          if (customerSync.area) {
            customerUpdates.area = customerSync.area.slice(0, 80);
          }
          if (Object.keys(customerUpdates).length > 0) {
            nextCustomers = await updateCustomerFieldsInDb(
              authed.uid,
              safeCustomerId,
              customerUpdates
            );
          }
        }
      }
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: resolvedBusinessId,
        action: existing ? "pathao_updated" : "pathao_created",
        summary: parcel.dispatchMode === "api" ? `Dispatched Pathao parcel for ${parcel.recipientName} (${parcel.consignmentId || parcel.merchantOrderId})` : `${existing ? "Updated" : "Queued"} Pathao draft for ${parcel.recipientName} (${parcel.merchantOrderId})`,
        entityType: "pathao",
        entityId: parcelId,
        amount: parcel.amountToCollect,
        currency: "BDT"
      });
      res.json({
        parcelId,
        pathaoParcels: nextParcels,
        ...nextCustomers ? { customers: nextCustomers } : {},
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/pathao-parcels/:id/status", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parcelId = assertSafeId(req.params.id, "parcel ID");
      const parsed = z2.object({ orderStatus: z2.string().trim().min(1).max(80) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid status." });
        return;
      }
      const nextParcels = await updatePathaoParcelStatusInDb(
        authed.uid,
        parcelId,
        parsed.data.orderStatus
      );
      res.json({ pathaoParcels: nextParcels });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/pathao-parcels/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parcelId = assertSafeId(req.params.id, "parcel ID");
      const target = await getPathaoParcelByIdInDb(authed.uid, parcelId);
      const nextParcels = await deletePathaoParcelInDb(authed.uid, parcelId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: "business",
          businessId: target.businessId || "",
          action: "pathao_deleted",
          summary: `Removed Pathao parcel for ${target.recipientName} (${target.consignmentId || target.merchantOrderId})`,
          entityType: "pathao",
          entityId: parcelId,
          amount: Number(target.amountToCollect) || 0,
          currency: "BDT"
        });
      }
      res.json({ pathaoParcels: nextParcels, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.put("/settings", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = z2.object({
        businessName: z2.string().trim().min(1).max(140),
        ownerName: z2.string().trim().min(1).max(120),
        currencyCode: z2.enum(["BDT", "USD"]),
        lowStockThreshold: z2.coerce.number().int().min(0).max(1e4),
        usdToBdtRate: z2.coerce.number().min(1).max(1e4),
        personalMonthlyBudget: z2.coerce.number().min(0).max(999999999),
        address: z2.string().trim().max(240).default(""),
        phone: z2.string().trim().max(40).default("")
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid settings." });
        return;
      }
      const v = parsed.data;
      const settings = await saveSettingsInDb({
        uid: authed.uid,
        businessName: v.businessName.trim().slice(0, 140),
        ownerName: v.ownerName.trim().slice(0, 120),
        currencyCode: v.currencyCode,
        currencySymbol: v.currencyCode === "BDT" ? "\u09F3" : "$",
        lowStockThreshold: Math.max(0, Math.round(v.lowStockThreshold)),
        usdToBdtRate: Math.max(1, Math.round(v.usdToBdtRate * 100) / 100),
        personalMonthlyBudget: clampMoney(v.personalMonthlyBudget),
        address: v.address.trim().slice(0, 240),
        phone: v.phone.trim().slice(0, 40)
      });
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });
  router.patch("/settings/fraud-threshold", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = fraudThresholdSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Enter a percentage from 1 to 100." });
        return;
      }
      const settings = await updateFraudThresholdInDb(authed.uid, parsed.data.fraudThresholdPercent);
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });
  router.post("/courier/check-phone", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = phoneCheckSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Valid phone number required." });
        return;
      }
      const normalizeDigits11 = (raw) => {
        const d = raw.replace(/\D/g, "");
        if (d.startsWith("8801") && d.length === 13) return d.slice(2);
        if (d.startsWith("1") && d.length === 10) return `0${d}`;
        return d.slice(-11);
      };
      const target11 = normalizeDigits11(parsed.data.phone);
      const [allCustomers, allParcels] = await Promise.all([
        listCustomersInDb(authed.uid),
        listPathaoParcelsInDb(authed.uid)
      ]);
      const matchingOrders = allCustomers.filter(
        (c) => normalizeDigits11(c.phone || "") === target11
      );
      let deliveredCount = 0;
      let returnedCount = 0;
      let fraudCount = 0;
      let inProgressCount = 0;
      for (const order of matchingOrders) {
        const st = normalizeOrderStatusServer(order.orderStatus);
        if (st === "paid_delivered") deliveredCount++;
        else if (st === "paid_return" || st === "unpaid_return") returnedCount++;
        else if (st === "no_call") fraudCount++;
        else inProgressCount++;
      }
      const matchingParcels = allParcels.filter(
        (p) => normalizeDigits11(p.recipientPhone || "") === target11
      );
      if (matchingOrders.length === 0 && matchingParcels.length > 0) {
        for (const p of matchingParcels) {
          const ps = String(p.orderStatus || "").toLowerCase();
          if (ps.includes("deliver")) deliveredCount++;
          else if (ps.includes("return") || ps.includes("cancel") || ps.includes("hold")) returnedCount++;
          else inProgressCount++;
        }
      }
      const totalOrdersLocal = Math.max(matchingOrders.length, matchingParcels.length);
      const terminalCount = deliveredCount + returnedCount + fraudCount;
      const localSuccessRate = terminalCount > 0 ? Math.round(deliveredCount / terminalCount * 100) : 100;
      const localHasHistory = terminalCount > 0 || totalOrdersLocal > 0;
      const localStats = {
        totalOrders: totalOrdersLocal,
        deliveredCount,
        returnedCount,
        fraudCount,
        inProgressCount,
        successRate: localSuccessRate,
        hasHistory: localHasHistory
      };
      let totalOrders = totalOrdersLocal;
      let successRate = localSuccessRate;
      let hasHistory = localHasHistory;
      let source = "internal";
      let externalSummary;
      const requestedBusinessId = (parsed.data.businessId || String(req.headers["x-ektally-business-id"] || "")).trim();
      const dbPathao = await resolveActiveCourierIntegrationInDb(authed.uid, {
        provider: "pathao",
        businessId: requestedBusinessId || void 0
      });
      const pathaoCreds = dbPathao && dbPathao.username && dbPathao.password ? {
        username: dbPathao.username,
        password: dbPathao.password,
        clientId: dbPathao.clientId,
        clientSecret: dbPathao.clientSecret,
        environment: dbPathao.environment
      } : process.env.PATHAO_USERNAME && process.env.PATHAO_PASSWORD ? {
        username: process.env.PATHAO_USERNAME.trim(),
        password: process.env.PATHAO_PASSWORD.trim(),
        clientId: (process.env.PATHAO_CLIENT_ID || "").trim(),
        clientSecret: (process.env.PATHAO_CLIENT_SECRET || "").trim(),
        environment: (process.env.PATHAO_BASE_URL || "").includes("sandbox") ? "sandbox" : "production"
      } : null;
      const pathaoStats = await lookupPathaoCustomerStats(target11, pathaoCreds);
      if (pathaoStats.available) {
        if (pathaoStats.processed > 0) {
          const combinedDelivered = deliveredCount + pathaoStats.delivered;
          const combinedReturned = returnedCount + pathaoStats.returned;
          const combinedTerminal = combinedDelivered + combinedReturned + fraudCount;
          deliveredCount = combinedDelivered;
          returnedCount = combinedReturned;
          totalOrders = totalOrdersLocal + pathaoStats.processed;
          successRate = combinedTerminal > 0 ? Math.round(combinedDelivered / combinedTerminal * 100) : 100;
          hasHistory = true;
          source = terminalCount > 0 ? "hybrid" : "pathao";
        } else {
          if (pathaoStats.riskLevel === "risky" && terminalCount === 0) {
            hasHistory = true;
            successRate = 25;
          }
          if (terminalCount === 0) {
            source = "pathao";
          } else {
            source = "hybrid";
          }
        }
        externalSummary = `Pathao: ${pathaoStats.customerRating || "Checked"} (${pathaoStats.processed} processed \xB7 ${pathaoStats.delivered} delivered \xB7 ${pathaoStats.returned} returned)`;
      }
      const extUrlRaw = (process.env.BD_COURIER_API_URL || "").trim();
      const extKey = (process.env.BD_COURIER_API_KEY || "").trim();
      if (extUrlRaw && extKey && /^01[3-9]\d{8}$/.test(target11)) {
        try {
          const parsedUrl = new URL(extUrlRaw);
          const host = parsedUrl.hostname.toLowerCase();
          const isPrivateHost = host === "localhost" || host === "127.0.0.1" || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.");
          if (parsedUrl.protocol === "https:" && !isPrivateHost) {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 4e3);
            try {
              const extRes = await fetch(parsedUrl.toString(), {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${extKey}`
                },
                body: JSON.stringify({ phone: target11 }),
                signal: ctrl.signal
              });
              if (extRes.ok) {
                const extData = await extRes.json().catch(() => null);
                if (extData) {
                  const extSuccess = Number(extData.success_ratio ?? extData.successRate);
                  if (!Number.isNaN(extSuccess) && extSuccess >= 0 && extSuccess <= 100) {
                    source = "hybrid";
                    hasHistory = true;
                    successRate = terminalCount > 0 || pathaoStats.processed > 0 ? Math.round((successRate + extSuccess) / 2) : Math.round(extSuccess);
                    externalSummary = externalSummary ? `${externalSummary} \xB7 External: ${Math.round(extSuccess)}%` : `External courier score: ${Math.round(extSuccess)}%`;
                  }
                }
              }
            } finally {
              clearTimeout(timer);
            }
          }
        } catch {
        }
      }
      res.json({
        phone: target11 ? `+88${target11}` : parsed.data.phone,
        totalOrders,
        deliveredCount,
        returnedCount,
        fraudCount,
        inProgressCount,
        successRate,
        hasHistory,
        source,
        localStats,
        pathaoStats,
        ...externalSummary ? { externalSummary } : {}
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/website-integrations/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = z2.object({
        existingId: z2.string().max(128).optional(),
        values: websiteIntegrationSchema
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid website integration settings." });
        return;
      }
      const { existingId, values } = parsed.data;
      const integrationId = existingId ? assertSafeId(existingId, "integration ID") : generateServerId("web");
      const existing = existingId ? await getWebsiteIntegrationOwnedInDb(authed.uid, integrationId) : null;
      const now = /* @__PURE__ */ new Date();
      let webhookSecretOnce;
      let webhookTokenHash = existing?.webhookTokenHash || "";
      let webhookTokenPreview = existing?.webhookTokenPreview || "";
      if (!existing) {
        webhookSecretOnce = `whsec_${crypto5.randomBytes(24).toString("hex")}`;
        webhookTokenHash = crypto5.createHash("sha256").update(webhookSecretOnce).digest("hex");
        webhookTokenPreview = `whsec_\u2022\u2022\u2022\u2022${webhookSecretOnce.slice(-6)}`;
      }
      const websiteIntegrations2 = await upsertWebsiteIntegrationInDb(
        {
          id: integrationId,
          userId: authed.uid,
          businessId: values.businessId.slice(0, 128),
          name: values.name.trim().slice(0, 120),
          platform: values.platform,
          websiteUrl: values.websiteUrl.trim().slice(0, 240),
          webhookTokenHash,
          webhookTokenPreview,
          autoApprove: values.autoApprove,
          isActive: values.isActive,
          orderCount: existing?.orderCount ?? 0,
          lastOrderAt: existing?.lastOrderAt ?? "",
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        Boolean(existing)
      );
      const integration = websiteIntegrations2.find((w) => w.id === integrationId) || websiteIntegrations2[0];
      res.json({
        integrationId,
        integration,
        ...webhookSecretOnce ? { webhookSecretOnce } : {},
        websiteIntegrations: websiteIntegrations2
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/website-integrations/:id/rotate-secret", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const integrationId = assertSafeId(req.params.id, "integration ID");
      const existing = await getWebsiteIntegrationOwnedInDb(authed.uid, integrationId);
      if (!existing) {
        res.status(404).json({ error: "Website integration not found." });
        return;
      }
      const webhookSecretOnce = `whsec_${crypto5.randomBytes(24).toString("hex")}`;
      const webhookTokenHash = crypto5.createHash("sha256").update(webhookSecretOnce).digest("hex");
      const webhookTokenPreview = `whsec_\u2022\u2022\u2022\u2022${webhookSecretOnce.slice(-6)}`;
      const websiteIntegrations2 = await upsertWebsiteIntegrationInDb(
        {
          ...existing,
          webhookTokenHash,
          webhookTokenPreview,
          updatedAt: /* @__PURE__ */ new Date()
        },
        true
      );
      res.json({
        integrationId,
        webhookSecretOnce,
        websiteIntegrations: websiteIntegrations2
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/website-integrations/:id/simulate-order", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const integrationId = assertSafeId(req.params.id, "integration ID");
      const integration = await getWebsiteIntegrationOwnedInDb(authed.uid, integrationId);
      if (!integration) {
        res.status(404).json({ error: "Website integration not found." });
        return;
      }
      const body = req.body || {};
      const customerId = generateServerId("cst");
      const now = /* @__PURE__ */ new Date();
      const todayDhaka = getTodayDhakaDate();
      const existingCustomers = await listCustomersInDb(authed.uid);
      const maxSerial = existingCustomers.filter((c) => (c.businessId || "") === (integration.businessId || "")).reduce((m, c) => Math.max(m, Number(c.serialNumber) || 0), 0);
      const qty = Math.max(1, Math.round(Number(body.quantity) || 1));
      const unitPrice = clampMoney(body.unitPrice ?? 1250);
      const deliveryCharge = clampMoney(body.deliveryCharge ?? 70);
      const subtotal = Math.round(qty * unitPrice * 100) / 100;
      const amountToCollect = Math.round((subtotal + deliveryCharge) * 100) / 100;
      const productName = String(body.productName || "Website Sample Item").trim().slice(0, 160);
      const customerName = String(body.customerName || "Web Order Customer").trim().slice(0, 140);
      const phone = String(body.phone || "+8801711223344").trim();
      const nextCustomers = await upsertCustomerInDb(
        {
          id: customerId,
          userId: authed.uid,
          businessId: integration.businessId || "",
          serialNumber: maxSerial + 1,
          orderDate: todayDhaka,
          bookedDate: "",
          name: customerName,
          phone,
          numberOption: "Call / Phone",
          email: "",
          address: String(body.address || "Mirpur 10, Dhaka").slice(0, 240),
          district: String(body.district || "Dhaka").slice(0, 80),
          zone: "",
          area: "",
          itemType: "parcel",
          storeName: integration.name.slice(0, 120),
          merchantOrderId: `WEB-${Date.now().toString().slice(-6)}`,
          itemWeight: 0.5,
          productName,
          productSize: "",
          quantity: qty,
          unitPrice,
          items: [
            {
              id: "web_1",
              productId: "",
              productName,
              productColor: "",
              productSize: "",
              quantity: qty,
              unitPrice
            }
          ],
          deliveryCharge,
          amountToCollect,
          paidAmount: 0,
          dueAmount: amountToCollect,
          stockDeductedItems: [],
          orderDetails: `${productName} x${qty}`,
          orderStatus: "pending",
          returnReason: "",
          source: "website",
          approvalStatus: integration.autoApprove ? "approved" : "pending_approval",
          externalOrderId: `WEB-${Date.now().toString().slice(-6)}`,
          notes: `Synced from ${integration.name}`,
          totalOrders: 1,
          totalSpent: subtotal,
          lastOrderDate: todayDhaka,
          createdAt: now,
          updatedAt: now
        },
        false
      );
      await bumpWebsiteIntegrationOrderCountInDb(integration.id, now.toISOString());
      const websiteIntegrations2 = await listWebsiteIntegrationsInDb(authed.uid);
      const logs = await appendActivityLogInDb({
        userId: authed.uid,
        actorEmail: authed.email,
        mode: "business",
        businessId: integration.businessId || "",
        action: "website_order_received",
        summary: `Website order from ${integration.name}: ${customerName} (${phone})`,
        entityType: "website",
        entityId: customerId,
        amount: subtotal,
        currency: "BDT"
      });
      res.json({
        customerId,
        customers: nextCustomers,
        websiteIntegrations: websiteIntegrations2,
        activityLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/website-integrations/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const integrationId = assertSafeId(req.params.id, "integration ID");
      const websiteIntegrations2 = await deleteWebsiteIntegrationInDb(authed.uid, integrationId);
      res.json({ websiteIntegrations: websiteIntegrations2 });
    } catch (err) {
      next(err);
    }
  });
  const templateSchema = z2.object({
    businessName: z2.string().trim().max(140).default(""),
    businessTagline: z2.string().trim().max(160).default(""),
    businessPhone: z2.string().trim().max(40).default(""),
    businessAddress: z2.string().trim().max(240).default(""),
    memoTitle: z2.string().trim().min(1).max(60),
    logoType: z2.enum(["monogram", "uploaded", "minimal_text"]),
    logoText: z2.string().trim().max(8).default("BD"),
    logoDataUrl: z2.string().max(9e4).default(""),
    logoSize: z2.string().trim().max(16).refine(isValidLogoSizeValue),
    logoPosition: z2.enum(["left", "center", "right"]),
    textStyle: z2.enum([
      "modern_sans",
      "classic_serif",
      "mono_thermal",
      "editorial_display",
      "compact_grotesk",
      "bangla_clean"
    ]),
    fontSizeScale: z2.string().trim().max(16).refine(isValidFontSizeValue),
    accentColor: z2.string().max(16),
    headerBgColor: z2.string().max(16),
    paperStyle: z2.enum([
      "a4_clean",
      "a5_half",
      "pos_thermal",
      "thermal_58mm",
      "sticker_4x6",
      "sticker_3x2",
      "sticker_2x3",
      "dark_luxury"
    ]),
    footerNote: z2.string().trim().max(400).default("")
  });
  router.put("/receipt-template", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const parsed = templateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid template data." });
        return;
      }
      const v = parsed.data;
      const hexOr = (val, fallback) => /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;
      const now = /* @__PURE__ */ new Date();
      const hasLogo = v.logoType === "uploaded" && Boolean(v.logoDataUrl.trim()) || v.logoType === "monogram" && Boolean(v.logoText.trim());
      const cleanBizName = v.businessName.trim().slice(0, 140);
      if (!cleanBizName && !hasLogo) {
        res.status(400).json({ error: "Business name is required unless a business logo is set." });
        return;
      }
      const receiptTemplate = await saveReceiptTemplateInDb({
        id: authed.uid,
        userId: authed.uid,
        businessName: cleanBizName,
        businessTagline: v.businessTagline.trim().slice(0, 160),
        businessPhone: v.businessPhone.trim().slice(0, 40),
        businessAddress: v.businessAddress.trim().slice(0, 240),
        memoTitle: v.memoTitle.trim().slice(0, 60) || "Invoice",
        logoType: v.logoType,
        logoText: (v.logoText || "BD").trim().slice(0, 8),
        logoDataUrl: (v.logoDataUrl || "").slice(0, 8e4),
        logoSize: v.logoSize,
        logoPosition: v.logoPosition,
        textStyle: v.textStyle,
        fontSizeScale: v.fontSizeScale,
        accentColor: hexOr(v.accentColor, "#16a34a"),
        headerBgColor: hexOr(v.headerBgColor, "#ffffff"),
        paperStyle: v.paperStyle,
        footerNote: v.footerNote.trim().slice(0, 400),
        createdAt: now,
        updatedAt: now
      });
      res.json({ receiptTemplate });
    } catch (err) {
      next(err);
    }
  });
  router.post("/receipts/save", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const schema = z2.object({
        existingId: z2.string().max(128).optional(),
        activeMode: z2.enum(["business", "personal"]).default("business"),
        businessId: z2.string().max(128).optional(),
        values: templateSchema.extend({
          receiptNumber: z2.string().trim().min(1).max(50),
          issueDate: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          issueTime: z2.string().trim().max(30).default(""),
          status: z2.enum(["paid", "partial", "cod", "unpaid"]),
          paymentMethod: z2.enum([
            "Cash on Delivery",
            "bKash",
            "Nagad",
            "Rocket",
            "Bank Transfer",
            "Cash",
            "Card"
          ]),
          customerName: z2.string().trim().min(1).max(140),
          customerPhone: z2.string().trim().max(40).default(""),
          customerEmail: z2.string().trim().max(140).default(""),
          customerAddress: z2.string().trim().max(240).default(""),
          customerDistrict: z2.string().trim().max(80).default("Dhaka"),
          deliveryZone: z2.enum(["inside_dhaka", "outside_dhaka", "pickup"]),
          courierName: z2.string().trim().max(80).default(""),
          items: z2.array(
            z2.object({
              name: z2.string().trim().min(1).max(160),
              sku: z2.string().trim().max(60).default(""),
              qty: z2.coerce.number().min(1).max(99999),
              unitPrice: z2.coerce.number().min(0).max(999999999),
              total: z2.coerce.number().min(0).max(999999999)
            })
          ).min(1).max(30),
          currency: z2.enum(["BDT", "USD"]),
          subtotal: z2.coerce.number().min(0).max(999999999),
          deliveryCharge: z2.coerce.number().min(0).max(999999999),
          discountAmount: z2.coerce.number().min(0).max(999999999),
          vatPercent: z2.coerce.number().min(0).max(100),
          vatAmount: z2.coerce.number().min(0).max(999999999),
          grandTotal: z2.coerce.number().min(0).max(999999999),
          paidAmount: z2.coerce.number().min(0).max(999999999),
          dueAmount: z2.coerce.number().min(0).max(999999999),
          isCourierSticker: z2.boolean().optional().default(false),
          pathaoConsignmentId: z2.string().trim().max(100).default(""),
          pathaoOrderId: z2.string().trim().max(100).default(""),
          recipientZone: z2.string().trim().max(80).default(""),
          recipientArea: z2.string().trim().max(80).default(""),
          itemQuantity: z2.coerce.number().int().min(1).max(99999).default(1),
          itemWeight: z2.coerce.number().min(0.1).max(500).default(0.5)
        })
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid receipt data." });
        return;
      }
      const { existingId, activeMode, businessId, values } = parsed.data;
      const receiptId = existingId ? assertSafeId(existingId, "receipt ID") : generateServerId("rcp");
      const now = /* @__PURE__ */ new Date();
      const existing = existingId ? await getCustomerReceiptByIdInDb(authed.uid, receiptId) : null;
      const hexOr = (val, fallback) => /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;
      const resolvedBusinessId = (activeMode === "business" ? businessId !== void 0 && businessId !== "personal_mode" ? businessId : existing?.businessId && existing.businessId !== "personal_mode" ? existing.businessId : "" : "personal_mode").slice(0, 128);
      const sanitizedItems = values.items.slice(0, 30).map((item) => {
        const qty = Math.max(1, Math.min(99999, Number(item.qty) || 1));
        const unitPrice = clampMoney(item.unitPrice);
        const total = clampMoney(qty * unitPrice);
        return {
          name: item.name.trim().slice(0, 160) || "Item",
          sku: (item.sku || "").trim().slice(0, 60),
          qty,
          unitPrice,
          total
        };
      });
      const cleanNumber = values.receiptNumber.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 50) || `INV-${Date.now()}`;
      const cleanMemoTitle = values.memoTitle.trim().slice(0, 60) || "Invoice";
      const cleanCustomerName = values.customerName.trim().slice(0, 140);
      const grandTotal = clampMoney(values.grandTotal);
      const hasLogo = values.logoType === "uploaded" && Boolean(values.logoDataUrl.trim()) || values.logoType === "monogram" && Boolean(values.logoText.trim());
      const cleanBizName = values.businessName.trim().slice(0, 140);
      if (!cleanBizName && !hasLogo) {
        res.status(400).json({ error: "Business name is required unless a business logo is set." });
        return;
      }
      const nextReceipts = await upsertCustomerReceiptInDb(
        {
          id: receiptId,
          userId: authed.uid,
          userEmail: authed.email.slice(0, 254),
          businessId: resolvedBusinessId,
          receiptNumber: cleanNumber,
          issueDate: values.issueDate,
          issueTime: (values.issueTime || "").trim().slice(0, 30),
          memoTitle: cleanMemoTitle,
          status: values.status,
          paymentMethod: values.paymentMethod,
          businessName: cleanBizName,
          businessTagline: values.businessTagline.trim().slice(0, 160),
          businessPhone: values.businessPhone.trim().slice(0, 40),
          businessAddress: values.businessAddress.trim().slice(0, 240),
          logoType: values.logoType,
          logoText: (values.logoText || "BD").trim().slice(0, 8),
          logoDataUrl: (values.logoDataUrl || "").slice(0, 8e4),
          logoSize: values.logoSize,
          logoPosition: values.logoPosition,
          textStyle: values.textStyle,
          fontSizeScale: values.fontSizeScale,
          accentColor: hexOr(values.accentColor, "#16a34a"),
          headerBgColor: hexOr(values.headerBgColor, "#ffffff"),
          paperStyle: values.paperStyle,
          customerName: cleanCustomerName,
          customerPhone: values.customerPhone.trim().slice(0, 40),
          customerEmail: values.customerEmail.trim().slice(0, 140),
          customerAddress: values.customerAddress.trim().slice(0, 240),
          customerDistrict: values.customerDistrict.trim().slice(0, 80) || "Dhaka",
          deliveryZone: values.deliveryZone,
          courierName: values.courierName.trim().slice(0, 80),
          items: sanitizedItems,
          currency: values.currency,
          subtotal: clampMoney(values.subtotal),
          deliveryCharge: clampMoney(values.deliveryCharge),
          discountAmount: clampMoney(values.discountAmount),
          vatPercent: Math.max(0, Math.min(100, Number(values.vatPercent) || 0)),
          vatAmount: clampMoney(values.vatAmount),
          grandTotal,
          paidAmount: clampMoney(values.paidAmount),
          dueAmount: clampMoney(values.dueAmount),
          footerNote: values.footerNote.trim().slice(0, 400),
          isCourierSticker: Boolean(values.isCourierSticker),
          pathaoConsignmentId: values.pathaoConsignmentId.trim().slice(0, 100),
          pathaoOrderId: values.pathaoOrderId.trim().slice(0, 100),
          recipientZone: values.recipientZone.trim().slice(0, 80),
          recipientArea: values.recipientArea.trim().slice(0, 80),
          itemQuantity: Math.max(1, Math.round(values.itemQuantity || 1)),
          itemWeight: Math.max(0.1, Math.min(500, Math.round((values.itemWeight || 0.5) * 100) / 100)),
          createdAt: existing?.createdAt || now,
          updatedAt: now
        },
        Boolean(existing)
      );
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (!existing) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: activeMode,
          businessId: resolvedBusinessId,
          action: "receipt_created",
          summary: `Generated ${cleanMemoTitle} ${cleanNumber} for ${cleanCustomerName}`,
          entityType: "receipt",
          entityId: receiptId,
          amount: grandTotal,
          currency: values.currency
        });
      }
      res.json({ receiptId, customerReceipts: nextReceipts, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.delete("/receipts/:id", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const receiptId = assertSafeId(req.params.id, "receipt ID");
      const activeMode = req.query.mode === "personal" ? "personal" : "business";
      const target = await getCustomerReceiptByIdInDb(authed.uid, receiptId);
      const nextReceipts = await deleteCustomerReceiptInDb(authed.uid, receiptId);
      let logs = (await getWorkspaceSnapshotInDb(authed.uid)).activityLogs;
      if (target) {
        logs = await appendActivityLogInDb({
          userId: authed.uid,
          actorEmail: authed.email,
          mode: activeMode,
          businessId: target.businessId || "",
          action: "receipt_deleted",
          summary: `Deleted receipt ${target.receiptNumber} (${target.customerName})`,
          entityType: "receipt",
          entityId: receiptId,
          amount: Number(target.grandTotal) || 0,
          currency: target.currency || "BDT"
        });
      }
      res.json({ customerReceipts: nextReceipts, activityLogs: logs });
    } catch (err) {
      next(err);
    }
  });
  router.get("/admin/overview", requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const overview = await getAdminOverviewInDb();
      res.json(overview);
    } catch (err) {
      next(err);
    }
  });
  return router;
}

// src/db/ensureSchema.ts
import { sql as sql2 } from "drizzle-orm";
var schemaEnsured = false;
async function execDdlSafe(statement) {
  try {
    await db.execute(statement);
  } catch (err) {
    const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
    const causeCode = typeof err === "object" && err !== null && "cause" in err && typeof err.cause === "object" && err.cause !== null && "code" in (err.cause || {}) ? String(err.cause?.code) : "";
    if (code === "42501" || causeCode === "42501") {
      return;
    }
    throw err;
  }
}
async function ensureDatabaseSchema() {
  if (schemaEnsured) return;
  if (!isDatabaseConfigured) {
    schemaEnsured = true;
    return;
  }
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS users (
      id serial PRIMARY KEY,
      uid text NOT NULL UNIQUE,
      email text NOT NULL,
      display_name text NOT NULL DEFAULT '',
      photo_url text NOT NULL DEFAULT '',
      password_hash text NOT NULL DEFAULT '',
      auth_provider text NOT NULL DEFAULT 'google',
      is_admin boolean NOT NULL DEFAULT false,
      login_count integer NOT NULL DEFAULT 1,
      first_login_at timestamp NOT NULL DEFAULT now(),
      last_login_at timestamp NOT NULL DEFAULT now(),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS user_settings (
      id text PRIMARY KEY,
      user_id text NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
      business_name text NOT NULL DEFAULT 'EkTally',
      owner_name text NOT NULL DEFAULT 'Owner',
      currency_code text NOT NULL DEFAULT 'BDT',
      currency_symbol text NOT NULL DEFAULT '৳',
      low_stock_threshold integer NOT NULL DEFAULT 5,
      usd_to_bdt_rate double precision NOT NULL DEFAULT 120,
      personal_monthly_budget double precision NOT NULL DEFAULT 35000,
      address text NOT NULL DEFAULT 'Dhaka, Bangladesh',
      phone text NOT NULL DEFAULT '',
      fraud_threshold_percent double precision NOT NULL DEFAULT 50,
      businesses_cleared boolean NOT NULL DEFAULT false,
      categories_seeded boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS receipt_templates (
      id text PRIMARY KEY,
      user_id text NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
      business_name text NOT NULL DEFAULT 'My BD Business',
      business_tagline text NOT NULL DEFAULT '',
      business_phone text NOT NULL DEFAULT '',
      business_address text NOT NULL DEFAULT '',
      memo_title text NOT NULL DEFAULT 'Invoice',
      logo_type text NOT NULL DEFAULT 'monogram',
      logo_text text NOT NULL DEFAULT 'BD',
      logo_data_url text NOT NULL DEFAULT '',
      logo_size text NOT NULL DEFAULT 'md',
      logo_position text NOT NULL DEFAULT 'left',
      text_style text NOT NULL DEFAULT 'modern_sans',
      font_size_scale text NOT NULL DEFAULT 'md',
      accent_color text NOT NULL DEFAULT '#16a34a',
      header_bg_color text NOT NULL DEFAULT '#ffffff',
      paper_style text NOT NULL DEFAULT 'a4_clean',
      footer_note text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS businesses (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      name text NOT NULL,
      is_default boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS expense_categories (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      mode text NOT NULL,
      key text NOT NULL,
      label text NOT NULL,
      photo_url text NOT NULL DEFAULT '',
      quantity double precision NOT NULL DEFAULT 0,
      unit_price double precision NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS expenses (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      user_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      mode text NOT NULL DEFAULT 'business',
      title text NOT NULL,
      description text NOT NULL DEFAULT '',
      category text NOT NULL,
      amount double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      payment_status text NOT NULL DEFAULT 'paid',
      quantity double precision NOT NULL DEFAULT 0,
      unit_price double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      date text NOT NULL,
      payment_method text NOT NULL DEFAULT 'Cash',
      ad_account_id text NOT NULL DEFAULT '',
      campaign_name text NOT NULL DEFAULT '',
      partner_or_agency text NOT NULL DEFAULT '',
      model_name text NOT NULL DEFAULT '',
      photographer_name text NOT NULL DEFAULT '',
      studio_name text NOT NULL DEFAULT '',
      vendor_or_courier text NOT NULL DEFAULT '',
      source_product_id text NOT NULL DEFAULT '',
      source_stock_log_id text NOT NULL DEFAULT '',
      receipt_thumb text NOT NULL DEFAULT '',
      receipt_count integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS expense_receipts (
      id text PRIMARY KEY,
      expense_id text NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      file_name text NOT NULL DEFAULT 'receipt.jpg',
      mime_type text NOT NULL DEFAULT 'image/jpeg',
      width integer NOT NULL DEFAULT 100,
      height integer NOT NULL DEFAULT 100,
      size_bytes integer NOT NULL DEFAULT 1,
      data_url text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS products (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      user_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      name text NOT NULL,
      sku text NOT NULL,
      category text NOT NULL,
      purchase_cost double precision NOT NULL DEFAULT 0,
      selling_price double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      stock_qty integer NOT NULL DEFAULT 0,
      low_stock_threshold integer NOT NULL DEFAULT 5,
      notes text NOT NULL DEFAULT '',
      variants jsonb NOT NULL DEFAULT '[]'::jsonb,
      attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
      thumbnail_url text NOT NULL DEFAULT '',
      photo_count integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS product_photos (
      id text PRIMARY KEY,
      product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      file_name text NOT NULL DEFAULT 'product.jpg',
      mime_type text NOT NULL DEFAULT 'image/jpeg',
      caption text NOT NULL DEFAULT '',
      width integer NOT NULL DEFAULT 100,
      height integer NOT NULL DEFAULT 100,
      size_bytes integer NOT NULL DEFAULT 1,
      data_url text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS product_stock_logs (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      product_name text NOT NULL,
      sku text NOT NULL DEFAULT '',
      variant_color text NOT NULL DEFAULT '',
      variant_size text NOT NULL DEFAULT '',
      change_type text NOT NULL DEFAULT 'restock',
      quantity_delta integer NOT NULL DEFAULT 0,
      previous_qty integer NOT NULL DEFAULT 0,
      new_qty integer NOT NULL DEFAULT 0,
      unit_cost double precision NOT NULL DEFAULT 0,
      date text NOT NULL DEFAULT '',
      reference_id text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS customers (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      serial_number integer NOT NULL DEFAULT 1,
      order_date text NOT NULL DEFAULT '',
      booked_date text NOT NULL DEFAULT '',
      name text NOT NULL,
      phone text NOT NULL,
      number_option text NOT NULL DEFAULT 'Call / Phone',
      email text NOT NULL DEFAULT '',
      address text NOT NULL DEFAULT '',
      district text NOT NULL DEFAULT 'Dhaka',
      zone text NOT NULL DEFAULT '',
      area text NOT NULL DEFAULT '',
      item_type text NOT NULL DEFAULT 'parcel',
      store_name text NOT NULL DEFAULT '',
      merchant_order_id text NOT NULL DEFAULT '',
      item_weight double precision NOT NULL DEFAULT 0.5,
      product_name text NOT NULL DEFAULT '',
      product_size text NOT NULL DEFAULT '',
      quantity double precision NOT NULL DEFAULT 1,
      unit_price double precision NOT NULL DEFAULT 0,
      items jsonb NOT NULL DEFAULT '[]'::jsonb,
      delivery_charge double precision NOT NULL DEFAULT 0,
      actual_delivery_charge double precision,
      amount_to_collect double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      stock_deducted_items jsonb NOT NULL DEFAULT '[]'::jsonb,
      order_details text NOT NULL DEFAULT '',
      order_status text NOT NULL DEFAULT 'pending',
      return_reason text NOT NULL DEFAULT '',
      source text NOT NULL DEFAULT 'manual',
      approval_status text NOT NULL DEFAULT 'approved',
      external_order_id text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      total_orders integer NOT NULL DEFAULT 0,
      total_spent double precision NOT NULL DEFAULT 0,
      last_order_date text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS business_partners (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      name text NOT NULL,
      phone text NOT NULL DEFAULT '',
      share_percent double precision NOT NULL DEFAULT 0,
      invested_amount double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS personal_loans (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      direction text NOT NULL DEFAULT 'given',
      person_name text NOT NULL,
      phone text NOT NULL DEFAULT '',
      amount double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      date text NOT NULL,
      due_date text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS pathao_parcels (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      customer_id text NOT NULL DEFAULT '',
      merchant_order_id text NOT NULL DEFAULT '',
      consignment_id text NOT NULL DEFAULT '',
      store_id integer NOT NULL DEFAULT 0,
      store_name text NOT NULL DEFAULT '',
      courier_provider text NOT NULL DEFAULT 'pathao',
      courier_integration_id text NOT NULL DEFAULT '',
      city_id integer NOT NULL DEFAULT 0,
      zone_id integer NOT NULL DEFAULT 0,
      area_id integer NOT NULL DEFAULT 0,
      recipient_name text NOT NULL,
      recipient_phone text NOT NULL DEFAULT '',
      recipient_address text NOT NULL DEFAULT '',
      recipient_district text NOT NULL DEFAULT 'Dhaka',
      delivery_type integer NOT NULL DEFAULT 48,
      item_type integer NOT NULL DEFAULT 2,
      item_quantity integer NOT NULL DEFAULT 1,
      item_weight double precision NOT NULL DEFAULT 0.5,
      amount_to_collect double precision NOT NULL DEFAULT 0,
      delivery_fee double precision NOT NULL DEFAULT 0,
      item_description text NOT NULL DEFAULT '',
      special_instruction text NOT NULL DEFAULT '',
      order_status text NOT NULL DEFAULT 'Queued (Draft)',
      dispatch_mode text NOT NULL DEFAULT 'queued',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS courier_integrations (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      provider text NOT NULL DEFAULT 'pathao',
      label text NOT NULL,
      is_default boolean NOT NULL DEFAULT false,
      is_active boolean NOT NULL DEFAULT true,
      environment text NOT NULL DEFAULT 'production',
      base_url text NOT NULL DEFAULT 'https://api-hermes.pathao.com',
      merchant_id text NOT NULL DEFAULT '',
      store_id integer NOT NULL DEFAULT 0,
      store_name text NOT NULL DEFAULT '',
      client_id text NOT NULL DEFAULT '',
      client_secret text NOT NULL DEFAULT '',
      username text NOT NULL DEFAULT '',
      password text NOT NULL DEFAULT '',
      api_key text NOT NULL DEFAULT '',
      api_secret text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS customer_receipts (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      user_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      receipt_number text NOT NULL,
      issue_date text NOT NULL,
      issue_time text NOT NULL DEFAULT '',
      memo_title text NOT NULL DEFAULT 'Invoice',
      status text NOT NULL DEFAULT 'paid',
      payment_method text NOT NULL DEFAULT 'Cash',
      business_name text NOT NULL DEFAULT 'My BD Business',
      business_tagline text NOT NULL DEFAULT '',
      business_phone text NOT NULL DEFAULT '',
      business_address text NOT NULL DEFAULT '',
      logo_type text NOT NULL DEFAULT 'monogram',
      logo_text text NOT NULL DEFAULT 'BD',
      logo_data_url text NOT NULL DEFAULT '',
      logo_size text NOT NULL DEFAULT 'md',
      logo_position text NOT NULL DEFAULT 'left',
      text_style text NOT NULL DEFAULT 'modern_sans',
      font_size_scale text NOT NULL DEFAULT 'md',
      accent_color text NOT NULL DEFAULT '#16a34a',
      header_bg_color text NOT NULL DEFAULT '#ffffff',
      paper_style text NOT NULL DEFAULT 'a4_clean',
      customer_name text NOT NULL,
      customer_phone text NOT NULL DEFAULT '',
      customer_email text NOT NULL DEFAULT '',
      customer_address text NOT NULL DEFAULT '',
      customer_district text NOT NULL DEFAULT 'Dhaka',
      delivery_zone text NOT NULL DEFAULT 'inside_dhaka',
      courier_name text NOT NULL DEFAULT '',
      items jsonb NOT NULL DEFAULT '[]'::jsonb,
      currency text NOT NULL DEFAULT 'BDT',
      subtotal double precision NOT NULL DEFAULT 0,
      delivery_charge double precision NOT NULL DEFAULT 0,
      discount_amount double precision NOT NULL DEFAULT 0,
      vat_percent double precision NOT NULL DEFAULT 0,
      vat_amount double precision NOT NULL DEFAULT 0,
      grand_total double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      footer_note text NOT NULL DEFAULT '',
      is_courier_sticker boolean NOT NULL DEFAULT false,
      pathao_consignment_id text NOT NULL DEFAULT '',
      pathao_order_id text NOT NULL DEFAULT '',
      recipient_zone text NOT NULL DEFAULT '',
      recipient_area text NOT NULL DEFAULT '',
      item_quantity integer NOT NULL DEFAULT 1,
      item_weight double precision NOT NULL DEFAULT 0.5,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await execDdlSafe(sql2`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      actor_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      mode text NOT NULL DEFAULT 'business',
      action text NOT NULL,
      summary text NOT NULL,
      entity_type text NOT NULL,
      entity_id text NOT NULL,
      amount double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      created_at timestamp NOT NULL DEFAULT now()
    );
  `);
  const existingCols = await db.execute(sql2`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'users' AND column_name IN ('password_hash', 'auth_provider'))
        OR (table_name = 'user_settings' AND column_name = 'fraud_threshold_percent')
        OR (table_name = 'expenses' AND column_name IN ('source_product_id', 'source_stock_log_id'))
        OR (table_name = 'customers' AND column_name IN ('return_reason', 'source', 'approval_status', 'external_order_id', 'actual_delivery_charge'))
        OR (table_name = 'business_partners' AND column_name = 'paid_amount')
        OR (table_name = 'customer_receipts' AND column_name = 'is_courier_sticker')
        OR (table_name = 'website_integrations' AND column_name = 'id')
      );
  `);
  const rows = Array.isArray(existingCols?.rows) ? existingCols.rows : [];
  const has = (t, c) => rows.some((r) => String(r.table_name) === t && String(r.column_name) === c);
  if (!has("users", "password_hash") || !has("users", "auth_provider")) {
    await execDdlSafe(sql2`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS password_hash text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'google';
    `);
  }
  if (!has("user_settings", "fraud_threshold_percent")) {
    await execDdlSafe(sql2`
      ALTER TABLE user_settings
      ADD COLUMN IF NOT EXISTS fraud_threshold_percent double precision NOT NULL DEFAULT 50;
    `);
  }
  if (!has("expenses", "source_product_id") || !has("expenses", "source_stock_log_id")) {
    await execDdlSafe(sql2`
      ALTER TABLE expenses
      ADD COLUMN IF NOT EXISTS source_product_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS source_stock_log_id text NOT NULL DEFAULT '';
    `);
  }
  if (!has("customers", "return_reason") || !has("customers", "source") || !has("customers", "approval_status") || !has("customers", "external_order_id") || !has("customers", "actual_delivery_charge")) {
    await execDdlSafe(sql2`
      ALTER TABLE customers
      ADD COLUMN IF NOT EXISTS return_reason text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
      ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
      ADD COLUMN IF NOT EXISTS external_order_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS actual_delivery_charge double precision;
    `);
  }
  if (!has("business_partners", "paid_amount")) {
    await execDdlSafe(sql2`
      ALTER TABLE business_partners
      ADD COLUMN IF NOT EXISTS paid_amount double precision NOT NULL DEFAULT 0;
    `);
  }
  await db.execute(sql2`
    UPDATE business_partners
    SET paid_amount = GREATEST(0, invested_amount - due_amount)
    WHERE paid_amount = 0 AND invested_amount > due_amount;
  `);
  if (!has("customer_receipts", "is_courier_sticker")) {
    await execDdlSafe(sql2`
      ALTER TABLE customer_receipts
      ADD COLUMN IF NOT EXISTS is_courier_sticker boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS pathao_consignment_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS pathao_order_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS recipient_zone text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS recipient_area text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS item_quantity integer NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS item_weight double precision NOT NULL DEFAULT 0.5;
    `);
  }
  if (!has("website_integrations", "id")) {
    await execDdlSafe(sql2`
      CREATE TABLE IF NOT EXISTS website_integrations (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
        business_id text NOT NULL DEFAULT '',
        name text NOT NULL,
        platform text NOT NULL DEFAULT 'woocommerce',
        website_url text NOT NULL DEFAULT '',
        webhook_token_hash text NOT NULL,
        webhook_token_preview text NOT NULL DEFAULT '',
        auto_approve boolean NOT NULL DEFAULT false,
        is_active boolean NOT NULL DEFAULT true,
        order_count integer NOT NULL DEFAULT 0,
        last_order_at text NOT NULL DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
    `);
  }
  schemaEnsured = true;
}

// server.ts
init_pathaoStatus();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path3.dirname(__filename);
var rawPort = process.env.PORT?.trim();
var isSocketPipe = Boolean(rawPort && Number.isNaN(Number(rawPort)));
var PORT = rawPort ? isSocketPipe ? rawPort : Number(rawPort) : 3e3;
var distDirPath = path3.resolve(__dirname, "dist");
var hasBuiltDist = fs3.existsSync(path3.join(distDirPath, "index.html"));
var isDevLifecycle = process.env.npm_lifecycle_event === "dev";
var isProduction = process.env.NODE_ENV === "production" || path3.basename(__filename) === "server.js" || !isDevLifecycle && hasBuiltDist;
function resolveDistStatus() {
  const candidateDirs = [
    path3.resolve(__dirname, "dist"),
    path3.resolve(process.cwd(), "dist"),
    path3.resolve(__dirname, "dist", "dist"),
    path3.resolve(process.cwd(), "dist", "dist"),
    path3.resolve(__dirname, "..", "dist"),
    path3.resolve(process.cwd(), "..", "dist")
  ];
  const inspectDir = (dir) => {
    const indexFile = path3.join(dir, "index.html");
    const assetsDir = path3.join(dir, "assets");
    const hasIndex = fs3.existsSync(indexFile);
    let isUnbuiltIndex = false;
    if (hasIndex) {
      try {
        const html = fs3.readFileSync(indexFile, "utf8");
        isUnbuiltIndex = html.includes("/src/main.tsx");
      } catch {
        isUnbuiltIndex = false;
      }
    }
    let hasAssets = false;
    if (fs3.existsSync(assetsDir)) {
      try {
        hasAssets = fs3.readdirSync(assetsDir).some((f) => f.endsWith(".js"));
      } catch {
        hasAssets = false;
      }
    }
    return { distDir: dir, hasIndex, isUnbuiltIndex, hasAssets };
  };
  const inspected = candidateDirs.map(inspectDir);
  return inspected.find((s) => s.hasIndex && !s.isUnbuiltIndex && s.hasAssets) || inspected.find((s) => s.hasIndex) || inspected[0];
}
var DEFAULT_PATHAO_BASE_URL = (process.env.PATHAO_BASE_URL || "https://api-hermes.pathao.com").replace(/\/+$/, "");
var tokenCache = /* @__PURE__ */ new Map();
function parseMerchantOverrides() {
  const raw = (process.env.PATHAO_MERCHANTS_JSON || "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const normalized = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === "object") {
        normalized[k.trim().toLowerCase()] = v;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}
function buildPathaoConfig(source, accountScope, integrationId) {
  const baseUrl = String(source.baseUrl || DEFAULT_PATHAO_BASE_URL).trim().replace(/\/+$/, "");
  const clientId = String(source.clientId || "").trim();
  const clientSecret = String(source.clientSecret || "").trim();
  const username = String(source.username || "").trim();
  const password = String(source.password || "").trim();
  const storeRaw = source.defaultStoreId !== void 0 && source.defaultStoreId !== null ? String(source.defaultStoreId).trim() : "";
  const defaultStoreId = storeRaw && Number.isFinite(Number(storeRaw)) && Number(storeRaw) > 0 ? Number(storeRaw) : null;
  const configured = Boolean(clientId && clientSecret && username && password);
  const environment = baseUrl.includes("sandbox") ? "sandbox" : "production";
  return {
    configured,
    environment,
    baseUrl,
    clientId,
    clientSecret,
    username,
    password,
    defaultStoreId,
    merchantId: String(source.merchantId || "").trim(),
    merchantLabel: String(source.label || "").trim(),
    accountScope: configured ? accountScope : "unconfigured",
    integrationId
  };
}
function getHeaderString(req, name) {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || "").trim();
  return String(val || "").trim();
}
function resolveEnvPathaoConfig(req) {
  const overrides = parseMerchantOverrides();
  const authed = req.authUser;
  const businessId = getHeaderString(req, "x-ektally-business-id").toLowerCase();
  const userId = (authed?.uid || "").toLowerCase();
  const userEmail = (authed?.email || "").toLowerCase();
  if (businessId && overrides[businessId]) {
    return buildPathaoConfig(overrides[businessId], "business");
  }
  if (userId && overrides[userId]) {
    return buildPathaoConfig(overrides[userId], "user");
  }
  if (userEmail && overrides[userEmail]) {
    return buildPathaoConfig(overrides[userEmail], "user");
  }
  const isolate = String(process.env.PATHAO_ISOLATE_BY_MERCHANT || "").toLowerCase() === "true";
  if (isolate) {
    return buildPathaoConfig({}, "unconfigured");
  }
  return buildPathaoConfig(
    {
      baseUrl: DEFAULT_PATHAO_BASE_URL,
      clientId: process.env.PATHAO_CLIENT_ID,
      clientSecret: process.env.PATHAO_CLIENT_SECRET,
      username: process.env.PATHAO_USERNAME,
      password: process.env.PATHAO_PASSWORD,
      defaultStoreId: process.env.PATHAO_DEFAULT_STORE_ID,
      merchantId: process.env.PATHAO_MERCHANT_ID,
      label: process.env.PATHAO_MERCHANT_LABEL
    },
    "default"
  );
}
async function resolvePathaoConfig(req, requestedIntegrationId) {
  const authed = req.authUser;
  const businessId = getHeaderString(req, "x-ektally-business-id");
  const integrationId = requestedIntegrationId || String(req.query.integrationId || "").trim() || getHeaderString(req, "x-ektally-courier-id");
  if (authed?.uid) {
    const dbRecord = await resolveActiveCourierIntegrationInDb(authed.uid, {
      integrationId: integrationId || void 0,
      provider: "pathao",
      businessId: businessId || void 0
    });
    if (dbRecord && dbRecord.clientId && dbRecord.clientSecret && dbRecord.username && dbRecord.password) {
      return buildPathaoConfig(
        {
          baseUrl: dbRecord.environment === "sandbox" ? "https://courier-api-sandbox.pathao.com" : "https://api-hermes.pathao.com",
          clientId: dbRecord.clientId,
          clientSecret: dbRecord.clientSecret,
          username: dbRecord.username,
          password: dbRecord.password,
          defaultStoreId: dbRecord.storeId > 0 ? dbRecord.storeId : null,
          merchantId: dbRecord.merchantId,
          label: dbRecord.label
        },
        dbRecord.businessId ? "business" : "user",
        dbRecord.id
      );
    }
  }
  return resolveEnvPathaoConfig(req);
}
function normalizePathaoPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.startsWith("01") && digits.length === 11) {
    return digits;
  }
  if (digits.startsWith("1") && digits.length === 10) {
    return `0${digits}`;
  }
  return String(raw || "").trim();
}
async function getPathaoAccessToken(cfg, forceRefresh = false) {
  if (!cfg.configured) {
    throw new Error(
      "Pathao Merchant API credentials are not configured for this account."
    );
  }
  const cacheKey = `${cfg.baseUrl}::${cfg.clientId}::${cfg.username}`;
  const cached = tokenCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.accessToken;
  }
  const res = await fetch(`${cfg.baseUrl}/aladdin/api/v1/issue-token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      username: cfg.username,
      password: cfg.password,
      grant_type: "password"
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.message || `Pathao authentication failed (HTTP ${res.status}).`
    );
  }
  const expiresInMs = Math.max(60, (data.expires_in || 3600) - 120) * 1e3;
  tokenCache.set(cacheKey, {
    accessToken: data.access_token,
    expiresAt: Date.now() + expiresInMs
  });
  return data.access_token;
}
async function pathaoFetch(cfg, endpoint, init = {}, retryOnAuth = true) {
  const token = await getPathaoAccessToken(cfg, false);
  const res = await fetch(`${cfg.baseUrl}${endpoint}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...init.headers || {},
      Authorization: `Bearer ${token}`
    }
  });
  if (res.status === 401 && retryOnAuth) {
    const freshToken = await getPathaoAccessToken(cfg, true);
    const retryRes = await fetch(`${cfg.baseUrl}${endpoint}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...init.headers || {},
        Authorization: `Bearer ${freshToken}`
      }
    });
    const retryData = await retryRes.json().catch(() => ({}));
    return { ok: retryRes.ok, status: retryRes.status, data: retryData };
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}
function getCourierBaseUrlForProvider(provider, environment) {
  if (provider === "pathao") {
    return environment === "sandbox" ? "https://courier-api-sandbox.pathao.com" : "https://api-hermes.pathao.com";
  }
  if (provider === "steadfast") {
    return "https://portal.packzy.com/api/v1";
  }
  if (provider === "redx") {
    return environment === "sandbox" ? "https://sandbox.redx.com.bd/v1.0.0-beta" : "https://openapi.redx.com.bd/v1.0.0-beta";
  }
  return "";
}
var PATHAO_DIRECTORY_TTL_MS = 12 * 60 * 60 * 1e3;
var pathaoCitiesCache = /* @__PURE__ */ new Map();
var pathaoZonesCache = /* @__PURE__ */ new Map();
var pathaoAreasCache = /* @__PURE__ */ new Map();
function normalizeLocationToken(val) {
  return String(val || "").toLowerCase().replace(/['"`’‘&/.,\-_()]+/g, " ").replace(/\s+/g, " ").trim();
}
function escapeRegExpLocation(val) {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function containsLocationPhrase(normalizedHaystack, normalizedNeedle) {
  if (!normalizedNeedle || normalizedNeedle.length < 2) return false;
  const escaped = escapeRegExpLocation(normalizedNeedle);
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, "i").test(normalizedHaystack);
}
async function getCachedPathaoCities(cfg) {
  if (!cfg.configured) return [];
  const cacheKey = cfg.baseUrl;
  const cached = pathaoCitiesCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }
  try {
    const res = await pathaoFetch(cfg, "/aladdin/api/v1/city-list", { method: "GET" });
    if (!res.ok) return cached?.data || [];
    const rawList = res.data.data?.data || [];
    const list = rawList.map((item) => {
      const rec = item;
      return {
        city_id: Number(rec.city_id || 0),
        city_name: String(rec.city_name || "").trim()
      };
    }).filter((c) => c.city_id > 0 && Boolean(c.city_name));
    if (list.length > 0) {
      pathaoCitiesCache.set(cacheKey, {
        expiresAt: Date.now() + PATHAO_DIRECTORY_TTL_MS,
        data: list
      });
    }
    return list;
  } catch {
    return cached?.data || [];
  }
}
async function getCachedPathaoZones(cfg, cityId) {
  if (!cfg.configured || !Number.isFinite(cityId) || cityId <= 0) return [];
  const cacheKey = `${cfg.baseUrl}::${cityId}`;
  const cached = pathaoZonesCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }
  try {
    const res = await pathaoFetch(cfg, `/aladdin/api/v1/cities/${cityId}/zone-list`, {
      method: "GET"
    });
    if (!res.ok) return cached?.data || [];
    const rawList = res.data.data?.data || [];
    const list = rawList.map((item) => {
      const rec = item;
      return {
        zone_id: Number(rec.zone_id || 0),
        zone_name: String(rec.zone_name || "").trim()
      };
    }).filter((z3) => z3.zone_id > 0 && Boolean(z3.zone_name));
    if (list.length > 0) {
      pathaoZonesCache.set(cacheKey, {
        expiresAt: Date.now() + PATHAO_DIRECTORY_TTL_MS,
        data: list
      });
    }
    return list;
  } catch {
    return cached?.data || [];
  }
}
async function getCachedPathaoAreas(cfg, zoneId) {
  if (!cfg.configured || !Number.isFinite(zoneId) || zoneId <= 0) return [];
  const cacheKey = `${cfg.baseUrl}::${zoneId}`;
  const cached = pathaoAreasCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }
  try {
    const res = await pathaoFetch(cfg, `/aladdin/api/v1/zones/${zoneId}/area-list`, {
      method: "GET"
    });
    if (!res.ok) return cached?.data || [];
    const rawList = res.data.data?.data || [];
    const list = rawList.map((item) => {
      const rec = item;
      return {
        area_id: Number(rec.area_id || 0),
        area_name: String(rec.area_name || "").trim()
      };
    }).filter((a) => a.area_id > 0 && Boolean(a.area_name));
    if (list.length > 0) {
      pathaoAreasCache.set(cacheKey, {
        expiresAt: Date.now() + PATHAO_DIRECTORY_TTL_MS,
        data: list
      });
    }
    return list;
  } catch {
    return cached?.data || [];
  }
}
var PATHAO_CITY_SPELLING_MAP = {
  chattogram: ["chattogram", "chittagong", "ctg"],
  cumilla: ["cumilla", "comilla"],
  bogura: ["bogura", "bogra"],
  jashore: ["jashore", "jessore"],
  barishal: ["barishal", "barisal"],
  chapainawabganj: ["chapainawabganj", "chapai nawabganj", "nawabganj"],
  coxsbazar: ["cox's bazar", "coxs bazar", "coxsbazar"]
};
function findBestPathaoCity(cities, districtOrText) {
  const norm = normalizeLocationToken(districtOrText);
  if (!norm || cities.length === 0) return null;
  const aliases = [norm];
  for (const [canon, alts] of Object.entries(PATHAO_CITY_SPELLING_MAP)) {
    if (alts.some((a) => normalizeLocationToken(a) === norm) || canon === norm) {
      for (const a of alts) aliases.push(normalizeLocationToken(a));
    }
  }
  for (const alias of aliases) {
    const exact = cities.find((c) => normalizeLocationToken(c.city_name) === alias);
    if (exact) return exact;
  }
  for (const alias of aliases) {
    const partial = cities.find((c) => {
      const cn = normalizeLocationToken(c.city_name);
      return cn.includes(alias) || alias.includes(cn);
    });
    if (partial) return partial;
  }
  return null;
}
function findBestPathaoZone(zones, rawAddress, hintZone, hintArea, extraAliases = []) {
  if (zones.length === 0) return null;
  const normAddr = normalizeLocationToken(rawAddress);
  const normHintZone = normalizeLocationToken(hintZone || "");
  const normHintArea = normalizeLocationToken(hintArea || "");
  const normAliases = Array.from(
    new Set(extraAliases.map((a) => normalizeLocationToken(a)).filter((a) => a.length >= 2))
  );
  let best = null;
  let bestScore = 0;
  for (const z3 of zones) {
    const zn = normalizeLocationToken(z3.zone_name);
    if (!zn) continue;
    let score = 0;
    if (containsLocationPhrase(normAddr, zn)) {
      score = Math.max(score, 300 + zn.length);
    }
    const parts = zn.split(" ").filter((w) => w.length >= 3 && !["zone", "sadar", "upazila", "thana", "city", "and", "road", "sector"].includes(w));
    if (parts.length > 0 && parts.every((p) => containsLocationPhrase(normAddr, p))) {
      score = Math.max(score, 260 + zn.length);
    } else {
      for (const part of parts) {
        if (containsLocationPhrase(normAddr, part)) {
          score = Math.max(score, 170 + part.length);
        }
      }
    }
    if (normHintZone) {
      if (zn === normHintZone) {
        score = Math.max(score, 280 + zn.length);
      } else {
        const hintParts = normHintZone.split(" ").filter((w) => w.length >= 3);
        for (const hp of hintParts) {
          if (containsLocationPhrase(zn, hp) || zn === hp) {
            score = Math.max(score, 220 + hp.length);
          }
        }
      }
    }
    if (normHintArea && (zn === normHintArea || containsLocationPhrase(zn, normHintArea))) {
      score = Math.max(score, 230 + normHintArea.length);
    }
    for (const alias of normAliases) {
      if (zn === alias) {
        score = Math.max(score, 250 + alias.length);
      } else if (containsLocationPhrase(zn, alias) || containsLocationPhrase(alias, zn)) {
        score = Math.max(score, 195 + alias.length);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = z3;
    }
  }
  return bestScore > 0 ? best : null;
}
function findBestPathaoArea(areas, rawAddress, hintArea) {
  if (areas.length === 0) return null;
  const normAddr = normalizeLocationToken(rawAddress);
  const normHintArea = normalizeLocationToken(hintArea || "");
  let best = null;
  let bestScore = 0;
  for (const a of areas) {
    const an = normalizeLocationToken(a.area_name);
    if (!an) continue;
    let score = 0;
    if (containsLocationPhrase(normAddr, an)) {
      score = Math.max(score, 300 + an.length);
    }
    if (normHintArea) {
      if (an === normHintArea) {
        score = Math.max(score, 280 + an.length);
      } else if (an.includes(normHintArea) || normHintArea.includes(an)) {
        score = Math.max(score, 200 + Math.min(an.length, normHintArea.length));
      }
    }
    const words = an.split(" ").filter((w) => w.length >= 4 && !["road", "lane", "block", "sector", "house", "school", "college", "bazar"].includes(w));
    for (const w of words) {
      if (containsLocationPhrase(normAddr, w)) {
        score = Math.max(score, 120 + w.length);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return bestScore > 0 ? best : null;
}
async function resolvePathaoCityIdByDistrict(cfg, districtName) {
  if (!districtName.trim()) return null;
  const list = await getCachedPathaoCities(cfg);
  const match = findBestPathaoCity(list, districtName);
  return match?.city_id || null;
}
function extractValidationMessages(val, prefix = "", out = []) {
  if (out.length >= 6 || val === null || val === void 0) return out;
  if (typeof val === "string") {
    const clean = val.trim();
    if (clean) out.push(prefix ? `${prefix}: ${clean}` : clean);
    return out;
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      extractValidationMessages(item, prefix, out);
      if (out.length >= 6) break;
    }
    return out;
  }
  if (typeof val === "object") {
    for (const [k, v] of Object.entries(val)) {
      const label = k.replace(/_/g, " ").trim();
      const nextPrefix = prefix ? `${prefix} ${label}` : label;
      extractValidationMessages(v, nextPrefix, out);
      if (out.length >= 6) break;
    }
  }
  return out;
}
function formatPathaoValidationError(data, fallback) {
  const baseMessage = String(data.message || "").trim() || fallback;
  const fieldMsgs = extractValidationMessages(data.errors);
  if (fieldMsgs.length === 0) return baseMessage;
  return `${baseMessage} (${fieldMsgs.slice(0, 3).join("; ")})`;
}
var pathaoPricePlanCache = /* @__PURE__ */ new Map();
var pathaoOrderSyncCache = /* @__PURE__ */ new Map();
async function fetchMergedPathaoOrderDetail(cfg, consignmentId, options) {
  const cleanId = consignmentId.trim();
  const cacheKey = `${cfg.baseUrl}::${cfg.username.toLowerCase()}::${cleanId.toLowerCase()}`;
  if (!options?.forceRefresh) {
    const cached = pathaoOrderSyncCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return { ok: true, status: 200, billing: { ...cached.billing }, error: "" };
    }
  }
  const hermesRes = await pathaoFetch(
    cfg,
    `/aladdin/api/v1/orders/${encodeURIComponent(cleanId)}/info`,
    { method: "GET" }
  );
  const hermesParsed = hermesRes.ok ? parsePathaoOrderBillingPayload(hermesRes.data, cleanId) : null;
  let portalParsed = null;
  if (cfg.environment === "production" && cfg.username && cfg.password) {
    portalParsed = await lookupPathaoConsignmentPortalDetail(
      cleanId,
      {
        username: cfg.username,
        password: cfg.password,
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        environment: cfg.environment
      },
      { forceRefresh: options?.forceRefresh }
    );
  }
  if (!hermesParsed && !portalParsed) {
    return {
      ok: false,
      status: hermesRes.status || 404,
      billing: null,
      error: hermesRes.data?.message || "Unable to fetch Pathao parcel status or billing."
    };
  }
  const deliveryFee = portalParsed && portalParsed.deliveryFee > 0 ? portalParsed.deliveryFee : hermesParsed?.deliveryFee || 0;
  const codFee = portalParsed && portalParsed.codFee > 0 ? portalParsed.codFee : hermesParsed?.codFee || 0;
  const returnFee = portalParsed && portalParsed.returnFee > 0 ? portalParsed.returnFee : hermesParsed?.returnFee || 0;
  const additionalCharge = portalParsed && portalParsed.additionalCharge > 0 ? portalParsed.additionalCharge : hermesParsed?.additionalCharge || 0;
  const discount = portalParsed && portalParsed.discount > 0 ? portalParsed.discount : hermesParsed?.discount || 0;
  const explicitTotalFee = portalParsed && portalParsed.totalFee > 0 ? portalParsed.totalFee : hermesParsed?.totalFee || 0;
  const forwardWithoutReturn = Math.max(
    0,
    Math.round((deliveryFee + codFee + additionalCharge - discount) * 100) / 100
  );
  const computedTotalFee = Math.max(
    0,
    Math.round((deliveryFee + codFee + returnFee + additionalCharge - discount) * 100) / 100
  );
  const totalFee = explicitTotalFee > 0 ? returnFee > 0 && computedTotalFee > explicitTotalFee + 0.5 && Math.abs(explicitTotalFee - forwardWithoutReturn) <= 0.5 ? computedTotalFee : explicitTotalFee : computedTotalFee;
  const merged = {
    consignmentId: hermesParsed?.consignmentId || portalParsed?.consignmentId || cleanId,
    orderStatus: hermesParsed?.orderStatus && hermesParsed.orderStatus !== "Pending" ? hermesParsed.orderStatus : portalParsed?.orderStatus || hermesParsed?.orderStatus || "Pending",
    orderStatusSlug: hermesParsed?.orderStatusSlug || portalParsed?.orderStatusSlug || "",
    deliveryFee,
    codFee,
    returnFee,
    additionalCharge,
    discount,
    totalFee,
    amountToCollect: portalParsed?.amountToCollect || hermesParsed?.amountToCollect || 0,
    collectedAmount: portalParsed?.collectedAmount || hermesParsed?.collectedAmount || 0,
    updatedAt: hermesParsed?.updatedAt || portalParsed?.updatedAt || "",
    hasBillingBreakdown: Boolean(
      portalParsed?.hasBillingBreakdown || hermesParsed?.hasBillingBreakdown || totalFee > 0
    )
  };
  if (pathaoOrderSyncCache.size >= 600) {
    const oldest = pathaoOrderSyncCache.keys().next().value;
    if (oldest) pathaoOrderSyncCache.delete(oldest);
  }
  pathaoOrderSyncCache.set(cacheKey, {
    expiresAt: Date.now() + 5 * 60 * 1e3,
    billing: { ...merged }
  });
  return { ok: true, status: 200, billing: merged, error: "" };
}
function normalizeIncomingWebsitePayload(raw) {
  if (raw.customerName && raw.phone && Array.isArray(raw.items)) {
    return raw;
  }
  if (raw.customerName && raw.phone && raw.productName && !Array.isArray(raw.items)) {
    return {
      ...raw,
      items: [
        {
          productId: String(raw.productId || "").slice(0, 128),
          productName: String(raw.productName || "Website Product").slice(0, 160),
          productColor: String(raw.productColor || "").slice(0, 60),
          productSize: String(raw.productSize || "").slice(0, 40),
          quantity: Math.max(1, Number(raw.quantity) || 1),
          unitPrice: Math.max(0, Number(raw.unitPrice) || 0)
        }
      ]
    };
  }
  if (raw.billing && typeof raw.billing === "object" && Array.isArray(raw.line_items)) {
    const billing = raw.billing;
    const shipping = raw.shipping && typeof raw.shipping === "object" ? raw.shipping : {};
    const fullName = [shipping.first_name || billing.first_name, shipping.last_name || billing.last_name].filter(Boolean).join(" ").trim() || "Website Customer";
    const addressParts = [
      shipping.address_1 || billing.address_1,
      shipping.address_2 || billing.address_2,
      shipping.city || billing.city
    ].map((s) => String(s || "").trim()).filter(Boolean);
    const items = raw.line_items.map((li) => {
      const qty = Math.max(1, Number(li.quantity) || 1);
      const total = Number(li.total) || Number(li.subtotal) || 0;
      const unitPrice = Number(li.price) || (qty > 0 ? Math.round(total / qty * 100) / 100 : 0);
      return {
        productName: String(li.name || "Website Product").slice(0, 160),
        productColor: "",
        productSize: "",
        quantity: qty,
        unitPrice
      };
    });
    return {
      externalOrderId: String(raw.number || raw.id || "").slice(0, 120),
      customerName: fullName.slice(0, 140),
      phone: String(billing.phone || shipping.phone || "").trim(),
      email: String(billing.email || "").trim().slice(0, 140),
      address: addressParts.join(", ").slice(0, 240),
      district: String(shipping.city || shipping.state || billing.city || "Dhaka").slice(0, 80),
      deliveryCharge: Math.max(0, Number(raw.shipping_total) || 0),
      paidAmount: String(raw.status || "").toLowerCase() === "completed" || raw.date_paid ? Math.max(0, Number(raw.total) || 0) : 0,
      items,
      orderDetails: items.map((i) => `${i.productName} x${i.quantity}`).join(", ").slice(0, 500),
      notes: String(raw.customer_note || "").slice(0, 1e3)
    };
  }
  if (Array.isArray(raw.line_items)) {
    const cust = raw.customer && typeof raw.customer === "object" ? raw.customer : {};
    const ship = raw.shipping_address && typeof raw.shipping_address === "object" ? raw.shipping_address : raw.billing_address && typeof raw.billing_address === "object" ? raw.billing_address : {};
    const fullName = String(ship.name || "").trim() || [cust.first_name, cust.last_name].filter(Boolean).join(" ").trim() || "Shopify Customer";
    const items = raw.line_items.map((li) => ({
      productName: String(li.title || li.name || "Product").slice(0, 160),
      productColor: "",
      productSize: String(li.variant_title || "").slice(0, 40),
      quantity: Math.max(1, Number(li.quantity) || 1),
      unitPrice: Math.max(0, Number(li.price) || 0)
    }));
    const shippingLines = Array.isArray(raw.shipping_lines) ? raw.shipping_lines : [];
    const deliveryCharge = shippingLines.reduce((sum, l) => sum + (Number(l.price) || 0), 0);
    return {
      externalOrderId: String(raw.order_number || raw.name || raw.id || "").slice(0, 120),
      customerName: fullName.slice(0, 140),
      phone: String(ship.phone || cust.phone || raw.phone || "").trim(),
      email: String(raw.email || cust.email || "").trim().slice(0, 140),
      address: [ship.address1, ship.address2, ship.city].filter(Boolean).join(", ").slice(0, 240),
      district: String(ship.city || ship.province || "Dhaka").slice(0, 80),
      deliveryCharge,
      paidAmount: String(raw.financial_status || "").toLowerCase() === "paid" ? Math.max(0, Number(raw.total_price) || 0) : 0,
      items,
      orderDetails: items.map((i) => `${i.productName}${i.productSize ? ` (${i.productSize})` : ""} x${i.quantity}`).join(", ").slice(0, 500),
      notes: String(raw.note || "").slice(0, 1e3)
    };
  }
  return raw;
}
async function startServer() {
  await ensureDatabaseSchema();
  const app = express2();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    next();
  });
  app.use(express2.json({ limit: "10mb" }));
  app.get("/api/health", (_req, res) => {
    const dist = resolveDistStatus();
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      mode: isProduction ? "production" : "development",
      hasDist: dist.hasIndex && !dist.isUnbuiltIndex,
      hasAssets: dist.hasAssets
    });
  });
  app.post("/api/public/website-orders/:integrationId", async (req, res, next) => {
    try {
      const integrationId = String(req.params.integrationId || "").trim();
      if (!/^[a-zA-Z0-9_-]{4,128}$/.test(integrationId)) {
        res.status(400).json({ error: "Invalid integration ID." });
        return;
      }
      const integration = await getWebsiteIntegrationByIdPublicInDb(integrationId);
      if (!integration || !integration.isActive) {
        res.status(404).json({ error: "Website integration not found or disabled." });
        return;
      }
      const authHeader = String(req.headers.authorization || "").trim();
      const headerSecret = String(
        req.headers["x-website-secret"] || req.headers["x-webhook-secret"] || ""
      ).trim();
      const providedToken = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : headerSecret;
      if (!providedToken) {
        res.status(401).json({
          error: "Webhook secret token required in X-Website-Secret, X-Webhook-Secret, or Authorization Bearer."
        });
        return;
      }
      const providedHash = crypto6.createHash("sha256").update(providedToken).digest("hex");
      const expectedBuf = Buffer.from(integration.webhookTokenHash, "utf8");
      const providedBuf = Buffer.from(providedHash, "utf8");
      if (expectedBuf.length !== providedBuf.length || !crypto6.timingSafeEqual(expectedBuf, providedBuf)) {
        res.status(403).json({ error: "Invalid webhook secret token." });
        return;
      }
      const rawBody = req.body || {};
      if (rawBody.webhook_id && !rawBody.billing && !rawBody.line_items && !rawBody.items) {
        res.json({ ok: true, ping: true });
        return;
      }
      const normalized = normalizeIncomingWebsitePayload(rawBody);
      const parsed = websiteOrderWebhookSchema.safeParse(normalized);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid website order payload." });
        return;
      }
      const payload = parsed.data;
      const now = /* @__PURE__ */ new Date();
      const dhakaNow = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
      const todayDhaka = `${dhakaNow.getFullYear()}-${String(dhakaNow.getMonth() + 1).padStart(2, "0")}-${String(dhakaNow.getDate()).padStart(2, "0")}`;
      const orderDate = (payload.orderDate || "").trim().slice(0, 10) || todayDhaka;
      const existingCustomers = await listCustomersInDb(integration.userId);
      const maxSerial = existingCustomers.filter((c) => (c.businessId || "") === (integration.businessId || "")).reduce((m, c) => Math.max(m, Number(c.serialNumber) || 0), 0);
      const items = payload.items.map((it, idx) => ({
        id: `web_${idx + 1}`,
        productId: (it.productId || "").trim().slice(0, 128),
        productName: it.productName.trim().slice(0, 160),
        productColor: (it.productColor || "").trim().slice(0, 60),
        productSize: (it.productSize || "").trim().slice(0, 40),
        quantity: Math.max(1, Math.round(it.quantity)),
        unitPrice: Math.max(0, Math.round(it.unitPrice * 100) / 100)
      }));
      const totalQty = items.reduce((s, it) => s + it.quantity, 0);
      const productSubtotal = Math.round(items.reduce((s, it) => s + it.quantity * it.unitPrice, 0) * 100) / 100;
      const deliveryCharge = Math.max(0, Math.round((Number(payload.deliveryCharge) || 0) * 100) / 100);
      const amountToCollect = Math.round((productSubtotal + deliveryCharge) * 100) / 100;
      const paidAmount = Math.min(amountToCollect, Math.max(0, Math.round((Number(payload.paidAmount) || 0) * 100) / 100));
      const dueAmount = Math.max(0, Math.round((amountToCollect - paidAmount) * 100) / 100);
      const customerId = generateServerId("cst");
      const approvalStatus = integration.autoApprove ? "approved" : "pending_approval";
      const orderStatus = dueAmount <= 1e-3 && paidAmount > 0 ? "paid_delivered" : "pending";
      let stockDeductedItems = [];
      if (approvalStatus === "approved") {
        const inv = await reconcileCustomerOrderInventoryInDb({
          uid: integration.userId,
          businessId: integration.businessId || "",
          customerId,
          customerName: payload.customerName,
          orderStatus,
          orderDate,
          oldDeducted: [],
          orderItems: items
        });
        stockDeductedItems = inv.nextDeductedItems;
      }
      await upsertCustomerInDb(
        {
          id: customerId,
          userId: integration.userId,
          businessId: integration.businessId || "",
          serialNumber: maxSerial + 1,
          orderDate,
          bookedDate: "",
          name: payload.customerName.trim().slice(0, 140),
          phone: payload.phone.trim().slice(0, 20),
          numberOption: "Call / Phone",
          email: (payload.email || "").trim().slice(0, 140),
          address: (payload.address || "").trim().slice(0, 240),
          district: (payload.district || "Dhaka").trim().slice(0, 80) || "Dhaka",
          zone: (payload.zone || "").trim().slice(0, 80),
          area: (payload.area || "").trim().slice(0, 80),
          itemType: "parcel",
          storeName: integration.name.slice(0, 120),
          merchantOrderId: (payload.externalOrderId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64),
          itemWeight: 0.5,
          productName: items.map((i) => i.productName).join(", ").slice(0, 160),
          productSize: items.map((i) => i.productSize).filter(Boolean).join(", ").slice(0, 40),
          quantity: totalQty,
          unitPrice: totalQty > 0 ? Math.round(productSubtotal / totalQty * 100) / 100 : 0,
          items,
          deliveryCharge,
          amountToCollect,
          paidAmount,
          dueAmount,
          stockDeductedItems,
          orderDetails: (payload.orderDetails || items.map((i) => `${i.productName} x${i.quantity}`).join(", ")).slice(0, 500),
          orderStatus,
          returnReason: "",
          source: "website",
          approvalStatus,
          externalOrderId: (payload.externalOrderId || "").slice(0, 120),
          notes: (payload.notes || `Synced from ${integration.name}`).slice(0, 1e3),
          totalOrders: 1,
          totalSpent: productSubtotal,
          lastOrderDate: orderDate,
          createdAt: now,
          updatedAt: now
        },
        false
      );
      await bumpWebsiteIntegrationOrderCountInDb(integration.id, now.toISOString());
      await appendActivityLogInDb({
        userId: integration.userId,
        actorEmail: "website-webhook@ektally.local",
        mode: "business",
        businessId: integration.businessId || "",
        action: "website_order_received",
        summary: `Website order from ${integration.name}: ${payload.customerName} (${payload.phone})`,
        entityType: "website",
        entityId: customerId,
        amount: productSubtotal,
        currency: "BDT"
      });
      res.status(201).json({
        ok: true,
        customerId,
        approvalStatus,
        merchantOrderId: payload.externalOrderId || customerId
      });
    } catch (err) {
      next(err);
    }
  });
  app.use("/api", createApiRouter());
  app.get("/api/courier/parcel-lookup", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const consignmentId = String(req.query.consignmentId || "").trim();
      const merchantOrderId = String(req.query.merchantOrderId || "").trim();
      const customerId = String(req.query.customerId || "").trim();
      const localParcel = await findPathaoParcelForLookupInDb(authed.uid, {
        consignmentId: consignmentId || void 0,
        merchantOrderId: merchantOrderId || void 0,
        customerId: customerId || void 0
      });
      const targetConsignment = consignmentId || localParcel?.consignmentId || "";
      let liveInfo = null;
      if (targetConsignment) {
        try {
          const cfg = await resolvePathaoConfig(req, localParcel?.courierIntegrationId || void 0);
          if (cfg.configured) {
            const result = await pathaoFetch(
              cfg,
              `/aladdin/api/v1/orders/${encodeURIComponent(targetConsignment)}/info`,
              { method: "GET" }
            );
            if (result.ok && result.data?.data && typeof result.data.data === "object") {
              liveInfo = result.data.data;
            }
          }
        } catch {
        }
      }
      if (!localParcel && !liveInfo) {
        res.status(404).json({ error: "No matching Pathao parcel found." });
        return;
      }
      res.json({
        consignmentId: String(liveInfo?.consignment_id || localParcel?.consignmentId || targetConsignment),
        merchantOrderId: String(liveInfo?.merchant_order_id || localParcel?.merchantOrderId || merchantOrderId),
        orderStatus: String(liveInfo?.order_status || liveInfo?.order_status_slug || localParcel?.orderStatus || "Pending"),
        recipientName: String(liveInfo?.recipient_name || localParcel?.recipientName || ""),
        recipientPhone: String(liveInfo?.recipient_phone || localParcel?.recipientPhone || ""),
        recipientAddress: String(liveInfo?.recipient_address || localParcel?.recipientAddress || ""),
        recipientDistrict: String(localParcel?.recipientDistrict || "Dhaka"),
        recipientZone: String(liveInfo?.recipient_zone || liveInfo?.zone_name || (localParcel?.zoneId ? `Zone ${localParcel.zoneId}` : "")),
        recipientArea: String(liveInfo?.recipient_area || liveInfo?.area_name || (localParcel?.areaId ? `Area ${localParcel.areaId}` : "")),
        amountToCollect: Number(liveInfo?.amount_to_collect ?? localParcel?.amountToCollect ?? 0),
        deliveryFee: Number(liveInfo?.delivery_fee ?? localParcel?.deliveryFee ?? 0),
        itemQuantity: Number(liveInfo?.item_quantity ?? localParcel?.itemQuantity ?? 1),
        itemWeight: Number(liveInfo?.item_weight ?? localParcel?.itemWeight ?? 0.5),
        courierName: localParcel?.courierProvider === "steadfast" ? "Steadfast Courier" : localParcel?.courierProvider === "redx" ? "RedX Courier" : "Pathao Courier"
      });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/courier/status", requireAuth, async (req, res, next) => {
    try {
      const authed = req.authUser;
      const [integrations, pathaoCfg] = await Promise.all([
        listCourierIntegrationsInDb(authed.uid),
        resolvePathaoConfig(req)
      ]);
      res.json({
        integrations,
        pathao: {
          configured: pathaoCfg.configured,
          environment: pathaoCfg.environment,
          defaultStoreId: pathaoCfg.defaultStoreId,
          merchantId: pathaoCfg.merchantId,
          merchantLabel: pathaoCfg.merchantLabel,
          accountScope: pathaoCfg.accountScope,
          integrationId: pathaoCfg.integrationId || ""
        }
      });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/courier/test", enforceCsrfHeader, requireAuth, async (req, res) => {
    try {
      const authed = req.authUser;
      const body = req.body || {};
      const saved = body.integrationId ? await resolveActiveCourierIntegrationInDb(authed.uid, {
        integrationId: body.integrationId
      }) : null;
      const provider = String(saved?.provider || body.provider || "pathao").toLowerCase();
      const environment = String(saved?.environment || body.environment || "production").toLowerCase();
      if (provider === "pathao") {
        const cfg = buildPathaoConfig(
          {
            baseUrl: getCourierBaseUrlForProvider("pathao", environment),
            clientId: body.clientId || saved?.clientId || "",
            clientSecret: body.clientSecret || saved?.clientSecret || "",
            username: body.username || saved?.username || "",
            password: body.password || saved?.password || "",
            defaultStoreId: saved?.storeId || null,
            merchantId: saved?.merchantId || "",
            label: saved?.label || ""
          },
          "user",
          saved?.id
        );
        if (!cfg.configured) {
          res.status(400).json({ error: "Fill Pathao Client ID, Client Secret, Username, and Password to test." });
          return;
        }
        await getPathaoAccessToken(cfg, true);
        const storesRes = await pathaoFetch(cfg, "/aladdin/api/v1/stores", { method: "GET" });
        const stores = storesRes.data.data?.data || [];
        res.json({
          ok: true,
          message: `Pathao connected successfully (${stores.length} pickup store${stores.length === 1 ? "" : "s"} found).`,
          storesCount: stores.length
        });
        return;
      }
      if (provider === "steadfast") {
        const apiKey = String(body.apiKey || saved?.apiKey || "").trim();
        const apiSecret = String(body.apiSecret || saved?.apiSecret || "").trim();
        if (!apiKey || !apiSecret) {
          res.status(400).json({ error: "Steadfast API Key and Secret Key are required." });
          return;
        }
        const sfRes = await fetch("https://portal.packzy.com/api/v1/get_balance", {
          method: "GET",
          headers: {
            "Api-Key": apiKey,
            "Secret-Key": apiSecret,
            Accept: "application/json"
          }
        });
        const sfData = await sfRes.json().catch(() => ({}));
        if (!sfRes.ok) {
          res.status(sfRes.status).json({
            error: sfData.message || "Steadfast authentication failed."
          });
          return;
        }
        res.json({
          ok: true,
          message: `Steadfast connected (Current balance: \u09F3${sfData.current_balance ?? 0}).`
        });
        return;
      }
      if (provider === "redx") {
        const apiKey = String(body.apiKey || saved?.apiKey || "").trim();
        if (!apiKey) {
          res.status(400).json({ error: "RedX Access Token is required." });
          return;
        }
        const redxBase = getCourierBaseUrlForProvider("redx", environment);
        const rxRes = await fetch(`${redxBase}/areas`, {
          method: "GET",
          headers: {
            "API-ACCESS-TOKEN": `Bearer ${apiKey}`,
            Accept: "application/json"
          }
        });
        if (!rxRes.ok) {
          res.status(rxRes.status).json({ error: `RedX returned HTTP ${rxRes.status}. Check token.` });
          return;
        }
        res.json({ ok: true, message: "RedX API token verified successfully." });
        return;
      }
      res.json({ ok: true, message: "Custom courier saved for manual tracking & CSV export." });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Courier connection test failed."
      });
    }
  });
  app.post("/api/courier/orders", enforceCsrfHeader, requireAuth, async (req, res) => {
    try {
      const authed = req.authUser;
      const body = req.body || {};
      const businessId = getHeaderString(req, "x-ektally-business-id");
      const requestedIntegrationId = body.courierIntegrationId || body.integrationId || getHeaderString(req, "x-ektally-courier-id") || void 0;
      const requestedProvider = body.courierProvider || body.provider || void 0;
      const integration = await resolveActiveCourierIntegrationInDb(authed.uid, {
        integrationId: requestedIntegrationId,
        provider: requestedProvider,
        businessId: businessId || void 0
      });
      const provider = String(
        requestedProvider || integration?.provider || "pathao"
      ).toLowerCase();
      const recipientName = String(body.recipient_name || "").trim();
      const recipientPhone = normalizePathaoPhone(String(body.recipient_phone || ""));
      const recipientAddress = String(body.recipient_address || "").trim();
      const recipientDistrict = String(body.recipient_district || "Dhaka").trim();
      const merchantOrderId = String(body.merchant_order_id || `ORD-${Date.now()}`).slice(0, 64);
      const codAmount = Math.max(0, Math.round(Number(body.amount_to_collect) || 0));
      if (!recipientName || !recipientPhone || recipientAddress.length < 10) {
        res.status(400).json({
          error: "Recipient name, 11-digit BD phone (01XXXXXXXXX), and full address (at least 10 characters) are required."
        });
        return;
      }
      if (provider === "steadfast") {
        if (!integration || !integration.apiKey || !integration.apiSecret) {
          res.status(503).json({
            error: "Steadfast API Key and Secret Key are not configured for this account."
          });
          return;
        }
        const sfRes = await fetch("https://portal.packzy.com/api/v1/create_order", {
          method: "POST",
          headers: {
            "Api-Key": integration.apiKey,
            "Secret-Key": integration.apiSecret,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            invoice: merchantOrderId,
            recipient_name: recipientName.slice(0, 140),
            recipient_phone: recipientPhone,
            recipient_address: recipientAddress.slice(0, 250),
            cod_amount: codAmount,
            note: String(body.special_instruction || body.item_description || "").slice(0, 300)
          })
        });
        const sfData = await sfRes.json().catch(() => ({}));
        if (!sfRes.ok || sfData.status !== 200 || !sfData.consignment) {
          res.status(sfRes.ok ? 400 : sfRes.status).json({
            error: sfData.message || "Steadfast rejected the parcel order.",
            details: sfData
          });
          return;
        }
        res.json({
          courierProvider: "steadfast",
          consignment_id: String(
            sfData.consignment.consignment_id || sfData.consignment.tracking_code || ""
          ),
          merchant_order_id: sfData.consignment.invoice || merchantOrderId,
          order_status: sfData.consignment.status || "in_review",
          delivery_fee: 0
        });
        return;
      }
      if (provider === "redx") {
        if (!integration || !integration.apiKey) {
          res.status(503).json({
            error: "RedX Access Token is not configured for this account."
          });
          return;
        }
        const redxBase = getCourierBaseUrlForProvider("redx", integration.environment || "production");
        const rxRes = await fetch(`${redxBase}/parcel`, {
          method: "POST",
          headers: {
            "API-ACCESS-TOKEN": `Bearer ${integration.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            customer_name: recipientName.slice(0, 140),
            customer_phone: recipientPhone,
            delivery_area: recipientDistrict,
            delivery_area_id: Number(body.recipient_area) || Number(body.recipient_zone) || 1,
            customer_address: recipientAddress.slice(0, 300),
            merchant_invoice_id: merchantOrderId,
            cash_collection_amount: codAmount,
            parcel_weight: Math.max(100, Math.round((Number(body.item_weight) || 0.5) * 1e3)),
            instruction: String(body.special_instruction || "").slice(0, 300),
            value: codAmount
          })
        });
        const rxData = await rxRes.json().catch(() => ({}));
        if (!rxRes.ok || !rxData.tracking_id) {
          res.status(rxRes.ok ? 400 : rxRes.status).json({
            error: rxData.message || "RedX rejected the parcel order.",
            details: rxData
          });
          return;
        }
        res.json({
          courierProvider: "redx",
          consignment_id: rxData.tracking_id,
          merchant_order_id: merchantOrderId,
          order_status: "Pickup Requested",
          delivery_fee: 0
        });
        return;
      }
      if (provider === "custom") {
        res.status(400).json({
          error: "Custom / Manual courier does not support direct API booking. Use Save to Courier Queue or export CSV."
        });
        return;
      }
      const cfg = await resolvePathaoConfig(req, requestedIntegrationId);
      if (!cfg.configured) {
        res.status(503).json({
          error: "Pathao Merchant API credentials are not configured for this account. Open Settings \u2192 Courier API Integrations to attach yours."
        });
        return;
      }
      const storeId = Number(body.store_id || cfg.defaultStoreId || 0);
      if (!Number.isFinite(storeId) || storeId <= 0) {
        res.status(400).json({
          error: "A valid Pathao Store ID is required to create a Pathao delivery order."
        });
        return;
      }
      let cityId = Number(body.recipient_city) || 0;
      const zoneId = Number(body.recipient_zone) || 0;
      const areaId = Number(body.recipient_area) || 0;
      if (!cityId && recipientDistrict) {
        cityId = await resolvePathaoCityIdByDistrict(cfg, recipientDistrict) || 0;
      }
      const payload = {
        store_id: storeId,
        merchant_order_id: merchantOrderId,
        recipient_name: recipientName.slice(0, 140),
        recipient_phone: recipientPhone,
        recipient_address: recipientAddress.slice(0, 300),
        delivery_type: Number(body.delivery_type) === 12 ? 12 : 48,
        item_type: Number(body.item_type) === 1 ? 1 : 2,
        special_instruction: String(body.special_instruction || "").slice(0, 300),
        item_quantity: Math.max(1, Math.round(Number(body.item_quantity) || 1)),
        item_weight: String(Math.max(0.1, Number(body.item_weight) || 0.5)),
        item_description: String(body.item_description || "").slice(0, 300),
        amount_to_collect: codAmount
      };
      if (cityId > 0) payload.recipient_city = cityId;
      if (zoneId > 0) payload.recipient_zone = zoneId;
      if (areaId > 0) payload.recipient_area = areaId;
      const result = await pathaoFetch(cfg, "/aladdin/api/v1/orders", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      if (!result.ok) {
        res.status(result.status).json({
          error: formatPathaoValidationError(
            result.data,
            "Pathao rejected the parcel request."
          ),
          details: result.data
        });
        return;
      }
      const orderData = result.data.data || {};
      res.json({
        courierProvider: "pathao",
        consignment_id: orderData.consignment_id || "",
        merchant_order_id: orderData.merchant_order_id || merchantOrderId,
        order_status: orderData.order_status || "Pending",
        delivery_fee: Number(orderData.delivery_fee || 0),
        raw: result.data
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to dispatch parcel to courier."
      });
    }
  });
  app.get("/api/courier/track/:parcelId", requireAuth, async (req, res) => {
    try {
      const authed = req.authUser;
      const parcelId = String(req.params.parcelId || "").trim();
      const parcel = await getPathaoParcelByIdInDb(authed.uid, parcelId);
      if (!parcel || !parcel.consignmentId) {
        res.status(404).json({ error: "Dispatched parcel or consignment ID not found." });
        return;
      }
      const provider = String(parcel.courierProvider || "pathao").toLowerCase();
      const integration = await resolveActiveCourierIntegrationInDb(authed.uid, {
        integrationId: parcel.courierIntegrationId || void 0,
        provider,
        businessId: parcel.businessId || void 0
      });
      if (provider === "steadfast") {
        if (!integration?.apiKey || !integration?.apiSecret) {
          res.status(503).json({ error: "Steadfast credentials not found for tracking." });
          return;
        }
        const sfRes = await fetch(
          `https://portal.packzy.com/api/v1/status_by_cid/${encodeURIComponent(parcel.consignmentId)}`,
          {
            headers: {
              "Api-Key": integration.apiKey,
              "Secret-Key": integration.apiSecret,
              Accept: "application/json"
            }
          }
        );
        const sfData = await sfRes.json().catch(() => ({}));
        if (!sfRes.ok) {
          res.status(sfRes.status).json({ error: sfData.message || "Unable to track Steadfast parcel." });
          return;
        }
        res.json({
          consignment_id: parcel.consignmentId,
          order_status: sfData.delivery_status || parcel.orderStatus
        });
        return;
      }
      if (provider === "redx") {
        if (!integration?.apiKey) {
          res.status(503).json({ error: "RedX token not found for tracking." });
          return;
        }
        const redxBase = getCourierBaseUrlForProvider("redx", integration.environment || "production");
        const rxRes = await fetch(
          `${redxBase}/parcel/info/${encodeURIComponent(parcel.consignmentId)}`,
          {
            headers: {
              "API-ACCESS-TOKEN": `Bearer ${integration.apiKey}`,
              Accept: "application/json"
            }
          }
        );
        const rxData = await rxRes.json().catch(() => ({}));
        if (!rxRes.ok) {
          res.status(rxRes.status).json({ error: rxData.message || "Unable to track RedX parcel." });
          return;
        }
        res.json({
          consignment_id: parcel.consignmentId,
          order_status: rxData.parcel?.status || parcel.orderStatus
        });
        return;
      }
      const cfg = await resolvePathaoConfig(req, parcel.courierIntegrationId || void 0);
      if (!cfg.configured) {
        res.status(503).json({ error: "Pathao credentials not configured for tracking." });
        return;
      }
      const forceRefresh = String(req.query.refresh || "") === "1";
      const detail = await fetchMergedPathaoOrderDetail(cfg, parcel.consignmentId, {
        forceRefresh
      });
      if (!detail.ok || !detail.billing) {
        res.status(detail.status).json({ error: detail.error });
        return;
      }
      const b = detail.billing;
      const nextParcels = await updatePathaoParcelStatusInDb(
        authed.uid,
        parcel.id,
        b.orderStatus || parcel.orderStatus,
        b.totalFee > 0 ? b.totalFee : void 0
      );
      res.json({
        consignment_id: b.consignmentId,
        order_status: b.orderStatus || parcel.orderStatus,
        order_status_slug: b.orderStatusSlug,
        delivery_fee: b.deliveryFee,
        cod_fee: b.codFee,
        return_fee: b.returnFee,
        total_fee: b.totalFee,
        has_billing_breakdown: b.hasBillingBreakdown,
        mapped_customer_status: mapPathaoStatusToCustomerStatus(
          b.orderStatusSlug || b.orderStatus
        ),
        updated_at: b.updatedAt,
        pathaoParcels: nextParcels
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to track parcel."
      });
    }
  });
  app.get("/api/pathao/status", requireAuth, async (req, res, next) => {
    try {
      const cfg = await resolvePathaoConfig(req);
      res.json({
        configured: cfg.configured,
        environment: cfg.environment,
        defaultStoreId: cfg.defaultStoreId,
        merchantId: cfg.merchantId,
        merchantLabel: cfg.merchantLabel,
        accountScope: cfg.accountScope,
        integrationId: cfg.integrationId || ""
      });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/pathao/stores", requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.status(503).json({
        error: "Pathao Merchant API credentials are not configured. Attach your own Pathao API in Settings \u2192 Courier API Integrations."
      });
      return;
    }
    try {
      const result = await pathaoFetch(cfg, "/aladdin/api/v1/stores", {
        method: "GET"
      });
      if (!result.ok) {
        res.status(result.status).json({
          error: result.data.message || "Unable to load Pathao pickup stores.",
          details: result.data
        });
        return;
      }
      const stores = result.data.data?.data || [];
      res.json({ stores });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to connect to Pathao Courier API."
      });
    }
  });
  app.get("/api/pathao/cities", requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.json({ cities: [] });
      return;
    }
    const cities = await getCachedPathaoCities(cfg);
    res.json({ cities });
  });
  app.get("/api/pathao/cities/:cityId/zones", requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    const cityId = Number(req.params.cityId);
    if (!cfg.configured || !Number.isFinite(cityId) || cityId <= 0) {
      res.json({ zones: [] });
      return;
    }
    const zones = await getCachedPathaoZones(cfg, cityId);
    res.json({ zones });
  });
  app.get("/api/pathao/zones/:zoneId/areas", requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    const zoneId = Number(req.params.zoneId);
    if (!cfg.configured || !Number.isFinite(zoneId) || zoneId <= 0) {
      res.json({ areas: [] });
      return;
    }
    const areas = await getCachedPathaoAreas(cfg, zoneId);
    res.json({ areas });
  });
  app.post("/api/pathao/price-plan", requireAuth, async (req, res) => {
    try {
      const body = req.body || {};
      const requestedIntegrationId = String(body.integrationId || "").trim() || void 0;
      const cfg = await resolvePathaoConfig(req, requestedIntegrationId);
      if (!cfg.configured) {
        res.status(503).json({
          error: "Pathao Merchant API credentials are not configured for price estimation."
        });
        return;
      }
      const storeId = Number(body.store_id || cfg.defaultStoreId || 0);
      const cityId = Number(body.recipient_city || 0);
      const zoneId = Number(body.recipient_zone || 0);
      const itemType = Number(body.item_type) === 1 ? 1 : 2;
      const deliveryType = Number(body.delivery_type) === 12 ? 12 : 48;
      const itemWeight = Math.max(0.1, Math.min(500, Number(body.item_weight) || 0.5));
      const amountToCollect = Math.max(0, Math.round(Number(body.amount_to_collect) || 0));
      if (!Number.isFinite(cityId) || cityId <= 0 || !Number.isFinite(zoneId) || zoneId <= 0) {
        res.status(400).json({ error: "Valid Pathao City and Zone are required for delivery quote." });
        return;
      }
      const cacheKey = `${cfg.baseUrl}::${storeId}::${cityId}::${zoneId}::${itemType}::${deliveryType}::${itemWeight}::${amountToCollect}`;
      const cached = pathaoPricePlanCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.payload);
        return;
      }
      const result = await pathaoFetch(cfg, "/aladdin/api/v1/merchant/price-plan", {
        method: "POST",
        body: JSON.stringify({
          ...storeId > 0 ? { store_id: storeId } : {},
          item_type: itemType,
          delivery_type: deliveryType,
          item_weight: itemWeight,
          recipient_city: cityId,
          recipient_zone: zoneId
        })
      });
      if (!result.ok) {
        res.status(result.status).json({
          error: formatPathaoValidationError(
            result.data,
            "Unable to fetch delivery quote from Pathao."
          )
        });
        return;
      }
      const parsed = parsePathaoPricePlanPayload(result.data, amountToCollect);
      if (pathaoPricePlanCache.size >= 400) {
        const oldest = pathaoPricePlanCache.keys().next().value;
        if (oldest) pathaoPricePlanCache.delete(oldest);
      }
      pathaoPricePlanCache.set(cacheKey, {
        expiresAt: Date.now() + 2 * 60 * 1e3,
        payload: parsed
      });
      res.json(parsed);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to estimate Pathao delivery charge."
      });
    }
  });
  app.post("/api/pathao/parse-address", requireAuth, async (req, res) => {
    const body = req.body || {};
    const rawAddress = String(body.address || "").trim();
    const requestedIntegrationId = String(body.integrationId || "").trim() || void 0;
    if (rawAddress.length < 3) {
      res.json({
        district: null,
        zone: null,
        area: null,
        cityId: 0,
        zoneId: 0,
        areaId: 0,
        matched: false,
        source: "local"
      });
      return;
    }
    const { parseBdAddressDetails: parseBdAddressDetails2, BD_DISTRICT_ALIASES: BD_DISTRICT_ALIASES2, BD_ZONES_BY_DISTRICT: BD_ZONES_BY_DISTRICT2 } = await Promise.resolve().then(() => (init_bdLocations(), bdLocations_exports));
    const localParsed = parseBdAddressDetails2(rawAddress);
    let district = localParsed.district;
    let zone = localParsed.zone;
    let area = localParsed.area;
    let cityId = 0;
    let zoneId = 0;
    let areaId = 0;
    let source = "local";
    const cfg = await resolvePathaoConfig(req, requestedIntegrationId);
    if (cfg.configured) {
      try {
        const result = await pathaoFetch(cfg, "/aladdin/api/v1/address-parser", {
          method: "POST",
          body: JSON.stringify({ address: rawAddress })
        });
        if (result.ok) {
          const rawRoot = result.data?.data || result.data || {};
          const payload = rawRoot.address || rawRoot;
          const pCityId = Number(payload.city_id || payload.district_id || 0);
          const pZoneId = Number(payload.zone_id || 0);
          const pAreaId = Number(payload.area_id || 0);
          const pCityName = String(
            payload.city_name || payload.district_name || payload.city || ""
          ).trim();
          const pZoneName = String(payload.zone_name || payload.zone || "").trim();
          const pAreaName = String(payload.area_name || payload.area || "").trim();
          if (pCityId > 0) {
            cityId = pCityId;
            source = "pathao";
          }
          if (pZoneId > 0) {
            zoneId = pZoneId;
            source = "pathao";
          }
          if (pAreaId > 0) {
            areaId = pAreaId;
            source = "pathao";
          }
          if (pCityName) {
            district = BD_DISTRICT_ALIASES2[pCityName.toLowerCase()] || pCityName;
            source = "pathao";
          }
          if (pZoneName) {
            zone = pZoneName;
            source = "pathao";
          }
          if (pAreaName) {
            area = pAreaName;
            source = "pathao";
          }
        }
      } catch {
      }
      try {
        const cities = await getCachedPathaoCities(cfg);
        if (cities.length > 0) {
          let matchedCity = cityId > 0 ? cities.find((c) => c.city_id === cityId) || null : null;
          if (!matchedCity && (district || localParsed.district)) {
            matchedCity = findBestPathaoCity(cities, String(district || localParsed.district));
          }
          if (!matchedCity) {
            const normAddr = normalizeLocationToken(rawAddress);
            matchedCity = cities.find((c) => containsLocationPhrase(normAddr, normalizeLocationToken(c.city_name))) || null;
          }
          if (matchedCity) {
            cityId = matchedCity.city_id;
            district = BD_DISTRICT_ALIASES2[matchedCity.city_name.toLowerCase()] || matchedCity.city_name;
            source = "pathao";
            const zones = await getCachedPathaoZones(cfg, matchedCity.city_id);
            if (zones.length > 0) {
              let matchedZone = zoneId > 0 ? zones.find((z3) => z3.zone_id === zoneId) || null : null;
              if (!matchedZone) {
                const catalogEntry = (BD_ZONES_BY_DISTRICT2[district || ""] || []).find(
                  (entry) => entry.zone.toLowerCase() === String(zone || localParsed.zone || "").toLowerCase()
                );
                matchedZone = findBestPathaoZone(
                  zones,
                  rawAddress,
                  zone || localParsed.zone,
                  area || localParsed.area,
                  catalogEntry ? [catalogEntry.zone, ...catalogEntry.aliases] : []
                );
              }
              if (matchedZone) {
                zoneId = matchedZone.zone_id;
                zone = matchedZone.zone_name;
                source = "pathao";
                const areas = await getCachedPathaoAreas(cfg, matchedZone.zone_id);
                if (areas.length > 0) {
                  let matchedArea = areaId > 0 ? areas.find((a) => a.area_id === areaId) || null : null;
                  if (!matchedArea) {
                    matchedArea = findBestPathaoArea(
                      areas,
                      rawAddress,
                      area || localParsed.area
                    );
                  }
                  if (matchedArea) {
                    areaId = matchedArea.area_id;
                    area = matchedArea.area_name;
                  }
                }
              }
            }
          }
        }
      } catch {
      }
    }
    res.json({
      district,
      zone,
      area,
      cityId,
      zoneId,
      areaId,
      matched: Boolean(district || zone || area || cityId || zoneId || areaId),
      source
    });
  });
  app.post("/api/pathao/orders", enforceCsrfHeader, requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.status(503).json({
        error: "Pathao Merchant API credentials are not configured for this account."
      });
      return;
    }
    try {
      const body = req.body || {};
      const storeId = Number(body.store_id || cfg.defaultStoreId || 0);
      if (!Number.isFinite(storeId) || storeId <= 0) {
        res.status(400).json({
          error: "A valid Pathao Store ID is required to create a Pathao delivery order."
        });
        return;
      }
      const recipientName = String(body.recipient_name || "").trim();
      const recipientPhone = normalizePathaoPhone(
        String(body.recipient_phone || "")
      );
      const recipientAddress = String(body.recipient_address || "").trim();
      if (!recipientName || !recipientPhone || recipientAddress.length < 10) {
        res.status(400).json({
          error: "Recipient name, 11-digit BD phone (01XXXXXXXXX), and full address (at least 10 characters) are required."
        });
        return;
      }
      let cityId = Number(body.recipient_city) || 0;
      const zoneId = Number(body.recipient_zone) || 0;
      const areaId = Number(body.recipient_area) || 0;
      if (!cityId && body.recipient_district) {
        cityId = await resolvePathaoCityIdByDistrict(cfg, String(body.recipient_district)) || 0;
      }
      const payload = {
        store_id: storeId,
        merchant_order_id: String(
          body.merchant_order_id || `ORD-${Date.now()}`
        ).slice(0, 64),
        recipient_name: recipientName.slice(0, 140),
        recipient_phone: recipientPhone,
        recipient_address: recipientAddress.slice(0, 300),
        delivery_type: Number(body.delivery_type) === 12 ? 12 : 48,
        item_type: Number(body.item_type) === 1 ? 1 : 2,
        special_instruction: String(body.special_instruction || "").slice(
          0,
          300
        ),
        item_quantity: Math.max(1, Math.round(Number(body.item_quantity) || 1)),
        item_weight: String(
          Math.max(0.1, Number(body.item_weight) || 0.5)
        ),
        item_description: String(body.item_description || "").slice(0, 300),
        amount_to_collect: Math.max(
          0,
          Math.round(Number(body.amount_to_collect) || 0)
        )
      };
      if (cityId > 0) payload.recipient_city = cityId;
      if (zoneId > 0) payload.recipient_zone = zoneId;
      if (areaId > 0) payload.recipient_area = areaId;
      const result = await pathaoFetch(cfg, "/aladdin/api/v1/orders", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      if (!result.ok) {
        res.status(result.status).json({
          error: formatPathaoValidationError(
            result.data,
            "Pathao rejected the parcel request."
          ),
          details: result.data
        });
        return;
      }
      const orderData = result.data.data || {};
      res.json({
        consignment_id: orderData.consignment_id || "",
        merchant_order_id: orderData.merchant_order_id || String(payload.merchant_order_id || ""),
        order_status: orderData.order_status || "Pending",
        delivery_fee: Number(orderData.delivery_fee || 0),
        raw: result.data
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to send parcel to Pathao."
      });
    }
  });
  app.get("/api/pathao/orders/:consignmentId", requireAuth, async (req, res) => {
    const cfg = await resolvePathaoConfig(req);
    if (!cfg.configured) {
      res.status(503).json({
        error: "Pathao Merchant API credentials are not configured on the server."
      });
      return;
    }
    const consignmentId = String(req.params.consignmentId || "").trim();
    if (!consignmentId) {
      res.status(400).json({ error: "Consignment ID is required." });
      return;
    }
    try {
      const authed = req.authUser;
      const forceRefresh = String(req.query.refresh || "") === "1";
      const detail = await fetchMergedPathaoOrderDetail(cfg, consignmentId, { forceRefresh });
      if (!detail.ok || !detail.billing) {
        res.status(detail.status).json({
          error: detail.error || "Unable to fetch Pathao parcel info."
        });
        return;
      }
      const b = detail.billing;
      const matchedParcel = await findPathaoParcelForLookupInDb(authed.uid, {
        consignmentId: b.consignmentId
      });
      let updatedParcels;
      if (matchedParcel) {
        updatedParcels = await updatePathaoParcelStatusInDb(
          authed.uid,
          matchedParcel.id,
          b.orderStatus || matchedParcel.orderStatus,
          b.totalFee > 0 ? b.totalFee : void 0
        );
      }
      res.json({
        consignment_id: b.consignmentId,
        order_status: b.orderStatus || "Pending",
        order_status_slug: b.orderStatusSlug,
        delivery_fee: b.deliveryFee,
        cod_fee: b.codFee,
        return_fee: b.returnFee,
        additional_charge: b.additionalCharge,
        discount: b.discount,
        total_fee: b.totalFee,
        amount_to_collect: b.amountToCollect,
        collected_amount: b.collectedAmount,
        has_billing_breakdown: b.hasBillingBreakdown,
        mapped_customer_status: mapPathaoStatusToCustomerStatus(
          b.orderStatusSlug || b.orderStatus
        ),
        updated_at: b.updatedAt,
        ...updatedParcels ? { pathaoParcels: updatedParcels } : {}
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to fetch parcel tracking from Pathao."
      });
    }
  });
  app.post("/api/pathao/sync-trackable", requireAuth, async (req, res) => {
    try {
      const authed = req.authUser;
      const body = req.body || {};
      const businessIdFilter = String(body.businessId || "").trim();
      const forceRefresh = Boolean(body.forceRefresh);
      const maxUncached = Math.max(
        1,
        Math.min(25, Number(body.maxUncached) || 20)
      );
      const customerIdFilter = Array.isArray(body.customerIds) ? new Set(body.customerIds.map((id) => String(id).trim()).filter(Boolean)) : null;
      const [allParcels, allCustomers] = await Promise.all([
        listPathaoParcelsInDb(authed.uid),
        listCustomersInDb(authed.uid)
      ]);
      const customerById = new Map(allCustomers.map((c) => [c.id, c]));
      const parcelsWithConsignment = allParcels.filter((p) => {
        if (!p.consignmentId || !p.consignmentId.trim()) return false;
        if ((p.courierProvider || "pathao").toLowerCase() !== "pathao") return false;
        if (businessIdFilter && (p.businessId || "") !== businessIdFilter) return false;
        if (customerIdFilter && (!p.customerId || !customerIdFilter.has(p.customerId))) {
          return false;
        }
        return true;
      }).sort((a, b) => {
        const ca = a.customerId ? customerById.get(a.customerId) : void 0;
        const cb = b.customerId ? customerById.get(b.customerId) : void 0;
        const ta = ca && isCustomerStatusTrackable(ca.orderStatus) ? 1 : 0;
        const tb = cb && isCustomerStatusTrackable(cb.orderStatus) ? 1 : 0;
        if (ta !== tb) return tb - ta;
        const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return timeB - timeA;
      });
      const cfg = await resolvePathaoConfig(req);
      if (!cfg.configured) {
        res.json({
          configured: false,
          checkedCount: 0,
          updatedParcelsCount: 0,
          rateLimited: false,
          suggestions: []
        });
        return;
      }
      let uncachedCount = 0;
      let checkedCount = 0;
      let updatedParcelsCount = 0;
      let rateLimited = false;
      let latestParcels = allParcels;
      const suggestions = [];
      const seenConsignments = /* @__PURE__ */ new Set();
      for (const parcel of parcelsWithConsignment) {
        const cid = parcel.consignmentId.trim();
        if (seenConsignments.has(cid.toLowerCase())) continue;
        seenConsignments.add(cid.toLowerCase());
        const linkedCustomer = parcel.customerId ? customerById.get(parcel.customerId) : void 0;
        const isTrackable = linkedCustomer ? isCustomerStatusTrackable(linkedCustomer.orderStatus) : true;
        if (!forceRefresh && !customerIdFilter && linkedCustomer && !isTrackable) {
          continue;
        }
        const cfgForParcel = parcel.courierIntegrationId && parcel.courierIntegrationId !== cfg.integrationId ? await resolvePathaoConfig(req, parcel.courierIntegrationId) : cfg;
        if (!cfgForParcel.configured) continue;
        const cacheKey = `${cfgForParcel.baseUrl}::${cfgForParcel.username.toLowerCase()}::${cid.toLowerCase()}`;
        const hasCache = !forceRefresh && pathaoOrderSyncCache.has(cacheKey);
        if (!hasCache) {
          if (uncachedCount >= maxUncached) break;
          uncachedCount += 1;
        }
        const detail = await fetchMergedPathaoOrderDetail(cfgForParcel, cid, {
          forceRefresh
        });
        if (!detail.ok || !detail.billing) {
          if (detail.status === 429) {
            rateLimited = true;
            break;
          }
          continue;
        }
        checkedCount += 1;
        const b = detail.billing;
        const nextParcelFee = b.totalFee > 0 ? b.totalFee : Number(parcel.deliveryFee) || 0;
        if (b.orderStatus !== parcel.orderStatus || Math.abs(nextParcelFee - (Number(parcel.deliveryFee) || 0)) > 0.01) {
          latestParcels = await updatePathaoParcelStatusInDb(
            authed.uid,
            parcel.id,
            b.orderStatus || parcel.orderStatus,
            nextParcelFee > 0 ? nextParcelFee : void 0
          );
          updatedParcelsCount += 1;
        }
        if (!linkedCustomer) continue;
        const currentStatus = String(linkedCustomer.orderStatus || "pending").trim().toLowerCase();
        const mappedStatus = mapPathaoStatusToCustomerStatus(
          b.orderStatusSlug || b.orderStatus,
          {
            currentStatus,
            paidAmount: Number(linkedCustomer.paidAmount) || 0
          }
        );
        const statusChanged = Boolean(mappedStatus && mappedStatus !== currentStatus);
        const currentActual = linkedCustomer.actualDeliveryCharge !== void 0 && linkedCustomer.actualDeliveryCharge !== null ? Number(linkedCustomer.actualDeliveryCharge) : null;
        const extractedFee = b.totalFee > 0 ? b.totalFee : nextParcelFee;
        const feeChanged = extractedFee > 0 && (currentActual === null || Math.abs(currentActual - extractedFee) > 0.01);
        if (statusChanged || feeChanged) {
          suggestions.push({
            customerId: linkedCustomer.id,
            parcelId: parcel.id,
            consignmentId: cid,
            customerName: linkedCustomer.name,
            customerPhone: linkedCustomer.phone,
            currentCustomerStatus: currentStatus,
            suggestedCustomerStatus: mappedStatus,
            pathaoRawStatus: b.orderStatus || "Pending",
            currentActualDeliveryCharge: currentActual,
            customerDeliveryCharge: Math.max(0, Number(linkedCustomer.deliveryCharge) || 0),
            extractedTotalFee: extractedFee,
            deliveryFee: b.deliveryFee,
            codFee: b.codFee,
            returnFee: b.returnFee,
            hasBillingBreakdown: b.hasBillingBreakdown,
            statusChanged,
            feeChanged,
            isTrackable,
            updatedAt: b.updatedAt || ""
          });
        }
      }
      res.json({
        configured: true,
        checkedCount,
        updatedParcelsCount,
        rateLimited,
        suggestions,
        pathaoParcels: latestParcels
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to sync trackable Pathao orders."
      });
    }
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  app.use(
    "/api",
    (err, _req, res, _next) => {
      const msg = err instanceof Error ? err.message : "Internal server error.";
      const status = typeof err?.status === "number" ? err.status : 500;
      if (status >= 500) {
        console.error("[api error]", err);
      }
      res.status(status).json({
        error: status >= 500 ? "Internal server error. Please try again." : msg
      });
    }
  );
  const server = http.createServer(app);
  if (isProduction) {
    const distStatus = resolveDistStatus();
    const distDir = distStatus.distDir;
    const assetsDir = path3.join(distDir, "assets");
    if (fs3.existsSync(assetsDir)) {
      app.use(
        "/assets",
        express2.static(assetsDir, {
          maxAge: "1y",
          immutable: true
        })
      );
    }
    app.use("/assets", (_req, res) => {
      res.status(404).end();
    });
    app.use("/src", (_req, res) => {
      res.status(404).end();
    });
    app.use(
      express2.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path3.basename(filePath);
          if (base === "manifest.webmanifest") {
            res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
          } else if (base === "sw.js" || base === "registerSW.js") {
            res.setHeader("Content-Type", "application/javascript; charset=utf-8");
            if (base === "sw.js") {
              res.setHeader("Service-Worker-Allowed", "/");
            }
          }
          if (base === "index.html" || base === "sw.js" || base === "registerSW.js" || base === "manifest.webmanifest") {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          }
        }
      })
    );
    app.get("*", (req, res) => {
      if (/\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff2?|json|webmanifest)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      const currentDist = resolveDistStatus();
      const indexFile = path3.join(currentDist.distDir, "index.html");
      if (currentDist.hasIndex && !currentDist.isUnbuiltIndex && currentDist.hasAssets) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.sendFile(indexFile);
      } else {
        const reason = !currentDist.hasIndex ? "The <code>dist/index.html</code> file was not found in your application root." : currentDist.isUnbuiltIndex ? "The <code>dist/index.html</code> file is the unbuilt source template (references <code>/src/main.tsx</code>) instead of the compiled Vite build." : "The <code>dist/assets</code> folder (JS &amp; CSS bundles) is missing or empty inside <code>dist/</code>.";
        res.status(200).send(
          `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EkTally Setup</title><style>body{font-family:system-ui,sans-serif;background:#09090b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}main{max-width:520px;background:#18181b;border:1px solid #27272a;border-radius:12px;padding:24px}h2{margin:0 0 12px;color:#4ade80}p{line-height:1.6;color:#d4d4d8;font-size:14px}code{background:#09090b;padding:2px 6px;border-radius:4px;color:#86efac}</style></head><body><main><h2>EkTally Server is Running</h2><p>${reason}</p><p>Compress the built <code>dist</code> folder into <code>dist.zip</code>, upload it into your cPanel application root, extract it so <code>dist/index.html</code> and <code>dist/assets/</code> exist, and restart the Node.js app.</p></main></body></html>`
        );
      }
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server }
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  if (typeof PORT === "string") {
    server.listen(PORT, () => {
      console.log(`Server running on socket ${PORT}`);
    });
  } else {
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://0.0.0.0:${PORT}`);
    });
  }
  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
