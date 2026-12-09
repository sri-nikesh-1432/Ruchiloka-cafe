'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Download, History, Search } from 'lucide-react';
import {
  ADJUSTMENT_REASON_OPTIONS,
  type InventoryCategoryDto,
  type StockMovementDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

function getDateBucketLabel(isoDate: string): 'Today' | 'Yesterday' | 'Earlier Dates' {
  const d = new Date(isoDate);
  const now = new Date();
  const dKey = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const todayKey = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const yesterdayKey = new Date(now.getTime() - 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });
  if (dKey === todayKey) return 'Today';
  if (dKey === yesterdayKey) return 'Yesterday';
  return 'Earlier Dates';
}

export function StockHistoryView() {
  const { user, pushToast, effectiveBranchId } = useApp();
  const canReports = canUser(user, 'inventory.reports.view');

  const [movements, setMovements] = useState<StockMovementDto[]>([]);
  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [reason, setReason] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    api.inventory
      .meta()
      .then((res) => setCategories(res.categories))
      .catch(() => {});
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.inventory.listMovements({
        branchId: effectiveBranchId,
        page,
        pageSize: 30,
        search: search.trim() || undefined,
        categoryId: categoryId || undefined,
        reason: reason || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      setMovements(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load history',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, page, search, categoryId, reason, fromDate, toDate, pushToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadHistory();
    }, 150);
    return () => clearTimeout(t);
  }, [loadHistory]);

  const grouped = useMemo(() => {
    const groups: Record<'Today' | 'Yesterday' | 'Earlier Dates', StockMovementDto[]> = {
      Today: [],
      Yesterday: [],
      'Earlier Dates': [],
    };
    for (const m of movements) {
      groups[getDateBucketLabel(m.createdAt)].push(m);
    }
    return (['Today', 'Yesterday', 'Earlier Dates'] as const)
      .map((label) => ({ label, items: groups[label] }))
      .filter((g) => g.items.length > 0);
  }, [movements]);

  return (
    <AdminShell
      title="Stock History"
      subtitle="Every quantity update across Ruchiloka Café — showing who changed stock, exact before/after counts, and why."
      requiredPermission="inventory.history.view"
      breadcrumbs={[{ label: 'History' }]}
      actions={
        canReports ? (
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getReportExportUrl({
                type: 'movement_history',
                format: 'xlsx',
                branchId: effectiveBranchId,
                fromDate: fromDate || undefined,
                toDate: toDate || undefined,
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>Export History (.xlsx)</span>
          </button>
        ) : undefined
      }
    >
      {/* Filters */}
      <div className="rounded-3xl glass-panel p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-4 relative">
          <label className="block text-[11px] font-semibold text-coffee mb-1">Search</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-coffee-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Product, company, reason, or team member..."
              className="w-full rounded-xl border border-[#DECDB6] bg-white/90 pl-9 pr-3 py-2 text-xs text-dark-brown"
            />
          </div>
        </div>

        <div className="sm:col-span-3">
          <label className="block text-[11px] font-semibold text-coffee mb-1">Category</label>
          <select
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-[#DECDB6] bg-white/90 px-3 py-2 text-xs text-dark-brown"
          >
            <option value="">All Categories</option>
            {categories
              .filter((c) => !c.parentId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>

        <div className="sm:col-span-3">
          <label className="block text-[11px] font-semibold text-coffee mb-1">Reason</label>
          <select
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-[#DECDB6] bg-white/90 px-3 py-2 text-xs text-dark-brown"
          >
            <option value="">All Reasons</option>
            {ADJUSTMENT_REASON_OPTIONS.map((r) => (
              <option key={r.code} value={r.label}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2 grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] font-semibold text-coffee mb-1">From</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-[#DECDB6] bg-white px-2 py-2 text-[11px]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-coffee mb-1">To</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-[#DECDB6] bg-white px-2 py-2 text-[11px]"
            />
          </div>
        </div>
      </div>

      {/* Grouped Chronological Timeline */}
      {loading ? (
        <div className="rounded-3xl glass-panel p-12 text-center text-xs text-coffee-muted">
          Loading stock history…
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-3xl glass-panel p-12 text-center space-y-2">
          <History className="mx-auto h-8 w-8 text-cognac" />
          <p className="font-serif text-xl text-dark-brown">No stock history matching filters</p>
          <p className="text-xs text-coffee-muted">
            Every manual stock update, spreadsheet import, and received delivery appears here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <div key={group.label} className="space-y-3">
              <div className="flex items-center gap-2 px-1">
                <Calendar className="h-4 w-4 text-cognac" />
                <h2 className="font-serif text-xl font-semibold text-dark-brown">{group.label}</h2>
              </div>

              <div className="rounded-3xl glass-panel divide-y divide-[#DECDB6]/65 overflow-hidden">
                {group.items.map((m) => {
                  const isIncrease = m.quantityChange >= 0;
                  return (
                    <div
                      key={m.id}
                      className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white/45 hover:bg-white/75 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-coffee-muted">
                            #{m.productNumber || '—'}
                          </span>
                          <span className="font-semibold text-sm text-dark-brown">
                            {m.productName}
                          </span>
                          {m.companyName && (
                            <span className="text-xs text-coffee-muted">({m.companyName})</span>
                          )}
                          <span className="rounded-full bg-beige/75 px-2.5 py-0.5 text-[11px] font-medium text-coffee">
                            {m.reason}
                          </span>
                        </div>
                        <p className="text-xs text-coffee-muted">
                          <span className="font-medium text-coffee">{m.employeeName}</span> updated count from{' '}
                          <strong className="font-mono text-dark-brown tabular-nums">
                            {m.previousQuantity}
                          </strong>{' '}
                          to{' '}
                          <strong className="font-mono text-dark-brown tabular-nums">
                            {m.finalQuantity} {m.unitAbbreviation}
                          </strong>{' '}
                          ·{' '}
                          {new Date(m.createdAt).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </p>
                        {m.notes && (
                          <p className="text-xs italic text-coffee">“{m.notes}”</p>
                        )}
                      </div>

                      <div className="shrink-0">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 font-mono text-xs font-bold tabular-nums ${
                            isIncrease
                              ? 'bg-[#E8F2EA] text-[#2B5838] border border-[#B6D0BD]'
                              : 'bg-[#FDE2DF] text-[#A82419] border border-[#EEACA5]'
                          }`}
                        >
                          {isIncrease ? '+' : ''}
                          {m.quantityChange} {m.unitAbbreviation}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-coffee-muted px-2">
              <span>
                Page {page} of {totalPages} ({total} events)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-full border border-[#DECDB6] bg-white px-4 py-1.5 font-semibold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-full border border-[#DECDB6] bg-white px-4 py-1.5 font-semibold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
