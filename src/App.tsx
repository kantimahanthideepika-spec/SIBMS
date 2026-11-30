import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardList,
  FileText,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Search,
  Settings,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken, type AuthUser } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { ProductsView } from './components/ProductsView';
import { InventoryView } from './components/InventoryView';
import { PurchasesView } from './components/PurchasesView';
import { SalesView } from './components/SalesView';
import { InvoicesView } from './components/InvoicesView';
import { SuppliersView } from './components/SuppliersView';
import { CustomersView } from './components/CustomersView';
import { FinanceView } from './components/FinanceView';
import { ReportsForecastView } from './components/ReportsForecastView';
import { SettingsView } from './components/SettingsView';

type ModuleKey =
  | 'dashboard'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'sales'
  | 'invoices'
  | 'suppliers'
  | 'customers'
  | 'finance'
  | 'reports'
  | 'settings';

interface NavItem {
  key: ModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: string[];
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Admin', 'Manager', 'Inventory Staff', 'Sales Staff'] },
  { key: 'products', label: 'Products', icon: Package, roles: ['Admin', 'Manager', 'Inventory Staff', 'Sales Staff'] },
  { key: 'inventory', label: 'Inventory', icon: Boxes, roles: ['Admin', 'Manager', 'Inventory Staff'] },
  { key: 'purchases', label: 'Purchases', icon: ClipboardList, roles: ['Admin', 'Manager', 'Inventory Staff'] },
  { key: 'sales', label: 'Sales', icon: ShoppingCart, roles: ['Admin', 'Manager', 'Sales Staff'] },
  { key: 'invoices', label: 'Invoices', icon: FileText, roles: ['Admin', 'Manager', 'Sales Staff'] },
  { key: 'suppliers', label: 'Suppliers', icon: Building2, roles: ['Admin', 'Manager', 'Inventory Staff'] },
  { key: 'customers', label: 'Customers', icon: Users, roles: ['Admin', 'Manager', 'Sales Staff'] },
  { key: 'finance', label: 'Finance', icon: IndianRupee, roles: ['Admin', 'Manager'] },
  { key: 'reports', label: 'Reports', icon: BarChart3, roles: ['Admin', 'Manager', 'Sales Staff'] },
  { key: 'settings', label: 'Settings', icon: Settings, roles: ['Admin', 'Manager', 'Inventory Staff', 'Sales Staff'] },
];

interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  createdAt: string;
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<ModuleKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [globalSearch, setGlobalSearch] = useState('');
  const [productSearchCarry, setProductSearchCarry] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₹');

  const visibleNavItems = useMemo(
    () => (user ? NAV_ITEMS.filter((item) => item.roles.includes(user.roleName)) : []),
    [user]
  );

  const loadNotificationsAndSettings = async () => {
    try {
      const [notifs, settings] = await Promise.all([
        apiRequest<NotificationItem[]>('/api/notifications'),
        apiRequest<Record<string, string>>('/api/settings'),
      ]);
      setNotifications(notifs);
      if (settings.currencySymbol) setCurrencySymbol(settings.currencySymbol);
    } catch {
      // Ignore background fetch issues
    }
  };

  useEffect(() => {
    if (user) {
      loadNotificationsAndSettings();
    }
  }, [user, activeTab]);

  const showToast = (msg: string) => {
    setToast(msg);
    loadNotificationsAndSettings();
    setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 4000);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    setProductSearchCarry(globalSearch.trim());
    setActiveTab('products');
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/api/notifications/mark-all-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // ignore
    }
  };

  const handleMarkRead = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch {
      // ignore
    }
  };

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeNavLabel = NAV_ITEMS.find((n) => n.key === activeTab)?.label || 'Dashboard';
  const formattedToday = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b1f3a] text-slate-100 no-print">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10">
          <img
            src="/src/assets/images/erp_company_logo_1796025532746.jpg"
            alt="ERP Brand Mark"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">Smart Inventory</p>
            <p className="text-[11px] text-slate-300 truncate">Business ERP</p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-white/15 text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs text-slate-300">
          <p className="font-medium text-white truncate">{user.fullName}</p>
          <p className="text-[11px] text-slate-400 truncate">{user.roleName}</p>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0b1f3a] text-slate-100 flex flex-col h-full z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <img
                  src="/src/assets/images/erp_company_logo_1796025532746.jpg"
                  alt="ERP Logo"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded object-cover"
                />
                <span className="text-sm font-bold text-white">Smart Inventory</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      isActive ? 'bg-white/15 text-white' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">{activeNavLabel}</h1>
            </div>
          </div>

          {/* Search, Notifications, Date, Profile & Logout */}
          <div className="flex items-center gap-3 shrink-0">
            <form onSubmit={handleGlobalSearchSubmit} className="hidden md:block relative w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search products, SKU..."
                aria-label="Global catalog search"
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </form>

            <span className="hidden xl:inline text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
              {formattedToday}
            </span>

            {/* Notifications Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="relative p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] bg-red-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-40 p-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <h2 className="text-sm font-bold text-slate-900">Alerts & Notifications</h2>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs font-medium text-blue-700 hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 mt-1">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">No alerts yet.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <div key={n.id} className={`py-2.5 text-xs ${n.isRead ? 'opacity-65' : ''}`}>
                          <div className="flex items-start justify-between gap-2">
                            <p className={`font-semibold ${n.severity === 'critical' ? 'text-red-700' : 'text-amber-700'}`}>
                              {n.title}
                            </p>
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => handleMarkRead(n.id)}
                                className="text-[11px] text-blue-700 hover:underline shrink-0"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                          <p className="text-slate-600 mt-0.5">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile + Logout */}
            <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200">
              <img
                src="/src/assets/images/avatar_erp_admin_1796025533339.jpg"
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 hidden sm:block"
              />
              <div className="hidden sm:block text-right">
                <p className="text-xs font-semibold text-slate-900 leading-tight whitespace-nowrap">{user.fullName}</p>
                <p className="text-[11px] text-slate-500 leading-tight whitespace-nowrap">{user.roleName}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Log out"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </header>

        {/* Action Toast */}
        {toast && (
          <div role="status" className="mx-4 sm:mx-6 mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800 flex items-center gap-2 no-print">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView onNavigate={(t) => setActiveTab(t as ModuleKey)} currencySymbol={currencySymbol} />
          )}
          {activeTab === 'products' && (
            <ProductsView
              user={user}
              initialSearch={productSearchCarry}
              currencySymbol={currencySymbol}
              onNotify={showToast}
            />
          )}
          {activeTab === 'inventory' && (
            <InventoryView user={user} currencySymbol={currencySymbol} onNotify={showToast} />
          )}
          {activeTab === 'purchases' && (
            <PurchasesView user={user} currencySymbol={currencySymbol} onNotify={showToast} />
          )}
          {activeTab === 'sales' && (
            <SalesView
              user={user}
              currencySymbol={currencySymbol}
              onNotify={showToast}
              onOpenInvoices={() => setActiveTab('invoices')}
            />
          )}
          {activeTab === 'invoices' && <InvoicesView currencySymbol={currencySymbol} />}
          {activeTab === 'suppliers' && (
            <SuppliersView user={user} currencySymbol={currencySymbol} onNotify={showToast} />
          )}
          {activeTab === 'customers' && (
            <CustomersView user={user} currencySymbol={currencySymbol} onNotify={showToast} />
          )}
          {activeTab === 'finance' && (
            <FinanceView user={user} currencySymbol={currencySymbol} onNotify={showToast} />
          )}
          {activeTab === 'reports' && <ReportsForecastView currencySymbol={currencySymbol} />}
          {activeTab === 'settings' && (
            <SettingsView
              user={user}
              onNotify={showToast}
              onSettingsUpdated={(s) => {
                if (s.currencySymbol) setCurrencySymbol(s.currencySymbol);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
