import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Layers, Palette, Plus, Trash2 } from 'lucide-react';
import {
  AppUser,
  CurrencyCode,
  ExpensePaymentStatus,
  Product,
  ProductCategoryAttributes,
  ProductColorVariant,
} from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useMode } from '../../context/ModeContext';
import { dbService, StagedAssetInput } from '../../lib/api/db';
import { createThumbFromDataUrl, processImageAsset } from '../../lib/api/storage';
import { productSchema } from '../../lib/validators/schemas';
import {
  COMMON_APPAREL_COLORS,
  computeProductTotalFromVariants,
  FOOTWEAR_SIZE_PRESETS,
  generateSafeId,
  generateSku,
  PRODUCT_CATEGORIES,
  PRODUCT_SIZE_PRESETS,
} from '../../lib/utils';
import { Button, Input, Modal, Select } from '../ui';

interface ProductModalProps {
  open: boolean;
  user: AppUser;
  defaultCurrency: CurrencyCode;
  defaultThreshold: number;
  editingProduct: Product | null;
  onClose: () => void;
}

const DEFAULT_COLOR_SWATCHES: Record<string, string> = {
  Black: '#18181b',
  White: '#f4f4f5',
  Navy: '#1e3a8a',
  Olive: '#4d7c0f',
  Maroon: '#881337',
  Beige: '#d6d3d1',
  Grey: '#71717a',
  'Sky Blue': '#0ea5e9',
  Red: '#dc2626',
  Green: '#16a34a',
};

function isVariantCategory(category: string): boolean {
  return category === 'Apparel & Fashion' || category === 'Footwear';
}

function getDefaultSizesForCategory(category: string): string[] {
  return category === 'Footwear'
    ? [...FOOTWEAR_SIZE_PRESETS.slice(0, 5)]
    : ['M', 'L', 'XL', 'XXL'];
}

export const ProductModal: React.FC<ProductModalProps> = ({
  open,
  user,
  defaultCurrency,
  defaultThreshold,
  editingProduct,
  onClose,
}) => {
  const { t } = useLanguage();
  const { activeBusinessId } = useMode();

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [purchaseCost, setPurchaseCost] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency);
  const [stockQty, setStockQty] = useState('0');
  const [lowStockThreshold, setLowStockThreshold] = useState(String(defaultThreshold));
  const [notes, setNotes] = useState('');

  // Dynamic category attributes
  const [attributes, setAttributes] = useState<ProductCategoryAttributes>({});

  // Color + Size Matrix
  const [variants, setVariants] = useState<ProductColorVariant[]>([]);
  const [newColorInput, setNewColorInput] = useState('');
  const [customSizeInputs, setCustomSizeInputs] = useState<Record<string, string>>({});

  // Auto-expense logging on create
  const [logInitialExpense, setLogInitialExpense] = useState(true);
  const [initialPayStatus, setInitialPayStatus] = useState<ExpensePaymentStatus>('paid');
  const [initialPaidAmount, setInitialPaidAmount] = useState('');

  const [photos, setPhotos] = useState<StagedAssetInput[]>([]);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setRemovedIds([]);
    setNewColorInput('');
    setCustomSizeInputs({});

    if (editingProduct) {
      setName(editingProduct.name);
      setSku(editingProduct.sku);
      setCategory(editingProduct.category);
      setPurchaseCost(String(editingProduct.purchaseCost));
      setSellingPrice(String(editingProduct.sellingPrice));
      setCurrency(editingProduct.currency);
      setStockQty(String(editingProduct.stockQty));
      setLowStockThreshold(String(editingProduct.lowStockThreshold));
      setNotes(editingProduct.notes);
      setAttributes(editingProduct.attributes || {});
      setVariants(
        Array.isArray(editingProduct.variants)
          ? editingProduct.variants.map((v) => ({
              id: v.id || generateSafeId('var'),
              color: v.color,
              hex: v.hex || DEFAULT_COLOR_SWATCHES[v.color] || '#22c55e',
              sizes: Array.isArray(v.sizes) ? v.sizes.map((s) => ({ ...s })) : [],
              quantity: v.quantity,
            }))
          : []
      );

      dbService
        .fetchProductPhotos(editingProduct.id, user)
        .then((items) => {
          setPhotos(
            items.map((p, idx) => ({
              id: p.id,
              fileName: p.fileName,
              mimeType: p.mimeType,
              caption: p.caption,
              width: p.width,
              height: p.height,
              sizeBytes: p.sizeBytes,
              dataUrl: p.dataUrl,
              thumbDataUrl: idx === 0 ? editingProduct.thumbnailUrl || undefined : undefined,
              isExisting: true,
            }))
          );
        })
        .catch(() => {});
    } else {
      setName('');
      setSku(generateSku(PRODUCT_CATEGORIES[0]));
      setCategory(PRODUCT_CATEGORIES[0]);
      setPurchaseCost('');
      setSellingPrice('');
      setCurrency(defaultCurrency);
      setStockQty('0');
      setLowStockThreshold(String(defaultThreshold));
      setNotes('');
      setAttributes({});
      setVariants([]);
      setLogInitialExpense(true);
      setInitialPayStatus('paid');
      setInitialPaidAmount('');
      setPhotos([]);
    }
  }, [open, editingProduct, defaultCurrency, defaultThreshold, user]);

  const variantTotalQty = useMemo(
    () => computeProductTotalFromVariants(variants),
    [variants]
  );

  const hasVariants = variants.length > 0;
  const effectiveStockQty = hasVariants ? variantTotalQty : Math.max(0, Math.round(Number(stockQty) || 0));

  const addColorVariant = (colorName: string) => {
    const clean = colorName.trim().slice(0, 60);
    if (!clean) return;
    if (variants.some((v) => v.color.toLowerCase() === clean.toLowerCase())) {
      setErrorMsg(`Color "${clean}" is already added.`);
      return;
    }
    setErrorMsg(null);
    const defaultSizes = getDefaultSizesForCategory(category);
    const nextVariant: ProductColorVariant = {
      id: generateSafeId('var'),
      color: clean,
      hex: DEFAULT_COLOR_SWATCHES[clean] || '#22c55e',
      sizes: defaultSizes.map((sz) => ({ size: sz, quantity: 0 })),
    };
    setVariants((prev) => [...prev, nextVariant]);
    setNewColorInput('');
  };

  const removeColorVariant = (variantId: string) => {
    setVariants((prev) => prev.filter((v) => (v.id || v.color) !== variantId));
  };

  const updateVariantColorName = (idx: number, nextColor: string) => {
    setVariants((prev) =>
      prev.map((v, i) => (i === idx ? { ...v, color: nextColor } : v))
    );
  };

  const updateVariantHex = (idx: number, nextHex: string) => {
    setVariants((prev) =>
      prev.map((v, i) => (i === idx ? { ...v, hex: nextHex } : v))
    );
  };

  const updateSizeQuantity = (variantIdx: number, sizeName: string, qtyRaw: string) => {
    const qty = Math.max(0, Math.round(Number(qtyRaw) || 0));
    setVariants((prev) =>
      prev.map((v, i) => {
        if (i !== variantIdx) return v;
        const exists = v.sizes.some((s) => s.size === sizeName);
        const nextSizes = exists
          ? v.sizes.map((s) => (s.size === sizeName ? { ...s, quantity: qty } : s))
          : [...v.sizes, { size: sizeName, quantity: qty }];
        return { ...v, sizes: nextSizes };
      })
    );
  };

  const addSizeToVariant = (variantIdx: number, sizeName: string) => {
    const clean = sizeName.trim().slice(0, 32);
    if (!clean) return;
    setVariants((prev) =>
      prev.map((v, i) => {
        if (i !== variantIdx) return v;
        if (v.sizes.some((s) => s.size.toLowerCase() === clean.toLowerCase())) {
          return v;
        }
        return { ...v, sizes: [...v.sizes, { size: clean, quantity: 0 }] };
      })
    );
  };

  const removeSizeFromVariant = (variantIdx: number, sizeName: string) => {
    setVariants((prev) =>
      prev.map((v, i) => {
        if (i !== variantIdx) return v;
        return { ...v, sizes: v.sizes.filter((s) => s.size !== sizeName) };
      })
    );
  };

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setProcessingPhotos(true);
    setErrorMsg(null);
    try {
      const remaining = Math.max(0, 20 - photos.length);
      const next: StagedAssetInput[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const processed = await processImageAsset(file);
        next.push({
          fileName: processed.fileName,
          mimeType: processed.mimeType,
          caption: '',
          width: processed.width,
          height: processed.height,
          sizeBytes: processed.sizeBytes,
          dataUrl: processed.dataUrl,
          thumbDataUrl: processed.thumbDataUrl,
          isExisting: false,
        });
      }
      setPhotos((prev) => [...prev, ...next]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process product photos.');
    } finally {
      setProcessingPhotos(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanedAttributes: ProductCategoryAttributes = {
      ...(attributes.brand?.trim() ? { brand: attributes.brand.trim() } : {}),
      ...(attributes.fabricOrMaterial?.trim()
        ? { fabricOrMaterial: attributes.fabricOrMaterial.trim() }
        : {}),
      ...(attributes.fitOrStyle?.trim() ? { fitOrStyle: attributes.fitOrStyle.trim() } : {}),
      ...(attributes.shadeOrFlavor?.trim()
        ? { shadeOrFlavor: attributes.shadeOrFlavor.trim() }
        : {}),
      ...(attributes.volumeOrWeight?.trim()
        ? { volumeOrWeight: attributes.volumeOrWeight.trim() }
        : {}),
      ...(attributes.expiryDate?.trim() ? { expiryDate: attributes.expiryDate.trim() } : {}),
      ...(attributes.modelCode?.trim() ? { modelCode: attributes.modelCode.trim() } : {}),
      ...(attributes.warrantyMonths !== undefined && Number(attributes.warrantyMonths) > 0
        ? { warrantyMonths: Math.round(Number(attributes.warrantyMonths)) }
        : {}),
      ...(attributes.dimensions?.trim() ? { dimensions: attributes.dimensions.trim() } : {}),
    };

    const cleanedVariants = variants
      .filter((v) => v.color.trim().length > 0)
      .map((v) => ({
        id: v.id || generateSafeId('var'),
        color: v.color.trim(),
        hex: v.hex || '#22c55e',
        sizes: v.sizes
          .filter((s) => s.size.trim().length > 0)
          .map((s) => ({
            size: s.size.trim(),
            quantity: Math.max(0, Math.round(Number(s.quantity) || 0)),
          })),
      }));

    const totalInitialPurchaseCost =
      Math.round(Math.max(0, Number(purchaseCost) || 0) * effectiveStockQty * 100) / 100;
    const parsedInitialPaid =
      initialPayStatus === 'paid'
        ? totalInitialPurchaseCost
        : initialPayStatus === 'due'
        ? 0
        : initialPaidAmount.trim() === ''
        ? undefined
        : Math.max(0, Number(initialPaidAmount) || 0);

    const parsed = productSchema.safeParse({
      name,
      sku,
      category,
      purchaseCost,
      sellingPrice,
      currency,
      stockQty: effectiveStockQty,
      lowStockThreshold,
      notes,
      variants: cleanedVariants,
      attributes: cleanedAttributes,
      ...(!editingProduct && totalInitialPurchaseCost > 0
        ? {
            logInitialExpense,
            initialExpensePaymentStatus: initialPayStatus,
            ...(parsedInitialPaid !== undefined
              ? { initialExpensePaidAmount: parsedInitialPaid }
              : {}),
          }
        : { logInitialExpense: false }),
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message || 'Please check product fields.');
      return;
    }

    setSaving(true);
    try {
      let nextPhotos = photos;
      if (photos.length > 0 && !photos[0].thumbDataUrl && photos[0].dataUrl) {
        const generatedThumb = await createThumbFromDataUrl(photos[0].dataUrl);
        if (generatedThumb) {
          nextPhotos = photos.map((p, idx) =>
            idx === 0 ? { ...p, thumbDataUrl: generatedThumb } : p
          );
        }
      }
      await dbService.saveProduct(
        user,
        parsed.data,
        nextPhotos,
        removedIds,
        editingProduct || undefined,
        editingProduct ? editingProduct.businessId : activeBusinessId
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  const presetSizes =
    category === 'Footwear' ? FOOTWEAR_SIZE_PRESETS : PRODUCT_SIZE_PRESETS;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingProduct ? 'Edit Product & Inventory' : 'Add Product SKU'}
      subtitle="Configure pricing, category specifications, color/size stock breakdown, and multi-photo assets."
      maxWidthClass="max-w-4xl"
    >
      <form
        onSubmit={handleSubmit}
        className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5"
      >
        {errorMsg && (
          <div className="border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 rounded-lg p-3 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Product Name *"
            required
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Premium Cotton Panjabi"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-2">
            <Input
              label="SKU / Code *"
              required
              maxLength={60}
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="font-mono"
            />
            <Select
              label="Category *"
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value;
                setCategory(nextCat);
                if (!editingProduct) {
                  setSku(generateSku(nextCat));
                }
              }}
            >
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-2">
            <Input
              label="Purchase Cost *"
              type="number"
              step="0.01"
              min="0"
              required
              value={purchaseCost}
              onChange={(e) => setPurchaseCost(e.target.value)}
              placeholder="0"
              className="font-mono tabular-nums"
            />
            <Input
              label="Selling Price *"
              type="number"
              step="0.01"
              min="0"
              required
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              placeholder="0"
              className="font-mono tabular-nums"
            />
            <Select
              label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            >
              <option value="BDT">BDT (৳)</option>
              <option value="USD">USD ($)</option>
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-2">
            <div>
              <Input
                label={hasVariants ? 'Total Stock Qty (Auto-Summed)' : 'Available Stock Qty *'}
                type="number"
                min="0"
                required
                readOnly={hasVariants}
                value={hasVariants ? String(variantTotalQty) : stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                className={`font-mono tabular-nums ${
                  hasVariants ? 'opacity-80 bg-zinc-100 dark:bg-zinc-900' : ''
                }`}
              />
              {hasVariants && (
                <p className="text-[11px] text-emerald-600 dark:text-[#4ade80] mt-1">
                  {t.products.sizeQtyMatrixHint}
                </p>
              )}
            </div>
            <Input
              label="Low Stock Alert At"
              type="number"
              min="0"
              required
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
              className="font-mono tabular-nums"
            />
          </div>
        </div>

        {/* Dynamic Category Specifications */}
        <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
            <span>
              {t.products.categoryDetailsTitle} · {category}
            </span>
          </div>

          {isVariantCategory(category) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Brand / Label"
                value={attributes.brand || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, brand: e.target.value }))
                }
                placeholder="e.g., Aarong / Own Brand"
              />
              <Input
                label={category === 'Footwear' ? 'Upper / Sole Material' : 'Fabric / GSM Material'}
                value={attributes.fabricOrMaterial || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, fabricOrMaterial: e.target.value }))
                }
                placeholder={
                  category === 'Footwear'
                    ? 'Genuine Leather / Phylon'
                    : '100% Cotton 180 GSM'
                }
              />
              <Input
                label="Fit / Style"
                value={attributes.fitOrStyle || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, fitOrStyle: e.target.value }))
                }
                placeholder={category === 'Footwear' ? 'Casual Loafer / Sneaker' : 'Slim Fit / Oversized'}
              />
            </div>
          )}

          {category === 'Cosmetics & Skincare' && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <Input
                label="Brand"
                value={attributes.brand || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, brand: e.target.value }))
                }
                placeholder="e.g., CeraVe / Lafz"
              />
              <Input
                label="Shade / Variant"
                value={attributes.shadeOrFlavor || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, shadeOrFlavor: e.target.value }))
                }
                placeholder="Rose Pink / Nude 02"
              />
              <Input
                label="Volume / Net Weight"
                value={attributes.volumeOrWeight || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, volumeOrWeight: e.target.value }))
                }
                placeholder="50 ml / 100 g"
              />
              <Input
                label="Expiry Date"
                type="date"
                value={attributes.expiryDate || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, expiryDate: e.target.value }))
                }
              />
            </div>
          )}

          {category === 'Electronics' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Brand"
                value={attributes.brand || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, brand: e.target.value }))
                }
                placeholder="e.g., Anker / Xiaomi"
              />
              <Input
                label="Model Code"
                value={attributes.modelCode || ''}
                onChange={(e) =>
                  setAttributes((prev) => ({ ...prev, modelCode: e.target.value }))
                }
                placeholder="A3955 / Watch S3"
                className="font-mono"
              />
              <Input
                label="Warranty (Months)"
                type="number"
                min="0"
                max="240"
                value={
                  attributes.warrantyMonths !== undefined
                    ? String(attributes.warrantyMonths)
                    : ''
                }
                onChange={(e) =>
                  setAttributes((prev) => ({
                    ...prev,
                    warrantyMonths: e.target.value ? Number(e.target.value) : undefined,
                  }))
                }
                placeholder="6"
                className="font-mono"
              />
            </div>
          )}

          {!isVariantCategory(category) &&
            category !== 'Cosmetics & Skincare' &&
            category !== 'Electronics' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Brand"
                  value={attributes.brand || ''}
                  onChange={(e) =>
                    setAttributes((prev) => ({ ...prev, brand: e.target.value }))
                  }
                  placeholder="Optional brand name"
                />
                <Input
                  label="Material"
                  value={attributes.fabricOrMaterial || ''}
                  onChange={(e) =>
                    setAttributes((prev) => ({ ...prev, fabricOrMaterial: e.target.value }))
                  }
                  placeholder="Kraft board / Stainless steel"
                />
                <Input
                  label="Dimensions / Weight"
                  value={attributes.dimensions || ''}
                  onChange={(e) =>
                    setAttributes((prev) => ({ ...prev, dimensions: e.target.value }))
                  }
                  placeholder="12x8x4 inch"
                />
              </div>
            )}
        </div>

        {/* Color Variants & Size Matrix (Always available for Apparel/Footwear, optional toggle for others) */}
        {(isVariantCategory(category) || variants.length > 0) && (
          <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                  {t.products.colorVariantsTitle}
                </h4>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Add each color variant and enter quantities per size. Orders linked to this product deduct from matching color/size automatically.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums px-2 py-1 rounded bg-white dark:bg-[#121214] border border-zinc-200 dark:border-[#27272a] text-emerald-600 dark:text-[#4ade80] font-semibold">
                Total: {variantTotalQty} pcs
              </span>
            </div>

            {/* Quick Add Color Presets + Custom Color Input */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {COMMON_APPAREL_COLORS.map((colorName) => {
                  const alreadyAdded = variants.some(
                    (v) => v.color.toLowerCase() === colorName.toLowerCase()
                  );
                  return (
                    <button
                      key={colorName}
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => addColorVariant(colorName)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border transition-colors cursor-pointer ${
                        alreadyAdded
                          ? 'bg-emerald-50 dark:bg-[#22c55e]/10 border-emerald-300 dark:border-[#22c55e]/40 text-emerald-700 dark:text-[#4ade80] opacity-70 cursor-default'
                          : 'bg-white dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300 hover:border-[#22c55e]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/15"
                        style={{ backgroundColor: DEFAULT_COLOR_SWATCHES[colorName] || '#22c55e' }}
                      />
                      + {colorName}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 max-w-sm">
                <input
                  type="text"
                  maxLength={60}
                  value={newColorInput}
                  onChange={(e) => setNewColorInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addColorVariant(newColorInput);
                    }
                  }}
                  placeholder="Custom color name (e.g., Burgundy)..."
                  className="flex-1 px-3 py-1.5 text-sm bg-white dark:bg-[#121214] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!newColorInput.trim()}
                  onClick={() => addColorVariant(newColorInput)}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.products.addColorVariant}
                </Button>
              </div>
            </div>

            {variants.length > 0 && (
              <div className="space-y-3">
                {variants.map((variant, vIdx) => {
                  const variantSum = variant.sizes.reduce(
                    (s, sz) => s + Math.max(0, Number(sz.quantity) || 0),
                    0
                  );
                  const variantKey = variant.id || `${variant.color}-${vIdx}`;
                  const customSzVal = customSizeInputs[variantKey] || '';
                  return (
                    <div
                      key={variantKey}
                      className="p-3 rounded-lg bg-white dark:bg-[#121214] border border-zinc-200 dark:border-[#27272a] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={variant.hex || '#22c55e'}
                            onChange={(e) => updateVariantHex(vIdx, e.target.value)}
                            aria-label={`Color swatch for ${variant.color}`}
                            className="w-7 h-7 rounded border border-zinc-300 dark:border-zinc-700 cursor-pointer bg-transparent"
                          />
                          <input
                            type="text"
                            maxLength={60}
                            value={variant.color}
                            onChange={(e) => updateVariantColorName(vIdx, e.target.value)}
                            className="px-2.5 py-1 text-xs font-semibold bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] rounded-md text-zinc-900 dark:text-zinc-100 w-36 focus:outline-none focus:border-[#22c55e]"
                          />
                          <span className="text-[11px] font-mono text-emerald-600 dark:text-[#4ade80]">
                            Subtotal: {variantSum} pcs
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeColorVariant(variant.id || variant.color)}
                          className="text-xs text-zinc-500 hover:text-red-500 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove Color
                        </button>
                      </div>

                      {/* Size Quantity Inputs */}
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {variant.sizes.map((sz) => (
                          <div
                            key={sz.size}
                            className="p-2 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]"
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-[11px] font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                                {sz.size}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeSizeFromVariant(vIdx, sz.size)}
                                className="text-[10px] text-zinc-400 hover:text-red-500 cursor-pointer"
                                title="Remove size"
                              >
                                ×
                              </button>
                            </div>
                            <input
                              type="number"
                              min="0"
                              value={String(sz.quantity)}
                              onChange={(e) =>
                                updateSizeQuantity(vIdx, sz.size, e.target.value)
                              }
                              className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-[#121214] border border-zinc-300 dark:border-[#27272a] rounded text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#22c55e]"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Add preset or custom size */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {presetSizes
                          .filter(
                            (pSz) =>
                              !variant.sizes.some(
                                (s) => s.size.toLowerCase() === pSz.toLowerCase()
                              )
                          )
                          .map((pSz) => (
                            <button
                              key={pSz}
                              type="button"
                              onClick={() => addSizeToVariant(vIdx, pSz)}
                              className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-100 dark:bg-[#18181b] border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400 hover:border-[#22c55e] cursor-pointer"
                            >
                              + {pSz}
                            </button>
                          ))}
                        <div className="inline-flex items-center gap-1 ml-auto">
                          <input
                            type="text"
                            maxLength={24}
                            value={customSzVal}
                            onChange={(e) =>
                              setCustomSizeInputs((prev) => ({
                                ...prev,
                                [variantKey]: e.target.value,
                              }))
                            }
                            placeholder="Custom size"
                            className="w-24 px-2 py-0.5 text-[11px] bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] rounded text-zinc-900 dark:text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              addSizeToVariant(vIdx, customSzVal);
                              setCustomSizeInputs((prev) => ({ ...prev, [variantKey]: '' }));
                            }}
                            className="text-[11px] px-2 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-[#22c55e] hover:text-zinc-950 cursor-pointer"
                          >
                            + Size
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Product Specifications &amp; Sourcing Notes
          </label>
          <textarea
            rows={2}
            maxLength={4000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Fabric GSM, factory batch, supplier contact, care notes..."
            className="w-full px-3 py-2 text-base sm:text-sm bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e]"
          />
        </div>

        {/* Multi-Photo Product Gallery Uploader */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Product &amp; Model Photos ({photos.length}/20)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => handlePhotoFiles(e.target.files)}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-[40px] sm:min-h-0"
              disabled={processingPhotos || photos.length >= 20}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              {processingPhotos ? 'Optimizing...' : 'Upload Photos'}
            </Button>
          </div>

          {photos.length === 0 ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border border-dashed border-zinc-300 dark:border-[#27272a] rounded-xl p-5 text-center hover:border-[#22c55e]/60 transition-colors cursor-pointer bg-zinc-50 dark:bg-[#09090b]"
            >
              <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Click to upload multi-angle product or model shoot photos
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">
                First image becomes the product catalog thumbnail.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {photos.map((photo, idx) => (
                <div
                  key={`${photo.fileName}-${idx}`}
                  className="bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-[#27272a] rounded-lg p-2.5 flex gap-3"
                >
                  <div className="w-20 h-20 rounded-md overflow-hidden bg-white dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] shrink-0">
                    <img
                      src={photo.dataUrl}
                      alt={photo.caption || photo.fileName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 truncate">
                        {photo.fileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (photo.isExisting && photo.id) {
                            setRemovedIds((prev) => [...prev, photo.id!]);
                          }
                          setPhotos((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        aria-label="Delete photo"
                        className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-1.5 text-zinc-400 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={300}
                      value={photo.caption || ''}
                      onChange={(e) =>
                        setPhotos((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, caption: e.target.value } : p
                          )
                        )
                      }
                      placeholder="Variant, size, or shot note..."
                      className="w-full px-2.5 py-1.5 sm:py-1 text-base sm:text-xs bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded focus:outline-none focus:border-[#22c55e]"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {!editingProduct &&
          effectiveStockQty > 0 &&
          (Number(purchaseCost) || 0) > 0 && (
            <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3">
              <label className="flex items-start gap-2.5 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={logInitialExpense}
                  onChange={(e) => setLogInitialExpense(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e]"
                />
                <span>
                  Auto-log initial inventory purchase to Business Expenses (
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-[#4ade80]">
                    {effectiveStockQty} × {Number(purchaseCost) || 0} ={' '}
                    {Math.round(effectiveStockQty * (Number(purchaseCost) || 0) * 100) / 100}{' '}
                    {currency}
                  </strong>
                  )
                </span>
              </label>

              {logInitialExpense && (
                <div className="space-y-2.5 pl-6">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'paid', label: 'Paid' },
                        { id: 'partial', label: 'Partial Paid' },
                        { id: 'due', label: 'Due' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setInitialPayStatus(st.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                          initialPayStatus === st.id
                            ? st.id === 'paid'
                              ? 'bg-[#22c55e]/15 border-[#22c55e] text-emerald-700 dark:text-[#4ade80]'
                              : st.id === 'partial'
                              ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                              : 'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300'
                            : 'bg-white dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                  {initialPayStatus === 'partial' && (
                    <Input
                      label={`Paid Amount (${currency})`}
                      type="number"
                      min="0"
                      max={Math.round(effectiveStockQty * (Number(purchaseCost) || 0) * 100) / 100}
                      step="0.01"
                      value={initialPaidAmount}
                      onChange={(e) => setInitialPaidAmount(e.target.value)}
                      placeholder="Enter paid amount now"
                      className="font-mono"
                    />
                  )}
                </div>
              )}
            </div>
          )}

        <div className="pt-4 border-t border-zinc-200 dark:border-[#27272a] flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3">
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            disabled={saving || processingPhotos}
          >
            {saving ? 'Saving...' : editingProduct ? 'Update Product' : 'Save Product'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
