'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Phone,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AlertStatus, StockAlertDto, StockAlertType } from '@ruchiloka/shared';
import { formatStockQuantity } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

const ALERT_TYPE_LABELS: Record<
  StockAlertType,
  { label: string; badgeClass: string }
> = {
  OUT_OF_STOCK: {
    label: 'Out of Stock',
    badgeClass: 'border-[#D99D94] bg-[#F4DFDC] text-[#7D2218]',
  },
  CRITICAL_STOCK: {
    label: 'Critical Stock',
    badgeClass: 'border-[#E0A992] bg-[#F8E7DF] text-[#963C1A]',
  },
  LOW_STOCK: {
    label: 'Low Stock',
    badgeClass: 'border-[#DFBE8C] bg-[#FAF0DF] text-[#8E5316]',
  },
  EXPIRING_SOON: {
    label: 'Expiring Soon',
    badgeClass: 'border-[#DFBE8C] bg-[#FAF0DF] text-[#8E5316]',
  },
  EXPIRED: {
    label: 'Expired Batch',
    badgeClass: 'border-[#D99D94] bg-[#F4DFDC] text-[#7D2218]',
  },
};

export default function InventoryAlertsPage() {
  const { user, pushToast, effectiveBranchId } = useApp();
  const canAdjust = canUser(user, 'inventory.adjust');
  const canReviewAlerts = canUser(user, 'inventory.alerts.review');

  const [alerts, setAlerts] = useState<StockAlertDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'REVIEWED' | 'RESOLVED' | 'ALL'>(
    'ACTIVE'
  );
  const [typeFilter, setTypeFilter] = useState<string>('');

  const [reviewingAlert, setReviewingAlert] = useState<StockAlertDto | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.inventory.listAlerts({
        branchId: effectiveBranchId,
        status: statusFilter,
        alertType: typeFilter || undefined,
      });
      setAlerts(list);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load alerts', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, statusFilter, typeFilter, pushToast]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingAlert) return;
    setSubmittingReview(true);
    try {
      await api.inventory.reviewAlert(reviewingAlert.id, reviewNote.trim() || undefined);
      pushToast({ title: `Marked ${reviewingAlert.productSku} alert as reviewed.`, tone: 'accent' });
      setReviewingAlert(null);
      setReviewNote('');
      await loadAlerts();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to review alert', tone: 'error' });
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <AdminShell
      title="Stock Replenishment & Expiry Alerts"
      subtitle="Live threshold warnings generated automatically from manual adjustments, bulk counts, purchases, and batch expiration schedules."
      breadcrumbs={[
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'Alerts' },
      ]}
      requiredAnyPermissions={['inventory.alerts.review', 'inventory.view']}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAlerts()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-3.5 py-2 font-sans text-xs font-medium text-[#4B2E1E] hover:border-[#B46233]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canAdjust && (
            <Link
              href="/admin/inventory"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#24160E] px-4 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233]"
            >
              Adjust Stock Quantities
            </Link>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {/* Filter Controls */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ACTIVE', 'REVIEWED', 'RESOLVED', 'ALL'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                  statusFilter === st
                    ? 'bg-[#24160E] text-[#FBF5E6]'
                    : 'border border-[#DECDB6] bg-[#FBF5E6] text-[#4B2E1E] hover:border-[#B46233]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label className="font-mono text-[10px] uppercase tracking-wider text-[#755746]">
              Alert Type:
            </label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-1.5 font-sans text-xs text-[#24160E]"
            >
              <option value="">All Alert Types</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
              <option value="CRITICAL_STOCK">Critical Stock</option>
              <option value="LOW_STOCK">Low Stock</option>
              <option value="EXPIRING_SOON">Expiring Soon</option>
              <option value="EXPIRED">Expired Batch</option>
            </select>
          </div>
        </div>

        {/* Alerts List */}
        {loading ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center font-sans text-xs text-[#755746]">
            Evaluating stock thresholds across catalog...
          </div>
        ) : alerts.length === 0 ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[#3F6A4A]" />
            <p className="mt-2 font-serif text-lg font-semibold text-[#24160E]">
              No {statusFilter === 'ALL' ? '' : statusFilter.toLowerCase()} alerts right now
            </p>
            <p className="mt-1 font-sans text-xs text-[#755746]">
              All stocked items in this filter satisfy Ruchiloka minimum thresholds.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5">
            {alerts.map((alert) => {
              const typeCfg =
                ALERT_TYPE_LABELS[alert.alertType] || ALERT_TYPE_LABELS.LOW_STOCK;
              const isResolved = (alert.status as AlertStatus) === 'RESOLVED';

              return (
                <div
                  key={alert.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:flex-row sm:items-center sm:p-5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${typeCfg.badgeClass}`}
                      >
                        <ShieldAlert className="h-3 w-3" />
                        {typeCfg.label}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#B46233]">
                        {alert.productSku}
                      </span>
                      <span className="text-xs text-[#967865]">· {alert.categoryName}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
                          alert.status === 'ACTIVE'
                            ? 'bg-[#F8E7DF] text-[#963C1A]'
                            : alert.status === 'REVIEWED'
                              ? 'bg-[#FAF0DF] text-[#8E5316]'
                              : 'bg-[#E7EFE9] text-[#2F5839]'
                        }`}
                      >
                        {alert.status}
                      </span>
                    </div>

                    <h3 className="font-serif text-lg font-semibold text-[#24160E]">
                      {alert.productName}
                    </h3>
                    <p className="font-sans text-xs text-[#4B2E1E]">{alert.message}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-[11px] text-[#755746]">
                      <span>
                        Current:{' '}
                        <strong className="text-[#24160E]">
                          {formatStockQuantity(alert.currentQuantity, alert.unitAbbreviation)}
                        </strong>
                      </span>
                      <span>
                        Min Threshold:{' '}
                        <strong className="text-[#24160E]">
                          {formatStockQuantity(alert.minimumStock, alert.unitAbbreviation)}
                        </strong>
                      </span>
                      <span>
                        Suggested Reorder:{' '}
                        <strong className="text-[#3F6A4A]">
                          {formatStockQuantity(alert.reorderQuantity, alert.unitAbbreviation)}
                        </strong>
                      </span>
                      {alert.supplierName && (
                        <span className="inline-flex items-center gap-1">
                          Supplier: <strong className="text-[#24160E]">{alert.supplierName}</strong>
                          {alert.supplierPhone && (
                            <span className="inline-flex items-center gap-0.5 text-[#B46233]">
                              <Phone className="h-3 w-3" /> {alert.supplierPhone}
                            </span>
                          )}
                        </span>
                      )}
                    </div>

                    {alert.reviewedByEmail && (
                      <div className="mt-1 inline-flex items-center gap-1.5 rounded bg-[#FBF5E6] px-2.5 py-1 font-sans text-[11px] text-[#755746]">
                        <Clock className="h-3 w-3" />
                        Reviewed by {alert.reviewedByEmail}
                        {alert.reviewNote ? ` — "${alert.reviewNote}"` : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {canReviewAlerts && !isResolved && alert.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewingAlert(alert);
                          setReviewNote('');
                        }}
                        className="rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-3.5 py-1.5 font-sans text-xs font-medium text-[#24160E] hover:border-[#B46233] hover:text-[#B46233]"
                      >
                        Acknowledge / Review
                      </button>
                    )}
                    {canAdjust && (
                      <Link
                        href="/admin/inventory"
                        className="rounded-full bg-[#24160E] px-3.5 py-1.5 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233]"
                      >
                        Restock Now
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Review Alert Modal */}
      {reviewingAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#24160E]/45 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => void handleConfirmReview(e)}
            className="w-full max-w-md rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                  Alert Acknowledgment
                </p>
                <h3 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                  {reviewingAlert.productName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReviewingAlert(null)}
                className="rounded-full p-1 text-[#755746] hover:bg-[#F1E6D2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 font-sans text-xs text-[#755746]">
              Record an operational note (for example: &ldquo;PO placed with dairy supplier for
              tomorrow 6 AM&rdquo;). The alert resolves automatically once stock rises above
              minimum.
            </p>

            <div className="mt-4">
              <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                Review Note (Optional)
              </label>
              <textarea
                rows={3}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Ordered 20 packs from vendor; delivery expected morning..."
                className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] p-3 font-sans text-xs text-[#24160E] focus:border-[#B46233] focus:outline-none"
              />
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewingAlert(null)}
                className="rounded-full border border-[#DECDB6] px-4 py-2 font-sans text-xs font-medium text-[#4B2E1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReview}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#24160E] px-5 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {submittingReview ? 'Saving...' : 'Mark Reviewed'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminShell>
  );
}
