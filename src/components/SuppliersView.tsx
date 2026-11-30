import React, { useEffect, useState } from 'react';
import { Edit3, Eye, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest, formatCurrency, type AuthUser } from '../lib/api';

interface Supplier {
  id: number;
  supplierCode: string;
  name: string;
  companyName: string;
  contactNumber: string;
  email: string;
  address: string;
  gstin: string;
  productCount: number;
  productsSupplied: string[];
  totalOrders: number;
  totalPurchased: number;
}

interface SuppliersViewProps {
  user: AuthUser;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
}

export function SuppliersView({ user, currencySymbol = '₹', onNotify }: SuppliersViewProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modal, setModal] = useState<'add' | 'edit' | 'view' | null>(null);
  const [selected, setSelected] = useState<Supplier | null>(null);
  const [history, setHistory] = useState<{ purchaseOrders: any[]; products: any[] } | null>(null);
  const [form, setForm] = useState({
    name: '',
    companyName: '',
    contactNumber: '',
    email: '',
    address: '',
    gstin: '',
  });

  const canWrite = ['Admin', 'Manager'].includes(user.roleName);

  const loadSuppliers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<Supplier[]>('/api/suppliers');
      setSuppliers(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load suppliers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
  }, []);

  const openView = async (s: Supplier) => {
    setSelected(s);
    setModal('view');
    setHistory(null);
    try {
      const h = await apiRequest<{ purchaseOrders: any[]; products: any[] }>(`/api/suppliers/${s.id}/history`);
      setHistory(h);
    } catch {
      // Handled gracefully
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (modal === 'add') {
        await apiRequest('/api/suppliers', { method: 'POST', body: JSON.stringify(form) });
        onNotify?.('Supplier added.');
      } else if (modal === 'edit' && selected) {
        await apiRequest(`/api/suppliers/${selected.id}`, { method: 'PUT', body: JSON.stringify(form) });
        onNotify?.('Supplier updated.');
      }
      setModal(null);
      await loadSuppliers();
    } catch (err: any) {
      setError(err.message || 'Failed to save supplier.');
    }
  };

  const handleDelete = async (s: Supplier) => {
    try {
      await apiRequest(`/api/suppliers/${s.id}`, { method: 'DELETE' });
      onNotify?.(`Removed supplier ${s.companyName}.`);
      await loadSuppliers();
    } catch (err: any) {
      setError(err.message || 'Cannot delete supplier.');
    }
  };

  const filtered = suppliers.filter((s) => {
    const q = search.toLowerCase();
    return (
      !q ||
      s.companyName.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.supplierCode.toLowerCase().includes(q) ||
      s.gstin.toLowerCase().includes(q)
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
            placeholder="Search supplier company, contact, GSTIN..."
            aria-label="Search suppliers"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => {
              setForm({ name: '', companyName: '', contactNumber: '', email: '', address: '', gstin: '' });
              setSelected(null);
              setModal('add');
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Supplier</span>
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
                <th className="py-3 px-4">Company & Contact</th>
                <th className="py-3 px-4">Phone / Email</th>
                <th className="py-3 px-4">GSTIN</th>
                <th className="py-3 px-4 text-right">SKUs Supplied</th>
                <th className="py-3 px-4 text-right">Total Purchased</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading suppliers...
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{s.supplierCode}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{s.companyName}</p>
                      <p className="text-xs text-slate-500">{s.name}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p className="font-mono">{s.contactNumber}</p>
                      <p>{s.email}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{s.gstin || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{s.productCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(s.totalPurchased, currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openView(s)}
                          aria-label={`View ${s.companyName}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelected(s);
                                setForm({
                                  name: s.name,
                                  companyName: s.companyName,
                                  contactNumber: s.contactNumber,
                                  email: s.email,
                                  address: s.address,
                                  gstin: s.gstin,
                                });
                                setModal('edit');
                              }}
                              aria-label={`Edit ${s.companyName}`}
                              className="p-1.5 text-slate-500 hover:text-blue-700"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(s)}
                              aria-label={`Delete ${s.companyName}`}
                              className="p-1.5 text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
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
                {modal === 'add' ? 'Add Supplier' : `Edit ${selected?.companyName}`}
              </h3>
              <button type="button" onClick={() => setModal(null)} aria-label="Close modal" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Company Name *</label>
                <input
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contact Name *</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
                  <input
                    required
                    value={form.contactNumber}
                    onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                  <input
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address *</label>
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
                  Save Supplier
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
                <p className="text-xs font-mono text-slate-500">{selected.supplierCode}</p>
                <h3 className="text-lg font-bold text-slate-900">{selected.companyName}</h3>
              </div>
              <button type="button" onClick={() => setModal(null)} aria-label="Close" className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4 text-sm">
              <p className="text-slate-600">{selected.address}</p>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div><span className="text-slate-500">Contact:</span> {selected.name} ({selected.contactNumber})</div>
                <div><span className="text-slate-500">GSTIN:</span> <span className="font-mono">{selected.gstin || 'N/A'}</span></div>
              </div>
              <div>
                <h4 className="font-semibold text-slate-900 mb-2">Supplied Products</h4>
                <p className="text-xs text-slate-600">{selected.productsSupplied.join(', ') || 'None assigned yet.'}</p>
              </div>
              <div>
                <h4 className="font-semibold text-slate-900 mb-2">Purchase Order History</h4>
                {!history ? (
                  <p className="text-xs text-slate-500">Loading history...</p>
                ) : history.purchaseOrders.length === 0 ? (
                  <p className="text-xs text-slate-500">No purchase orders recorded.</p>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2">PO #</th>
                        <th className="py-2">Date</th>
                        <th className="py-2">Status</th>
                        <th className="py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {history.purchaseOrders.map((po) => (
                        <tr key={po.id}>
                          <td className="py-2 font-mono">{po.poNumber}</td>
                          <td className="py-2 font-mono">{po.orderDate}</td>
                          <td className="py-2">{po.status}</td>
                          <td className="py-2 text-right font-mono">{formatCurrency(po.totalAmount, currencySymbol)}</td>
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
