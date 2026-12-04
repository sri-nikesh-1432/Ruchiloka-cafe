'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus, Save, Settings, Tag } from 'lucide-react';
import type { AdjustmentReasonDto, InventorySettingsDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

export default function InventorySecuritySettingsPage() {
  const { user, pushToast } = useApp();
  const canUpdate = canUser(user, 'settings.manage');

  const [settings, setSettings] = useState<InventorySettingsDto | null>(null);
  const [reasons, setReasons] = useState<AdjustmentReasonDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Add custom stock adjustment reason state
  const [newReasonLabel, setNewReasonLabel] = useState('');
  const [newReasonDir, setNewReasonDir] = useState<'ANY' | 'INCREASE' | 'DECREASE'>('ANY');
  const [newReasonExplain, setNewReasonExplain] = useState(false);
  const [addingReason, setAddingReason] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [data, reasonList] = await Promise.all([
        api.inventory.getSettings(),
        api.inventory.listReasons().catch(() => []),
      ]);
      setSettings(data);
      setReasons(reasonList);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load settings', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await api.inventory.updateSettings({
        defaultMinimumStock: Number(settings.defaultMinimumStock),
        defaultCriticalStock: Number(settings.defaultCriticalStock),
        expiryWarningDays: Number(settings.expiryWarningDays),
        invitationExpiryHours: Number(settings.invitationExpiryHours),
        requireReasonForManualAdjust: settings.requireReasonForManualAdjust,
        allowWaiterViewStockQty: settings.allowWaiterViewStockQty,
        enableExpiryAlerts: settings.enableExpiryAlerts,
      });
      setSettings(updated);
      pushToast({ title: 'Inventory & security governance settings updated.', tone: 'accent' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to save settings', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleAddReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReasonLabel.trim()) return;
    setAddingReason(true);
    try {
      await api.inventory.createReason({
        label: newReasonLabel.trim(),
        defaultDirection: newReasonDir,
        requiresExplanation: newReasonExplain,
      });
      pushToast({ title: `Added stock reason "${newReasonLabel.trim()}".`, tone: 'accent' });
      setNewReasonLabel('');
      setNewReasonExplain(false);
      await loadSettings();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to add reason', tone: 'error' });
    } finally {
      setAddingReason(false);
    }
  };

  return (
    <AdminShell
      title="Policies & Stock Reasons"
      subtitle="Set simple house rules for stock thresholds, floor visibility, invitation windows, and custom movement reasons."
      breadcrumbs={[{ label: 'Settings' }]}
      requiredAnyPermissions={['settings.view', 'settings.manage']}
      actions={
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 font-sans text-xs font-medium text-[#24160E] hover:border-[#B46233]"
        >
          Café Menu, Reservations &amp; Reviews
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      }
    >
      {loading || !settings ? (
        <div className="rounded-3xl glass-panel py-12 text-center font-sans text-xs text-[#755746]">
          Loading settings...
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={(e) => void handleSave(e)} className="rounded-3xl glass-panel p-6">
            <div className="mb-4 flex items-center gap-2 border-b border-[#DECDB6]/70 pb-3">
              <Settings className="h-4 w-4 text-[#B46233]" />
              <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                Default Stock Thresholds &amp; Visibility Rules
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Default Minimum Stock
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  disabled={!canUpdate}
                  value={settings.defaultMinimumStock}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultMinimumStock: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Default Critical Stock
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  disabled={!canUpdate}
                  value={settings.defaultCriticalStock}
                  onChange={(e) =>
                    setSettings({ ...settings, defaultCriticalStock: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Expiry Warning (Days)
                </label>
                <input
                  type="number"
                  min="1"
                  max="365"
                  disabled={!canUpdate}
                  value={settings.expiryWarningDays}
                  onChange={(e) =>
                    setSettings({ ...settings, expiryWarningDays: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Staff Invite Validity (Hours)
                </label>
                <input
                  type="number"
                  min="1"
                  max="720"
                  disabled={!canUpdate}
                  value={settings.invitationExpiryHours}
                  onChange={(e) =>
                    setSettings({ ...settings, invitationExpiryHours: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
            </div>

            <div className="mt-6 space-y-3 border-t border-[#DECDB6]/70 pt-5">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  disabled={!canUpdate}
                  checked={settings.requireReasonForManualAdjust}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      requireReasonForManualAdjust: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-[#CBB497] text-[#B46233]"
                />
                <span className="font-sans text-xs text-[#24160E]">
                  <strong>Always require a clear reason for stock changes</strong>
                  <span className="block text-[#755746]">
                    Ensures every +, -, and shelf count saves a clear reason to History.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  disabled={!canUpdate}
                  checked={settings.enableExpiryAlerts}
                  onChange={(e) =>
                    setSettings({ ...settings, enableExpiryAlerts: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-[#CBB497] text-[#B46233]"
                />
                <span className="font-sans text-xs text-[#24160E]">
                  <strong>Monitor expiring batches</strong>
                  <span className="block text-[#755746]">
                    Alerts staff before dairy, fresh produce, or baked batches expire.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  disabled={!canUpdate}
                  checked={settings.allowWaiterViewStockQty}
                  onChange={(e) =>
                    setSettings({ ...settings, allowWaiterViewStockQty: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-[#CBB497] text-[#B46233]"
                />
                <span className="font-sans text-xs text-[#24160E]">
                  <strong>Show stock counts on Waiter Availability screen</strong>
                  <span className="block text-[#755746]">
                    When unchecked, Waiters still see In Stock / Low / Out of Stock status without numbers.
                  </span>
                </span>
              </label>
            </div>

            {canUpdate && (
              <div className="mt-6 flex items-center justify-end border-t border-[#DECDB6]/70 pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-full bg-[#24160E] px-5 py-2.5 font-sans text-xs font-semibold text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving Policy...' : 'Save Settings'}
                </button>
              </div>
            )}
          </form>

          {/* Stock Adjustment Reasons Manager */}
          <div className="rounded-3xl glass-panel p-6 space-y-5">
            <div className="flex items-center gap-2 border-b border-[#DECDB6]/70 pb-3">
              <Tag className="h-4 w-4 text-[#B46233]" />
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                  Stock Change Reasons ({reasons.length})
                </h2>
                <p className="text-xs text-[#755746]">
                  Standard café reasons are ready by default; authorized managers can add custom reasons.
                </p>
              </div>
            </div>

            {canUpdate && (
              <form onSubmit={(e) => void handleAddReason(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Custom Reason Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newReasonLabel}
                    onChange={(e) => setNewReasonLabel(e.target.value)}
                    placeholder="e.g. Festival Tasting Counter"
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2 text-xs text-dark-brown"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Direction
                  </label>
                  <select
                    value={newReasonDir}
                    onChange={(e) => setNewReasonDir(e.target.value as 'ANY' | 'INCREASE' | 'DECREASE')}
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                  >
                    <option value="ANY">Increase or Decrease</option>
                    <option value="DECREASE">Decrease Only</option>
                    <option value="INCREASE">Increase Only</option>
                  </select>
                </div>
                <label className="sm:col-span-2 flex items-center gap-2 text-xs text-coffee pb-2">
                  <input
                    type="checkbox"
                    checked={newReasonExplain}
                    onChange={(e) => setNewReasonExplain(e.target.checked)}
                    className="h-4 w-4 rounded border-[#CBB497] text-[#B46233]"
                  />
                  <span>Require Note</span>
                </label>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={addingReason}
                    className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {reasons.map((r) => (
                <div
                  key={r.code}
                  className="rounded-2xl border border-[#DECDB6]/80 bg-white/75 p-3.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-dark-brown">{r.label}</span>
                    {r.requiresExplanation && (
                      <span className="rounded-full bg-[#FDF1DE] px-2 py-0.5 font-mono text-[9px] font-semibold text-[#8E5316]">
                        Note Req.
                      </span>
                    )}
                  </div>
                  {r.description && <p className="text-[11px] text-coffee-muted">{r.description}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
