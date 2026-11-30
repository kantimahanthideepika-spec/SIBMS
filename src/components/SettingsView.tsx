import React, { useEffect, useState } from 'react';
import { Shield, Save } from 'lucide-react';
import { apiRequest, type AuthUser } from '../lib/api';

interface SettingsViewProps {
  user: AuthUser;
  onNotify?: (msg: string) => void;
  onSettingsUpdated?: (settings: Record<string, string>) => void;
}

export function SettingsView({ user, onNotify, onSettingsUpdated }: SettingsViewProps) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [usersList, setUsersList] = useState<
    Array<{ id: number; fullName: string; email: string; roleName: string; isActive: boolean }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: number; userName: string; action: string; entityType: string; details: string; createdAt: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const isAdmin = user.roleName === 'Admin';
  const canViewGovernance = ['Admin', 'Manager'].includes(user.roleName);

  const loadSettings = async () => {
    setLoading(true);
    setError('');
    try {
      const s = await apiRequest<Record<string, string>>('/api/settings');
      setSettings(s);
      if (canViewGovernance) {
        const [uRes, aRes] = await Promise.all([apiRequest<any[]>('/api/users'), apiRequest<any[]>('/api/audit-logs')]);
        setUsersList(uRes);
        setAuditLogs(aRes);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setError('');
    try {
      const updated = await apiRequest<Record<string, string>>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      onSettingsUpdated?.(updated);
      onNotify?.('System settings saved.');
    } catch (err: any) {
      setError(err.message || 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleUpdate = async (userId: number, roleName: string, isActive: boolean) => {
    try {
      await apiRequest(`/api/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ roleName, isActive }),
      });
      onNotify?.('User permissions updated.');
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Role update failed.');
    }
  };

  if (loading) {
    return <div className="p-8 bg-white border border-slate-200 rounded-xl text-center text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Company & Inventory Governance Settings */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-bold text-slate-900">Business & Inventory Policy</h3>
            <p className="text-xs text-slate-500">
              Invoice branding, GST defaults, and stock control rules ({isAdmin ? 'Admin Editable' : 'Read Only'})
            </p>
          </div>
          <span className="text-xs font-medium text-slate-600 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <Shield className="w-4 h-4 text-blue-700 shrink-0" /> Active Role: {user.roleName}
          </span>
        </div>

        <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company Legal Name</label>
              <input
                disabled={!isAdmin}
                value={settings.companyName || ''}
                onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company GSTIN</label>
              <input
                disabled={!isAdmin}
                value={settings.companyGstin || ''}
                onChange={(e) => setSettings({ ...settings, companyGstin: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Billing Phone</label>
              <input
                disabled={!isAdmin}
                value={settings.companyPhone || ''}
                onChange={(e) => setSettings({ ...settings, companyPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default GST Rate (%)</label>
              <input
                type="number"
                disabled={!isAdmin}
                value={settings.defaultGstRate || '18'}
                onChange={(e) => setSettings({ ...settings, defaultGstRate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Registered Address</label>
            <input
              disabled={!isAdmin}
              value={settings.companyAddress || ''}
              onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100"
            />
          </div>

          <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <div>
              <p className="text-sm font-medium text-slate-900">Allow Negative Stock (Admin Override)</p>
              <p className="text-xs text-slate-500">
                By default, negative stock is strictly blocked. Enable only if backordered dispatches are permitted.
              </p>
            </div>
            <input
              type="checkbox"
              aria-label="Allow negative stock"
              disabled={!isAdmin}
              checked={settings.allowNegativeStock === 'true'}
              onChange={(e) => setSettings({ ...settings, allowNegativeStock: e.target.checked ? 'true' : 'false' })}
              className="w-4 h-4 accent-[#0b1f3a]"
            />
          </div>

          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0b1f3a] hover:bg-[#132f54] rounded-lg inline-flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Role-Based Access Control (Users) */}
      {canViewGovernance && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-slate-900 mb-1">Role-Based Access Control (Users)</h3>
          <p className="text-xs text-slate-500 mb-4">Manage staff roles across Admin, Manager, Inventory Staff, and Sales Staff</p>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">User</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{u.fullName}</td>
                    <td className="py-2.5 px-3 text-slate-600 font-mono text-xs">{u.email}</td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={!isAdmin || u.id === user.id}
                        aria-label={`Role for ${u.fullName}`}
                        value={u.roleName}
                        onChange={(e) => handleRoleUpdate(u.id, e.target.value, u.isActive)}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white disabled:bg-slate-100"
                      >
                        <option value="Admin">Admin</option>
                        <option value="Manager">Manager</option>
                        <option value="Inventory Staff">Inventory Staff</option>
                        <option value="Sales Staff">Sales Staff</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        disabled={!isAdmin || u.id === user.id}
                        onClick={() => handleRoleUpdate(u.id, u.roleName, !u.isActive)}
                        className={`text-xs font-medium ${u.isActive ? 'text-emerald-700' : 'text-red-700'} disabled:opacity-50`}
                      >
                        {u.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Audit Logs */}
      {canViewGovernance && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-slate-900 mb-1">Security & Operational Audit Trail</h3>
          <p className="text-xs text-slate-500 mb-4">Immutable log of critical ERP mutations and sign-in events</p>
          <div className="overflow-x-auto max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Actor</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900">{log.userName}</td>
                    <td className="py-2 px-3 font-mono text-blue-700">{log.action}</td>
                    <td className="py-2 px-3 text-slate-700">{log.details}</td>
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
