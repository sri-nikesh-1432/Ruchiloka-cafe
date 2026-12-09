'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, RefreshCw } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { downloadAuthenticatedFile } from '@/lib/api/download';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

const REPORT_CATALOG = [
  {
    key: 'current_inventory',
    label: 'Current Inventory Status',
    description: 'Live stock quantities, thresholds, health statuses, and shelf storage.',
    requiresCost: false,
  },
  {
    key: 'stock_valuation',
    label: 'Stock Valuation Report (₹)',
    description: 'Complete capital locked in stock using weighted purchase cost vs retail value.',
    requiresCost: true,
  },
  {
    key: 'low_stock',
    label: 'Low & Critical Stock Report',
    description: 'SKUs at or below reorder threshold requiring immediate vendor follow-up.',
    requiresCost: false,
  },
  {
    key: 'out_of_stock',
    label: 'Out of Stock Report',
    description: 'Zero-quantity active items unavailable on counter or kitchen.',
    requiresCost: false,
  },
  {
    key: 'movement_history',
    label: 'Stock Movement Ledger',
    description: 'Full timestamped ledger across manual changes, bulk imports, and purchases.',
    requiresCost: false,
  },
  {
    key: 'daily_changes',
    label: 'Daily Net Changes',
    description: 'Day-by-day inward additions vs outward deductions per product.',
    requiresCost: false,
  },
  {
    key: 'monthly_changes',
    label: 'Monthly Stock Summary',
    description: 'Month-over-month inward and outward movement rollups.',
    requiresCost: false,
  },
  {
    key: 'purchase_history',
    label: 'Supplier Purchase Report',
    description: 'Invoices, supplier deliveries, receipts, and line quantities.',
    requiresCost: false,
  },
  {
    key: 'expiry_report',
    label: 'Batch Expiry Watchlist',
    description: 'Batches sorted by upcoming expiration window for perishables.',
    requiresCost: false,
  },
  {
    key: 'adjustments',
    label: 'Manual Adjustments Audit',
    description: 'Focused log of direct +, -, exact corrections, wastage, and spoilage.',
    requiresCost: false,
  },
  {
    key: 'upload_history',
    label: 'Excel & CSV Upload Audit',
    description: 'Record of bulk uploads, match rates, approvals, and discrepancies.',
    requiresCost: false,
  },
] as const;

export default function InventoryReportsPage() {
  const { user, pushToast, effectiveBranchId } = useApp();
  const canViewCosts = canUser(user, 'inventory.cost.view');
  const canExport = canUser(user, 'inventory.reports.view');

  const availableReports = REPORT_CATALOG.filter((r) => !r.requiresCost || canViewCosts);
  const [selectedType, setSelectedType] = useState<string>('current_inventory');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [reportData, setReportData] = useState<{
    reportType: string;
    title: string;
    generatedAt: string;
    columns: Array<{ key: string; label: string }>;
    rows: Array<Record<string, unknown>>;
    summary: Record<string, string | number>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<'xlsx' | 'csv' | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.inventory.getReport({
        type: selectedType,
        branchId: effectiveBranchId,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      setReportData(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to generate report', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, selectedType, fromDate, toDate, pushToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setDownloading(format);
    try {
      const url = api.inventory.getReportExportUrl({
        type: selectedType,
        format,
        branchId: effectiveBranchId,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      await downloadAuthenticatedFile(url, `ruchiloka-${selectedType}.${format}`);
      pushToast({ title: `Exported ${selectedType}.${format}`, tone: 'accent' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Export failed', tone: 'error' });
    } finally {
      setDownloading(null);
    }
  };

  const activeMeta =
    availableReports.find((r) => r.key === selectedType) || availableReports[0];

  return (
    <AdminShell
      title="Inventory Analytics & Compliance Reports"
      subtitle="Permission-aware live PostgreSQL reports ready for Excel (.xlsx) and CSV export without exposing protected cost fields to unauthorized staff."
      breadcrumbs={[
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'Reports' },
      ]}
      requiredAnyPermissions={['inventory.reports.view', 'inventory.view']}
      actions={
        canExport ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleExport('xlsx')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#24160E] px-4 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading === 'xlsx' ? 'Exporting...' : 'Download Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleExport('csv')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-4 py-2 font-sans text-xs font-medium text-[#24160E] hover:border-[#B46233] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading === 'csv' ? 'Exporting...' : 'Download CSV'}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Report Catalog Selector */}
        <aside className="space-y-2 lg:col-span-4 xl:col-span-3">
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4">
            <p className="mb-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B46233]">
              Available Reports ({availableReports.length})
            </p>
            <div className="space-y-1.5">
              {availableReports.map((rep) => {
                const active = rep.key === selectedType;
                return (
                  <button
                    key={rep.key}
                    type="button"
                    onClick={() => setSelectedType(rep.key)}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#B46233] bg-[#FBF5E6] text-[#24160E]'
                        : 'border-transparent bg-transparent text-[#4B2E1E] hover:border-[#DECDB6] hover:bg-[#FBF5E6]/60'
                    }`}
                  >
                    <div className="font-sans text-xs font-semibold">{rep.label}</div>
                    <div className="mt-0.5 font-sans text-[11px] leading-snug text-[#755746]">
                      {rep.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Report Workspace */}
        <div className="space-y-5 lg:col-span-8 xl:col-span-9">
          {/* Header & Date Filter Bar */}
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#B46233]" />
                  <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                    {reportData?.title || activeMeta.label}
                  </h2>
                </div>
                <p className="mt-1 font-sans text-xs text-[#755746]">
                  {activeMeta.description}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  aria-label="Report start date"
                  className="rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-1.5 font-mono text-xs text-[#24160E]"
                />
                <span className="font-mono text-xs text-[#967865]">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  aria-label="Report end date"
                  className="rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-1.5 font-mono text-xs text-[#24160E]"
                />
                <button
                  type="button"
                  onClick={() => void loadReport()}
                  className="rounded-lg border border-[#DECDB6] bg-[#FBF5E6] p-2 text-[#4B2E1E] hover:border-[#B46233]"
                  aria-label="Refresh report"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Summary KPI Cards */}
            {reportData && Object.keys(reportData.summary || {}).length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Object.entries(reportData.summary).map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg border border-[#DECDB6]/80 bg-[#FBF5E6] px-3.5 py-2.5"
                  >
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                      {k.replace(/([A-Z])/g, ' $1').trim()}
                    </p>
                    <p className="mt-1 font-serif text-lg font-semibold text-[#24160E]">
                      {String(v)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Data Preview Table */}
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:p-5">
            {loading ? (
              <div className="py-12 text-center font-sans text-xs text-[#755746]">
                Compiling live PostgreSQL dataset...
              </div>
            ) : !reportData || reportData.rows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#DECDB6] bg-[#FBF5E6]/50 py-12 text-center font-sans text-xs text-[#755746]">
                No rows matched for this report in the selected period.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#DECDB6]">
                <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                  <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                    <tr>
                      {reportData.columns.map((col) => (
                        <th key={col.key} className="whitespace-nowrap px-3.5 py-2.5">
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DECDB6]/50 font-sans text-xs">
                    {reportData.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-[#FBF5E6]/60">
                        {reportData.columns.map((col) => {
                          const raw = row[col.key];
                          const display =
                            raw === null || raw === undefined || raw === ''
                              ? '—'
                              : String(raw);
                          return (
                            <td
                              key={col.key}
                              className="whitespace-nowrap px-3.5 py-2.5 text-[#24160E]"
                            >
                              {display}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
