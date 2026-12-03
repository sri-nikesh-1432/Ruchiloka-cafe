'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Filter, History, Search } from 'lucide-react';
import type { StockMovementDto } from '@ruchiloka/shared';
import { formatMoneyInr, formatStockQuantity } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { downloadAuthenticatedFile } from '@/lib/api/download';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

const MOVEMENT_LABELS: Record<string, string> = {
  OPENING_STOCK: 'Opening Stock',
  PURCHASE_RECEIVED: 'Purchase Receipt',
  MANUAL_INCREASE: 'Manual Increase',
  MANUAL_DECREASE: 'Manual Decrease',
  EXACT_CORRECTION: 'Exact Correction',
  EXCEL_REPLACEMENT: 'Bulk Closing Count',
  EXCEL_ADDITION: 'Bulk Delivery Add',
  WASTAGE: 'Wastage',
  DAMAGE: 'Damage',
  EXPIRY: 'Expiry',
  SALE_DEDUCTION: 'Sale Deduction',
  RETURN: 'Return',
};

export default function StockMovementsPage() {
  const { user, pushToast } = useApp();
  const canViewCost = canUser(user, 'inventory.cost.view');
  const canExportReports = canUser(user, 'inventory.reports.view');

  const [items, setItems] = useState<StockMovementDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [movementType, setMovementType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadMovements = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.inventory.listMovements({
        page,
        pageSize: 30,
        search: search.trim() || undefined,
        movementType: movementType || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load movements', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, search, movementType, fromDate, toDate, pushToast]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  const handleExport = async (format: 'xlsx' | 'csv') => {
    try {
      const url = api.inventory.getReportExportUrl({
        type: 'movement_history',
        format,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      await downloadAuthenticatedFile(url, `ruchiloka-stock-movements.${format}`);
      pushToast({ title: `Exported movement ledger (${format.toUpperCase()})`, tone: 'accent' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Export failed', tone: 'error' });
    }
  };

  return (
    <AdminShell
      title="Immutable Stock Movement Ledger"
      subtitle="Every quantity change across manual adjustments, bulk Excel uploads, and supplier goods receipts is permanently timestamped and attributed."
      breadcrumbs={[
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'Movement History' },
      ]}
      requiredAnyPermissions={['inventory.history.view', 'inventory.view']}
      actions={
        canExportReports ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport('xlsx')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-3.5 py-2 font-sans text-xs font-medium text-[#4B2E1E] hover:border-[#B46233]"
            >
              <Download className="h-3.5 w-3.5" />
              Export .xlsx
            </button>
            <button
              type="button"
              onClick={() => void handleExport('csv')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-3.5 py-2 font-sans text-xs font-medium text-[#4B2E1E] hover:border-[#B46233]"
            >
              <Download className="h-3.5 w-3.5" />
              Export .csv
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {/* Filters */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#967865]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search SKU, product name, reason, or employee..."
              className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] py-2 pl-9 pr-3 font-sans text-xs text-[#24160E] focus:border-[#B46233] focus:outline-none"
            />
          </div>

          <div className="relative">
            <Filter className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#967865]" />
            <select
              value={movementType}
              onChange={(e) => {
                setMovementType(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] py-2 pl-9 pr-3 font-sans text-xs text-[#24160E]"
            >
              <option value="">All Movement Types</option>
              {Object.entries(MOVEMENT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
            className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
          />

          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
            className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
          />
        </div>

        {/* Ledger Table */}
        <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 font-sans text-xs text-[#755746]">
              <History className="h-4 w-4 text-[#B46233]" />
              Showing page {page} of {totalPages} ({total} immutable movement record(s))
            </div>
            {(search || movementType || fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setMovementType('');
                  setFromDate('');
                  setToDate('');
                  setPage(1);
                }}
                className="font-sans text-xs font-medium text-[#B46233] hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>

          {loading ? (
            <div className="py-12 text-center font-sans text-xs text-[#755746]">
              Loading immutable ledger...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DECDB6] bg-[#FBF5E6]/50 py-12 text-center font-sans text-xs text-[#755746]">
              No stock movements match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#DECDB6]">
              <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  <tr>
                    <th className="px-3.5 py-2.5">Date &amp; Time</th>
                    <th className="px-3.5 py-2.5">Product</th>
                    <th className="px-3.5 py-2.5">Type</th>
                    <th className="px-3.5 py-2.5 text-right">Prev</th>
                    <th className="px-3.5 py-2.5 text-right">Change</th>
                    <th className="px-3.5 py-2.5 text-right">Final</th>
                    {canViewCost && <th className="px-3.5 py-2.5 text-right">Unit Cost</th>}
                    <th className="px-3.5 py-2.5">Reason &amp; Notes</th>
                    <th className="px-3.5 py-2.5">Employee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/50 font-sans text-xs">
                  {items.map((m) => (
                    <tr key={m.id} className="hover:bg-[#FBF5E6]/55">
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-[#755746]">
                        {new Date(m.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium text-[#24160E]">{m.productName}</div>
                        <div className="font-mono text-[11px] text-[#B46233]">{m.productSku}</div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="inline-flex rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#4B2E1E]">
                          {MOVEMENT_LABELS[m.movementType] || m.movementType}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono text-[#755746]">
                        {formatStockQuantity(m.previousQuantity, m.unitAbbreviation)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono font-semibold">
                        <span
                          className={
                            m.quantityChange > 0
                              ? 'text-[#3F6A4A]'
                              : m.quantityChange < 0
                                ? 'text-[#963C1A]'
                                : 'text-[#755746]'
                          }
                        >
                          {m.quantityChange > 0 ? `+${m.quantityChange}` : m.quantityChange}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono font-semibold text-[#24160E]">
                        {formatStockQuantity(m.finalQuantity, m.unitAbbreviation)}
                      </td>
                      {canViewCost && (
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono text-[#4B2E1E]">
                          {m.unitCostAtTime !== null ? formatMoneyInr(m.unitCostAtTime) : '—'}
                        </td>
                      )}
                      <td className="max-w-[260px] px-3.5 py-2.5">
                        <div className="font-medium text-[#24160E]">{m.reason}</div>
                        {m.notes && (
                          <div className="truncate text-[11px] text-[#755746]" title={m.notes}>
                            {m.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="text-[#24160E]">{m.employeeName}</div>
                        <div className="font-mono text-[10px] text-[#755746]">
                          {m.employeeEmail}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-4 py-1.5 font-sans text-xs font-medium text-[#4B2E1E] disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-mono text-xs text-[#755746]">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-4 py-1.5 font-sans text-xs font-medium text-[#4B2E1E] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
