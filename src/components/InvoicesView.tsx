import { useEffect, useState } from 'react';
import { Download, Eye, Printer, Search, X } from 'lucide-react';
import { apiRequest, downloadInvoicePdf, formatCurrency, type InvoiceRecord } from '../lib/api';

interface InvoicesViewProps {
  currencySymbol?: string;
}

export function InvoicesView({ currencySymbol = '₹' }: InvoicesViewProps) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<InvoiceRecord | null>(null);

  const loadInvoices = async () => {
    setLoading(true);
    setError('');
    try {
      const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiRequest<InvoiceRecord[]>(`/api/invoices${q}`);
      setInvoices(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvoices();
  }, [search]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice #, sales order #, or customer..."
            aria-label="Search invoices"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>
        <p className="text-xs text-slate-500 font-mono tabular-nums">{invoices.length} invoices recorded</p>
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
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Order #</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Invoice Date</th>
                <th className="py-3 px-4 text-right">Grand Total</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Loading invoices...
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No invoices found.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                      {inv.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{inv.orderNumber}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{inv.customerName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{inv.invoiceDate}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(inv.grandTotal, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(inv.paidAmount, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          inv.paymentStatus === 'Paid'
                            ? 'text-emerald-700'
                            : inv.paymentStatus === 'Partially Paid'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {inv.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelected(inv)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadInvoicePdf(inv)}
                          className="px-2.5 py-1 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Printable Invoice Preview Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-8">
            <div className="no-print flex items-center justify-between pb-4 border-b border-slate-200 mb-6">
              <h3 className="text-base font-bold text-slate-900">Invoice Preview: {selected.invoiceNumber}</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => downloadInvoicePdf(selected)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#0b1f3a] rounded-lg inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close invoice preview"
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Invoice Sheet */}
            <div className="space-y-6">
              <div className="flex flex-wrap justify-between gap-4 pb-6 border-b border-slate-200">
                <div className="flex items-start gap-3">
                  <img
                    src="/src/assets/images/erp_company_logo_1796025532746.jpg"
                    alt="Company Logo"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover"
                  />
                  <div>
                    <h4 className="text-lg font-bold text-slate-900">{selected.company.name}</h4>
                    <p className="text-xs text-slate-600">{selected.company.address}</p>
                    <p className="text-xs text-slate-600 font-mono mt-0.5">
                      GSTIN: {selected.company.gstin} · {selected.company.phone}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Tax Invoice</p>
                  <p className="text-lg font-bold font-mono text-slate-900">{selected.invoiceNumber}</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Date: <span className="font-mono">{selected.invoiceDate}</span> · Due:{' '}
                    <span className="font-mono">{selected.dueDate}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase">Billed To</p>
                  <p className="font-bold text-slate-900 mt-1">{selected.customerName}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{selected.customerAddress}</p>
                  <p className="text-xs text-slate-600">{selected.customerPhone} · {selected.customerEmail}</p>
                  {selected.customerGstin && (
                    <p className="text-xs font-mono text-slate-700 mt-0.5">GSTIN: {selected.customerGstin}</p>
                  )}
                </div>
                <div className="sm:text-right">
                  <p className="text-xs font-semibold text-slate-500 uppercase">Order Reference</p>
                  <p className="font-mono font-semibold text-slate-900 mt-1">{selected.orderNumber}</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Payment Status:{' '}
                    <span className="font-semibold text-slate-900">{selected.paymentStatus}</span>
                  </p>
                </div>
              </div>

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-xs font-semibold text-slate-700">
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3">Item Description</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Unit Price</th>
                    <th className="py-2.5 px-3 text-right">GST</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {selected.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-600">{item.sku}</td>
                      <td className="py-2.5 px-3 text-slate-900">{item.productName}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{item.quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(item.unitPrice, currencySymbol)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{item.gstRate}%</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                        {formatCurrency(item.lineTotal, currencySymbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end">
                <div className="w-full max-w-xs space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatCurrency(selected.subtotal, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(selected.discountAmount, currencySymbol)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Total GST</span>
                    <span className="font-mono tabular-nums">{formatCurrency(selected.gstAmount, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                    <span>Grand Total</span>
                    <span className="font-mono tabular-nums">{formatCurrency(selected.grandTotal, currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Amount Paid</span>
                    <span className="font-mono tabular-nums">{formatCurrency(selected.paidAmount, currencySymbol)}</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 text-xs text-slate-500">
                <p className="font-semibold text-slate-700">Terms & Conditions</p>
                <p className="mt-1">{selected.terms}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
