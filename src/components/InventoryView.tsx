import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, SlidersHorizontal, XCircle } from 'lucide-react';
import { apiRequest, formatCurrency, type AuthUser } from '../lib/api';

interface InventoryItem {
  id: number;
  sku: string;
  name: string;
  categoryName: string;
  currentStock: number;
  minStockLevel: number;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
  alertStatus: 'Nominal' | 'Low Stock' | 'Out of Stock';
  suggestedReorderQty: number;
  valuationCost: number;
  valuationRetail: number;
}

interface InventoryTx {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  transactionType: string;
  quantity: number;
  previousStock: number;
  updatedStock: number;
  referenceNumber: string;
  notes: string;
  userName: string;
  createdAt: string;
}

interface InventoryViewProps {
  user: AuthUser;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
}

export function InventoryView({ user, currencySymbol = '₹', onNotify }: InventoryViewProps) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [summary, setSummary] = useState({
    totalSkus: 0,
    totalUnits: 0,
    totalValuationCost: 0,
    totalValuationRetail: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
  });
  const [history, setHistory] = useState<InventoryTx[]>([]);
  const [activeTab, setActiveTab] = useState<'stock' | 'history'>('stock');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Movement Form
  const [moveType, setMoveType] = useState<'stock-in' | 'stock-out' | 'adjust'>('stock-in');
  const [adjustMode, setAdjustMode] = useState<'Adjustment' | 'Transfer'>('Adjustment');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canModify = ['Admin', 'Manager', 'Inventory Staff'].includes(user.roleName);

  const loadInventory = async () => {
    setLoading(true);
    setError('');
    try {
      const [invRes, histRes] = await Promise.all([
        apiRequest<{ items: InventoryItem[]; summary: typeof summary }>('/api/inventory'),
        apiRequest<InventoryTx[]>('/api/inventory/history'),
      ]);
      setItems(invRes.items);
      setSummary(invRes.summary);
      setHistory(histRes);
      if (!selectedProductId && invRes.items.length > 0) {
        setSelectedProductId(String(invRes.items[0].id));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, []);

  const handleMovementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const endpoint =
        moveType === 'stock-in'
          ? '/api/inventory/stock-in'
          : moveType === 'stock-out'
            ? '/api/inventory/stock-out'
            : '/api/inventory/adjust';

      await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          productId: Number(selectedProductId),
          quantity: Number(quantity),
          referenceNumber,
          notes,
          mode: adjustMode,
        }),
      });

      setQuantity('');
      setReferenceNumber('');
      setNotes('');
      onNotify?.('Inventory stock movement recorded.');
      await loadInventory();
    } catch (err: any) {
      setError(err.message || 'Failed to record stock movement.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedProduct = items.find((i) => String(i.id) === selectedProductId);

  return (
    <div className="space-y-6">
      {/* Valuation KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Stock Units</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {summary.totalUnits.toLocaleString()}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Inventory Valuation (Cost)</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrency(summary.totalValuationCost, currencySymbol)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Potential Retail Value</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrency(summary.totalValuationRetail, currencySymbol)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Low Stock Alerts</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">{summary.lowStockCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Out of Stock</p>
          <p className="text-xl font-bold font-mono tabular-nums text-red-700 mt-1">{summary.outOfStockCount}</p>
        </div>
      </div>

      {/* Stock Movement Panel */}
      {canModify && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Record Stock Movement</h3>
              <p className="text-xs text-slate-500">
                Every stock-in, stock-out, adjustment, or transfer updates the audit ledger immediately.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMoveType('stock-in')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
                  moveType === 'stock-in' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600" />
                Stock In
              </button>
              <button
                type="button"
                onClick={() => setMoveType('stock-out')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
                  moveType === 'stock-out' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <ArrowDownCircle className="w-3.5 h-3.5 text-red-600" />
                Stock Out
              </button>
              <button
                type="button"
                onClick={() => setMoveType('adjust')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
                  moveType === 'adjust' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-blue-700" />
                Adjust / Transfer
              </button>
            </div>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleMovementSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-4">
              <label htmlFor="inv-prod" className="block text-xs font-medium text-slate-700 mb-1">
                Product (Available: {selectedProduct?.currentStock ?? 0} {selectedProduct?.unit ?? ''})
              </label>
              <select
                id="inv-prod"
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                disabled={items.length === 0}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
              >
                {items.length === 0 ? (
                  <option value="">Loading products...</option>
                ) : (
                  items.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.sku} — {p.name} ({p.currentStock} {p.unit})
                    </option>
                  ))
                )}
              </select>
            </div>

            {moveType === 'adjust' && (
              <div className="md:col-span-2">
                <label htmlFor="inv-adj-mode" className="block text-xs font-medium text-slate-700 mb-1">
                  Mode
                </label>
                <select
                  id="inv-adj-mode"
                  value={adjustMode}
                  onChange={(e) => setAdjustMode(e.target.value as 'Adjustment' | 'Transfer')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Adjustment">Adjustment (+/-)</option>
                  <option value="Transfer">Warehouse Transfer (-)</option>
                </select>
              </div>
            )}

            <div className="md:col-span-2">
              <label htmlFor="inv-qty" className="block text-xs font-medium text-slate-700 mb-1">
                Quantity
              </label>
              <input
                id="inv-qty"
                type="number"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder={moveType === 'adjust' && adjustMode === 'Adjustment' ? 'e.g. -2 or 5' : 'Qty'}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="inv-ref" className="block text-xs font-medium text-slate-700 mb-1">
                Reference No.
              </label>
              <input
                id="inv-ref"
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="e.g. WH-A2"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className={moveType === 'adjust' ? 'md:col-span-12 flex justify-end gap-3' : 'md:col-span-4 flex gap-3'}>
              <input
                type="text"
                aria-label="Movement notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason / remarks"
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                disabled={submitting || !selectedProductId}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg whitespace-nowrap disabled:opacity-60"
              >
                {submitting ? 'Applying...' : 'Apply Movement'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('stock')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'stock'
              ? 'border-[#0b1f3a] text-[#0b1f3a]'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Current Stock & Valuation ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'history'
              ? 'border-[#0b1f3a] text-[#0b1f3a]'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Inventory Movement History ({history.length})
        </button>
      </div>

      {activeTab === 'stock' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">SKU</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">On Hand</th>
                  <th className="py-3 px-4 text-right">Min Stock</th>
                  <th className="py-3 px-4 text-right">Cost Valuation</th>
                  <th className="py-3 px-4">Alert Status</th>
                  <th className="py-3 px-4 text-right">Suggested Reorder</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Loading stock levels...
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{item.sku}</td>
                      <td className="py-3 px-4 font-medium text-slate-900">{item.name}</td>
                      <td className="py-3 px-4 text-slate-600">{item.categoryName}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {item.currentStock} {item.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {item.minStockLevel}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatCurrency(item.valuationCost, currencySymbol)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.alertStatus === 'Out of Stock' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                            <XCircle className="w-3.5 h-3.5" /> Out of Stock
                          </span>
                        ) : item.alertStatus === 'Low Stock' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                            <AlertTriangle className="w-3.5 h-3.5" /> Low Stock
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-emerald-700">Nominal</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {item.suggestedReorderQty > 0 ? `+${item.suggestedReorderQty}` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tx ID</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Previous</th>
                  <th className="py-3 px-4 text-right">Updated</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Responsible</th>
                  <th className="py-3 px-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {history.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">#{tx.id}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{tx.productName}</p>
                      <p className="text-xs font-mono text-slate-500">{tx.sku}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">{tx.transactionType}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{tx.quantity}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">{tx.previousStock}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {tx.updatedStock}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{tx.referenceNumber}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">{tx.userName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
