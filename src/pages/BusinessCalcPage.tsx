import React, { useMemo, useState } from 'react';
import {
  Calculator,
  CheckSquare,
  Package,
  RotateCcw,
  Search,
  Square,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../context/LanguageContext';
import { useMode } from '../context/ModeContext';
import {
  useBusinessPartners,
  useCustomers,
  useExpenseCategories,
  useExpenses,
  useProducts,
  useSettings,
} from '../hooks/useBusinessData';
import {
  CalcDeliveryMode,
  CalcIncomePool,
  calculateBusinessSimulation,
  calculateItemProfitAnalysis,
  calculateSingleItemLedgerSimulation,
} from '../lib/businessCalc';
import {
  cn,
  formatMoney,
  resolveCategoryLabel,
  resolveExpenseMode,
} from '../lib/utils';
import { DashboardShell } from '../components/layout/DashboardShell';
import { Button, Card, Input } from '../components/ui';

type CalcTab = 'business' | 'item';
type ItemSubTab = 'ledger' | 'batch';

function formatSignedBdt(val: number): string {
  return `${val < 0 ? '-' : ''}${formatMoney(Math.abs(val), 'BDT')}`;
}

export const BusinessCalcPage: React.FC = () => {
  const { user, isAuthorized } = useAuth();
  const { t } = useLanguage();
  const { activeBusiness, matchesBusiness } = useMode();
  const { settings } = useSettings(user, isAuthorized);
  const { customers } = useCustomers(user, isAuthorized);
  const { expenses } = useExpenses(user, isAuthorized);
  const { partners } = useBusinessPartners(user, isAuthorized);
  const { products } = useProducts(user, isAuthorized);
  const { allCategories, categoryLabels } = useExpenseCategories(
    user,
    isAuthorized,
    'business'
  );

  const [activeTab, setActiveTab] = useState<CalcTab>('business');

  // Business P&L Simulator state
  const [incomeSource, setIncomeSource] = useState<CalcIncomePool>('revenue_plus_invest');
  const [deliveryMode, setDeliveryMode] = useState<CalcDeliveryMode>('exclude');
  const [usePaidExpensesOnly, setUsePaidExpensesOnly] = useState(false);
  const [excludedCategories, setExcludedCategories] = useState<string[]>([]);
  const [excludedExpenseIds, setExcludedExpenseIds] = useState<string[]>([]);
  const [expenseSearch, setExpenseSearch] = useState('');

  // Item Profit Analyzer & Live Item Ledger state
  const [itemSubTab, setItemSubTab] = useState<ItemSubTab>('ledger');
  const [ledgerProductId, setLedgerProductId] = useState('');
  const [ledgerDeliveryMode, setLedgerDeliveryMode] = useState<CalcDeliveryMode>('exclude');
  const [ledgerIncludeCogs, setLedgerIncludeCogs] = useState(true);
  const [ledgerPaidOnly, setLedgerPaidOnly] = useState(false);
  const [ledgerExcludedCategories, setLedgerExcludedCategories] = useState<string[]>([]);
  const [ledgerExcludedExpenseIds, setLedgerExcludedExpenseIds] = useState<string[]>([]);
  const [ledgerExpenseSearch, setLedgerExpenseSearch] = useState('');

  const [selectedProductId, setSelectedProductId] = useState('');
  const [itemName, setItemName] = useState('Custom Product');
  const [itemQty, setItemQty] = useState(50);
  const [sellingPrice, setSellingPrice] = useState(1250);
  const [purchaseCost, setPurchaseCost] = useState(650);
  const [deliveryPerOrder, setDeliveryPerOrder] = useState(70);
  const [adCostPerOrder, setAdCostPerOrder] = useState(120);
  const [packagingPerUnit, setPackagingPerUnit] = useState(20);
  const [returnRatePercent, setReturnRatePercent] = useState(8);
  const [additionalFixedCost, setAdditionalFixedCost] = useState(0);

  const businessCustomers = useMemo(
    () => customers.filter((c) => matchesBusiness(c.businessId)),
    [customers, matchesBusiness]
  );

  const businessExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          resolveExpenseMode(e, allCategories) === 'business' &&
          matchesBusiness(e.businessId)
      ),
    [expenses, allCategories, matchesBusiness]
  );

  const businessPartners = useMemo(
    () => partners.filter((p) => matchesBusiness(p.businessId)),
    [partners, matchesBusiness]
  );

  const businessProducts = useMemo(
    () => products.filter((p) => matchesBusiness(p.businessId)),
    [products, matchesBusiness]
  );

  const activeLedgerProduct = useMemo(
    () =>
      businessProducts.find((p) => p.id === ledgerProductId) ||
      businessProducts[0] ||
      null,
    [businessProducts, ledgerProductId]
  );

  const usdRate = settings?.usdToBdtRate ?? 120;

  const simulation = useMemo(
    () =>
      calculateBusinessSimulation({
        customers: businessCustomers,
        expenses: businessExpenses,
        partners: businessPartners,
        usdToBdtRate: usdRate,
        incomeSource,
        deliveryMode,
        excludedCategoryKeys: excludedCategories,
        excludedExpenseIds,
        usePaidExpensesOnly,
      }),
    [
      businessCustomers,
      businessExpenses,
      businessPartners,
      usdRate,
      incomeSource,
      deliveryMode,
      excludedCategories,
      excludedExpenseIds,
      usePaidExpensesOnly,
    ]
  );

  const itemLedger = useMemo(() => {
    if (!activeLedgerProduct) return null;
    return calculateSingleItemLedgerSimulation({
      product: activeLedgerProduct,
      customers: businessCustomers,
      expenses: businessExpenses,
      deliveryMode: ledgerDeliveryMode,
      includeProductPurchaseCogs: ledgerIncludeCogs,
      excludedCategoryKeys: ledgerExcludedCategories,
      excludedExpenseIds: ledgerExcludedExpenseIds,
      usePaidExpensesOnly: ledgerPaidOnly,
      usdToBdtRate: usdRate,
    });
  }, [
    activeLedgerProduct,
    businessCustomers,
    businessExpenses,
    ledgerDeliveryMode,
    ledgerIncludeCogs,
    ledgerExcludedCategories,
    ledgerExcludedExpenseIds,
    ledgerPaidOnly,
    usdRate,
  ]);

  const itemAnalysis = useMemo(
    () =>
      calculateItemProfitAnalysis({
        sellingPrice,
        purchaseCost,
        quantity: itemQty,
        deliveryChargePerOrder: deliveryPerOrder,
        adCostPerOrder,
        packagingCostPerUnit: packagingPerUnit,
        returnRatePercent,
        additionalFixedCost,
      }),
    [
      sellingPrice,
      purchaseCost,
      itemQty,
      deliveryPerOrder,
      adCostPerOrder,
      packagingPerUnit,
      returnRatePercent,
      additionalFixedCost,
    ]
  );

  const visibleExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase();
    return businessExpenses.filter((e) => {
      if (!q) return true;
      const catLabel = resolveCategoryLabel(e.category, categoryLabels).toLowerCase();
      return (
        e.title.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        e.date.includes(q)
      );
    });
  }, [businessExpenses, expenseSearch, categoryLabels]);

  const visibleLedgerExpenses = useMemo(() => {
    const q = ledgerExpenseSearch.trim().toLowerCase();
    return businessExpenses.filter((e) => {
      if (!q) return true;
      const catLabel = resolveCategoryLabel(e.category, categoryLabels).toLowerCase();
      return (
        e.title.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        e.date.includes(q)
      );
    });
  }, [businessExpenses, ledgerExpenseSearch, categoryLabels]);

  const toggleCategory = (catKey: string) => {
    setExcludedCategories((prev) =>
      prev.includes(catKey) ? prev.filter((k) => k !== catKey) : [...prev, catKey]
    );
  };

  const toggleExpenseId = (expId: string) => {
    setExcludedExpenseIds((prev) =>
      prev.includes(expId) ? prev.filter((id) => id !== expId) : [...prev, expId]
    );
  };

  const toggleLedgerCategory = (catKey: string) => {
    setLedgerExcludedCategories((prev) =>
      prev.includes(catKey) ? prev.filter((k) => k !== catKey) : [...prev, catKey]
    );
  };

  const toggleLedgerExpenseId = (expId: string) => {
    setLedgerExcludedExpenseIds((prev) =>
      prev.includes(expId) ? prev.filter((id) => id !== expId) : [...prev, expId]
    );
  };

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    if (prodId) setLedgerProductId(prodId);
    if (!prodId) return;
    const found = businessProducts.find((p) => p.id === prodId);
    if (!found) return;
    setItemName(found.name);
    setSellingPrice(Math.round(found.sellingPrice || 0));
    setPurchaseCost(Math.round(found.purchaseCost || 0));
    if (found.stockQty > 0) {
      setItemQty(Math.min(500, found.stockQty));
    }
  };

  const handleResetSimulation = () => {
    setIncomeSource('revenue_plus_invest');
    setDeliveryMode('exclude');
    setUsePaidExpensesOnly(false);
    setExcludedCategories([]);
    setExcludedExpenseIds([]);
    setExpenseSearch('');
  };

  const handleResetItemLedger = () => {
    setLedgerDeliveryMode('exclude');
    setLedgerIncludeCogs(true);
    setLedgerPaidOnly(false);
    setLedgerExcludedCategories([]);
    setLedgerExcludedExpenseIds([]);
    setLedgerExpenseSearch('');
  };

  return (
    <DashboardShell
      businessName={activeBusiness?.name || settings?.businessName || 'EkTally'}
      headerAction={
        activeTab === 'business' ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleResetSimulation}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filters</span>
          </Button>
        ) : itemSubTab === 'ledger' ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleResetItemLedger}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Item Filters</span>
          </Button>
        ) : undefined
      }
    >
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6">
        {/* Top Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-100">
              {t.nav.calculator}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Simulate full business profit/loss, pool expenses against revenue or investment, or model unit profit by quantity.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Calculator modes"
            className="inline-flex p-1 rounded-lg bg-zinc-100 dark:bg-[#121214] border border-zinc-200 dark:border-[#27272a] w-full sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'business'}
              onClick={() => setActiveTab('business')}
              className={cn(
                'flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap',
                activeTab === 'business'
                  ? 'bg-[#22c55e] text-zinc-950 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              )}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Business P&amp;L Simulator</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'item'}
              onClick={() => setActiveTab('item')}
              className={cn(
                'flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap',
                activeTab === 'item'
                  ? 'bg-[#22c55e] text-zinc-950 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              )}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Item &amp; Qty Profit</span>
            </button>
          </div>
        </div>

        {activeTab === 'business' ? (
          <div className="space-y-5">
            {/* Live Simulation KPI Summary */}
            <section
              aria-label="Simulation Results"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
            >
              <Card className="p-4">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Adjusted Revenue
                </p>
                <p
                  className={cn(
                    'text-xl sm:text-2xl font-semibold font-mono tabular-nums mt-1.5',
                    simulation.adjustedRevenue >= 0
                      ? 'text-emerald-600 dark:text-[#4ade80]'
                      : 'text-red-600 dark:text-red-400'
                  )}
                >
                  {formatSignedBdt(simulation.adjustedRevenue)}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                  Net {formatSignedBdt(simulation.productRevenueNet)} · Delivery{' '}
                  {simulation.deliveryAdjustment >= 0 ? '+' : ''}
                  {formatSignedBdt(simulation.deliveryAdjustment)}
                </p>
              </Card>

              <Card className="p-4">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Partner Capital (Paid)
                </p>
                <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
                  {formatSignedBdt(simulation.investedPaidTotal)}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                  Committed {formatSignedBdt(simulation.investedTotal)} · Due{' '}
                  {formatSignedBdt(simulation.investedDueTotal)}
                </p>
              </Card>

              <Card className="p-4">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Active Expenses ({simulation.activeExpenseCount})
                </p>
                <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1.5">
                  {formatSignedBdt(simulation.activeExpenseTotal)}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                  Excluded {simulation.excludedExpenseCount} ({formatSignedBdt(simulation.excludedExpenseTotal)})
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    Calculated Result
                  </p>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold uppercase',
                      simulation.netResult > 0
                        ? 'bg-emerald-50 dark:bg-[#22c55e]/15 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]'
                        : simulation.netResult < 0
                        ? 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
                        : 'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                    )}
                  >
                    {simulation.netResult > 0 ? (
                      <>
                        <TrendingUp className="w-3 h-3" />
                        Profit
                      </>
                    ) : simulation.netResult < 0 ? (
                      <>
                        <TrendingDown className="w-3 h-3" />
                        Loss
                      </>
                    ) : (
                      'Even'
                    )}
                  </span>
                </div>
                <p
                  className={cn(
                    'text-xl sm:text-2xl font-semibold font-mono tabular-nums mt-1.5',
                    simulation.netResult >= 0
                      ? 'text-emerald-600 dark:text-[#4ade80]'
                      : 'text-red-600 dark:text-red-400'
                  )}
                >
                  {formatSignedBdt(simulation.netResult)}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                  Operating P&amp;L {formatSignedBdt(simulation.operatingProfitLoss)} · ROI{' '}
                  {simulation.roiOnInvestPercent}%
                </p>
              </Card>
            </section>

            {/* Formula Controls */}
            <Card className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-6 space-y-1.5">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Income / Capital Formula (Subtract Expenses From Pool)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {(
                      [
                        { id: 'revenue_plus_invest', label: 'Rev + Invest' },
                        { id: 'revenue_only', label: 'Revenue Only' },
                        { id: 'invest_only', label: 'Invest Only' },
                        { id: 'invest_minus_revenue', label: 'Invest − Rev' },
                        { id: 'revenue_minus_invest', label: 'Rev − Invest' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setIncomeSource(opt.id)}
                        className={cn(
                          'px-2 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer text-center whitespace-nowrap',
                          incomeSource === opt.id
                            ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                            : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-3 space-y-1.5">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Delivery Charges vs Revenue
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'exclude', label: 'Exclude' },
                        { id: 'add', label: 'Add (+)' },
                        { id: 'subtract', label: 'Sub (−)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDeliveryMode(opt.id)}
                        className={cn(
                          'px-2 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer text-center',
                          deliveryMode === opt.id
                            ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                            : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-3 space-y-1.5">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Expense Calculation Basis
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setUsePaidExpensesOnly(false)}
                      className={cn(
                        'px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer',
                        !usePaidExpensesOnly
                          ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                          : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                      )}
                    >
                      Total Billed
                    </button>
                    <button
                      type="button"
                      onClick={() => setUsePaidExpensesOnly(true)}
                      className={cn(
                        'px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer',
                        usePaidExpensesOnly
                          ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                          : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                      )}
                    >
                      Paid Cash Only
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-200 dark:border-[#27272a] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    Pool Balance ={' '}
                    <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                      {formatSignedBdt(simulation.incomePoolTotal)}
                    </strong>{' '}
                    − Active Expenses{' '}
                    <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                      {formatSignedBdt(simulation.activeExpenseTotal)}
                    </strong>
                  </span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]">
                    Invest − Rev: {formatSignedBdt(simulation.investMinusRevenue)} · Rev − Invest:{' '}
                    {formatSignedBdt(simulation.revenueMinusInvest)}
                  </span>
                  {simulation.returnDeliveryLoss > 0 && (
                    <span>
                      Return Loss Deducted: -{formatMoney(simulation.returnDeliveryLoss, 'BDT')}
                    </span>
                  )}
                </div>
                <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  = {formatSignedBdt(simulation.netResult)}
                </span>
              </div>
            </Card>

            {/* Category & Specific Expense Exclusions */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Category Breakdown */}
              <Card className="lg:col-span-5 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Expense Categories
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Uncheck categories to exclude them from calculation.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExcludedCategories(simulation.categoryBreakdown.map((c) => c.category))
                      }
                      className="px-2 py-1 text-[11px] rounded border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      Exclude All
                    </button>
                    <button
                      type="button"
                      onClick={() => setExcludedCategories([])}
                      className="px-2 py-1 text-[11px] rounded border border-zinc-200 dark:border-[#27272a] text-emerald-700 dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-[#22c55e]/10 cursor-pointer"
                    >
                      Include All
                    </button>
                  </div>
                </div>

                {simulation.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 py-6 text-center">
                    No business expenses recorded for this workspace yet.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-lg max-h-[380px] overflow-y-auto">
                    {simulation.categoryBreakdown.map((cat) => {
                      const excluded = cat.isExcluded;
                      return (
                        <button
                          key={cat.category}
                          type="button"
                          onClick={() => toggleCategory(cat.category)}
                          className={cn(
                            'w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer',
                            excluded
                              ? 'bg-zinc-100/70 dark:bg-[#09090b]/60 opacity-60'
                              : 'hover:bg-zinc-50 dark:hover:bg-[#09090b]'
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {excluded ? (
                              <Square className="w-4 h-4 text-zinc-400 shrink-0" />
                            ) : (
                              <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                            )}
                            <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                              {resolveCategoryLabel(cat.category, categoryLabels)}
                            </span>
                            <span className="text-[11px] font-mono text-zinc-500">
                              ({cat.count})
                            </span>
                          </span>
                          <span
                            className={cn(
                              'font-mono tabular-nums font-semibold shrink-0',
                              excluded
                                ? 'line-through text-zinc-400'
                                : 'text-zinc-900 dark:text-zinc-100'
                            )}
                          >
                            {formatMoney(cat.totalAmount, 'BDT')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* Individual Expense Exclusions */}
              <Card className="lg:col-span-7 p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Specific Expense Entries ({visibleExpenses.length})
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Exclude individual expenses one by one to isolate one-off costs.
                    </p>
                  </div>
                  {excludedExpenseIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExcludedExpenseIds([])}
                      className="px-2.5 py-1 text-[11px] rounded border border-zinc-200 dark:border-[#27272a] text-emerald-700 dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-[#22c55e]/10 cursor-pointer self-start sm:self-auto"
                    >
                      Clear {excludedExpenseIds.length} excluded
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={expenseSearch}
                    onChange={(e) => setExpenseSearch(e.target.value)}
                    placeholder="Search expense title, category, description, or date..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                {visibleExpenses.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
                    No matching expense records.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-lg max-h-[340px] overflow-y-auto">
                    {visibleExpenses.map((exp) => {
                      const catExcluded = excludedCategories.includes(exp.category);
                      const rowExcluded = excludedExpenseIds.includes(exp.id) || catExcluded;
                      return (
                        <button
                          key={exp.id}
                          type="button"
                          disabled={catExcluded}
                          onClick={() => toggleExpenseId(exp.id)}
                          className={cn(
                            'w-full px-3 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors',
                            catExcluded ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                            rowExcluded
                              ? 'bg-zinc-100/70 dark:bg-[#09090b]/60 opacity-65'
                              : 'hover:bg-zinc-50 dark:hover:bg-[#09090b]'
                          )}
                        >
                          <span className="flex items-start gap-2.5 min-w-0">
                            {rowExcluded ? (
                              <Square className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
                            ) : (
                              <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0 mt-0.5" />
                            )}
                            <span className="min-w-0">
                              <span className="block font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                {exp.title}
                              </span>
                              <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                                {exp.date} · {resolveCategoryLabel(exp.category, categoryLabels)}
                              </span>
                            </span>
                          </span>
                          <span
                            className={cn(
                              'font-mono tabular-nums font-semibold shrink-0',
                              rowExcluded
                                ? 'line-through text-zinc-400'
                                : 'text-zinc-900 dark:text-zinc-100'
                            )}
                          >
                            {formatMoney(exp.amount, exp.currency)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
        ) : (
          /* TAB 2: ITEM-SPECIFIC LEDGER P&L + WHAT-IF BATCH PLANNER */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-lg bg-zinc-100 dark:bg-[#121214] border border-zinc-200 dark:border-[#27272a]">
                <button
                  type="button"
                  onClick={() => setItemSubTab('ledger')}
                  className={cn(
                    'px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    itemSubTab === 'ledger'
                      ? 'bg-[#22c55e] text-zinc-950 font-semibold'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  )}
                >
                  Real Item Revenue &amp; P&amp;L
                </button>
                <button
                  type="button"
                  onClick={() => setItemSubTab('batch')}
                  className={cn(
                    'px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    itemSubTab === 'batch'
                      ? 'bg-[#22c55e] text-zinc-950 font-semibold'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  )}
                >
                  What-If Batch Qty Planner
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {itemSubTab === 'ledger'
                  ? 'Select an inventory item to compute its actual order revenue, unit COGS, and subtract selected business expenses.'
                  : 'Simulate unit margins and break-even quantity for hypothetical or upcoming stock batches.'}
              </p>
            </div>

            {itemSubTab === 'ledger' ? (
              businessProducts.length === 0 || !activeLedgerProduct || !itemLedger ? (
                <Card className="p-8 text-center space-y-2">
                  <Package className="w-8 h-8 text-zinc-400 mx-auto" />
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    No Inventory Items Available Yet
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Add products in Inventory to inspect item-level revenue, profit/loss, and expense deductions.
                  </p>
                </Card>
              ) : (
                <div className="space-y-5">
                  {/* Item Selector & Item Formula Controls */}
                  <Card className="p-4 sm:p-5 space-y-4">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                      <div className="lg:col-span-5 space-y-1.5">
                        <label
                          htmlFor="calc-ledger-product-select"
                          className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                        >
                          Select Item (Inventory Product)
                        </label>
                        <select
                          id="calc-ledger-product-select"
                          value={activeLedgerProduct.id}
                          onChange={(e) => {
                            setLedgerProductId(e.target.value);
                            setSelectedProductId(e.target.value);
                          }}
                          className="w-full px-3 py-2 text-sm bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                        >
                          {businessProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sku}) — Cost ৳{p.purchaseCost} / Sell ৳{p.sellingPrice}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="lg:col-span-4 space-y-1.5">
                        <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Delivery Charges vs Item Revenue
                        </p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'exclude', label: 'Exclude' },
                              { id: 'add', label: 'Add (+)' },
                              { id: 'subtract', label: 'Sub (−)' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setLedgerDeliveryMode(opt.id)}
                              className={cn(
                                'px-2 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer text-center',
                                ledgerDeliveryMode === opt.id
                                  ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                                  : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="lg:col-span-3 space-y-1.5">
                        <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Expense Basis
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLedgerPaidOnly(false)}
                            className={cn(
                              'px-2 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer',
                              !ledgerPaidOnly
                                ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                                : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                            )}
                          >
                            Total Billed
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerPaidOnly(true)}
                            className={cn(
                              'px-2 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer',
                              ledgerPaidOnly
                                ? 'bg-[#22c55e] text-zinc-950 border-[#22c55e] font-semibold'
                                : 'bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#27272a] hover:bg-zinc-100 dark:hover:bg-[#18181b]'
                            )}
                          >
                            Paid Cash Only
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-200 dark:border-[#27272a] flex flex-wrap items-center justify-between gap-3 text-xs">
                      <label className="inline-flex items-center gap-2 text-zinc-800 dark:text-zinc-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={ledgerIncludeCogs}
                          onChange={(e) => setLedgerIncludeCogs(e.target.checked)}
                          className="w-4 h-4 rounded border-zinc-300 dark:border-[#27272a] accent-[#22c55e]"
                        />
                        <span>
                          Subtract Purchase COGS ({itemLedger.unitsSold} pcs ×{' '}
                          {formatMoney(activeLedgerProduct.purchaseCost, 'BDT')} ={' '}
                          <strong className="font-mono">
                            {formatMoney(itemLedger.itemCogsCost, 'BDT')}
                          </strong>
                          )
                        </span>
                      </label>
                      {itemLedger.linkedProductExpensesTotal > 0 && (
                        <span className="text-[11px] text-amber-700 dark:text-amber-300">
                          Note: {formatMoney(itemLedger.linkedProductExpensesTotal, 'BDT')} in Stock/Restock expenses already tagged to this item.
                        </span>
                      )}
                    </div>
                  </Card>

                  {/* Single Item KPI Summary */}
                  <section
                    aria-label="Single Item P&L Results"
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
                  >
                    <Card className="p-4">
                      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Item Revenue (Adjusted)
                      </p>
                      <p
                        className={cn(
                          'text-xl sm:text-2xl font-semibold font-mono tabular-nums mt-1.5',
                          itemLedger.adjustedRevenue >= 0
                            ? 'text-emerald-600 dark:text-[#4ade80]'
                            : 'text-red-600 dark:text-red-400'
                        )}
                      >
                        {formatSignedBdt(itemLedger.adjustedRevenue)}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                        Net {formatSignedBdt(itemLedger.productRevenueNet)} · Return Loss{' '}
                        {itemLedger.returnDeliveryLoss > 0
                          ? `-${formatMoney(itemLedger.returnDeliveryLoss, 'BDT')}`
                          : '৳0'}
                      </p>
                    </Card>

                    <Card className="p-4">
                      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Item Units &amp; Orders
                      </p>
                      <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
                        {itemLedger.unitsSold.toLocaleString('en-BD')} pcs sold
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                        {itemLedger.ordersCount} orders · {itemLedger.unitsReturned} returned
                      </p>
                    </Card>

                    <Card className="p-4">
                      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Item COGS + Selected Expenses
                      </p>
                      <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1.5">
                        {formatSignedBdt(itemLedger.itemCogsCost + itemLedger.activeExpenseTotal)}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                        COGS {formatMoney(itemLedger.itemCogsCost, 'BDT')} + Exp{' '}
                        {formatMoney(itemLedger.activeExpenseTotal, 'BDT')} ({itemLedger.activeExpenseCount})
                      </p>
                    </Card>

                    <Card className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                          Item Net Profit / Loss
                        </p>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold uppercase',
                            itemLedger.netProfitLoss > 0
                              ? 'bg-emerald-50 dark:bg-[#22c55e]/15 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]'
                              : itemLedger.netProfitLoss < 0
                              ? 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
                              : 'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                          )}
                        >
                          {itemLedger.netProfitLoss > 0
                            ? 'Profit'
                            : itemLedger.netProfitLoss < 0
                            ? 'Loss'
                            : 'Even'}
                        </span>
                      </div>
                      <p
                        className={cn(
                          'text-xl sm:text-2xl font-semibold font-mono tabular-nums mt-1.5',
                          itemLedger.netProfitLoss >= 0
                            ? 'text-emerald-600 dark:text-[#4ade80]'
                            : 'text-red-600 dark:text-red-400'
                        )}
                      >
                        {formatSignedBdt(itemLedger.netProfitLoss)}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-1">
                        Margin {itemLedger.profitMarginPercent}% · Gross Value{' '}
                        {formatMoney(itemLedger.grossItemSales, 'BDT')}
                      </p>
                    </Card>
                  </section>

                  {/* Expense Subtraction Controls for Selected Item */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Quick Expense Scope for &ldquo;{activeLedgerProduct.name}&rdquo;:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLedgerExcludedCategories([]);
                          setLedgerExcludedExpenseIds(
                            businessExpenses.map((e) => e.id)
                          );
                        }}
                        className="px-2.5 py-1 text-[11px] rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#18181b] cursor-pointer"
                      >
                        None (COGS Only)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLedgerExcludedCategories([]);
                          setLedgerExcludedExpenseIds(
                            businessExpenses
                              .filter((e) => e.sourceProductId !== activeLedgerProduct.id)
                              .map((e) => e.id)
                          );
                        }}
                        className="px-2.5 py-1 text-[11px] rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-500/10 cursor-pointer"
                      >
                        Linked Item Expenses Only
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLedgerExcludedCategories([]);
                          setLedgerExcludedExpenseIds([]);
                        }}
                        className="px-2.5 py-1 text-[11px] rounded-lg border border-emerald-200 dark:border-[#22c55e]/30 bg-emerald-50 dark:bg-[#22c55e]/10 text-emerald-700 dark:text-[#4ade80] hover:bg-emerald-100 dark:hover:bg-[#22c55e]/20 cursor-pointer"
                      >
                        All Business Expenses
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <Card className="lg:col-span-5 p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            Expense Categories
                          </h3>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Include or exclude categories subtracted from this item.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setLedgerExcludedCategories(
                                itemLedger.categoryBreakdown.map((c) => c.category)
                              )
                            }
                            className="px-2 py-1 text-[11px] rounded border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            Exclude All
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerExcludedCategories([])}
                            className="px-2 py-1 text-[11px] rounded border border-zinc-200 dark:border-[#27272a] text-emerald-700 dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-[#22c55e]/10 cursor-pointer"
                          >
                            Include All
                          </button>
                        </div>
                      </div>

                      {itemLedger.categoryBreakdown.length === 0 ? (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 py-6 text-center">
                          No business expenses recorded yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-lg max-h-[340px] overflow-y-auto">
                          {itemLedger.categoryBreakdown.map((cat) => {
                            const excluded = cat.isExcluded;
                            return (
                              <button
                                key={cat.category}
                                type="button"
                                onClick={() => toggleLedgerCategory(cat.category)}
                                className={cn(
                                  'w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer',
                                  excluded
                                    ? 'bg-zinc-100/70 dark:bg-[#09090b]/60 opacity-60'
                                    : 'hover:bg-zinc-50 dark:hover:bg-[#09090b]'
                                )}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  {excluded ? (
                                    <Square className="w-4 h-4 text-zinc-400 shrink-0" />
                                  ) : (
                                    <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0" />
                                  )}
                                  <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                                    {resolveCategoryLabel(cat.category, categoryLabels)}
                                  </span>
                                  <span className="text-[11px] font-mono text-zinc-500">
                                    ({cat.count})
                                  </span>
                                </span>
                                <span
                                  className={cn(
                                    'font-mono tabular-nums font-semibold shrink-0',
                                    excluded
                                      ? 'line-through text-zinc-400'
                                      : 'text-zinc-900 dark:text-zinc-100'
                                  )}
                                >
                                  {formatMoney(cat.totalAmount, 'BDT')}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </Card>

                    <Card className="lg:col-span-7 p-4 sm:p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            Specific Expenses to Subtract ({visibleLedgerExpenses.length})
                          </h3>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Pick individual ad spends, packaging, or stock costs to subtract from {activeLedgerProduct.name}.
                          </p>
                        </div>
                        {ledgerExcludedExpenseIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setLedgerExcludedExpenseIds([])}
                            className="px-2.5 py-1 text-[11px] rounded border border-zinc-200 dark:border-[#27272a] text-emerald-700 dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-[#22c55e]/10 cursor-pointer self-start sm:self-auto"
                          >
                            Include All ({ledgerExcludedExpenseIds.length} off)
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={ledgerExpenseSearch}
                          onChange={(e) => setLedgerExpenseSearch(e.target.value)}
                          placeholder="Search expense title, category, description, or date..."
                          className="w-full pl-8 pr-3 py-2 text-xs bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                        />
                      </div>

                      {visibleLedgerExpenses.length === 0 ? (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
                          No matching expense records.
                        </p>
                      ) : (
                        <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-lg max-h-[300px] overflow-y-auto">
                          {visibleLedgerExpenses.map((exp) => {
                            const catExcluded = ledgerExcludedCategories.includes(exp.category);
                            const rowExcluded =
                              ledgerExcludedExpenseIds.includes(exp.id) || catExcluded;
                            const isLinked = exp.sourceProductId === activeLedgerProduct.id;
                            return (
                              <button
                                key={exp.id}
                                type="button"
                                disabled={catExcluded}
                                onClick={() => toggleLedgerExpenseId(exp.id)}
                                className={cn(
                                  'w-full px-3 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors',
                                  catExcluded ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                                  rowExcluded
                                    ? 'bg-zinc-100/70 dark:bg-[#09090b]/60 opacity-65'
                                    : 'hover:bg-zinc-50 dark:hover:bg-[#09090b]'
                                )}
                              >
                                <span className="flex items-start gap-2.5 min-w-0">
                                  {rowExcluded ? (
                                    <Square className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
                                  ) : (
                                    <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0 mt-0.5" />
                                  )}
                                  <span className="min-w-0">
                                    <span className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                      <span className="truncate">{exp.title}</span>
                                      {isLinked && (
                                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-sky-50 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-500/30 text-sky-700 dark:text-sky-300 shrink-0">
                                          Linked
                                        </span>
                                      )}
                                    </span>
                                    <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                                      {exp.date} · {resolveCategoryLabel(exp.category, categoryLabels)}
                                    </span>
                                  </span>
                                </span>
                                <span
                                  className={cn(
                                    'font-mono tabular-nums font-semibold shrink-0',
                                    rowExcluded
                                      ? 'line-through text-zinc-400'
                                      : 'text-zinc-900 dark:text-zinc-100'
                                  )}
                                >
                                  {formatMoney(exp.amount, exp.currency)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </Card>
                  </div>
                </div>
              )
            ) : (
              /* WHAT-IF BATCH QTY PLANNER */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <Card className="lg:col-span-6 p-4 sm:p-5 space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="calc-product-pick"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Load Product from Inventory (Optional)
                    </label>
                    <select
                      id="calc-product-pick"
                      value={selectedProductId}
                      onChange={(e) => handleSelectProduct(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                    >
                      <option value="">Custom item calculation...</option>
                      {businessProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku}) — Cost ৳{p.purchaseCost} / Sell ৳{p.sellingPrice}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Input
                    label="Item Name"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                  />

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="calc-qty-slider"
                        className="font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Target Quantity (Units)
                      </label>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-[#4ade80] tabular-nums">
                        {itemQty} pcs
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        id="calc-qty-slider"
                        type="range"
                        min={1}
                        max={500}
                        value={Math.min(500, Math.max(1, itemQty))}
                        onChange={(e) => setItemQty(Math.max(1, Number(e.target.value) || 1))}
                        className="flex-1 accent-[#22c55e] cursor-pointer"
                      />
                      <input
                        type="number"
                        min={1}
                        max={999999}
                        value={itemQty}
                        aria-label="Exact Quantity"
                        onChange={(e) => setItemQty(Math.max(1, Number(e.target.value) || 1))}
                        className="w-24 px-2.5 py-1.5 text-sm font-mono tabular-nums bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label="Selling Price / Unit (৳)"
                      type="number"
                      min={0}
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(Math.max(0, Number(e.target.value) || 0))}
                      className="font-mono tabular-nums"
                    />
                    <Input
                      label="Purchase Cost / Unit (৳)"
                      type="number"
                      min={0}
                      value={purchaseCost}
                      onChange={(e) => setPurchaseCost(Math.max(0, Number(e.target.value) || 0))}
                      className="font-mono tabular-nums"
                    />
                    <Input
                      label="Delivery Cost / Order (৳)"
                      type="number"
                      min={0}
                      value={deliveryPerOrder}
                      onChange={(e) => setDeliveryPerOrder(Math.max(0, Number(e.target.value) || 0))}
                      className="font-mono tabular-nums"
                    />
                    <Input
                      label="Ad Spend / Order (৳)"
                      type="number"
                      min={0}
                      value={adCostPerOrder}
                      onChange={(e) => setAdCostPerOrder(Math.max(0, Number(e.target.value) || 0))}
                      className="font-mono tabular-nums"
                    />
                    <Input
                      label="Packaging / Unit (৳)"
                      type="number"
                      min={0}
                      value={packagingPerUnit}
                      onChange={(e) => setPackagingPerUnit(Math.max(0, Number(e.target.value) || 0))}
                      className="font-mono tabular-nums"
                    />
                    <Input
                      label="Expected Return Rate (%)"
                      type="number"
                      min={0}
                      max={100}
                      value={returnRatePercent}
                      onChange={(e) =>
                        setReturnRatePercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                      }
                      className="font-mono tabular-nums"
                    />
                  </div>

                  <Input
                    label="Additional Fixed Batch / Photoshoot Cost (৳)"
                    type="number"
                    min={0}
                    value={additionalFixedCost}
                    onChange={(e) => setAdditionalFixedCost(Math.max(0, Number(e.target.value) || 0))}
                    className="font-mono tabular-nums"
                  />
                </Card>

                <div className="lg:col-span-6 space-y-4">
                  <Card className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                          Estimated Net Profit / Loss ({itemName || 'Item'})
                        </p>
                        <p
                          className={cn(
                            'text-3xl font-semibold font-mono tabular-nums mt-1',
                            itemAnalysis.netProfit >= 0
                              ? 'text-emerald-600 dark:text-[#4ade80]'
                              : 'text-red-600 dark:text-red-400'
                          )}
                        >
                          {formatSignedBdt(itemAnalysis.netProfit)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'px-2.5 py-1 rounded border text-xs font-mono font-semibold',
                          itemAnalysis.netProfit >= 0
                            ? 'bg-emerald-50 dark:bg-[#22c55e]/15 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]'
                            : 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
                        )}
                      >
                        Margin {itemAnalysis.profitMarginPercent}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-200 dark:border-[#27272a]">
                      <div>
                        <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                          Per Unit Net
                        </span>
                        <span
                          className={cn(
                            'font-mono text-sm font-semibold tabular-nums',
                            itemAnalysis.unitMargin >= 0
                              ? 'text-zinc-900 dark:text-zinc-100'
                              : 'text-red-600 dark:text-red-400'
                          )}
                        >
                          {formatSignedBdt(itemAnalysis.unitMargin)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                          ROI on Cost
                        </span>
                        <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {itemAnalysis.roiPercent}%
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                          Break-Even Units
                        </span>
                        <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {itemAnalysis.breakEvenUnits === null
                            ? 'Unprofitable'
                            : `${itemAnalysis.breakEvenUnits} pcs`}
                        </span>
                      </div>
                    </div>
                  </Card>

                  <Card className="p-5 space-y-2.5 text-xs">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 pb-2 border-b border-zinc-200 dark:border-[#27272a]">
                      Batch Unit Economics ({itemAnalysis.quantity} Orders)
                    </h3>
                    <div className="flex justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Gross Sales Value ({itemAnalysis.quantity} × {formatMoney(sellingPrice, 'BDT')})
                      </span>
                      <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                        {formatMoney(itemAnalysis.grossRevenue, 'BDT')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Effective Revenue ({itemAnalysis.deliveredUnits} delivered · {itemAnalysis.returnedUnits} returned)
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-[#4ade80]">
                        {formatMoney(itemAnalysis.effectiveRevenue, 'BDT')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        COGS + Packaging
                      </span>
                      <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                        -{formatMoney(itemAnalysis.cogsTotal, 'BDT')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Delivery Charges
                      </span>
                      <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                        -{formatMoney(itemAnalysis.deliveryTotal, 'BDT')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Marketing / Ad Spend
                      </span>
                      <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                        -{formatMoney(itemAnalysis.adSpendTotal, 'BDT')}
                      </span>
                    </div>
                    {itemAnalysis.fixedCostTotal > 0 && (
                      <div className="flex justify-between">
                        <span className="text-zinc-500 dark:text-zinc-400">Fixed Cost</span>
                        <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                          -{formatMoney(itemAnalysis.fixedCostTotal, 'BDT')}
                        </span>
                      </div>
                    )}
                    <div className="pt-2 border-t border-zinc-200 dark:border-[#27272a] flex justify-between font-semibold text-sm">
                      <span className="text-zinc-900 dark:text-zinc-100">Total Cost</span>
                      <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {formatMoney(itemAnalysis.totalCost, 'BDT')}
                      </span>
                    </div>
                  </Card>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
};
