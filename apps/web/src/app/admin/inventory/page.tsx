'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Loader2,
  Minus,
  Plus,
  PlusSquare,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import {
  ADJUSTMENT_REASON_OPTIONS,
  formatStockQuantity,
  fromMilliUnits,
  toMilliUnits,
  type AdjustmentReasonCode,
  type InventoryCategoryDto,
  type InventoryProductDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';
import { TraditionalFramedCard } from '@/components/brand/TraditionalOrnaments';

interface StagedAdjustmentState {
  targetQuantity: string;
  reasonCode: AdjustmentReasonCode;
  notes: string;
  saving: boolean;
}

export default function QuickStockAdjustmentPage() {
  const { user, pushToast } = useApp();
  const canAdjust = canUser(user, 'inventory.adjust');

  const [products, setProducts] = useState<InventoryProductDto[]>([]);
  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [staged, setStaged] = useState<Record<string, StagedAdjustmentState>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [metaRes, prodRes] = await Promise.all([
        api.inventory.meta(),
        api.inventory.listProducts({
          page: 1,
          pageSize: 60,
          search: search || undefined,
          categoryId: categoryId || undefined,
          health: healthFilter || undefined,
          active: 'active',
        }),
      ]);
      setCategories(metaRes.categories);
      setProducts(prodRes.items);

      // Initialize staged counters cleanly from live database counts
      setStaged((prev) => {
        const next = { ...prev };
        for (const p of prodRes.items) {
          const curStr = p.currentQuantity !== null ? String(p.currentQuantity) : '0';
          next[p.id] = {
            targetQuantity: curStr,
            reasonCode: prev[p.id]?.reasonCode ?? 'MANUAL_CORRECTION',
            notes: '',
            saving: false,
          };
        }
        return next;
      });
    } catch (err) {
      pushToast({
        title: 'Unable to load stock controls',
        description: err instanceof Error ? err.message : 'Retry shortly.',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [search, categoryId, healthFilter, pushToast]);

  useEffect(() => {
    if (user) void loadData();
  }, [user, loadData]);

  const stepStagedQty = (product: InventoryProductDto, direction: 1 | -1) => {
    if (!canAdjust) return;
    const step = product.allowDecimal ? 0.5 : 1;
    const current = Number(staged[product.id]?.targetQuantity ?? product.currentQuantity ?? 0);
    const nextMilli = Math.max(0, toMilliUnits(current) + direction * toMilliUnits(step));
    const nextVal = fromMilliUnits(nextMilli);

    const liveQty = product.currentQuantity ?? 0;
    const defaultReason: AdjustmentReasonCode =
      nextMilli > toMilliUnits(liveQty) ? 'STOCK_RECEIVED' : 'MANUAL_CORRECTION';

    setStaged((prev) => ({
      ...prev,
      [product.id]: {
        ...(prev[product.id] ?? { reasonCode: defaultReason, notes: '', saving: false }),
        targetQuantity: String(nextVal),
        reasonCode:
          prev[product.id]?.reasonCode === 'MANUAL_CORRECTION' && nextMilli > toMilliUnits(liveQty)
            ? 'STOCK_RECEIVED'
            : (prev[product.id]?.reasonCode ?? defaultReason),
      },
    }));
  };

  const handleSaveAdjustment = async (product: InventoryProductDto) => {
    const entry = staged[product.id];
    if (!entry || product.currentQuantity === null) return;

    const target = Number(entry.targetQuantity);
    if (!Number.isFinite(target) || target < 0) {
      pushToast({
        title: 'Invalid stock quantity',
        description: 'Enter a valid non-negative number.',
        tone: 'error',
      });
      return;
    }

    const prevMilli = toMilliUnits(product.currentQuantity);
    const targetMilli = toMilliUnits(target);
    const diffMilli = targetMilli - prevMilli;

    if (diffMilli === 0) {
      pushToast({
        title: 'No stock change staged',
        description: 'Use + / − or type a new quantity before saving.',
        tone: 'info',
      });
      return;
    }

    setStaged((prev) => ({
      ...prev,
      [product.id]: { ...prev[product.id], saving: true },
    }));

    try {
      const res = await api.inventory.adjustStock(product.id, {
        mode: 'SET_EXACT',
        quantityValue: fromMilliUnits(targetMilli),
        expectedVersion: product.version,
        reasonCode: entry.reasonCode,
        notes: entry.notes || undefined,
      });

      setProducts((prev) => prev.map((p) => (p.id === product.id ? res.product : p)));
      setStaged((prev) => ({
        ...prev,
        [product.id]: {
          targetQuantity: String(res.product.currentQuantity ?? 0),
          reasonCode: 'MANUAL_CORRECTION',
          notes: '',
          saving: false,
        },
      }));

      pushToast({
        title: `Saved: ${res.product.name}`,
        description: `Updated from ${res.movement.previousQuantity} to ${res.movement.finalQuantity} ${res.product.unitAbbreviation}`,
        tone: 'accent',
      });
    } catch (err) {
      pushToast({
        title: 'Adjustment failed',
        description: err instanceof Error ? err.message : 'Stock may have been updated concurrently.',
        tone: 'error',
      });
      // Refresh latest live version & quantity on conflict
      void loadData();
    } finally {
      setStaged((prev) => ({
        ...prev,
        [product.id]: { ...prev[product.id], saving: false },
      }));
    }
  };

  return (
    <AdminShell
      title="Manual Stock Adjustments"
      subtitle="Use + / − steppers or type an exact physical count, select the adjustment reason, and explicitly save to log the movement."
      breadcrumbs={[
        { label: 'Admin', href: '/admin/dashboard' },
        { label: 'Quick Stock Control' },
      ]}
      requiredPermission="inventory.view"
      actions={
        <>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-4 py-2 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5 text-cognac" />
            <span>Refresh Counts</span>
          </button>
          {canUser(user, 'inventory.create') && (
            <Link
              href="/admin/inventory/products/new"
              className="inline-flex items-center gap-2 rounded-full bg-coffee px-4 py-2 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-dark-brown transition-colors"
            >
              <PlusSquare className="h-3.5 w-3.5" />
              <span>New Product</span>
            </Link>
          )}
          {canUser(user, 'inventory.upload') && (
            <Link
              href="/admin/inventory/uploads"
              className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-4 py-2 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
            >
              <Upload className="h-3.5 w-3.5 text-cognac" />
              <span>Excel Upload</span>
            </Link>
          )}
        </>
      }
    >
      {/* Filter Bar */}
      <TraditionalFramedCard className="p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-5 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-coffee-soft" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product name, SKU, company, or brand…"
              className="w-full rounded-xl border border-beige-border bg-cream/70 pl-10 pr-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label="Filter by category"
              className="w-full rounded-xl border border-beige-border bg-cream/70 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={healthFilter}
              onChange={(e) => setHealthFilter(e.target.value)}
              aria-label="Filter by stock status"
              className="w-full rounded-xl border border-beige-border bg-cream/70 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            >
              <option value="">All Stock States</option>
              <option value="HEALTHY">Healthy Stock</option>
              <option value="LOW">Low Stock</option>
              <option value="CRITICAL">Critical Stock</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
            </select>
          </div>
        </div>
      </TraditionalFramedCard>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-cognac" />
        </div>
      ) : products.length === 0 ? (
        <TraditionalFramedCard className="p-10 text-center space-y-3">
          <p className="font-serif text-2xl text-dark-brown">No Matching Inventory Items</p>
          <p className="text-sm text-coffee-muted">
            Adjust your filters or add a new product to start tracking quantities.
          </p>
        </TraditionalFramedCard>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => {
            const entry = staged[product.id];
            const liveQty = product.currentQuantity ?? 0;
            const stagedVal = Number(entry?.targetQuantity ?? liveQty);
            const diffMilli = Number.isFinite(stagedVal)
              ? toMilliUnits(stagedVal) - toMilliUnits(liveQty)
              : 0;
            const diffDisplay = fromMilliUnits(diffMilli);
            const hasPendingDiff = diffMilli !== 0;

            return (
              <TraditionalFramedCard
                key={product.id}
                className={`p-5 transition-all ${
                  hasPendingDiff ? 'ring-2 ring-cognac/60 bg-[#FFFDF7]' : ''
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-beige-border bg-beige flex items-center justify-center">
                    {product.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="font-serif text-lg font-bold text-coffee">
                        {product.name.slice(0, 1)}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-serif text-xl font-semibold text-dark-brown leading-tight truncate">
                        {product.name}
                      </h3>
                      <StockHealthBadge health={product.stockHealth} />
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-coffee-soft truncate">
                      {product.sku} · {product.brandName}
                    </p>
                    <p className="text-[11px] text-coffee-muted">
                      {product.categoryName} · Min{' '}
                      {formatStockQuantity(product.minimumStock, product.unitAbbreviation)}
                    </p>
                  </div>
                </div>

                {/* Big Readout Counter + Manual Stepper */}
                <div className="mt-5 rounded-2xl border border-beige-border bg-cream/80 p-4">
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-coffee-muted">
                      Live Stock
                    </span>
                    <span className="font-serif text-2xl font-bold text-dark-brown">
                      {product.currentQuantity !== null
                        ? formatStockQuantity(product.currentQuantity, product.unitAbbreviation)
                        : 'Restricted'}
                    </span>
                  </div>

                  {canAdjust && product.currentQuantity !== null ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => stepStagedQty(product, -1)}
                          aria-label={`Decrease stock for ${product.name}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-beige-dark bg-ivory text-dark-brown hover:border-cognac hover:text-cognac active:scale-95 transition-all"
                        >
                          <Minus className="h-4 w-4" />
                        </button>

                        <input
                          type="number"
                          step={product.allowDecimal ? '0.1' : '1'}
                          min="0"
                          aria-label={`Exact stock count for ${product.name}`}
                          value={entry?.targetQuantity ?? String(liveQty)}
                          onChange={(e) =>
                            setStaged((prev) => ({
                              ...prev,
                              [product.id]: {
                                ...(prev[product.id] ?? {
                                  reasonCode: 'MANUAL_CORRECTION',
                                  notes: '',
                                  saving: false,
                                }),
                                targetQuantity: e.target.value,
                              },
                            }))
                          }
                          className="h-11 w-full rounded-xl border border-beige-border bg-white text-center font-mono text-lg font-bold text-dark-brown focus:border-cognac focus:outline-none"
                        />

                        <button
                          type="button"
                          onClick={() => stepStagedQty(product, 1)}
                          aria-label={`Increase stock for ${product.name}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-beige-dark bg-ivory text-dark-brown hover:border-cognac hover:text-cognac active:scale-95 transition-all"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>

                      {hasPendingDiff && (
                        <div className="rounded-xl bg-beige-soft px-3 py-2 text-xs flex items-center justify-between border border-cognac/30">
                          <span className="text-coffee font-medium">
                            Change staged: {liveQty} → {stagedVal} {product.unitAbbreviation}
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              diffDisplay > 0 ? 'text-[#2F5839]' : 'text-[#963C1A]'
                            }`}
                          >
                            {diffDisplay > 0 ? `+${diffDisplay}` : diffDisplay}
                          </span>
                        </div>
                      )}

                      <div className="grid gap-2">
                        <select
                          value={entry?.reasonCode ?? 'MANUAL_CORRECTION'}
                          onChange={(e) =>
                            setStaged((prev) => ({
                              ...prev,
                              [product.id]: {
                                ...prev[product.id],
                                reasonCode: e.target.value as AdjustmentReasonCode,
                              },
                            }))
                          }
                          aria-label={`Adjustment reason for ${product.name}`}
                          className="w-full rounded-xl border border-beige-border bg-white px-3 py-2 text-xs text-dark-brown focus:border-cognac focus:outline-none"
                        >
                          {ADJUSTMENT_REASON_OPTIONS.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              Reason: {opt.label}
                            </option>
                          ))}
                        </select>

                        {hasPendingDiff && (
                          <input
                            type="text"
                            value={entry?.notes ?? ''}
                            onChange={(e) =>
                              setStaged((prev) => ({
                                ...prev,
                                [product.id]: {
                                  ...prev[product.id],
                                  notes: e.target.value,
                                },
                              }))
                            }
                            placeholder="Optional note (e.g. evening tray restock)"
                            className="w-full rounded-xl border border-beige-border bg-white px-3 py-2 text-xs text-dark-brown focus:border-cognac focus:outline-none"
                          />
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!hasPendingDiff || entry?.saving}
                        onClick={() => void handleSaveAdjustment(product)}
                        className={`flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold uppercase tracking-wider transition-all ${
                          hasPendingDiff
                            ? 'bg-cognac text-white shadow-sm hover:bg-cognac-hover'
                            : 'bg-beige text-coffee-soft cursor-not-allowed'
                        }`}
                      >
                        {entry?.saving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>{entry?.saving ? 'Recording…' : 'Save Stock Change'}</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-coffee-soft italic">
                      Read-only visibility. Stock adjustment requires inventory adjustment privileges.
                    </p>
                  )}
                </div>
              </TraditionalFramedCard>
            );
          })}
        </div>
      )}
    </AdminShell>
  );
}
