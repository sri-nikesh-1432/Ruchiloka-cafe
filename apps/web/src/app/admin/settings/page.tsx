'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Save, Settings } from 'lucide-react';
import type { InventorySettingsDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

export default function InventorySecuritySettingsPage() {
  const { user, pushToast } = useApp();
  const canUpdate = canUser(user, 'settings.manage');

  const [settings, setSettings] = useState<InventorySettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.inventory.getSettings();
      setSettings(data);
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

  return (
    <AdminShell
      title="Inventory & Security Policies"
      subtitle="Configure cafe-wide stock thresholds, batch expiry warnings, invitation validity windows, and manual movement accountability rules."
      breadcrumbs={[{ label: 'Settings' }]}
      requiredAnyPermissions={['settings.view', 'settings.manage']}
      actions={
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-4 py-2 font-sans text-xs font-medium text-[#24160E] hover:border-[#B46233]"
        >
          Café Public &amp; Reservation Settings
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      }
    >
      {loading || !settings ? (
        <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center font-sans text-xs text-[#755746]">
          Loading inventory governance settings...
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6">
            <div className="mb-4 flex items-center gap-2 border-b border-[#DECDB6]/70 pb-3">
              <Settings className="h-4 w-4 text-[#B46233]" />
              <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                Default Stock Thresholds &amp; Invitations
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
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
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
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Expiry Warning Window (Days)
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
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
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
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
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
                  <strong>Require explicit reason on every manual stock adjustment</strong>
                  <span className="block text-[#755746]">
                    Enforces selecting a categorized audit reason whenever staff adjust quantities
                    with +, -, or exact value.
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
                  <strong>Monitor perishable batch expiration alerts</strong>
                  <span className="block text-[#755746]">
                    Raises alerts automatically when dairy, fruits, or bakery batches approach their
                    configured warning window.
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
                  <strong>Allow front-of-house staff (Waiters) to view exact stock counts</strong>
                  <span className="block text-[#755746]">
                    When disabled, Waiters still see In-Stock / Low / Out-of-Stock availability status
                    without exact count numbers.
                  </span>
                </span>
              </label>
            </div>

            {canUpdate && (
              <div className="mt-6 flex items-center justify-end border-t border-[#DECDB6]/70 pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-full bg-[#24160E] px-5 py-2.5 font-sans text-xs font-medium uppercase tracking-wider text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving Policy...' : 'Save Settings'}
                </button>
              </div>
            )}
          </div>
        </form>
      )}
    </AdminShell>
  );
}
