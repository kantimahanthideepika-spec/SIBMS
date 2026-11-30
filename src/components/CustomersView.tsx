import React, { useEffect, useState } from 'react';
import { Edit3, Eye, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest, formatCurrency, type AuthUser } from '../lib/api';

interface Customer {
  id: number;
  customerCode: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  totalOrders: number;
  totalPurchases: number;
  outstandingBalance: number;
}

interface CustomersViewProps {
  user: AuthUser;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
}

export function CustomersView({ user, currencySymbol = '₹', onNotify }: CustomersViewProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modal, setModal] = useState<'add' | 'edit' | 'view' | null>(null);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [history, setHistory] = useState<{ salesOrders: any[]; invoices: any[] } | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    gstin: '',
  });

  const canWrite = ['Admin', 'Manager', 'Sales Staff'].includes(user.roleName);
  const canDelete = ['Admin', 'Manager'].includes(user.roleName);

  const loadCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<Customer[]>('/api/customers');
      setCustomers(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load customers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const openView = async (c: Customer) => {
    setSelected(c);
    setModal('view');
    setHistory(null);
    try {
      const h = await apiRequest<{ salesOrders: any[]; invoices: any[] }>(`/api/customers/${c.id}/history`);
      setHistory(h);
    } catch {
      // ignore
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (modal === 'add') {
        await apiRequest('/api/customers', { method: 'POST', body: JSON.stringify(form) });
        onNotify?.('Customer added.');
      } else if (modal === 'edit' && selected) {
        await apiRequest(`/api/customers/${selected.id}`, { method: 'PUT', body: JSON.stringify(form) });
        onNotify?.('Customer updated.');
      }
      setModal(null);
      await loadCustomers();
    } catch (err: any) {
      setError(err.message || 'Failed to save customer.');
    }
  };

  const handleDelete = async (c: Customer) => {
    try {
      await apiRequest(`/api/customers/${c.id}`, { method: 'DELETE' });
      onNotify?.(`Deleted customer ${c.name}.`);
      await loadCustomers();
    } catch (err: any) {
      setError(err.message || 'Cannot delete customer.');
    }
  };

  const filtered = customers.filter((c) => {
    const q = search.toLowerCase();
    return (
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.customerCode.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name, code, phone, email..."
            aria-label="Search customers"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => {
              setForm({ name: '', phone: '', email: '', address: '', gstin: '' });
              setSelected(null);
              setModal('add');
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        )}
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
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Customer Name</th>
                <th className="py-3 px-4">Phone / Email</th>
                <th className="py-3 px-4">GSTIN</th>
                <th className="py-3 px-4 text-right">Orders</th>
                <th className="py-3 px-4 text-right">Total Purchases</th>
                <th className="py-3 px-4 text-right">Outstanding</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Loading customers...
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{c.customerCode}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{c.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p className="font-mono">{c.phone}</p>
                      <p>{c.email}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{c.gstin || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{c.totalOrders}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(c.totalPurchases, currencySymbol)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        c.outstandingBalance > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrency(c.outstandingBalance, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openView(c)}
                          aria-label={`View ${c.name}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelected(c);
                              setForm({
                                name: c.name,
                                phone: c.phone,
                                email: c.email,
                                address: c.address,
                                gstin: c.gstin,
                              });
                              setModal('edit');
                            }}
                            aria-label={`Edit ${c.name}`}
                            className="p-1.5 text-slate-500 hover:text-blue-700"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(c)}
                            aria-label={`Delete ${c.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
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

      {(modal === 'add' || modal === 'edit') && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">
                {modal === 'add' ? 'Add Customer' : `Edit ${selected?.name}`}
              </h3>
              <button type="button" onClick={() => setModal(null)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Customer / Business Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
                  <input
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                <input
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Billing Address *</label>
                <textarea
                  required
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setModal(null)} className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] rounded-lg">
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === 'view' && selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <p className="text-xs font-mono text-slate-500">{selected.customerCode}</p>
                <h3 className="text-lg font-bold text-slate-900">{selected.name}</h3>
              </div>
              <button type="button" onClick={() => setModal(null)} aria-label="Close" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4 text-sm">
              <p className="text-slate-600">{selected.address}</p>
              <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500 block">Total Purchases</span>
                  <span className="font-mono font-bold text-slate-900">{formatCurrency(selected.totalPurchases, currencySymbol)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Outstanding Balance</span>
                  <span className="font-mono font-bold text-amber-700">{formatCurrency(selected.outstandingBalance, currencySymbol)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">GSTIN</span>
                  <span className="font-mono font-semibold text-slate-900">{selected.gstin || 'Unregistered'}</span>
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-slate-900 mb-2">Sales Order History</h4>
                {!history ? (
                  <p className="text-xs text-slate-500">Loading...</p>
                ) : history.salesOrders.length === 0 ? (
                  <p className="text-xs text-slate-500">No sales orders yet.</p>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2">Order #</th>
                        <th className="py-2">Date</th>
                        <th className="py-2">Payment</th>
                        <th className="py-2 text-right">Grand Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {history.salesOrders.map((so) => (
                        <tr key={so.id}>
                          <td className="py-2 font-mono">{so.orderNumber}</td>
                          <td className="py-2 font-mono">{so.orderDate}</td>
                          <td className="py-2">{so.paymentStatus}</td>
                          <td className="py-2 text-right font-mono">{formatCurrency(so.grandTotal, currencySymbol)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
