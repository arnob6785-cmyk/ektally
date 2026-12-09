import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Edit3,
  History,
  Minus,
  Package,
  PackagePlus,
  Plus,
  Search,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../context/LanguageContext';
import { useMode } from '../context/ModeContext';
import {
  useProducts,
  useProductStockLogs,
  useSettings,
} from '../hooks/useBusinessData';
import { dbService } from '../lib/api/db';
import {
  exportProductsCsv,
  formatMoney,
  generateSafeId,
  getStockStatus,
  getTodayDhakaDate,
  PRODUCT_CATEGORIES,
} from '../lib/utils';
import { productRestockSchema } from '../lib/validators/schemas';
import {
  ExpensePaymentStatus,
  Product,
  ProductStockChangeType,
  StockStatus,
} from '../types';
import { DashboardShell } from '../components/layout/DashboardShell';
import {
  PathaoDispatchModal,
  PathaoPrefillSeed,
} from '../components/pathao/PathaoDispatchModal';
import { ProductModal } from '../components/products/ProductModal';
import { LightboxImageItem, LightboxModal } from '../components/ui/LightboxModal';
import { Button, Card, Input, Modal, Select } from '../components/ui';

type PageTab = 'inventory' | 'history';

const CHANGE_TYPE_BADGES: Record<
  ProductStockChangeType,
  { label: string; badgeClass: string }
> = {
  restock: {
    label: 'Restocked',
    badgeClass:
      'bg-emerald-50 dark:bg-[#22c55e]/10 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]',
  },
  initial: {
    label: 'Initial Stock',
    badgeClass:
      'bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/30 text-sky-700 dark:text-sky-300',
  },
  order_deduct: {
    label: 'Order Deducted',
    badgeClass:
      'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300',
  },
  order_restore: {
    label: 'Order Restored',
    badgeClass:
      'bg-teal-50 dark:bg-teal-500/10 border-teal-200 dark:border-teal-500/30 text-teal-700 dark:text-teal-300',
  },
  manual_adjust: {
    label: 'Manual Adjust',
    badgeClass:
      'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300',
  },
};

function renderAttributeSummary(prod: Product): string[] {
  const attrs = prod.attributes || {};
  const parts: string[] = [];
  if (attrs.brand) parts.push(attrs.brand);
  if (attrs.fabricOrMaterial) parts.push(attrs.fabricOrMaterial);
  if (attrs.fitOrStyle) parts.push(attrs.fitOrStyle);
  if (attrs.shadeOrFlavor) parts.push(attrs.shadeOrFlavor);
  if (attrs.volumeOrWeight) parts.push(attrs.volumeOrWeight);
  if (attrs.modelCode) parts.push(`Model: ${attrs.modelCode}`);
  if (attrs.warrantyMonths) parts.push(`${attrs.warrantyMonths}m warranty`);
  if (attrs.dimensions) parts.push(attrs.dimensions);
  return parts;
}

export const ProductsPage: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { activeBusiness, matchesBusiness } = useMode();
  const { products, loading } = useProducts(user, Boolean(user));
  const { stockLogs } = useProductStockLogs(user, Boolean(user));
  const { settings } = useSettings(user, Boolean(user));

  const [activeTab, setActiveTab] = useState<PageTab>('inventory');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Stock history filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | ProductStockChangeType>('all');
  const [historyProductFilter, setHistoryProductFilter] = useState<string>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [lightboxItems, setLightboxItems] = useState<LightboxImageItem[] | null>(null);

  // Selection & contextual top action bar state
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [pathaoModalOpen, setPathaoModalOpen] = useState(false);
  const [pathaoSeed, setPathaoSeed] = useState<PathaoPrefillSeed | null>(null);

  // Restock modal state
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [restockProductId, setRestockProductId] = useState('');
  const [restockColor, setRestockColor] = useState('');
  const [restockSize, setRestockSize] = useState('');
  const [restockQty, setRestockQty] = useState('10');
  const [restockUnitCost, setRestockUnitCost] = useState('');
  const [restockDate, setRestockDate] = useState(getTodayDhakaDate());
  const [restockNotes, setRestockNotes] = useState('');
  const [restockLogExpense, setRestockLogExpense] = useState(true);
  const [restockPayStatus, setRestockPayStatus] = useState<ExpensePaymentStatus>('paid');
  const [restockPaidAmount, setRestockPaidAmount] = useState('');
  const [restocking, setRestocking] = useState(false);
  const [restockError, setRestockError] = useState<string | null>(null);

  React.useEffect(() => {
    setConfirmDeleteId(null);
    setConfirmBulkDelete(false);
    setSelectedProductIds(new Set());
    setEditingProduct(null);
    setModalOpen(false);
    setRestockModalOpen(false);
    setPathaoModalOpen(false);
    setActionError(null);
    setActionNotice(null);
  }, [activeBusiness?.id]);

  const businessName = activeBusiness?.name || settings?.businessName || 'EkTally';
  const defaultCurrency = settings?.currencyCode || 'BDT';
  const defaultThreshold = settings?.lowStockThreshold ?? 5;

  const businessProducts = useMemo(
    () => products.filter((prod) => matchesBusiness(prod.businessId)),
    [products, matchesBusiness]
  );

  const businessProductIds = useMemo(
    () => new Set(businessProducts.map((p) => p.id)),
    [businessProducts]
  );

  const businessStockLogs = useMemo(
    () =>
      stockLogs.filter(
        (log) =>
          matchesBusiness(log.businessId) ||
          (log.productId && businessProductIds.has(log.productId))
      ),
    [stockLogs, matchesBusiness, businessProductIds]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return businessProducts.filter((prod) => {
      const status = getStockStatus(prod);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (categoryFilter !== 'all' && prod.category !== categoryFilter) return false;
      if (!q) return true;
      const variantMatch = (prod.variants || []).some(
        (v) =>
          v.color.toLowerCase().includes(q) ||
          (v.sizes || []).some((s) => s.size.toLowerCase().includes(q))
      );
      const attrMatch = renderAttributeSummary(prod).some((a) =>
        a.toLowerCase().includes(q)
      );
      return (
        prod.name.toLowerCase().includes(q) ||
        prod.sku.toLowerCase().includes(q) ||
        prod.category.toLowerCase().includes(q) ||
        prod.notes.toLowerCase().includes(q) ||
        variantMatch ||
        attrMatch
      );
    });
  }, [businessProducts, statusFilter, categoryFilter, searchQuery]);

  const selectedProducts = useMemo(
    () => businessProducts.filter((p) => selectedProductIds.has(p.id)),
    [businessProducts, selectedProductIds]
  );

  const allFilteredProductsSelected =
    filteredProducts.length > 0 && filteredProducts.every((p) => selectedProductIds.has(p.id));

  const toggleSelectOneProduct = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllProducts = () => {
    setConfirmBulkDelete(false);
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (allFilteredProductsSelected) {
        filteredProducts.forEach((p) => next.delete(p.id));
      } else {
        filteredProducts.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return businessStockLogs.filter((log) => {
      if (historyTypeFilter !== 'all' && log.changeType !== historyTypeFilter) return false;
      if (historyProductFilter !== 'all' && log.productId !== historyProductFilter) return false;
      if (!q) return true;
      return (
        log.productName.toLowerCase().includes(q) ||
        log.sku.toLowerCase().includes(q) ||
        log.variantColor.toLowerCase().includes(q) ||
        log.variantSize.toLowerCase().includes(q) ||
        log.notes.toLowerCase().includes(q) ||
        log.date.includes(q)
      );
    });
  }, [businessStockLogs, historySearch, historyTypeFilter, historyProductFilter]);

  const historyStats = useMemo(() => {
    let restockedUnits = 0;
    let deductedUnits = 0;
    let restoredUnits = 0;
    for (const log of businessStockLogs) {
      if (log.changeType === 'restock' || log.changeType === 'initial') {
        restockedUnits += Math.max(0, log.quantityDelta);
      } else if (log.changeType === 'order_deduct') {
        deductedUnits += Math.abs(log.quantityDelta);
      } else if (log.changeType === 'order_restore') {
        restoredUnits += Math.max(0, log.quantityDelta);
      }
    }
    return {
      restockedUnits,
      deductedUnits,
      restoredUnits,
      totalEvents: businessStockLogs.length,
    };
  }, [businessStockLogs]);

  const selectedRestockProduct = useMemo(
    () => businessProducts.find((p) => p.id === restockProductId) || null,
    [businessProducts, restockProductId]
  );

  const selectedRestockVariant = useMemo(() => {
    if (!selectedRestockProduct || !restockColor) return null;
    return (
      (selectedRestockProduct.variants || []).find(
        (v) => v.color.toLowerCase() === restockColor.toLowerCase()
      ) || null
    );
  }, [selectedRestockProduct, restockColor]);

  const openRestockModal = (prod?: Product) => {
    const target = prod || businessProducts[0] || null;
    setRestockError(null);
    setRestockProductId(target?.id || '');
    const firstVariant = target?.variants?.[0];
    setRestockColor(firstVariant?.color || '');
    setRestockSize(firstVariant?.sizes?.[0]?.size || '');
    setRestockQty('10');
    setRestockUnitCost(target ? String(target.purchaseCost) : '');
    setRestockDate(getTodayDhakaDate());
    setRestockNotes('');
    setRestockLogExpense(true);
    setRestockPayStatus('paid');
    setRestockPaidAmount('');
    setRestockModalOpen(true);
  };

  const handleRestockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedRestockProduct) {
      setRestockError('Please select a product to restock.');
      return;
    }
    setRestockError(null);
    const totalRestockCost =
      Math.round(
        Math.max(0, Number(restockQty) || 0) * Math.max(0, Number(restockUnitCost) || 0) * 100
      ) / 100;
    const parsedPaid =
      restockPayStatus === 'paid'
        ? totalRestockCost
        : restockPayStatus === 'due'
        ? 0
        : restockPaidAmount.trim() === ''
        ? undefined
        : Math.max(0, Number(restockPaidAmount) || 0);

    const parsed = productRestockSchema.safeParse({
      quantityAdded: restockQty,
      variantColor: restockColor,
      variantSize: restockSize,
      unitCost: restockUnitCost ? Number(restockUnitCost) : undefined,
      date: restockDate,
      notes: restockNotes,
      logExpense: totalRestockCost > 0 ? restockLogExpense : false,
      expensePaymentStatus: restockPayStatus,
      ...(parsedPaid !== undefined ? { expensePaidAmount: parsedPaid } : {}),
    });
    if (!parsed.success) {
      setRestockError(parsed.error.issues[0]?.message || 'Check restock inputs.');
      return;
    }
    setRestocking(true);
    try {
      await dbService.restockProduct(user, selectedRestockProduct, parsed.data);
      setRestockModalOpen(false);
      setActionNotice(
        `Restocked +${parsed.data.quantityAdded} pcs of ${selectedRestockProduct.name}${
          parsed.data.variantColor ? ` (${parsed.data.variantColor}${parsed.data.variantSize ? ` · ${parsed.data.variantSize}` : ''})` : ''
        }.`
      );
    } catch (err) {
      setRestockError(err instanceof Error ? err.message : 'Unable to restock product.');
    } finally {
      setRestocking(false);
    }
  };

  const openProductLightbox = async (product: Product) => {
    if (!user) return;
    setActionError(null);
    try {
      const photos = await dbService.fetchProductPhotos(product.id, user);
      if (photos.length === 0) return;
      setLightboxItems(
        photos.map((p) => ({
          id: p.id,
          fileName: p.fileName,
          caption: p.caption || `${product.name} (${product.sku})`,
          dataUrl: p.dataUrl,
          width: p.width,
          height: p.height,
        }))
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load product photos.');
    }
  };

  const handleQuickStock = async (product: Product, delta: number) => {
    if (!user) return;
    const nextQty = Math.max(0, product.stockQty + delta);
    setActionError(null);
    setBusyProductId(product.id);
    try {
      await dbService.adjustProductStock(user, product, nextQty);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update stock.');
    } finally {
      setBusyProductId((prev) => (prev === product.id ? null : prev));
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!user) return;
    setActionError(null);
    setBusyProductId(product.id);
    try {
      await dbService.deleteProduct(user, product);
      setConfirmDeleteId(null);
      setSelectedProductIds((prev) => {
        if (!prev.has(product.id)) return prev;
        const next = new Set(prev);
        next.delete(product.id);
        return next;
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete product.');
    } finally {
      setBusyProductId((prev) => (prev === product.id ? null : prev));
    }
  };

  const handleBulkDeleteProducts = async () => {
    if (!user || selectedProducts.length === 0) return;
    setActionError(null);
    setBulkDeleting(true);
    let deletedCount = 0;
    try {
      for (const prod of selectedProducts) {
        await dbService.deleteProduct(user, prod);
        deletedCount += 1;
      }
      setSelectedProductIds(new Set());
      setConfirmBulkDelete(false);
      setActionNotice(`Deleted ${deletedCount} selected product${deletedCount === 1 ? '' : 's'}.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : `Deleted ${deletedCount} item(s), then encountered an error.`
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleSendSelectedToPathao = () => {
    if (selectedProducts.length === 0) return;
    const totalAmount = Math.round(
      selectedProducts.reduce((sum, p) => sum + (Number(p.sellingPrice) || 0), 0)
    );
    const desc = selectedProducts
      .map((p) => (p.sku ? `${p.name} (${p.sku})` : p.name))
      .join(', ')
      .slice(0, 300);
    setPathaoSeed({
      merchantOrderId:
        selectedProducts.length === 1 && selectedProducts[0].sku
          ? selectedProducts[0].sku.slice(0, 28)
          : generateSafeId('ORD').slice(0, 20),
      itemDescription: desc,
      itemQuantity: Math.max(1, selectedProducts.length),
      amountToCollect: Math.max(0, totalAmount),
      itemWeight: 0.5,
    });
    setPathaoModalOpen(true);
  };

  return (
    <DashboardShell
      businessName={businessName}
      headerAction={
        <div className="flex flex-wrap items-center gap-2">
          {selectedProducts.length > 0 && activeTab === 'inventory' && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-[40px] md:min-h-0"
                onClick={handleSendSelectedToPathao}
              >
                <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                <span>Send to Pathao ({selectedProducts.length})</span>
              </Button>
              {confirmBulkDelete ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-300 dark:border-red-500/40 text-xs">
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => void handleBulkDeleteProducts()}
                    className="font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {bulkDeleting ? 'Deleting...' : `Confirm Delete (${selectedProducts.length})`}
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
                  className="min-h-[40px] md:min-h-0 text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10"
                  onClick={() => setConfirmBulkDelete(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete ({selectedProducts.length})</span>
                </Button>
              )}
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[40px] md:min-h-0"
            disabled={businessProducts.length === 0}
            onClick={() => openRestockModal()}
          >
            <PackagePlus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
            <span>{t.products.restockBtn}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[40px] md:min-h-0"
            disabled={filteredProducts.length === 0}
            onClick={() => exportProductsCsv(filteredProducts)}
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
            <span>{t.common.exportCsv}</span>
          </Button>
          <Button
            size="sm"
            className="min-h-[40px] md:min-h-0"
            onClick={() => {
              setEditingProduct(null);
              setModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            {t.products.addProduct}
          </Button>
        </div>
      }
    >
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6">
        {actionError && (
          <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-3 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
            >
              {t.common.close}
            </button>
          </div>
        )}

        {actionNotice && (
          <div className="rounded-xl border border-emerald-200 dark:border-[#22c55e]/30 bg-emerald-50 dark:bg-[#22c55e]/10 p-3 flex items-center justify-between gap-3 text-xs text-emerald-800 dark:text-[#4ade80]">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer shrink-0"
            >
              {t.common.close}
            </button>
          </div>
        )}

        {/* Section Switcher: Inventory Catalog vs Restock & Stock History */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-zinc-100 dark:bg-[#121214] border border-zinc-200 dark:border-[#27272a] rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                activeTab === 'inventory'
                  ? 'bg-[#22c55e] text-zinc-950 font-semibold shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              {t.products.inventoryTab} ({businessProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                activeTab === 'history'
                  ? 'bg-[#22c55e] text-zinc-950 font-semibold shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {t.products.stockHistoryTab} ({businessStockLogs.length})
            </button>
          </div>
        </div>

        {activeTab === 'inventory' ? (
          <>
            {/* Filter Toolbar */}
            <Card className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 min-w-0">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.products.searchPlaceholder}
                    className="w-full pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] rounded-lg max-w-full">
                  {(
                    [
                      { id: 'all', label: t.common.all },
                      { id: 'in_stock', label: t.products.inStock },
                      { id: 'low_stock', label: t.products.lowStock },
                      { id: 'out_of_stock', label: t.products.outOfStock },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatusFilter(st.id)}
                      className={`flex-1 sm:flex-initial px-2.5 min-h-[38px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap text-center ${
                        statusFilter === st.id
                          ? 'bg-[#22c55e] text-zinc-950 font-semibold shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <select
                aria-label="Filter by product category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full lg:w-auto px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-xs font-medium bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
              >
                <option value="all">{t.products.allCategories}</option>
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Card>

            {/* Selection Top Bar (Delete + Send to Pathao + Export CSV) */}
            {selectedProducts.length > 0 && (
              <Card className="p-3 sm:p-3.5 border-[#22c55e]/40 bg-emerald-50/70 dark:bg-[#22c55e]/5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs">
                  <span className="font-semibold font-mono tabular-nums text-emerald-700 dark:text-[#4ade80]">
                    {selectedProducts.length} product{selectedProducts.length === 1 ? '' : 's'} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProductIds(new Set());
                      setConfirmBulkDelete(false);
                    }}
                    className="text-[11px] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSendSelectedToPathao}
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>Send to Pathao ({selectedProducts.length})</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => exportProductsCsv(selectedProducts)}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                    <span>Export CSV ({selectedProducts.length})</span>
                  </Button>
                  {confirmBulkDelete ? (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 border border-red-300 dark:border-red-500/40 text-xs">
                      <span className="font-medium text-red-700 dark:text-red-300">
                        Delete {selectedProducts.length}?
                      </span>
                      <button
                        type="button"
                        disabled={bulkDeleting}
                        onClick={() => void handleBulkDeleteProducts()}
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
                      <span>Delete Selected ({selectedProducts.length})</span>
                    </Button>
                  )}
                </div>
              </Card>
            )}

            {/* Inventory Table */}
            <Card className="overflow-hidden">
              {loading ? (
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-12 bg-zinc-200 dark:bg-zinc-900 rounded-lg animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="p-12 text-center">
                  <Package className="w-8 h-8 text-zinc-400 dark:text-zinc-600 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                    {t.products.noProductsTitle}
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">{t.products.noProductsDesc}</p>
                  <Button
                    className="mt-4"
                    size="sm"
                    onClick={() => {
                      setEditingProduct(null);
                      setModalOpen(true);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.products.addFirstProduct}
                  </Button>
                </div>
              ) : (
                <>
                  {/* Mobile Select All Header */}
                  <div className="md:hidden px-4 py-2.5 border-b border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#121214] flex items-center justify-between text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allFilteredProductsSelected}
                        onChange={toggleSelectAllProducts}
                        className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e] cursor-pointer"
                      />
                      <span>Select All ({filteredProducts.length})</span>
                    </label>
                    {selectedProducts.length > 0 && (
                      <span className="font-mono text-emerald-700 dark:text-[#4ade80]">
                        {selectedProducts.length} selected
                      </span>
                    )}
                  </div>

                  {/* Mobile Inventory Cards */}
                  <div className="md:hidden divide-y divide-zinc-200 dark:divide-[#27272a]">
                    {filteredProducts.map((prod) => {
                      const status = getStockStatus(prod);
                      const attrParts = renderAttributeSummary(prod);
                      const hasVariants = (prod.variants || []).length > 0;
                      const isProdSelected = selectedProductIds.has(prod.id);
                      return (
                        <div
                          key={prod.id}
                          className={`p-4 space-y-3 transition-colors ${
                            isProdSelected ? 'bg-[#22c55e]/5' : ''
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={isProdSelected}
                              onChange={() => toggleSelectOneProduct(prod.id)}
                              aria-label={`Select ${prod.name}`}
                              className="mt-1 w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e] cursor-pointer shrink-0"
                            />
                            {prod.thumbnailUrl ? (
                              <button
                                type="button"
                                onClick={() => openProductLightbox(prod)}
                                className="relative w-12 h-12 rounded-lg overflow-hidden border border-zinc-200 dark:border-[#27272a] shrink-0 cursor-pointer"
                              >
                                <img
                                  src={prod.thumbnailUrl}
                                  alt={prod.name}
                                  referrerPolicy="no-referrer"
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] flex items-center justify-center shrink-0">
                                <Package className="w-5 h-5 text-zinc-400 dark:text-zinc-600" />
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 leading-snug line-clamp-2">
                                  {prod.name}
                                </p>
                                {status === 'in_stock' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-[#4ade80] shrink-0">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {t.products.inStock}
                                  </span>
                                ) : status === 'low_stock' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 shrink-0">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    {t.products.lowStock}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400 shrink-0">
                                    <XCircle className="w-3.5 h-3.5" />
                                    {t.products.outOfStock}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 truncate">
                                <span className="font-mono text-emerald-600 dark:text-[#4ade80]">
                                  {prod.sku}
                                </span>
                                <span className="mx-1.5 text-zinc-400 dark:text-zinc-600">·</span>
                                <span>{prod.category}</span>
                                <span className="mx-1.5 text-zinc-400 dark:text-zinc-600">·</span>
                                <span className="font-mono tabular-nums">
                                  {prod.photoCount} photos
                                </span>
                              </p>
                              {attrParts.length > 0 && (
                                <p className="text-[11px] text-zinc-500 mt-1 truncate">
                                  {attrParts.join(' · ')}
                                </p>
                              )}
                            </div>
                          </div>

                          {hasVariants && (
                            <div className="flex flex-wrap gap-1.5">
                              {prod.variants!.map((v, i) => (
                                <span
                                  key={`${v.color}-${i}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-[10px] text-zinc-700 dark:text-zinc-300"
                                >
                                  <span
                                    className="w-2 h-2 rounded-full border border-black/15"
                                    style={{ backgroundColor: v.hex || '#22c55e' }}
                                  />
                                  <span className="font-medium">{v.color}:</span>
                                  <span className="font-mono">
                                    {(v.sizes || [])
                                      .filter((s) => s.quantity > 0)
                                      .map((s) => `${s.size}(${s.quantity})`)
                                      .join(' ') || '0'}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-xs">
                            <div>
                              <span className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                                {t.products.cost}
                              </span>
                              <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200 font-medium">
                                {formatMoney(prod.purchaseCost, prod.currency)}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                                {t.products.selling}
                              </span>
                              <span className="font-mono tabular-nums text-emerald-600 dark:text-[#4ade80] font-semibold">
                                {formatMoney(prod.sellingPrice, prod.currency)}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="inline-flex items-center gap-2 bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] rounded-lg p-1">
                              <button
                                type="button"
                                onClick={() => handleQuickStock(prod, -1)}
                                disabled={prod.stockQty <= 0}
                                aria-label="Decrease stock by 1"
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-[#27272a] rounded-md hover:border-[#22c55e] text-zinc-700 dark:text-zinc-200 disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-mono tabular-nums text-sm font-semibold text-zinc-900 dark:text-zinc-100 min-w-[2.5rem] text-center">
                                {prod.stockQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleQuickStock(prod, 1)}
                                aria-label="Increase stock by 1"
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-[#27272a] rounded-md hover:border-[#22c55e] text-zinc-700 dark:text-zinc-200 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="min-h-[40px]"
                                onClick={() => openRestockModal(prod)}
                              >
                                <PackagePlus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                                {t.products.restockBtn}
                              </Button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProduct(prod);
                                  setModalOpen(true);
                                }}
                                aria-label={`Edit ${prod.name}`}
                                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-[#4ade80] rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              {confirmDeleteId === prod.id ? (
                                <div className="inline-flex items-center gap-2 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-lg px-2.5 min-h-[40px]">
                                  <button
                                    type="button"
                                    disabled={busyProductId === prod.id}
                                    onClick={() => void handleDeleteProduct(prod)}
                                    className="text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 cursor-pointer"
                                  >
                                    {t.common.delete}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                                  >
                                    {t.common.no}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(prod.id)}
                                  aria-label={`Delete ${prod.name}`}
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

                  {/* Desktop Inventory Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#121214] text-xs font-medium text-zinc-600 dark:text-zinc-400">
                          <th className="py-3 px-3 w-10">
                            <input
                              type="checkbox"
                              checked={allFilteredProductsSelected}
                              onChange={toggleSelectAllProducts}
                              aria-label="Select all visible products"
                              className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e] cursor-pointer"
                            />
                          </th>
                          <th className="py-3 px-4">{t.products.photo}</th>
                          <th className="py-3 px-4">{t.products.productSku}</th>
                          <th className="py-3 px-4 text-right">{t.products.cost}</th>
                          <th className="py-3 px-4 text-right">{t.products.selling}</th>
                          <th className="py-3 px-4 text-center">{t.products.stockLevel}</th>
                          <th className="py-3 px-4">{t.common.status}</th>
                          <th className="py-3 px-4 text-right">{t.common.actions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-[#27272a] text-sm">
                        {filteredProducts.map((prod) => {
                          const status = getStockStatus(prod);
                          const attrParts = renderAttributeSummary(prod);
                          const hasVariants = (prod.variants || []).length > 0;
                          const isProdSelected = selectedProductIds.has(prod.id);
                          return (
                            <tr
                              key={prod.id}
                              className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors ${
                                isProdSelected ? 'bg-[#22c55e]/5' : ''
                              }`}
                            >
                              <td className="py-2.5 px-3 w-10">
                                <input
                                  type="checkbox"
                                  checked={isProdSelected}
                                  onChange={() => toggleSelectOneProduct(prod.id)}
                                  aria-label={`Select ${prod.name}`}
                                  className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e] cursor-pointer"
                                />
                              </td>
                              <td className="py-2.5 px-4 w-16">
                                {prod.thumbnailUrl ? (
                                  <button
                                    type="button"
                                    onClick={() => openProductLightbox(prod)}
                                    className="relative w-11 h-11 rounded-md overflow-hidden border border-zinc-200 dark:border-[#27272a] block cursor-pointer group"
                                  >
                                    <img
                                      src={prod.thumbnailUrl}
                                      alt={prod.name}
                                      referrerPolicy="no-referrer"
                                      loading="lazy"
                                      decoding="async"
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                    />
                                  </button>
                                ) : (
                                  <div className="w-11 h-11 rounded-md bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] flex items-center justify-center">
                                    <Package className="w-4 h-4 text-zinc-400 dark:text-zinc-600" />
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 max-w-md">
                                <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                  {prod.name}
                                </div>
                                <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 truncate">
                                  <span className="font-mono text-emerald-600 dark:text-[#4ade80]">
                                    {prod.sku}
                                  </span>
                                  <span className="mx-1.5 text-zinc-400 dark:text-zinc-600">·</span>
                                  <span>{prod.category}</span>
                                  {attrParts.length > 0 && (
                                    <>
                                      <span className="mx-1.5 text-zinc-400 dark:text-zinc-600">
                                        ·
                                      </span>
                                      <span>{attrParts.join(' · ')}</span>
                                    </>
                                  )}
                                </div>
                                {hasVariants && (
                                  <div className="flex flex-wrap gap-1 mt-1.5">
                                    {prod.variants!.map((v, i) => (
                                      <span
                                        key={`${v.color}-${i}`}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] text-[10px] text-zinc-700 dark:text-zinc-300"
                                      >
                                        <span
                                          className="w-2 h-2 rounded-full border border-black/15"
                                          style={{ backgroundColor: v.hex || '#22c55e' }}
                                        />
                                        <span className="font-medium">{v.color}:</span>
                                        <span className="font-mono">
                                          {(v.sizes || [])
                                            .filter((s) => s.quantity > 0)
                                            .map((s) => `${s.size}(${s.quantity})`)
                                            .join(' ') || '0'}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                                {formatMoney(prod.purchaseCost, prod.currency)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                                {formatMoney(prod.sellingPrice, prod.currency)}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="flex items-center justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleQuickStock(prod, -1)}
                                    disabled={prod.stockQty <= 0}
                                    aria-label="Decrease stock by 1"
                                    className="p-1 bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] rounded hover:border-[#22c55e] text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="font-mono tabular-nums text-sm font-semibold text-zinc-900 dark:text-zinc-100 min-w-[2.5rem] text-center">
                                    {prod.stockQty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickStock(prod, 1)}
                                    aria-label="Increase stock by 1"
                                    className="p-1 bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] rounded hover:border-[#22c55e] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                {status === 'in_stock' ? (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-[#4ade80]">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {t.products.inStock}
                                  </span>
                                ) : status === 'low_stock' ? (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    {t.products.lowStock}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                                    <XCircle className="w-3.5 h-3.5" />
                                    {t.products.outOfStock}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openRestockModal(prod)}
                                    title={t.products.restockBtn}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-[#4ade80] bg-emerald-50 dark:bg-[#22c55e]/10 border border-emerald-200 dark:border-[#22c55e]/30 rounded-md hover:bg-emerald-100 dark:hover:bg-[#22c55e]/20 cursor-pointer"
                                  >
                                    <PackagePlus className="w-3.5 h-3.5" />
                                    {t.products.restockBtn}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingProduct(prod);
                                      setModalOpen(true);
                                    }}
                                    aria-label={`Edit ${prod.name}`}
                                    className="p-1.5 text-zinc-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-[#4ade80] rounded-md cursor-pointer"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  {confirmDeleteId === prod.id ? (
                                    <div className="inline-flex items-center gap-1 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded px-2 py-0.5">
                                      <button
                                        type="button"
                                        disabled={busyProductId === prod.id}
                                        onClick={() => void handleDeleteProduct(prod)}
                                        className="text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 cursor-pointer"
                                      >
                                        {t.common.delete}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                                      >
                                        {t.common.no}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(prod.id)}
                                      aria-label={`Delete ${prod.name}`}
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
          </>
        ) : (
          /* Restock & Stock History Tab */
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <Card className="p-4">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Stocked / Restocked Units
                </span>
                <p className="text-xl font-mono tabular-nums font-bold text-emerald-600 dark:text-[#4ade80] mt-1">
                  +{historyStats.restockedUnits}
                </p>
              </Card>
              <Card className="p-4">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Order Deductions
                </span>
                <p className="text-xl font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400 mt-1">
                  -{historyStats.deductedUnits}
                </p>
              </Card>
              <Card className="p-4">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Returned / Restored Units
                </span>
                <p className="text-xl font-mono tabular-nums font-bold text-teal-600 dark:text-teal-400 mt-1">
                  +{historyStats.restoredUnits}
                </p>
              </Card>
              <Card className="p-4">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Total Stock Events
                </span>
                <p className="text-xl font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 mt-1">
                  {historyStats.totalEvents}
                </p>
              </Card>
            </div>

            <Card className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Search product, SKU, color, size, date, or note..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                <select
                  aria-label="Filter stock history by product"
                  value={historyProductFilter}
                  onChange={(e) => setHistoryProductFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-medium bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                >
                  <option value="all">All Products</option>
                  {businessProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter stock history by event type"
                  value={historyTypeFilter}
                  onChange={(e) =>
                    setHistoryTypeFilter(e.target.value as 'all' | ProductStockChangeType)
                  }
                  className="px-3 py-2 text-xs font-medium bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                >
                  <option value="all">All Event Types</option>
                  <option value="restock">Restocked</option>
                  <option value="initial">Initial Stock</option>
                  <option value="order_deduct">Order Deducted</option>
                  <option value="order_restore">Order Restored</option>
                  <option value="manual_adjust">Manual Adjust</option>
                </select>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={businessProducts.length === 0}
                onClick={() => openRestockModal()}
              >
                <PackagePlus className="w-3.5 h-3.5" />
                {t.products.restockBtn}
              </Button>
            </Card>

            <Card className="overflow-hidden">
              {filteredHistory.length === 0 ? (
                <div className="p-10 text-center">
                  <History className="w-8 h-8 text-zinc-400 dark:text-zinc-600 mx-auto mb-2.5" />
                  <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                    No Stock or Restock Records Found
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Restock products, add new inventory, or link products to customer orders to see live stock movement logs with dates.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#121214] text-xs font-medium text-zinc-600 dark:text-zinc-400">
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Product &amp; SKU</th>
                        <th className="py-3 px-4">Color / Size</th>
                        <th className="py-3 px-4">Event</th>
                        <th className="py-3 px-4 text-right">Change</th>
                        <th className="py-3 px-4 text-right">Stock Level</th>
                        <th className="py-3 px-4 text-right">Unit Cost</th>
                        <th className="py-3 px-4">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-[#27272a] text-sm">
                      {filteredHistory.map((log) => {
                        const badge =
                          CHANGE_TYPE_BADGES[log.changeType] || CHANGE_TYPE_BADGES.manual_adjust;
                        const isPositive = log.quantityDelta >= 0;
                        return (
                          <tr
                            key={log.id}
                            className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
                          >
                            <td className="py-2.5 px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                              {log.date}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                {log.productName}
                              </div>
                              {log.sku && (
                                <div className="text-[11px] font-mono text-emerald-600 dark:text-[#4ade80]">
                                  {log.sku}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                              {log.variantColor || log.variantSize ? (
                                <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]">
                                  {[log.variantColor, log.variantSize].filter(Boolean).join(' · ')}
                                </span>
                              ) : (
                                <span className="text-zinc-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                isPositive
                                  ? 'text-emerald-600 dark:text-[#4ade80]'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {isPositive ? `+${log.quantityDelta}` : log.quantityDelta}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                              <span>{log.previousQty}</span>
                              <ArrowUpRight className="w-3 h-3 inline mx-1 text-zinc-400" />
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {log.newQty}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                              {log.unitCost > 0
                                ? formatMoney(log.unitCost, defaultCurrency)
                                : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-zinc-600 dark:text-zinc-400 max-w-xs truncate">
                              {log.notes || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {user && (
        <ProductModal
          open={modalOpen}
          user={user}
          defaultCurrency={defaultCurrency}
          defaultThreshold={defaultThreshold}
          editingProduct={editingProduct}
          onClose={() => {
            setModalOpen(false);
            setEditingProduct(null);
          }}
        />
      )}

      {/* Restock Product Modal */}
      <Modal
        open={restockModalOpen}
        onClose={() => setRestockModalOpen(false)}
        title={t.products.restockModalTitle}
        subtitle="Select a product (and optional color/size variant), enter the restocked quantity and date to update stock & log history."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleRestockSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto">
          {restockError && (
            <div className="border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 rounded-lg p-3 text-xs text-red-700 dark:text-red-300">
              {restockError}
            </div>
          )}

          <Select
            label="Select Product *"
            value={restockProductId}
            onChange={(e) => {
              const nextId = e.target.value;
              setRestockProductId(nextId);
              const nextProd = businessProducts.find((p) => p.id === nextId);
              const firstVar = nextProd?.variants?.[0];
              setRestockColor(firstVar?.color || '');
              setRestockSize(firstVar?.sizes?.[0]?.size || '');
              setRestockUnitCost(nextProd ? String(nextProd.purchaseCost) : '');
            }}
          >
            {businessProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku}) — Current: {p.stockQty} pcs
              </option>
            ))}
          </Select>

          {selectedRestockProduct && (selectedRestockProduct.variants || []).length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]">
              <Select
                label="Color Variant"
                value={restockColor}
                onChange={(e) => {
                  const col = e.target.value;
                  setRestockColor(col);
                  const found = selectedRestockProduct.variants?.find(
                    (v) => v.color === col
                  );
                  setRestockSize(found?.sizes?.[0]?.size || '');
                }}
              >
                <option value="">General (All Stock)</option>
                {selectedRestockProduct.variants!.map((v, idx) => (
                  <option key={`${v.color}-${idx}`} value={v.color}>
                    {v.color}
                  </option>
                ))}
              </Select>

              {selectedRestockVariant && (selectedRestockVariant.sizes || []).length > 0 ? (
                <Select
                  label="Size"
                  value={restockSize}
                  onChange={(e) => setRestockSize(e.target.value)}
                >
                  <option value="">Select size...</option>
                  {selectedRestockVariant.sizes.map((s) => (
                    <option key={s.size} value={s.size}>
                      {s.size} (Current: {s.quantity} pcs)
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  label="Size (Optional)"
                  value={restockSize}
                  onChange={(e) => setRestockSize(e.target.value)}
                  placeholder="e.g., L / 42"
                />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label={`${t.products.restockQtyLabel} *`}
              type="number"
              min="1"
              required
              value={restockQty}
              onChange={(e) => setRestockQty(e.target.value)}
              className="font-mono tabular-nums"
            />
            <Input
              label="Unit Cost (Optional)"
              type="number"
              step="0.01"
              min="0"
              value={restockUnitCost}
              onChange={(e) => setRestockUnitCost(e.target.value)}
              className="font-mono tabular-nums"
            />
            <Input
              label={`${t.products.restockDateLabel} *`}
              type="date"
              required
              value={restockDate}
              onChange={(e) => setRestockDate(e.target.value)}
            />
          </div>

          <Input
            label={t.products.restockNotesLabel}
            maxLength={400}
            value={restockNotes}
            onChange={(e) => setRestockNotes(e.target.value)}
            placeholder="e.g., Factory batch #12 / Dhaka Chawk Bazar restock"
          />

          {(Number(restockQty) || 0) > 0 && (Number(restockUnitCost) || 0) > 0 && (
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-2.5">
              <label className="flex items-start gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={restockLogExpense}
                  onChange={(e) => setRestockLogExpense(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e]"
                />
                <span>
                  Auto-log restock cost to Business Expenses (
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-[#4ade80]">
                    {Math.round(
                      (Number(restockQty) || 0) * (Number(restockUnitCost) || 0) * 100
                    ) / 100}{' '}
                    {selectedRestockProduct?.currency || defaultCurrency}
                  </strong>
                  )
                </span>
              </label>

              {restockLogExpense && (
                <div className="space-y-2 pl-6">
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
                        onClick={() => setRestockPayStatus(st.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                          restockPayStatus === st.id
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
                  {restockPayStatus === 'partial' && (
                    <Input
                      label={`Paid Amount (${selectedRestockProduct?.currency || defaultCurrency})`}
                      type="number"
                      min="0"
                      max={
                        Math.round(
                          (Number(restockQty) || 0) * (Number(restockUnitCost) || 0) * 100
                        ) / 100
                      }
                      step="0.01"
                      value={restockPaidAmount}
                      onChange={(e) => setRestockPaidAmount(e.target.value)}
                      placeholder="Enter paid amount"
                      className="font-mono"
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {selectedRestockProduct && (
            <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-[#22c55e]/10 border border-emerald-200 dark:border-[#22c55e]/30 flex items-center justify-between text-xs">
              <span className="text-zinc-700 dark:text-zinc-300">
                Stock Level Preview:
              </span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-[#4ade80]">
                {selectedRestockProduct.stockQty} →{' '}
                {selectedRestockProduct.stockQty + Math.max(0, Math.round(Number(restockQty) || 0))}{' '}
                pcs
              </span>
            </div>
          )}

          <div className="pt-3 border-t border-zinc-200 dark:border-[#27272a] flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRestockModalOpen(false)}
              disabled={restocking}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={restocking || !selectedRestockProduct}>
              {restocking ? t.common.saving : t.products.restockBtn}
            </Button>
          </div>
        </form>
      </Modal>

      {lightboxItems && (
        <LightboxModal
          items={lightboxItems}
          initialIndex={0}
          onClose={() => setLightboxItems(null)}
        />
      )}

      {user && (
        <PathaoDispatchModal
          open={pathaoModalOpen}
          user={user}
          prefillParcelSeed={pathaoSeed}
          onClose={() => {
            setPathaoModalOpen(false);
            setPathaoSeed(null);
          }}
          onSuccess={(result) => {
            setSelectedProductIds(new Set());
            setActionNotice(
              result.mode === 'api'
                ? `${t.pathao.dispatchSuccessPrefix} ${result.consignmentId}`
                : t.pathao.queueSuccessMsg
            );
          }}
        />
      )}
    </DashboardShell>
  );
};
