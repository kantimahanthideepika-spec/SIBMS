import React, { useEffect, useState } from 'react';
import { Download, Plus, Trash2, X } from 'lucide-react';
import { apiRequest, downloadCsv, formatCurrency, type AuthUser } from '../lib/api';

interface FinanceResponse {
  summary: {
    netSales: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
    grossMarginPct: number;
    netMarginPct: number;
    totalGrossSales: number;
    totalGstCollected: number;
    purchaseExpenses: number;
    outstandingPayments: number;
    inventoryValuation: number;
  };
  breakdown: Array<{
    period: string;
    revenue: number;
    cogs: number;
    grossProfit: number;
    expenses: number;
    netProfit: number;
    netMarginPct: number;
    purchases: number;
  }>;
  expenses: Array<{
    id: number;
    category: string;
    title: string;
    amount: number;
    expenseDate: string;
    paymentMethod: string;
    referenceNo: string;
    recordedBy: string;
  }>;
}

interface FinanceViewProps {
  user: AuthUser;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
}

export function FinanceView({ user, currencySymbol = '₹', onNotify }: FinanceViewProps) {
  const [period, setPeriod] = useState<'daily' | 'monthly' | 'annual'>('monthly');
  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expForm, setExpForm] = useState({
    category: 'Utilities & Power',
    title: '',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'Bank Transfer',
    notes: '',
  });

  const canManage = ['Admin', 'Manager'].includes(user.roleName);

  const loadFinance = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<FinanceResponse>(`/api/finance/summary?period=${period}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load financial statements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFinance();
  }, [period]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          ...expForm,
          amount: Number(expForm.amount),
        }),
      });
      setShowAddExpense(false);
      setExpForm({
        category: 'Utilities & Power',
        title: '',
        amount: '',
        expenseDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'Bank Transfer',
        notes: '',
      });
      onNotify?.('Operating expense recorded.');
      await loadFinance();
    } catch (err: any) {
      setError(err.message || 'Failed to record expense.');
    }
  };

  const handleDeleteExpense = async (id: number) => {
    try {
      await apiRequest(`/api/expenses/${id}`, { method: 'DELETE' });
      onNotify?.('Expense removed.');
      await loadFinance();
    } catch (err: any) {
      setError(err.message || 'Unable to delete expense.');
    }
  };

  if (loading && !data) {
    return <div className="p-8 bg-white border border-slate-200 rounded-xl text-center text-slate-500">Loading financial statements...</div>;
  }

  const s = data?.summary;

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Accounting Summary Metrics */}
      {s && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Net Sales Revenue (Excl. GST)</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {formatCurrency(s.netSales, currencySymbol)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              GST Collected: {formatCurrency(s.totalGstCollected, currencySymbol)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Cost of Goods Sold (COGS)</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {formatCurrency(s.cogs, currencySymbol)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Gross Profit: {formatCurrency(s.grossProfit, currencySymbol)} ({s.grossMarginPct}%)
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Operating Expenses</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {formatCurrency(s.operatingExpenses, currencySymbol)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Purchase Outlay: {formatCurrency(s.purchaseExpenses, currencySymbol)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Net Profit (Gross - OpEx)</p>
            <p
              className={`text-2xl font-bold font-mono tabular-nums mt-1.5 ${
                s.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatCurrency(s.netProfit, currencySymbol)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Net Margin: {s.netMarginPct}% · Receivables: {formatCurrency(s.outstandingPayments, currencySymbol)}
            </p>
          </div>
        </div>
      )}

      {/* Profit & Loss Statement */}
      {s && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Profit & Loss Statement (COGS-Adjusted)</h3>
              <p className="text-xs text-slate-500">
                Gross Profit = Net Sales - Cost of Goods Sold · Net Profit = Gross Profit - Operating Expenses
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['daily', 'monthly', 'annual'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize ${
                      period === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `pnl_${period}.csv`,
                    (data?.breakdown || []).map((b) => ({
                      Period: b.period,
                      NetSales: b.revenue,
                      COGS: b.cogs,
                      GrossProfit: b.grossProfit,
                      OperatingExpenses: b.expenses,
                      NetProfit: b.netProfit,
                      NetMarginPct: b.netMarginPct,
                    }))
                  )
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4 text-right">Net Sales</th>
                  <th className="py-3 px-4 text-right">COGS</th>
                  <th className="py-3 px-4 text-right">Gross Profit</th>
                  <th className="py-3 px-4 text-right">Operating Expenses</th>
                  <th className="py-3 px-4 text-right">Net Profit</th>
                  <th className="py-3 px-4 text-right">Net Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {data?.breakdown.map((row) => (
                  <tr key={row.period} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">{row.period}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(row.revenue, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(row.cogs, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(row.grossProfit, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(row.expenses, currencySymbol)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                        row.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(row.netProfit, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {row.netMarginPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Operating Expenses Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Operating Expenses Ledger</h3>
            <p className="text-xs text-slate-500">Inventory Asset Valuation on Hand: {formatCurrency(s?.inventoryValuation || 0, currencySymbol)}</p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddExpense(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Record Expense
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4">Payment Method</th>
                <th className="py-3 px-4 text-right">Amount</th>
                {canManage && <th className="py-3 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data?.expenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{exp.expenseDate}</td>
                  <td className="py-3 px-4 text-xs font-medium text-slate-700">{exp.category}</td>
                  <td className="py-3 px-4 font-medium text-slate-900">{exp.title}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{exp.paymentMethod}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatCurrency(exp.amount, currencySymbol)}
                  </td>
                  {canManage && (
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(exp.id)}
                        aria-label={`Delete ${exp.title}`}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAddExpense && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">Record Operating Expense</h3>
              <button type="button" onClick={() => setShowAddExpense(false)} aria-label="Close" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddExpense} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={expForm.category}
                  onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Warehouse Lease">Warehouse Lease</option>
                  <option value="Payroll">Payroll</option>
                  <option value="Utilities & Power">Utilities & Power</option>
                  <option value="Freight & Logistics">Freight & Logistics</option>
                  <option value="Marketing & B2B Outreach">Marketing & B2B Outreach</option>
                  <option value="General Administration">General Administration</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expense Title *</label>
                <input
                  required
                  value={expForm.title}
                  onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
                  placeholder="e.g. Monthly Logistics Insurance"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount ({currencySymbol}) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={expForm.expenseDate}
                    onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setShowAddExpense(false)} className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] rounded-lg">
                  Save Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
