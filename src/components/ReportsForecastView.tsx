import { useEffect, useMemo, useState } from 'react';
import { Database, Download, FileSpreadsheet, TrendingUp } from 'lucide-react';
import { apiRequest, downloadCsv, downloadReportPdf, formatCurrency } from '../lib/api';
import { ChartCanvas } from './ChartCanvas';

interface ForecastResponse {
  forecast: {
    averageMonthlySales: number;
    trendDirection: 'Growing' | 'Declining' | 'Stable' | 'Insufficient Data';
    trendPct: number;
    hasSufficientData: boolean;
    historical: Array<{ month: string; revenue: number; unitsSold: number }>;
    forecast: Array<{ month: string; predictedRevenue: number; predictedUnits: number }>;
  };
  productDemand: Array<{
    productId: number;
    sku: string;
    name: string;
    currentStock: number;
    minStockLevel: number;
    totalHistoricalUnits: number;
    avgMonthlyDemand: number;
    projectedNextQuarterDemand: number;
    estimatedRestockNeeded: number;
  }>;
}

type ReportType =
  | 'sales'
  | 'purchases'
  | 'inventory'
  | 'product-performance'
  | 'suppliers'
  | 'customers'
  | 'pnl'
  | 'low-stock';

interface ReportsForecastViewProps {
  currencySymbol?: string;
}

export function ReportsForecastView({ currencySymbol = '₹' }: ReportsForecastViewProps) {
  const [forecastData, setForecastData] = useState<ForecastResponse | null>(null);
  const [reportType, setReportType] = useState<ReportType>('sales');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [reportRows, setReportRows] = useState<Record<string, any>[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    apiRequest<ForecastResponse>('/api/reports/forecast').then(setForecastData).catch(() => {});
    apiRequest<Array<{ id: number; name: string }>>('/api/categories').then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const loadReport = async () => {
      setLoadingReport(true);
      try {
        const params = new URLSearchParams();
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
        const qs = params.toString() ? `?${params.toString()}` : '';

        if (reportType === 'sales') {
          setReportRows(await apiRequest(`/api/reports/sales${qs}`));
        } else if (reportType === 'purchases') {
          setReportRows(await apiRequest(`/api/reports/purchases${qs}`));
        } else if (reportType === 'inventory' || reportType === 'low-stock') {
          const inv = await apiRequest<{ items: any[] }>('/api/inventory');
          let list = inv.items;
          if (categoryFilter) {
            list = list.filter((i) => i.categoryName === categoryFilter);
          }
          if (reportType === 'low-stock') {
            list = list.filter((i) => i.alertStatus !== 'Nominal');
          }
          setReportRows(
            list.map((i) => ({
              SKU: i.sku,
              Product: i.name,
              Category: i.categoryName,
              CurrentStock: i.currentStock,
              MinLevel: i.minStockLevel,
              Status: i.alertStatus,
              CostValuation: i.valuationCost,
              SuggestedReorder: i.suggestedReorderQty,
            }))
          );
        } else if (reportType === 'product-performance') {
          setReportRows(
            (forecastData?.productDemand || []).map((d) => ({
              SKU: d.sku,
              Product: d.name,
              UnitsSold: d.totalHistoricalUnits,
              AvgMonthlyDemand: d.avgMonthlyDemand,
              QuarterlyForecastUnits: d.projectedNextQuarterDemand,
              CurrentStock: d.currentStock,
              RestockNeeded: d.estimatedRestockNeeded,
            }))
          );
        } else if (reportType === 'suppliers') {
          const sups = await apiRequest<any[]>('/api/suppliers');
          setReportRows(
            sups.map((s) => ({
              Code: s.supplierCode,
              Company: s.companyName,
              Contact: s.name,
              GSTIN: s.gstin,
              SKUsSupplied: s.productCount,
              TotalOrders: s.totalOrders,
              TotalPurchased: s.totalPurchased,
            }))
          );
        } else if (reportType === 'customers') {
          const custs = await apiRequest<any[]>('/api/customers');
          setReportRows(
            custs.map((c) => ({
              Code: c.customerCode,
              Customer: c.name,
              Phone: c.phone,
              Orders: c.totalOrders,
              TotalPurchases: c.totalPurchases,
              Outstanding: c.outstandingBalance,
            }))
          );
        } else if (reportType === 'pnl') {
          const pnl = await apiRequest<any>('/api/reports/profit-loss');
          setReportRows([
            { Metric: 'Net Sales Revenue', Amount: pnl.netSales },
            { Metric: 'Cost of Goods Sold (COGS)', Amount: pnl.cogs },
            { Metric: 'Gross Profit', Amount: pnl.grossProfit },
            { Metric: 'Operating Expenses', Amount: pnl.operatingExpenses },
            { Metric: 'Net Profit', Amount: pnl.netProfit },
            { Metric: 'Gross Margin (%)', Amount: `${pnl.grossMarginPct}%` },
            { Metric: 'Net Margin (%)', Amount: `${pnl.netMarginPct}%` },
          ]);
        }
      } catch {
        setReportRows([]);
      } finally {
        setLoadingReport(false);
      }
    };
    loadReport();
  }, [reportType, startDate, endDate, categoryFilter, forecastData]);

  const forecastChartData = useMemo(() => {
    if (!forecastData) return { labels: [], datasets: [] };
    const hist = forecastData.forecast.historical;
    const fc = forecastData.forecast.forecast;
    const allLabels = [...hist.map((h) => h.month), ...fc.map((f) => `${f.month} (Est)`)];
    const histSeries = [...hist.map((h) => h.revenue), ...fc.map(() => null)];
    const fcSeries = [
      ...hist.slice(0, -1).map(() => null),
      hist.length > 0 ? hist[hist.length - 1].revenue : null,
      ...fc.map((f) => f.predictedRevenue),
    ];

    return {
      labels: allLabels,
      datasets: [
        {
          label: 'Historical Net Sales',
          data: histSeries,
          borderColor: '#0b1f3a',
          backgroundColor: 'rgba(11, 31, 58, 0.12)',
          fill: true,
          tension: 0.25,
        },
        {
          label: 'Moving-Average Forecast',
          data: fcSeries,
          borderColor: '#1d4ed8',
          borderDash: [6, 4],
          backgroundColor: 'rgba(29, 78, 216, 0.08)',
          fill: true,
          tension: 0.25,
        },
      ],
    };
  }, [forecastData]);

  const handlePowerBiExport = async () => {
    const dataset = await apiRequest('/api/reports/powerbi-export');
    const blob = new Blob([JSON.stringify(dataset, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'powerbi_erp_dataset.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns = reportRows.length > 0 ? Object.keys(reportRows[0]) : [];

  return (
    <div className="space-y-6">
      {/* Sales Forecasting Section */}
      {forecastData && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-blue-700" />
                Sales Forecasting & Demand Planning
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                3-month damped moving-average model over historical PostgreSQL sales ledger
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div>
                <p className="text-xs text-slate-500">Average Monthly Sales</p>
                <p className="font-mono font-bold text-slate-900 tabular-nums">
                  {formatCurrency(forecastData.forecast.averageMonthlySales, currencySymbol)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Sales Trend</p>
                <p
                  className={`font-semibold ${
                    forecastData.forecast.trendDirection === 'Growing'
                      ? 'text-emerald-700'
                      : forecastData.forecast.trendDirection === 'Declining'
                        ? 'text-red-700'
                        : 'text-slate-800'
                  }`}
                >
                  {forecastData.forecast.trendDirection} ({forecastData.forecast.trendPct > 0 ? '+' : ''}
                  {forecastData.forecast.trendPct}%)
                </p>
              </div>
            </div>
          </div>

          {!forecastData.forecast.hasSufficientData ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              Insufficient historical data for multi-period forecasting. At least 3 distinct months of confirmed
              sales are required.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7">
                <ChartCanvas type="line" data={forecastChartData} height={260} testId="chart-sales-forecast" />
              </div>
              <div className="lg:col-span-5">
                <h4 className="text-sm font-semibold text-slate-900 mb-3">
                  High-Demand Products & Quarterly Inventory Estimate
                </h4>
                <div className="overflow-x-auto max-h-[240px] overflow-y-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Product</th>
                        <th className="py-2 px-3 text-right">Avg/Mo</th>
                        <th className="py-2 px-3 text-right">Qtr Est.</th>
                        <th className="py-2 px-3 text-right">Restock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {forecastData.productDemand.slice(0, 8).map((p) => (
                        <tr key={p.productId}>
                          <td className="py-2 px-3 font-medium text-slate-900 truncate max-w-[160px]">{p.name}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{p.avgMonthlyDemand}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{p.projectedNextQuarterDemand}</td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                              p.estimatedRestockNeeded > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {p.estimatedRestockNeeded > 0 ? `+${p.estimatedRestockNeeded}` : 'OK'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Reports & Power BI Export Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Business Reports & Power BI Datasets</h3>
            <p className="text-xs text-slate-500">
              Filter live operational reports and export to CSV, PDF, or Power BI structured JSON
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadCsv(`${reportType}_report.csv`, reportRows)}
              className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadReportPdf(
                  `ERP Report: ${reportType.toUpperCase()}`,
                  columns,
                  reportRows.map((r) => columns.map((c) => r[c]))
                )
              }
              className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" /> Export PDF
            </button>
            <button
              type="button"
              onClick={handlePowerBiExport}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg inline-flex items-center gap-1.5"
            >
              <Database className="w-4 h-4" /> Power BI Dataset
            </button>
          </div>
        </div>

        {/* Report Selector & Filters */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
          <select
            aria-label="Select report type"
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-medium"
          >
            <option value="sales">Sales Report</option>
            <option value="purchases">Purchase Report</option>
            <option value="inventory">Inventory Valuation Report</option>
            <option value="product-performance">Product Performance & Demand</option>
            <option value="suppliers">Supplier Report</option>
            <option value="customers">Customer Report</option>
            <option value="pnl">Profit & Loss Report</option>
            <option value="low-stock">Low Stock Alert Report</option>
          </select>

          {(reportType === 'sales' || reportType === 'purchases') && (
            <>
              <input
                type="date"
                aria-label="Report start date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                aria-label="Report end date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </>
          )}

          {(reportType === 'inventory' || reportType === 'low-stock') && (
            <select
              aria-label="Filter report category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Report Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                {columns.map((col) => (
                  <th key={col} className="py-2.5 px-3 whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingReport ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">
                    Generating report...
                  </td>
                </tr>
              ) : reportRows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">
                    No records match the selected filters.
                  </td>
                </tr>
              ) : (
                reportRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50">
                    {columns.map((col) => (
                      <td key={col} className="py-2.5 px-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                        {String(row[col] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
