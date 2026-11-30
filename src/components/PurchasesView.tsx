import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Plus, Trash2, X } from 'lucide-react';
import { apiRequest, downloadCsv, formatCurrency, type AuthUser } from '../lib/api';
import { calculateOrderTotals } from '../utils/erpMath';

interface PurchaseOrder {
  id: number;
  poNumber: string;
  supplierId: number;
  supplierName: string;
  status: 'Pending' | 'Approved' | 'Ordered' | 'Received' | 'Cancelled';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  orderDate: string;
  receivedDate: string;
  createdBy: string;
  items: Array<{
    id: number;
    productId: number;
    productName: string;
    sku: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
  }>;
}

interface SupplierOpt {
  id: number;
  companyName: string;
}

interface ProductOpt {
  id: number;
  sku: string;
  name: string;
  purchasePrice: number;
  currentStock: number;
}

interface PurchasesViewProps {
  user: AuthUser;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
}

export function PurchasesView({ user, currencySymbol = '₹', onNotify }: PurchasesViewProps) {
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<'Pending' | 'Approved' | 'Ordered' | 'Received'>('Pending');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [taxRate, setTaxRate] = useState('18');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ productId: string; quantity: number; unitCost: number }>>([]);
  const [submitting, setSubmitting] = useState(false);

  const canCreate = ['Admin', 'Manager'].includes(user.roleName);
  const canReceive = ['Admin', 'Manager', 'Inventory Staff'].includes(user.roleName);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [poRes, supRes, prodRes] = await Promise.all([
        apiRequest<PurchaseOrder[]>('/api/purchases'),
        apiRequest<SupplierOpt[]>('/api/suppliers'),
        apiRequest<ProductOpt[]>('/api/products'),
      ]);
      setOrders(poRes);
      setSuppliers(supRes);
      setProducts(prodRes);
    } catch (err: any) {
      setError(err.message || 'Failed to load purchase orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setError('');
    setSupplierId(suppliers[0]?.id ? String(suppliers[0].id) : '');
    const firstProd = products[0];
    setLines(
      firstProd ? [{ productId: String(firstProd.id), quantity: 10, unitCost: firstProd.purchasePrice }] : []
    );
    setDiscountAmount('0');
    setTaxRate('18');
    setStatus('Pending');
    setNotes('');
    setShowCreate(true);
  };

  const addLine = () => {
    const prod = products[0];
    if (!prod) return;
    setLines([...lines, { productId: String(prod.id), quantity: 1, unitCost: prod.purchasePrice }]);
  };

  const updateLine = (idx: number, patch: Partial<{ productId: string; quantity: number; unitCost: number }>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.productId) {
          const p = products.find((x) => String(x.id) === patch.productId);
          if (p) next.unitCost = p.purchasePrice;
        }
        return next;
      })
    );
  };

  const previewTotals = calculateOrderTotals(
    lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitCost, taxRate: Number(taxRate) })),
    Number(discountAmount || 0),
    Number(taxRate || 18)
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await apiRequest('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: Number(supplierId),
          orderDate,
          status,
          discountAmount: Number(discountAmount || 0),
          taxRate: Number(taxRate || 18),
          notes,
          items: lines.map((l) => ({
            productId: Number(l.productId),
            quantity: Number(l.quantity),
            unitCost: Number(l.unitCost),
            taxRate: Number(taxRate || 18),
          })),
        }),
      });
      setShowCreate(false);
      onNotify?.('Purchase order created.');
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to create purchase order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: number, nextStatus: string) => {
    setError('');
    try {
      await apiRequest(`/api/purchases/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify?.(`Purchase order marked ${nextStatus}.`);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update status.');
    }
  };

  const filteredOrders = statusFilter === 'All' ? orders : orders.filter((o) => o.status === statusFilter);

  const exportCsv = () => {
    downloadCsv(
      'purchase_orders_report.csv',
      filteredOrders.map((o) => ({
        PONumber: o.poNumber,
        Supplier: o.supplierName,
        OrderDate: o.orderDate,
        ReceivedDate: o.receivedDate,
        Status: o.status,
        Subtotal: o.subtotal,
        Tax: o.taxAmount,
        TotalAmount: o.totalAmount,
      }))
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {['All', 'Pending', 'Approved', 'Ordered', 'Received', 'Cancelled'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={exportCsv}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Purchase Report CSV</span>
          </button>
          {canCreate && (
            <button
              type="button"
              disabled={loading || suppliers.length === 0 || products.length === 0}
              onClick={openCreateModal}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>Create Purchase Order</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">PO Number</th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4">Order Date</th>
                <th className="py-3 px-4">Items</th>
                <th className="py-3 px-4 text-right">Total Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading purchase orders...
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No purchase orders match the selected status.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {po.poNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-800">{po.supplierName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{po.orderDate}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {po.items.map((i) => `${i.productName} (${i.quantity})`).join(', ')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrency(po.totalAmount, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          po.status === 'Received'
                            ? 'text-emerald-700'
                            : po.status === 'Cancelled'
                              ? 'text-red-700'
                              : po.status === 'Ordered'
                                ? 'text-blue-700'
                                : 'text-amber-700'
                        }`}
                      >
                        {po.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canCreate && po.status === 'Pending' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(po.id, 'Approved')}
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200 rounded hover:bg-blue-50"
                          >
                            Approve
                          </button>
                        )}
                        {canCreate && po.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(po.id, 'Ordered')}
                            className="px-2.5 py-1 text-xs font-medium text-indigo-700 border border-indigo-200 rounded hover:bg-indigo-50"
                          >
                            Mark Ordered
                          </button>
                        )}
                        {canReceive && (po.status === 'Ordered' || po.status === 'Approved' || po.status === 'Pending') && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(po.id, 'Received')}
                            className="px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-50 inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Receive
                          </button>
                        )}
                        {canCreate && po.status !== 'Received' && po.status !== 'Cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(po.id, 'Cancelled')}
                            className="px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded hover:bg-red-50"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create PO Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">Create Purchase Order</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close purchase order modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="po-sup" className="block text-xs font-medium text-slate-700 mb-1">
                    Supplier
                  </label>
                  <select
                    id="po-sup"
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.companyName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="po-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Order Date
                  </label>
                  <input
                    id="po-date"
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="po-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Initial Status
                  </label>
                  <select
                    id="po-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Approved">Approved</option>
                    <option value="Ordered">Ordered</option>
                    <option value="Received">Received (Immediate Stock In)</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-semibold text-slate-900">Order Line Items</h4>
                  <button
                    type="button"
                    onClick={addLine}
                    className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Product Row
                  </button>
                </div>

                <div className="space-y-2">
                  {lines.map((line, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-6">
                        <select
                          aria-label={`Purchase line ${idx + 1} product`}
                          value={line.productId}
                          onChange={(e) => updateLine(idx, { productId: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={String(p.id)}>
                              {p.sku} — {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min="1"
                          aria-label={`Purchase line ${idx + 1} quantity`}
                          value={line.quantity}
                          onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                          className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="col-span-3">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Purchase line ${idx + 1} unit cost`}
                          value={line.unitCost}
                          onChange={(e) => updateLine(idx, { unitCost: Number(e.target.value) })}
                          className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="col-span-1 text-right">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                            aria-label={`Remove row ${idx + 1}`}
                            className="p-1.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="po-disc" className="block text-xs font-medium text-slate-700 mb-1">
                      Discount ({currencySymbol})
                    </label>
                    <input
                      id="po-disc"
                      type="number"
                      min="0"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="po-tax" className="block text-xs font-medium text-slate-700 mb-1">
                      Tax / GST (%)
                    </label>
                    <input
                      id="po-tax"
                      type="number"
                      min="0"
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatCurrency(previewTotals.subtotal, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax ({taxRate}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrency(previewTotals.taxAmount, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200">
                    <span>Final Purchase Total</span>
                    <span className="font-mono tabular-nums">{formatCurrency(previewTotals.grandTotal, currencySymbol)}</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg disabled:opacity-60"
                >
                  {submitting ? 'Submitting...' : 'Save Purchase Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
