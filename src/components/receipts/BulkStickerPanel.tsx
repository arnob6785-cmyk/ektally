import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  FileDown,
  Layers,
  Loader2,
  Minus,
  Plus,
  Printer,
  Save,
  Search,
  Square,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { ReceiptPreview } from './ReceiptPreview';
import { Button, Card } from '../ui';
import {
  BulkPrintLayout,
  buildReceiptDraftFromCustomerOrder,
  expandReceiptCopies,
  findMatchingParcelForCustomer,
  getPrintPageRuleForPaperStyle,
  isStickerPaperStyle,
} from '../../lib/receiptBuilder';
import { downloadBulkReceiptsAsPdf } from '../../lib/receiptRenderer';
import { CustomerReceiptFormValues, customerReceiptSchema } from '../../lib/validators/schemas';
import {
  cn,
  formatCustomerOrderItemsSummary,
  formatMoney,
  normalizeCustomerOrderStatus,
} from '../../lib/utils';
import {
  AppMode,
  AppUser,
  Customer,
  PathaoParcel,
  ReceiptPaperStyle,
} from '../../types';
import { dbService } from '../../lib/api/db';

interface BulkStickerPanelProps {
  user: AppUser | null;
  mode: AppMode;
  activeBusinessId?: string;
  customers: Customer[];
  parcels: PathaoParcel[];
  brandBaseDraft: CustomerReceiptFormValues;
  initialCustomerIds?: string[];
  initialParcelsByCustomer?: Record<string, PathaoParcel | null | undefined>;
  onNotify?: (notice: { type: 'success' | 'error'; text: string }) => void;
}

const BULK_PAPER_OPTIONS: Array<{
  id: ReceiptPaperStyle;
  label: string;
  hint: string;
}> = [
  { id: 'sticker_2x3', label: '50×75mm (2×3")', hint: 'Standard BD thermal label' },
  { id: 'sticker_3x2', label: '75×50mm (3×2")', hint: 'Wide compact sticker' },
  { id: 'sticker_4x6', label: '4×6" Label', hint: 'Full courier shipping label' },
  { id: 'pos_thermal', label: '80mm POS', hint: '80mm thermal roll' },
  { id: 'thermal_58mm', label: '58mm Mini', hint: '58mm mini roll' },
  { id: 'a5_half', label: 'A5 Half', hint: 'A5 memo sheet' },
  { id: 'a4_clean', label: 'A4 Sheet', hint: 'Full A4 invoice' },
];

type BulkFilterTab = 'all' | 'selected' | 'booked' | 'pending';

function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export const BulkStickerPanel: React.FC<BulkStickerPanelProps> = ({
  user,
  mode,
  activeBusinessId,
  customers,
  parcels,
  brandBaseDraft,
  initialCustomerIds,
  initialParcelsByCustomer,
  onNotify,
}) => {
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>(() =>
    initialCustomerIds ? [...initialCustomerIds] : []
  );
  const [copiesByCustomerId, setCopiesByCustomerId] = useState<Record<string, number>>({});
  const [paperStyle, setPaperStyle] = useState<ReceiptPaperStyle>(() =>
    isStickerPaperStyle(brandBaseDraft.paperStyle)
      ? brandBaseDraft.paperStyle
      : 'sticker_2x3'
  );
  const [stickerMode, setStickerMode] = useState<boolean>(true);
  const [printLayout, setPrintLayout] = useState<BulkPrintLayout>('per_page');
  const [filterTab, setFilterTab] = useState<BulkFilterTab>(() =>
    initialCustomerIds && initialCustomerIds.length > 0 ? 'selected' : 'all'
  );
  const [search, setSearch] = useState('');
  const [showAllPreviews, setShowAllPreviews] = useState(false);

  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  // Sync incoming bulk selection if user navigates again with new selection
  const initialKey = (initialCustomerIds || []).join(',');
  useEffect(() => {
    if (initialCustomerIds && initialCustomerIds.length > 0) {
      setSelectedOrderIds(Array.from(new Set(initialCustomerIds)));
      setFilterTab('selected');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);

  const parcelByCustomerId = useMemo(() => {
    const map: Record<string, PathaoParcel | null> = {};
    for (const c of customers) {
      map[c.id] =
        initialParcelsByCustomer?.[c.id] ||
        findMatchingParcelForCustomer(c, parcels);
    }
    return map;
  }, [customers, parcels, initialParcelsByCustomer]);

  const selectedSet = useMemo(() => new Set(selectedOrderIds), [selectedOrderIds]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filterTab === 'selected' && !selectedSet.has(c.id)) return false;
      const parcel = parcelByCustomerId[c.id];
      const normStatus = normalizeCustomerOrderStatus(c.orderStatus);
      if (filterTab === 'booked' && !parcel?.consignmentId && normStatus !== 'sent_to_hub') {
        return false;
      }
      if (filterTab === 'pending' && normStatus !== 'pending' && Boolean(parcel?.consignmentId)) {
        return false;
      }
      if (!q) return true;
      const itemsSummary = formatCustomerOrderItemsSummary(c).toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.district || '').toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q) ||
        (c.serialNumber ? String(c.serialNumber).includes(q) : false) ||
        (parcel?.consignmentId || '').toLowerCase().includes(q) ||
        itemsSummary.includes(q)
      );
    });
  }, [customers, filterTab, selectedSet, parcelByCustomerId, search]);

  const selectedOrders = useMemo(() => {
    const byId = new Map(customers.map((c) => [c.id, c]));
    return selectedOrderIds
      .map((id) => byId.get(id))
      .filter((c): c is Customer => Boolean(c));
  }, [customers, selectedOrderIds]);

  const bulkEntries = useMemo(() => {
    return selectedOrders.map((c) => {
      const parcel = parcelByCustomerId[c.id] || null;
      const receipt = buildReceiptDraftFromCustomerOrder(c, parcel, brandBaseDraft, {
        paperStyle,
        isCourierSticker: stickerMode,
      });
      const copies = Math.max(1, Math.min(50, copiesByCustomerId[c.id] ?? 1));
      return {
        customer: c,
        parcel,
        receipt,
        copies,
      };
    });
  }, [selectedOrders, parcelByCustomerId, brandBaseDraft, paperStyle, stickerMode, copiesByCustomerId]);

  const expandedStickers = useMemo(
    () =>
      expandReceiptCopies(
        bulkEntries.map((entry) => ({ receipt: entry.receipt, copies: entry.copies }))
      ),
    [bulkEntries]
  );

  const toggleOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllFiltered = () => {
    const ids = filteredCustomers.map((c) => c.id);
    setSelectedOrderIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const clearSelection = () => {
    setSelectedOrderIds([]);
    if (filterTab === 'selected') {
      setFilterTab('all');
    }
  };

  const setCopiesForOrder = (id: string, nextCopies: number) => {
    const clamped = Math.max(1, Math.min(50, Math.round(nextCopies) || 1));
    setCopiesByCustomerId((prev) => ({ ...prev, [id]: clamped }));
  };

  const setCopiesForAllSelected = (nextCopies: number) => {
    const clamped = Math.max(1, Math.min(50, Math.round(nextCopies) || 1));
    const nextMap: Record<string, number> = { ...copiesByCustomerId };
    for (const id of selectedOrderIds) {
      nextMap[id] = clamped;
    }
    setCopiesByCustomerId(nextMap);
  };

  const canUseA4Grid =
    printLayout === 'a4_grid' &&
    paperStyle !== 'a4_clean' &&
    paperStyle !== 'dark_luxury';

  const gridConfig = useMemo(() => {
    if (paperStyle === 'sticker_2x3') {
      return { cols: 3, perPage: 9, gridClass: 'grid-cols-3 gap-3', printZoom: 0.58 };
    }
    if (paperStyle === 'sticker_3x2') {
      return { cols: 2, perPage: 8, gridClass: 'grid-cols-2 gap-3', printZoom: 0.72 };
    }
    if (paperStyle === 'sticker_4x6') {
      return { cols: 2, perPage: 2, gridClass: 'grid-cols-2 gap-3', printZoom: 0.88 };
    }
    if (paperStyle === 'thermal_58mm') {
      return { cols: 3, perPage: 6, gridClass: 'grid-cols-3 gap-3', printZoom: 0.72 };
    }
    return { cols: 2, perPage: 4, gridClass: 'grid-cols-2 gap-3', printZoom: 0.75 };
  }, [paperStyle]);

  const a4GridPages = useMemo(() => {
    if (!canUseA4Grid) return [];
    return chunkArray(expandedStickers, gridConfig.perPage);
  }, [canUseA4Grid, expandedStickers, gridConfig.perPage]);

  const handleBulkPrint = () => {
    if (expandedStickers.length === 0) {
      onNotify?.({ type: 'error', text: 'Select at least one order to print.' });
      return;
    }

    const effectiveLayout: BulkPrintLayout = canUseA4Grid ? 'a4_grid' : 'per_page';
    const pageRule = getPrintPageRuleForPaperStyle(paperStyle, effectiveLayout);
    let styleEl = document.getElementById('ektally-print-page-style') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'ektally-print-page-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = pageRule;

    document.body.classList.add('ektally-bulk-print');
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('ektally-bulk-print');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    window.requestAnimationFrame(() => {
      window.print();
      window.setTimeout(cleanup, 1500);
    });
  };

  const handleBulkDownloadPdf = async () => {
    if (expandedStickers.length === 0) {
      onNotify?.({ type: 'error', text: 'Select at least one order to export PDF.' });
      return;
    }
    setExportingPdf(true);
    setPdfProgress({ done: 0, total: expandedStickers.length });
    try {
      await downloadBulkReceiptsAsPdf(expandedStickers, {
        layout: canUseA4Grid ? 'a4_grid' : 'per_page',
        onProgress: (done, total) => setPdfProgress({ done, total }),
      });
      onNotify?.({
        type: 'success',
        text: `Downloaded combined PDF with ${expandedStickers.length} ${
          stickerMode ? 'sticker' : 'receipt'
        }${expandedStickers.length === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      onNotify?.({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate bulk PDF.',
      });
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleSaveAllToHistory = async () => {
    if (!user || bulkEntries.length === 0) return;
    setSavingAll(true);
    let savedCount = 0;
    let failedCount = 0;
    try {
      for (const entry of bulkEntries) {
        const parsed = customerReceiptSchema.safeParse(entry.receipt);
        if (!parsed.success) {
          failedCount++;
          continue;
        }
        await dbService.saveCustomerReceipt(
          user,
          parsed.data,
          undefined,
          mode,
          mode === 'business' ? activeBusinessId : 'personal_mode'
        );
        savedCount++;
      }
      if (savedCount > 0) {
        onNotify?.({
          type: 'success',
          text: `Saved ${savedCount} receipt${savedCount === 1 ? '' : 's'} to history${
            failedCount > 0 ? ` (${failedCount} skipped)` : ''
          }.`,
        });
      } else {
        onNotify?.({
          type: 'error',
          text: 'Could not save selected entries. Ensure Business Name and Customer Name are valid.',
        });
      }
    } catch (err) {
      onNotify?.({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bulk save failed.',
      });
    } finally {
      setSavingAll(false);
    }
  };

  const previewSlice = showAllPreviews ? expandedStickers : expandedStickers.slice(0, 24);
  const previewGridCols =
    paperStyle === 'a4_clean' || paperStyle === 'dark_luxury'
      ? 'grid-cols-1'
      : paperStyle === 'sticker_4x6' || paperStyle === 'a5_half'
      ? 'grid-cols-1 lg:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3';

  return (
    <div className="space-y-5">
      {/* Top Bulk Controls Card */}
      <Card className="p-4 sm:p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#4ade80]" />
              <h3 className="text-sm sm:text-base font-semibold text-zinc-100">
                Bulk Sticker &amp; Receipt Generator
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                {selectedOrders.length} orders · {expandedStickers.length} total labels
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Select customer orders, choose label size &amp; copies per parcel, then print all on thermal roll / A4 grid or download 1 combined PDF.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={bulkEntries.length === 0 || savingAll || !user}
              onClick={() => void handleSaveAllToHistory()}
            >
              {savingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5 text-[#4ade80]" />
              )}
              <span>Save All ({bulkEntries.length})</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={expandedStickers.length === 0 || exportingPdf}
              onClick={() => void handleBulkDownloadPdf()}
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5 text-[#4ade80]" />
              )}
              <span>
                {pdfProgress
                  ? `PDF ${pdfProgress.done}/${pdfProgress.total}...`
                  : `Combined PDF (${expandedStickers.length})`}
              </span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={expandedStickers.length === 0 || exportingPdf}
              onClick={handleBulkPrint}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print All ({expandedStickers.length})</span>
            </Button>
          </div>
        </div>

        {/* Sticker Format, Barcode Mode & Sheet Layout Settings */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-[#27272a]">
          <div className="lg:col-span-7 space-y-1.5">
            <span className="block text-[11px] font-medium text-zinc-400">
              Label / Paper Format (uses your Brand Studio logo, colors &amp; fonts)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {BULK_PAPER_OPTIONS.map((opt) => {
                const active = paperStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.hint}
                    onClick={() => {
                      setPaperStyle(opt.id);
                      if (isStickerPaperStyle(opt.id)) {
                        setStickerMode(true);
                      }
                    }}
                    className={cn(
                      'px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#4ade80]'
                        : 'bg-[#09090b] border-[#27272a] text-zinc-400 hover:text-zinc-100'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-start sm:items-center lg:items-start xl:items-center justify-between gap-2.5">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#09090b] border border-[#27272a] text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={stickerMode}
                onChange={(e) => setStickerMode(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 accent-[#22c55e]"
              />
              <Tag className="w-3.5 h-3.5 text-[#4ade80]" />
              <span>Courier Sticker Barcode</span>
            </label>

            <div className="inline-flex rounded-lg border border-[#27272a] bg-[#09090b] p-0.5">
              <button
                type="button"
                onClick={() => setPrintLayout('per_page')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                  printLayout === 'per_page'
                    ? 'bg-[#22c55e]/15 text-[#4ade80]'
                    : 'text-zinc-400 hover:text-zinc-100'
                )}
              >
                Thermal Roll (1/page)
              </button>
              <button
                type="button"
                disabled={paperStyle === 'a4_clean' || paperStyle === 'dark_luxury'}
                onClick={() => setPrintLayout('a4_grid')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
                  canUseA4Grid
                    ? 'bg-[#22c55e]/15 text-[#4ade80]'
                    : 'text-zinc-400 hover:text-zinc-100'
                )}
              >
                A4 Sheet Grid
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Split Layout: Left Order Selector & Queue, Right Live Multi-Sticker Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start no-print">
        {/* Left: Order Selection & Copy Quantities */}
        <Card className="xl:col-span-5 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 font-mono">
              Select Orders ({selectedOrders.length}/{customers.length})
            </h4>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={selectAllFiltered}
                disabled={filteredCustomers.length === 0}
                className="px-2 py-1 rounded border border-[#27272a] bg-[#09090b] text-[11px] text-[#4ade80] hover:border-[#22c55e]/50 disabled:opacity-40 cursor-pointer"
              >
                + Select Shown ({filteredCustomers.length})
              </button>
              {selectedOrders.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="px-2 py-1 rounded border border-[#27272a] bg-[#09090b] text-[11px] text-zinc-400 hover:text-red-400 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SL #, name, phone, Pathao CN, product..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#09090b] text-zinc-100 border border-[#27272a] rounded-lg placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'selected', label: `Queued (${selectedOrders.length})` },
                  { id: 'booked', label: 'Booked / CN' },
                  { id: 'pending', label: 'Pending' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={cn(
                    'px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer border',
                    filterTab === tab.id
                      ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#4ade80]'
                      : 'bg-[#09090b] border-[#27272a] text-zinc-400 hover:text-zinc-200'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {selectedOrders.length > 0 && (
              <div className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                <span>All copies:</span>
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCopiesForAllSelected(n)}
                    className="px-1.5 py-0.5 rounded border border-[#27272a] bg-[#09090b] hover:text-[#4ade80] font-mono cursor-pointer"
                  >
                    {n}×
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="max-h-[540px] overflow-y-auto divide-y divide-[#27272a] border border-[#27272a] rounded-lg bg-[#09090b]">
            {filteredCustomers.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                {customers.length === 0
                  ? 'No business customer orders found yet. Add orders on the Customers page first.'
                  : 'No orders match this search/filter.'}
              </div>
            ) : (
              filteredCustomers.map((c) => {
                const isSelected = selectedSet.has(c.id);
                const parcel = parcelByCustomerId[c.id];
                const copies = copiesByCustomerId[c.id] ?? 1;
                const itemText = formatCustomerOrderItemsSummary(c);
                const codVal = Number(c.amountToCollect ?? c.totalSpent ?? 0);

                return (
                  <div
                    key={c.id}
                    className={cn(
                      'p-2.5 flex items-start gap-2.5 transition-colors',
                      isSelected ? 'bg-[#22c55e]/8' : 'hover:bg-[#121214]'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleOrder(c.id)}
                      aria-label={`Select order ${c.serialNumber || c.name}`}
                      className="mt-0.5 text-zinc-400 hover:text-[#4ade80] cursor-pointer shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#4ade80]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <div
                      onClick={() => toggleOrder(c.id)}
                      className="flex-1 min-w-0 cursor-pointer space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-100 truncate">
                          {c.serialNumber ? `#${c.serialNumber} · ` : ''}
                          {c.name}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-[#4ade80] tabular-nums shrink-0">
                          {formatMoney(codVal, 'BDT')}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-zinc-400 truncate">
                        {c.phone} · {c.district || 'Dhaka'}
                        {parcel?.consignmentId ? ` · CN: ${parcel.consignmentId}` : ''}
                      </p>
                      {itemText && (
                        <p className="text-[11px] text-zinc-400 truncate">{itemText}</p>
                      )}
                    </div>

                    {isSelected && (
                      <div className="flex items-center gap-1 shrink-0 bg-[#121214] border border-[#27272a] rounded-md px-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => setCopiesForOrder(c.id, copies - 1)}
                          aria-label="Decrease sticker copies"
                          className="p-0.5 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-[11px] font-mono font-semibold text-zinc-100 min-w-[20px] text-center">
                          {copies}×
                        </span>
                        <button
                          type="button"
                          onClick={() => setCopiesForOrder(c.id, copies + 1)}
                          aria-label="Increase sticker copies"
                          className="p-0.5 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleOrder(c.id)}
                          aria-label="Remove from queue"
                          className="p-0.5 text-zinc-500 hover:text-red-400 cursor-pointer ml-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Right: Multi-Sticker Preview Sheet */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="text-xs text-zinc-400 flex items-center gap-2">
              <Truck className="w-3.5 h-3.5 text-[#4ade80]" />
              <span>
                Batch Preview ({expandedStickers.length}{' '}
                {stickerMode ? 'stickers' : 'receipts'})
              </span>
              {canUseA4Grid && expandedStickers.length > 0 && (
                <span className="font-mono text-[11px] text-[#4ade80]">
                  · {a4GridPages.length} A4 sheet{a4GridPages.length === 1 ? '' : 's'} ({gridConfig.perPage}/page)
                </span>
              )}
            </div>
            {expandedStickers.length > 24 && (
              <button
                type="button"
                onClick={() => setShowAllPreviews((prev) => !prev)}
                className="text-xs text-[#4ade80] hover:underline cursor-pointer"
              >
                {showAllPreviews
                  ? 'Show first 24 previews'
                  : `Show all ${expandedStickers.length} previews`}
              </button>
            )}
          </div>

          <div className="p-3 sm:p-4 bg-[#121214] border border-[#27272a] rounded-xl min-h-[360px]">
            {expandedStickers.length === 0 ? (
              <div className="h-[320px] flex flex-col items-center justify-center text-center px-4">
                <Layers className="w-9 h-9 text-zinc-600 mb-3" />
                <p className="text-sm font-medium text-zinc-200">
                  No orders queued for bulk sticker printing yet
                </p>
                <p className="text-xs text-zinc-400 mt-1 max-w-md">
                  Check one or more orders on the left (or select checkboxes on the Customers page and click Bulk Stickers) to generate printable barcodes, Pathao IDs, and COD labels at once.
                </p>
              </div>
            ) : (
              <div className={cn('grid gap-4 items-start', previewGridCols)}>
                {previewSlice.map((item, idx) => (
                  <div
                    key={`${item.receiptNumber}-${idx}`}
                    className="space-y-1.5 flex flex-col items-center"
                  >
                    <div className="w-full flex items-center justify-between text-[10px] font-mono text-zinc-400 px-1">
                      <span>
                        #{idx + 1} · {item.receiptNumber}
                      </span>
                      <span className="truncate max-w-[160px]">
                        {item.customerName}
                      </span>
                    </div>
                    <ReceiptPreview
                      receipt={item}
                      domId={null}
                      className="!shadow-md"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Portal-Mounted Print Container for Multi-Page Native Browser Printing */}
      {typeof document !== 'undefined' &&
        expandedStickers.length > 0 &&
        createPortal(
          <div id="bulk-printable-receipts" aria-hidden="true">
            {canUseA4Grid
              ? a4GridPages.map((pageItems, pageIdx) => (
                  <div
                    key={`grid-page-${pageIdx}`}
                    className={cn(
                      'bulk-print-page grid items-start justify-items-center',
                      gridConfig.gridClass
                    )}
                  >
                    {pageItems.map((item, itemIdx) => (
                      <div
                        key={`grid-cell-${pageIdx}-${itemIdx}`}
                        className="bulk-print-grid-cell w-full flex justify-center"
                        style={{ zoom: gridConfig.printZoom }}
                      >
                        <ReceiptPreview receipt={item} domId={null} />
                      </div>
                    ))}
                  </div>
                ))
              : expandedStickers.map((item, idx) => (
                  <div
                    key={`print-page-${idx}-${item.receiptNumber}`}
                    className="bulk-print-page flex justify-center"
                  >
                    <ReceiptPreview receipt={item} domId={null} />
                  </div>
                ))}
          </div>,
          document.body
        )}
    </div>
  );
};
