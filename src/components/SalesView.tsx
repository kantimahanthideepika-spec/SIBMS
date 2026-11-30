import React, { useEffect, useState } from 'react';
import { CreditCard, FileText, Plus, Trash2, X } from 'lucide-react';
import { apiRequest, formatCurrency, type AuthUser } from '../lib/api';
import { calculateOrderTotals } from '../utils/erpMath';

interface SalesOrder {
  id: number;
  orderNumber: string;
  customerId: number;
  customerName: string;
  invoiceNumber: string;
  invoiceId: number | null;
  paymentStatus: 'Paid' | 'Unpaid' | 'Partially Paid';
  orderStatus: string;
  subtotal: number;
  discountAmount: number;
  gstAmount: number;
  grandTotal: number;
  paidAmount: number;
  orderDate: string;
  items: Array<{
    id: number;
    productId: number;
    productName: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
}

interface CustomerOpt {
  id: number;
  name: string;
}

interface ProductOpt {
  id: number;
  sku: string;
  name: string;
  sellingPrice: number;
  purchasePrice: number;
  currentStock: number;
  unit: string;
}

interface SalesViewProps {
  user: AuthUser;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
  onOpenInvoices?: () => void;
}

export function SalesView({ user, currencySymbol = '₹', onNotify, onOpenInvoices }: SalesViewProps) {
  const [sales, setSales] = useState<SalesOrder[]>([]);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [paymentFilter, setPaymentFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create Sale Modal
  const [showCreate, setShowCreate] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Unpaid' | 'Partially Paid'>('Paid');
  const [paidAmount, setPaidAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [gstRate, setGstRate] = useState('18');
  const [lines, setLines] = useState<Array<{ productId: string; quantity: number; unitPrice: number }>>([]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Payment Modal
  const [payTarget, setPayTarget] = useState<SalesOrder | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Bank Transfer');

  const canCreate = ['Admin', 'Manager', 'Sales Staff'].includes(user.roleName);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [salesRes, custRes, prodRes] = await Promise.all([
        apiRequest<SalesOrder[]>('/api/sales'),
        apiRequest<CustomerOpt[]>('/api/customers'),
        apiRequest<ProductOpt[]>('/api/products'),
      ]);
      setSales(salesRes);
      setCustomers(custRes);
      setProducts(prodRes);
    } catch (err: any) {
      setError(err.message || 'Failed to load sales orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setFormError('');
    setCustomerId(customers[0]?.id ? String(customers[0].id) : '');
    const inStockProd = products.find((p) => p.currentStock > 0) || products[0];
    setLines(
      inStockProd ? [{ productId: String(inStockProd.id), quantity: 1, unitPrice: inStockProd.sellingPrice }] : []
    );
    setDiscountAmount('0');
    setGstRate('18');
    setPaymentStatus('Paid');
    setPaidAmount('0');
    setShowCreate(true);
  };

  const addLine = () => {
    const p = products.find((x) => x.currentStock > 0) || products[0];
    if (!p) return;
    setLines([...lines, { productId: String(p.id), quantity: 1, unitPrice: p.sellingPrice }]);
  };

  const updateLine = (idx: number, patch: Partial<{ productId: string; quantity: number; unitPrice: number }>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.productId) {
          const prod = products.find((x) => String(x.id) === patch.productId);
          if (prod) next.unitPrice = prod.sellingPrice;
        }
        return next;
      })
    );
  };

  const totals = calculateOrderTotals(
    lines.map((l) => {
      const prod = products.find((p) => String(p.id) === l.productId);
      return {
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        costPrice: prod?.purchasePrice || 0,
        taxRate: Number(gstRate || 18),
      };
    }),
    Number(discountAmount || 0),
    Number(gstRate || 18)
  );

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ salesOrder: SalesOrder; invoice: { invoiceNumber: string } }>('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          customerId: Number(customerId),
          orderDate,
          paymentStatus,
          paidAmount: paymentStatus === 'Partially Paid' ? Number(paidAmount || 0) : undefined,
          paymentMethod,
          discountAmount: Number(discountAmount || 0),
          gstRate: Number(gstRate || 18),
          items: lines.map((l) => ({
            productId: Number(l.productId),
            quantity: Number(l.quantity),
            unitPrice: Number(l.unitPrice),
            taxRate: Number(gstRate || 18),
          })),
        }),
      });
      setShowCreate(false);
      onNotify?.(`Sales Order ${res.salesOrder.orderNumber} confirmed & Invoice ${res.invoice.invoiceNumber} generated.`);
      await loadData();
    } catch (err: any) {
      setFormError(err.message || 'Unable to confirm sales order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      await apiRequest(`/api/sales/${payTarget.id}/payment`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(payAmount), method: payMethod }),
      });
      onNotify?.(`Payment recorded for ${payTarget.orderNumber}.`);
      setPayTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Payment update failed.');
    }
  };

  const filteredSales =
    paymentFilter === 'All' ? sales : sales.filter((s) => s.paymentStatus === paymentFilter);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {['All', 'Paid', 'Partially Paid', 'Unpaid'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setPaymentFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                paymentFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          {onOpenInvoices && (
            <button
              type="button"
              onClick={onOpenInvoices}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              <span>View Invoices</span>
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              disabled={loading || customers.length === 0 || products.length === 0}
              onClick={openCreateModal}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>New Sales Order</span>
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
                <th className="py-3 px-4">Order #</th>
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Subtotal</th>
                <th className="py-3 px-4 text-right">GST</th>
                <th className="py-3 px-4 text-right">Grand Total</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Loading sales orders...
                  </td>
                </tr>
              ) : filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No sales orders match this filter.
                  </td>
                </tr>
              ) : (
                filteredSales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {s.orderNumber}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-blue-700 whitespace-nowrap">{s.invoiceNumber}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{s.customerName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{s.orderDate}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(s.subtotal, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(s.gstAmount, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(s.grandTotal, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          s.paymentStatus === 'Paid'
                            ? 'text-emerald-700'
                            : s.paymentStatus === 'Partially Paid'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {s.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canCreate && s.paymentStatus !== 'Paid' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayTarget(s);
                            setPayAmount(String(Math.max(0, s.grandTotal - s.paidAmount).toFixed(2)));
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200 rounded hover:bg-blue-50 inline-flex items-center gap-1"
                        >
                          <CreditCard className="w-3.5 h-3.5" /> Record Payment
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Sales Order Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">New Sales Order & Automatic Invoice</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close sales modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSale} className="mt-5 space-y-5">
              {formError && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="so-cust" className="block text-xs font-medium text-slate-700 mb-1">
                    Customer
                  </label>
                  <select
                    id="so-cust"
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="so-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Order Date
                  </label>
                  <input
                    id="so-date"
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="so-pay-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Payment Status
                  </label>
                  <select
                    id="so-pay-status"
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Partially Paid">Partially Paid</option>
                    <option value="Unpaid">Unpaid</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-semibold text-slate-900">Products</h4>
                  <button
                    type="button"
                    onClick={addLine}
                    className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Item
                  </button>
                </div>

                <div className="space-y-2">
                  {lines.map((line, idx) => {
                    const pInfo = products.find((p) => String(p.id) === line.productId);
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-6">
                          <select
                            aria-label={`Sale item ${idx + 1} product`}
                            value={line.productId}
                            onChange={(e) => updateLine(idx, { productId: e.target.value })}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                          >
                            {products.map((p) => (
                              <option key={p.id} value={String(p.id)}>
                                {p.sku} — {p.name} (Stock: {p.currentStock})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min="1"
                            aria-label={`Sale item ${idx + 1} quantity`}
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
                            aria-label={`Sale item ${idx + 1} unit price`}
                            value={line.unitPrice}
                            onChange={(e) => updateLine(idx, { unitPrice: Number(e.target.value) })}
                            className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                          />
                          {pInfo && line.quantity > pInfo.currentStock && (
                            <p className="text-[11px] text-red-600 mt-0.5">Exceeds stock ({pInfo.currentStock})</p>
                          )}
                        </div>
                        <div className="col-span-1 text-right">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                              aria-label={`Remove sale row ${idx + 1}`}
                              className="p-1.5 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="so-disc" className="block text-xs font-medium text-slate-700 mb-1">
                        Discount ({currencySymbol})
                      </label>
                      <input
                        id="so-disc"
                        type="number"
                        min="0"
                        value={discountAmount}
                        onChange={(e) => setDiscountAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="so-gst" className="block text-xs font-medium text-slate-700 mb-1">
                        GST Rate (%)
                      </label>
                      <input
                        id="so-gst"
                        type="number"
                        min="0"
                        value={gstRate}
                        onChange={(e) => setGstRate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  {paymentStatus === 'Partially Paid' && (
                    <div>
                      <label htmlFor="so-partial" className="block text-xs font-medium text-slate-700 mb-1">
                        Amount Received Now ({currencySymbol})
                      </label>
                      <input
                        id="so-partial"
                        type="number"
                        min="0"
                        step="0.01"
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  )}
                  {paymentStatus !== 'Unpaid' && (
                    <div>
                      <label htmlFor="so-method" className="block text-xs font-medium text-slate-700 mb-1">
                        Payment Method
                      </label>
                      <select
                        id="so-method"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="Bank Transfer">Bank Transfer (NEFT/RTGS)</option>
                        <option value="Corporate UPI">Corporate UPI</option>
                        <option value="Card">Corporate Card</option>
                        <option value="Cash">Cash</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatCurrency(totals.subtotal, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">-{formatCurrency(totals.discountAmount, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>GST ({gstRate}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrency(totals.taxAmount, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-200 text-base">
                    <span>Grand Total</span>
                    <span className="font-mono tabular-nums">{formatCurrency(totals.grandTotal, currencySymbol)}</span>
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
                  {submitting ? 'Processing...' : 'Confirm Sale & Generate Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-slate-900">Record Payment: {payTarget.invoiceNumber}</h3>
            <p className="text-xs text-slate-500 mt-1">
              Balance due: {formatCurrency(Math.max(0, payTarget.grandTotal - payTarget.paidAmount), currencySymbol)}
            </p>
            <form onSubmit={handleRecordPayment} className="mt-4 space-y-4">
              <div>
                <label htmlFor="pay-amt" className="block text-xs font-medium text-slate-700 mb-1">
                  Payment Amount ({currencySymbol})
                </label>
                <input
                  id="pay-amt"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="pay-mth" className="block text-xs font-medium text-slate-700 mb-1">
                  Method
                </label>
                <select
                  id="pay-mth"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Corporate UPI">Corporate UPI</option>
                  <option value="Card">Card</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] rounded-lg"
                >
                  Apply Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
