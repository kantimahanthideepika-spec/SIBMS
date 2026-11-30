import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, downloadCsv, formatCurrency, type AuthUser } from '../lib/api';

interface ProductItem {
  id: number;
  sku: string;
  barcode: string;
  name: string;
  categoryId: number;
  categoryName: string;
  supplierId: number;
  supplierName: string;
  description: string;
  purchasePrice: number;
  sellingPrice: number;
  currentStock: number;
  minStockLevel: number;
  unit: string;
  stockStatus: 'Nominal' | 'Low Stock' | 'Out of Stock';
  suggestedReorderQty: number;
  stockValuation: number;
  createdAt: string;
}

interface CategoryItem {
  id: number;
  name: string;
}

interface SupplierItem {
  id: number;
  companyName: string;
}

interface ProductsViewProps {
  user: AuthUser;
  initialSearch?: string;
  currencySymbol?: string;
  onNotify?: (msg: string) => void;
}

export function ProductsView({ user, initialSearch = '', currencySymbol = '₹', onNotify }: ProductsViewProps) {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState(initialSearch);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [modalMode, setModalMode] = useState<'add' | 'edit' | 'view' | null>(null);
  const [selected, setSelected] = useState<ProductItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductItem | null>(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    categoryId: '',
    supplierId: '',
    description: '',
    purchasePrice: '',
    sellingPrice: '',
    currentStock: '0',
    minStockLevel: '10',
    unit: 'Units',
  });

  const canWrite = ['Admin', 'Manager', 'Inventory Staff'].includes(user.roleName);
  const canDelete = ['Admin', 'Manager'].includes(user.roleName);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ sortBy, sortDir });
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);

      const [prodRes, catRes, supRes] = await Promise.all([
        apiRequest<ProductItem[]>(`/api/products?${params.toString()}`),
        apiRequest<CategoryItem[]>('/api/categories'),
        apiRequest<SupplierItem[]>('/api/suppliers'),
      ]);
      setProducts(prodRes);
      setCategories(catRes);
      setSuppliers(supRes);
    } catch (err: any) {
      setError(err.message || 'Failed to load product catalog.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search, categoryFilter, sortBy, sortDir]);

  const openAddModal = () => {
    setFormError('');
    setForm({
      name: '',
      sku: '',
      barcode: '',
      categoryId: categories[0]?.id ? String(categories[0].id) : '',
      supplierId: suppliers[0]?.id ? String(suppliers[0].id) : '',
      description: '',
      purchasePrice: '',
      sellingPrice: '',
      currentStock: '0',
      minStockLevel: '10',
      unit: 'Units',
    });
    setSelected(null);
    setModalMode('add');
  };

  const openEditModal = (p: ProductItem) => {
    setFormError('');
    setSelected(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      categoryId: String(p.categoryId),
      supplierId: String(p.supplierId),
      description: p.description,
      purchasePrice: String(p.purchasePrice),
      sellingPrice: String(p.sellingPrice),
      currentStock: String(p.currentStock),
      minStockLevel: String(p.minStockLevel),
      unit: p.unit,
    });
    setModalMode('edit');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      const payload = {
        name: form.name,
        sku: form.sku,
        barcode: form.barcode,
        categoryId: Number(form.categoryId),
        supplierId: Number(form.supplierId),
        description: form.description,
        purchasePrice: Number(form.purchasePrice),
        sellingPrice: Number(form.sellingPrice),
        currentStock: Number(form.currentStock),
        minStockLevel: Number(form.minStockLevel),
        unit: form.unit,
      };

      if (modalMode === 'add') {
        await apiRequest('/api/products', { method: 'POST', body: JSON.stringify(payload) });
        onNotify?.(`Product ${payload.sku} created.`);
      } else if (modalMode === 'edit' && selected) {
        await apiRequest(`/api/products/${selected.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onNotify?.(`Product ${payload.sku} updated.`);
      }
      setModalMode(null);
      await loadData();
    } catch (err: any) {
      setFormError(err.message || 'Unable to save product.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify?.(`Deleted ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      setFormError(err.message || 'Delete failed.');
      setDeleteTarget(null);
      setError(err.message || 'Delete failed.');
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      'products_catalog.csv',
      products.map((p) => ({
        ID: p.id,
        SKU: p.sku,
        Barcode: p.barcode,
        Name: p.name,
        Category: p.categoryName,
        Supplier: p.supplierName,
        PurchasePrice: p.purchasePrice,
        SellingPrice: p.sellingPrice,
        CurrentStock: p.currentStock,
        MinStockLevel: p.minStockLevel,
        Unit: p.unit,
        Status: p.stockStatus,
      }))
    );
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SKU, barcode..."
              aria-label="Search products"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort products"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':');
              setSortBy(field);
              setSortDir(dir as 'asc' | 'desc');
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="name:asc">Sort: Name (A-Z)</option>
            <option value="sku:asc">Sort: SKU</option>
            <option value="sellingPrice:desc">Sort: Price (High-Low)</option>
            <option value="currentStock:asc">Sort: Stock (Low-High)</option>
          </select>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={openAddModal}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Add Product</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-3">SKU</th>
                <th className="py-3 px-3">Product Name</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Supplier</th>
                <th className="py-3 px-3 text-right">Purchase</th>
                <th className="py-3 px-3 text-right">Selling</th>
                <th className="py-3 px-3 text-right">Stock</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Loading product catalog...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">{p.sku}</td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 max-w-[210px] truncate" title={p.name}>{p.name}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">{p.categoryName}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 truncate max-w-[140px]" title={p.supplierName}>{p.supplierName}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                      {formatCurrency(p.purchasePrice, currencySymbol)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                      {formatCurrency(p.sellingPrice, currencySymbol)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-900 whitespace-nowrap">
                      {p.currentStock} <span className="text-[11px] text-slate-500">{p.unit}</span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {p.stockStatus === 'Out of Stock' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                          <XCircle className="w-3.5 h-3.5" /> Out of Stock
                        </span>
                      ) : p.stockStatus === 'Low Stock' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" /> Low Stock
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-emerald-700">In Stock</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(p);
                            setModalMode('view');
                          }}
                          aria-label={`View ${p.name}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            aria-label={`Edit ${p.name}`}
                            className="p-1.5 text-slate-500 hover:text-blue-700 rounded"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label={`Delete ${p.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded"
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

      {/* Add / Edit Modal */}
      {(modalMode === 'add' || modalMode === 'edit') && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">
                {modalMode === 'add' ? 'Add New Product' : `Edit Product: ${selected?.sku}`}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {formError && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="prod-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Product Name *
                  </label>
                  <input
                    id="prod-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="prod-sku" className="block text-xs font-medium text-slate-700 mb-1">
                    SKU (Unique) *
                  </label>
                  <input
                    id="prod-sku"
                    type="text"
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="e.g. ELC-1099"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="prod-barcode" className="block text-xs font-medium text-slate-700 mb-1">
                    Barcode
                  </label>
                  <input
                    id="prod-barcode"
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="prod-unit" className="block text-xs font-medium text-slate-700 mb-1">
                    Unit of Measurement
                  </label>
                  <input
                    id="prod-unit"
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="prod-cat" className="block text-xs font-medium text-slate-700 mb-1">
                    Category *
                  </label>
                  <select
                    id="prod-cat"
                    required
                    value={form.categoryId}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="prod-sup" className="block text-xs font-medium text-slate-700 mb-1">
                    Supplier *
                  </label>
                  <select
                    id="prod-sup"
                    required
                    value={form.supplierId}
                    onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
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
                  <label htmlFor="prod-cost" className="block text-xs font-medium text-slate-700 mb-1">
                    Purchase Price ({currencySymbol}) *
                  </label>
                  <input
                    id="prod-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.purchasePrice}
                    onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="prod-sell" className="block text-xs font-medium text-slate-700 mb-1">
                    Selling Price ({currencySymbol}) *
                  </label>
                  <input
                    id="prod-sell"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.sellingPrice}
                    onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                {modalMode === 'add' && (
                  <div>
                    <label htmlFor="prod-stock" className="block text-xs font-medium text-slate-700 mb-1">
                      Opening Stock
                    </label>
                    <input
                      id="prod-stock"
                      type="number"
                      min="0"
                      value={form.currentStock}
                      onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="prod-min" className="block text-xs font-medium text-slate-700 mb-1">
                    Minimum Stock Level
                  </label>
                  <input
                    id="prod-min"
                    type="number"
                    min="0"
                    required
                    value={form.minStockLevel}
                    onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prod-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  id="prod-desc"
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : modalMode === 'add' ? 'Create Product' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Details Modal */}
      {modalMode === 'view' && selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <p className="text-xs font-mono text-slate-500">{selected.sku}</p>
                <h3 className="text-lg font-bold text-slate-900">{selected.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Close details"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm">
              <p className="text-slate-600">{selected.description || 'No description provided.'}</p>
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <p className="text-xs text-slate-500">Category</p>
                  <p className="font-medium text-slate-900">{selected.categoryName}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Supplier</p>
                  <p className="font-medium text-slate-900">{selected.supplierName}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Purchase Price</p>
                  <p className="font-mono font-medium text-slate-900">
                    {formatCurrency(selected.purchasePrice, currencySymbol)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Selling Price</p>
                  <p className="font-mono font-medium text-slate-900">
                    {formatCurrency(selected.sellingPrice, currencySymbol)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Current Stock</p>
                  <p className="font-mono font-medium text-slate-900">
                    {selected.currentStock} {selected.unit} (Min {selected.minStockLevel})
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Inventory Valuation</p>
                  <p className="font-mono font-medium text-slate-900">
                    {formatCurrency(selected.stockValuation, currencySymbol)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-slate-900">Delete Product?</h3>
            <p className="text-sm text-slate-600 mt-2">
              Are you sure you want to delete <strong>{deleteTarget.name}</strong> ({deleteTarget.sku})? This
              action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
