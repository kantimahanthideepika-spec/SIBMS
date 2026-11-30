import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, RefreshCw, XCircle } from 'lucide-react';
import { apiRequest, formatCurrency } from '../lib/api';
import { ChartCanvas } from './ChartCanvas';

interface DashboardProps {
  onNavigate: (tab: string) => void;
  currencySymbol?: string;
}

interface DashboardResponse {
  kpis: {
    totalProducts: number;
    totalStockQuantity: number;
    totalSalesCount: number;
    totalPurchasesCount: number;
    totalRevenue: number;
    totalSalesBilled: number;
    totalExpenses: number;
    totalPurchaseSpend: number;
    cogs: number;
    grossProfit: number;
    netProfit: number;
    profitMarginPct: number;
    lowStockCount: number;
    outOfStockCount: number;
    lowStockTotal: number;
    inventoryValuation: number;
  };
  charts: {
    timeline: Array<{
      label: string;
      salesRevenue: number;
      purchaseSpend: number;
      cogs: number;
      expenses: number;
      grossProfit: number;
      netProfit: number;
      orders: number;
    }>;
    topSellingProducts: Array<{
      productId: number;
      name: string;
      sku: string;
      unitsSold: number;
      revenue: number;
    }>;
    inventoryDistribution: Array<{
      category: string;
      stockQty: number;
      valuation: number;
      productCount: number;
    }>;
  };
  recentTransactions: Array<{
    id: number;
    productName: string;
    sku: string;
    transactionType: string;
    quantity: number;
    previousStock: number;
    updatedStock: number;
    referenceNumber: string;
    userName: string;
    createdAt: string;
  }>;
  lowStockAlerts: Array<{
    id: number;
    sku: string;
    name: string;
    currentStock: number;
    minStockLevel: number;
    unit: string;
    status: 'Out of Stock' | 'Low Stock' | 'Nominal';
    suggestedReorderQty: number;
  }>;
}

export function DashboardView({ onNavigate, currencySymbol = '₹' }: DashboardProps) {
  const [period, setPeriod] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ period });
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      const res = await apiRequest<DashboardResponse>(`/api/dashboard?${params.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Unable to load dashboard analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [period, startDate, endDate]);

  const labels = useMemo(() => data?.charts.timeline.map((t) => t.label) ?? [], [data]);

  const monthlySalesChart = useMemo(
    () => ({
      labels,
      datasets: [
        {
          label: 'Net Sales Revenue',
          data: data?.charts.timeline.map((t) => t.salesRevenue) ?? [],
          borderColor: '#0b1f3a',
          backgroundColor: 'rgba(11, 31, 58, 0.12)',
          fill: true,
          tension: 0.3,
          borderWidth: 2,
        },
      ],
    }),
    [data, labels]
  );

  const purchaseVsSalesChart = useMemo(
    () => ({
      labels,
      datasets: [
        {
          label: 'Sales Revenue',
          data: data?.charts.timeline.map((t) => t.salesRevenue) ?? [],
          backgroundColor: '#0b1f3a',
          borderRadius: 4,
        },
        {
          label: 'Purchase Spend',
          data: data?.charts.timeline.map((t) => t.purchaseSpend) ?? [],
          backgroundColor: '#64748b',
          borderRadius: 4,
        },
      ],
    }),
    [data, labels]
  );

  const revenueProfitChart = useMemo(
    () => ({
      labels,
      datasets: [
        {
          label: 'Gross Profit',
          data: data?.charts.timeline.map((t) => t.grossProfit) ?? [],
          backgroundColor: '#1d4ed8',
          borderRadius: 4,
        },
        {
          label: 'Operating Expenses',
          data: data?.charts.timeline.map((t) => t.expenses) ?? [],
          backgroundColor: '#cbd5e1',
          borderRadius: 4,
        },
        {
          label: 'Net Profit',
          data: data?.charts.timeline.map((t) => t.netProfit) ?? [],
          borderColor: '#16a34a',
          backgroundColor: 'rgba(22, 163, 74, 0.1)',
          type: 'line' as const,
          tension: 0.25,
          borderWidth: 2,
        },
      ],
    }),
    [data, labels]
  );

  const topProductsChart = useMemo(
    () => ({
      labels: data?.charts.topSellingProducts.map((p) => p.name.slice(0, 24)) ?? [],
      datasets: [
        {
          label: 'Revenue',
          data: data?.charts.topSellingProducts.map((p) => p.revenue) ?? [],
          backgroundColor: '#1e3a8a',
          borderRadius: 4,
        },
      ],
    }),
    [data]
  );

  const inventoryDistributionChart = useMemo(
    () => ({
      labels: data?.charts.inventoryDistribution.map((c) => c.category) ?? [],
      datasets: [
        {
          label: 'Stock Units',
          data: data?.charts.inventoryDistribution.map((c) => c.stockQty) ?? [],
          backgroundColor: ['#0b1f3a', '#1d4ed8', '#3b82f6', '#64748b', '#94a3b8'],
          borderWidth: 0,
        },
      ],
    }),
    [data]
  );

  const businessPerfChart = useMemo(
    () => ({
      labels,
      datasets: [
        {
          label: 'Orders Fulfilled',
          data: data?.charts.timeline.map((t) => t.orders) ?? [],
          borderColor: '#0284c7',
          backgroundColor: 'rgba(2, 132, 199, 0.15)',
          fill: true,
          tension: 0.3,
        },
      ],
    }),
    [data, labels]
  );

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-6 bg-white border border-red-200 rounded-xl text-red-700">
        <p className="font-semibold">Failed to load dashboard</p>
        <p className="text-sm mt-1">{error}</p>
        <button
          onClick={loadDashboard}
          className="mt-4 px-4 py-2 text-xs font-medium bg-[#0b1f3a] text-white rounded-lg"
        >
          Retry
        </button>
      </div>
    );
  }

  const kpis = data!.kpis;

  const kpiCards = [
    { label: 'Total Products', value: kpis.totalProducts.toLocaleString(), sub: `Valuation ${formatCurrency(kpis.inventoryValuation, currencySymbol)}` },
    { label: 'Total Stock Quantity', value: kpis.totalStockQuantity.toLocaleString(), sub: 'Units across all SKUs' },
    { label: 'Total Sales Orders', value: kpis.totalSalesCount.toLocaleString(), sub: `Gross Billed ${formatCurrency(kpis.totalSalesBilled, currencySymbol)}` },
    { label: 'Total Purchases', value: kpis.totalPurchasesCount.toLocaleString(), sub: `Spend ${formatCurrency(kpis.totalPurchaseSpend, currencySymbol)}` },
    { label: 'Total Revenue (Net)', value: formatCurrency(kpis.totalRevenue, currencySymbol), sub: `COGS ${formatCurrency(kpis.cogs, currencySymbol)}` },
    { label: 'Operating Expenses', value: formatCurrency(kpis.totalExpenses, currencySymbol), sub: 'Payroll, Lease & Utilities' },
    {
      label: 'Net Profit',
      value: formatCurrency(kpis.netProfit, currencySymbol),
      sub: `Net Margin ${kpis.profitMarginPct}%`,
      positive: kpis.netProfit >= 0,
    },
    {
      label: 'Low Stock Products',
      value: String(kpis.lowStockTotal),
      sub: `${kpis.outOfStockCount} out of stock · ${kpis.lowStockCount} low`,
      warning: kpis.lowStockTotal > 0,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['weekly', 'monthly', 'yearly'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                period === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {p} View
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="dash-from" className="text-xs text-slate-500">
              From
            </label>
            <input
              id="dash-from"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="dash-to" className="text-xs text-slate-500">
              To
            </label>
            <input
              id="dash-to"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Clear Dates
            </button>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            aria-label="Refresh Dashboard"
            className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="dashboard-kpi-grid">
        {kpiCards.map((card) => (
          <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">{card.label}</p>
              {card.positive !== undefined &&
                (card.positive ? (
                  <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                ) : (
                  <ArrowDownRight className="w-4 h-4 text-red-600" />
                ))}
              {card.warning && <AlertTriangle className="w-4 h-4 text-amber-600" />}
            </div>
            <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">{card.value}</p>
            <p className="text-xs text-slate-500 mt-1.5">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* 6 Interactive Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">1. Monthly Sales Overview</h3>
            <p className="text-xs text-slate-500">Net sales revenue across selected periods</p>
          </div>
          <ChartCanvas type="line" data={monthlySalesChart} height={240} testId="chart-monthly-sales" />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">2. Purchase vs Sales Comparison</h3>
            <p className="text-xs text-slate-500">Procurement spend compared against customer revenue</p>
          </div>
          <ChartCanvas type="bar" data={purchaseVsSalesChart} height={240} testId="chart-purchase-vs-sales" />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">3. Revenue & Profit Analysis</h3>
            <p className="text-xs text-slate-500">Gross profit, operating expenses, and net profit trajectory</p>
          </div>
          <ChartCanvas type="bar" data={revenueProfitChart} height={240} testId="chart-revenue-profit" />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">4. Top-Selling Products</h3>
            <p className="text-xs text-slate-500">Highest revenue-generating SKUs</p>
          </div>
          <ChartCanvas
            type="bar"
            data={topProductsChart}
            height={240}
            options={{ indexAxis: 'y' }}
            testId="chart-top-products"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">5. Inventory Distribution</h3>
            <p className="text-xs text-slate-500">Active stock units segmented by product category</p>
          </div>
          <ChartCanvas type="doughnut" data={inventoryDistributionChart} height={240} testId="chart-inventory-dist" />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">6. Monthly Business Performance</h3>
            <p className="text-xs text-slate-500">Fulfilled customer order volume over time</p>
          </div>
          <ChartCanvas type="line" data={businessPerfChart} height={240} testId="chart-business-perf" />
        </div>
      </div>

      {/* Low Stock Alerts & Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Low-Stock & Out-of-Stock Alerts</h3>
              <p className="text-xs text-slate-500">Items below minimum threshold requiring reorder</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Manage Stock
            </button>
          </div>

          {data!.lowStockAlerts.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">All products are above minimum stock levels.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data!.lowStockAlerts.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {item.sku} · Stock: {item.currentStock} / Min: {item.minStockLevel} {item.unit}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        item.status === 'Out of Stock' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {item.status === 'Out of Stock' ? (
                        <XCircle className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {item.status}
                    </span>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Reorder +{item.suggestedReorderQty}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Recent Inventory & Order Activity</h3>
              <p className="text-xs text-slate-500">Latest real-time stock ledger updates</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Full Ledger
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3 text-right">Qty</th>
                  <th className="py-2 text-right">Updated Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {data!.recentTransactions.slice(0, 7).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {tx.referenceNumber}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-900 truncate max-w-[180px]">{tx.productName}</td>
                    <td className="py-2.5 pr-3 text-xs text-slate-600 whitespace-nowrap">{tx.transactionType}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900">{tx.quantity}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-900">{tx.updatedStock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
