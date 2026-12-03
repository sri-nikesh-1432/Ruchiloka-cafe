'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Boxes,
  Calendar,
  IndianRupee,
  Loader2,
  Package,
  PlusSquare,
  Sliders,
  Upload,
  Utensils,
} from 'lucide-react';
import {
  formatMoneyInr,
  formatStockQuantity,
  type InventoryOverviewDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser, canUserAny } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';
import { TraditionalFramedCard } from '@/components/brand/TraditionalOrnaments';

export default function AdminDashboardOverviewPage() {
  const { user, pushToast } = useApp();
  const [invOverview, setInvOverview] = useState<InventoryOverviewDto | null>(null);
  const [cafeMetrics, setCafeMetrics] = useState<{
    pendingReservations: number;
    totalMenuItems: number;
    pendingReviewsCount?: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const canViewInv = canUser(user, 'inventory.view');
  const canViewCost = canUser(user, 'inventory.cost.view');
  const canViewCafe = canUserAny(user, [
    'cafe.reservations.manage',
    'cafe.menu.manage',
    'cafe.reviews.moderate',
  ]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const tasks: Promise<void>[] = [];
        if (canViewInv) {
          tasks.push(
            api.inventory.overview().then((res) => {
              if (active) setInvOverview(res);
            })
          );
        }
        if (canViewCafe) {
          tasks.push(
            api.admin.dashboard().then((res) => {
              if (active) setCafeMetrics(res.metrics);
            })
          );
        }
        await Promise.all(tasks);
      } catch (err) {
        if (active) {
          pushToast({
            title: 'Could not load dashboard metrics',
            description: err instanceof Error ? err.message : 'Check network connection.',
            tone: 'error',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    if (user) void load();
    return () => {
      active = false;
    };
  }, [user, canViewInv, canViewCafe, pushToast]);

  const totalForBar = Math.max(1, invOverview?.kpis.activeProducts ?? 1);
  const healthyPct = Math.round(((invOverview?.kpis.healthyCount ?? 0) / totalForBar) * 100);
  const lowPct = Math.round(((invOverview?.kpis.lowStockCount ?? 0) / totalForBar) * 100);
  const critPct = Math.round(((invOverview?.kpis.criticalStockCount ?? 0) / totalForBar) * 100);
  const outPct = Math.max(0, 100 - healthyPct - lowPct - critPct);

  return (
    <AdminShell
      title="Operations Sanctuary"
      subtitle={`Live stock health, movements, and café hospitality status — signed in as ${user?.name} (${user?.staff?.roleName || 'Owner'}).`}
      breadcrumbs={[{ label: 'Admin' }, { label: 'Dashboard' }]}
      actions={
        <>
          {canUser(user, 'inventory.adjust') && (
            <Link
              href="/admin/inventory"
              className="inline-flex items-center gap-2 rounded-full bg-coffee px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-dark-brown transition-colors"
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>Adjust Stock (+ / -)</span>
            </Link>
          )}
          {canUser(user, 'inventory.create') && (
            <Link
              href="/admin/inventory/products/new"
              className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
            >
              <PlusSquare className="h-3.5 w-3.5 text-cognac" />
              <span>Add Product</span>
            </Link>
          )}
          {canUser(user, 'inventory.upload') && (
            <Link
              href="/admin/inventory/uploads"
              className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
            >
              <Upload className="h-3.5 w-3.5 text-cognac" />
              <span>Bulk Upload</span>
            </Link>
          )}
        </>
      }
    >
      {loading ? (
        <div className="py-16 flex flex-col items-center gap-3 text-coffee-muted">
          <Loader2 className="h-7 w-7 animate-spin text-cognac" />
          <span className="text-xs font-mono uppercase tracking-widest">
            Fetching Live Café Telemetry…
          </span>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Inventory KPIs */}
          {canViewInv && invOverview && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <TraditionalFramedCard className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-coffee-muted">
                        Tracked Products
                      </p>
                      <p className="mt-2 font-serif text-3xl font-semibold text-dark-brown">
                        {invOverview.kpis.activeProducts}
                      </p>
                      <p className="mt-1 text-xs text-coffee-soft">
                        {invOverview.kpis.archivedProducts} archived ·{' '}
                        {invOverview.kpis.totalUnitsInStock} total units
                      </p>
                    </div>
                    <div className="rounded-2xl bg-beige p-2.5 text-cognac">
                      <Package className="h-5 w-5" />
                    </div>
                  </div>
                </TraditionalFramedCard>

                <TraditionalFramedCard className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-coffee-muted">
                        Attention Required
                      </p>
                      <p className="mt-2 font-serif text-3xl font-semibold text-cognac">
                        {invOverview.kpis.lowStockCount +
                          invOverview.kpis.criticalStockCount +
                          invOverview.kpis.outOfStockCount}
                      </p>
                      <p className="mt-1 text-xs text-coffee-soft">
                        {invOverview.kpis.lowStockCount} low · {invOverview.kpis.criticalStockCount}{' '}
                        critical · {invOverview.kpis.outOfStockCount} out
                      </p>
                    </div>
                    <div className="rounded-2xl bg-cognac-light/35 p-2.5 text-cognac">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                  </div>
                </TraditionalFramedCard>

                {canViewCost ? (
                  <TraditionalFramedCard className="p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-coffee-muted">
                          Inventory Valuation
                        </p>
                        <p className="mt-2 font-serif text-3xl font-semibold text-dark-brown">
                          {formatMoneyInr(invOverview.kpis.totalInventoryValuationInr ?? 0)}
                        </p>
                        <p className="mt-1 text-xs text-coffee-soft">
                          Fixed-point average cost basis
                        </p>
                      </div>
                      <div className="rounded-2xl bg-beige p-2.5 text-coffee">
                        <IndianRupee className="h-5 w-5" />
                      </div>
                    </div>
                  </TraditionalFramedCard>
                ) : (
                  <TraditionalFramedCard className="p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-coffee-muted">
                          Healthy Stock Items
                        </p>
                        <p className="mt-2 font-serif text-3xl font-semibold text-[#2F5839]">
                          {invOverview.kpis.healthyCount}
                        </p>
                        <p className="mt-1 text-xs text-coffee-soft">
                          Above minimum threshold levels
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#E7EFE9] p-2.5 text-[#2F5839]">
                        <Boxes className="h-5 w-5" />
                      </div>
                    </div>
                  </TraditionalFramedCard>
                )}

                <TraditionalFramedCard className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-coffee-muted">
                        Active Alerts &amp; Expiry
                      </p>
                      <p className="mt-2 font-serif text-3xl font-semibold text-dark-brown">
                        {invOverview.kpis.activeAlertsCount}
                      </p>
                      <p className="mt-1 text-xs text-coffee-soft">
                        {invOverview.kpis.expiringSoonCount} batches expiring soon
                      </p>
                    </div>
                    <div className="rounded-2xl bg-beige p-2.5 text-cognac">
                      <Calendar className="h-5 w-5" />
                    </div>
                  </div>
                </TraditionalFramedCard>
              </div>

              {/* Tasteful Heritage Stock Health Distribution Bar */}
              <TraditionalFramedCard className="p-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-dark-brown">
                      Pantry &amp; Stock Health Overview
                    </h2>
                    <p className="text-xs text-coffee-muted">
                      Proportion of active Ruchiloka inventory products across replenishment tiers
                    </p>
                  </div>
                  <Link
                    href="/admin/inventory/alerts"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-cognac hover:underline"
                  >
                    <span>Review Alerts Console</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="h-4 w-full overflow-hidden rounded-full bg-beige flex">
                  {invOverview.kpis.healthyCount > 0 && (
                    <div
                      style={{ width: `${healthyPct}%` }}
                      className="bg-[#3F6A4A] transition-all"
                      title={`Healthy: ${invOverview.kpis.healthyCount}`}
                    />
                  )}
                  {invOverview.kpis.lowStockCount > 0 && (
                    <div
                      style={{ width: `${lowPct}%` }}
                      className="bg-[#C47C2C] transition-all"
                      title={`Low: ${invOverview.kpis.lowStockCount}`}
                    />
                  )}
                  {invOverview.kpis.criticalStockCount > 0 && (
                    <div
                      style={{ width: `${critPct}%` }}
                      className="bg-[#C25429] transition-all"
                      title={`Critical: ${invOverview.kpis.criticalStockCount}`}
                    />
                  )}
                  {invOverview.kpis.outOfStockCount > 0 && (
                    <div
                      style={{ width: `${outPct}%` }}
                      className="bg-[#992F22] transition-all"
                      title={`Out of Stock: ${invOverview.kpis.outOfStockCount}`}
                    />
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-5 text-xs">
                  <span className="inline-flex items-center gap-2 text-dark-brown">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#3F6A4A]" />
                    Healthy ({invOverview.kpis.healthyCount})
                  </span>
                  <span className="inline-flex items-center gap-2 text-dark-brown">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#C47C2C]" />
                    Low Stock ({invOverview.kpis.lowStockCount})
                  </span>
                  <span className="inline-flex items-center gap-2 text-dark-brown">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#C25429]" />
                    Critical ({invOverview.kpis.criticalStockCount})
                  </span>
                  <span className="inline-flex items-center gap-2 text-dark-brown">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#992F22]" />
                    Out of Stock ({invOverview.kpis.outOfStockCount})
                  </span>
                </div>
              </TraditionalFramedCard>

              {/* Two-Column Operational Split */}
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Replenishment Queue */}
                <TraditionalFramedCard className="lg:col-span-7 p-6">
                  <div className="flex items-center justify-between pb-4 border-b border-beige-border/70">
                    <div>
                      <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                        Products Needing Replenishment
                      </h2>
                      <p className="text-xs text-coffee-muted">
                        Items currently below configured minimum thresholds
                      </p>
                    </div>
                    <Link
                      href="/admin/inventory"
                      className="text-xs font-semibold text-cognac hover:underline"
                    >
                      Quick Adjust →
                    </Link>
                  </div>

                  {invOverview.productsNeedingReplenishment.length === 0 ? (
                    <p className="py-10 text-center text-sm text-coffee-muted">
                      Every tracked item has sufficient stock above minimum levels.
                    </p>
                  ) : (
                    <div className="mt-4 divide-y divide-beige-border/60">
                      {invOverview.productsNeedingReplenishment.map((p) => (
                        <div
                          key={p.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-sm text-dark-brown truncate">{p.name}</p>
                            <p className="font-mono text-[11px] text-coffee-soft">
                              {p.sku} · Min: {formatStockQuantity(p.minimumStock, p.unitAbbreviation)}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono text-sm font-bold text-dark-brown">
                              {p.currentQuantity !== null
                                ? formatStockQuantity(p.currentQuantity, p.unitAbbreviation)
                                : 'Restricted'}
                            </span>
                            <StockHealthBadge health={p.stockHealth} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </TraditionalFramedCard>

                {/* Recent Stock Movements */}
                <TraditionalFramedCard className="lg:col-span-5 p-6">
                  <div className="flex items-center justify-between pb-4 border-b border-beige-border/70">
                    <div>
                      <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                        Recent Stock Ledger
                      </h2>
                      <p className="text-xs text-coffee-muted">
                        Immutable audit log of recent changes
                      </p>
                    </div>
                    {canUser(user, 'inventory.history.view') && (
                      <Link
                        href="/admin/inventory/movements"
                        className="text-xs font-semibold text-cognac hover:underline"
                      >
                        Full History →
                      </Link>
                    )}
                  </div>

                  {invOverview.recentMovements.length === 0 ? (
                    <p className="py-10 text-center text-sm text-coffee-muted">
                      No stock movements recorded yet.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {invOverview.recentMovements.map((m) => {
                        const positive = m.quantityChange >= 0;
                        return (
                          <div
                            key={m.id}
                            className="rounded-2xl border border-beige-border/75 bg-cream/60 p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-dark-brown truncate">
                                {m.productName}
                              </span>
                              <span
                                className={`font-mono font-bold ${
                                  positive ? 'text-[#2F5839]' : 'text-[#963C1A]'
                                }`}
                              >
                                {positive ? `+${m.quantityChange}` : m.quantityChange}{' '}
                                {m.unitAbbreviation}
                              </span>
                            </div>
                            <p className="mt-1 text-coffee-muted">
                              {m.reason} · {m.previousQuantity} → {m.finalQuantity}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-coffee-soft">
                              By {m.employeeEmail} · {new Date(m.createdAt).toLocaleString()}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </TraditionalFramedCard>
              </div>
            </>
          )}

          {/* Café Hospitality Summary when permitted */}
          {canViewCafe && cafeMetrics && (
            <TraditionalFramedCard className="p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="rounded-2xl bg-beige p-3 text-cognac">
                    <Utensils className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-dark-brown">
                      Café Hospitality &amp; Dining Floor
                    </h2>
                    <p className="text-xs text-coffee-muted">
                      {cafeMetrics.pendingReservations} pending reservations ·{' '}
                      {cafeMetrics.totalMenuItems} public dishes ·{' '}
                      {cafeMetrics.pendingReviewsCount ?? 0} reviews awaiting moderation
                    </p>
                  </div>
                </div>
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-cream px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
                >
                  <span>Open Menu &amp; Reservations Console</span>
                  <ArrowRight className="h-3.5 w-3.5 text-cognac" />
                </Link>
              </div>
            </TraditionalFramedCard>
          )}

          {/* Recent Bulk Uploads */}
          {canViewInv && invOverview && invOverview.recentUploads.length > 0 && (
            <TraditionalFramedCard className="p-6">
              <div className="flex items-center justify-between pb-3 border-b border-beige-border/70">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="h-4 w-4 text-cognac" />
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Recent Bulk Stock Uploads
                  </h2>
                </div>
                {canUser(user, 'inventory.upload') && (
                  <Link href="/admin/inventory/uploads" className="text-xs font-semibold text-cognac hover:underline">
                    Upload Center →
                  </Link>
                )}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {invOverview.recentUploads.map((u) => (
                  <div key={u.id} className="rounded-2xl border border-beige-border bg-cream/60 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-dark-brown">{u.uploadCode}</span>
                      <span className="rounded-full bg-beige px-2 py-0.5 font-mono text-[10px] text-coffee">
                        {u.uploadMode}
                      </span>
                    </div>
                    <p className="mt-1 font-medium text-coffee truncate">{u.fileName}</p>
                    <p className="mt-1 text-coffee-soft">
                      {u.successfulRows}/{u.totalRows} rows applied · By {u.uploadedByEmail}
                    </p>
                  </div>
                ))}
              </div>
            </TraditionalFramedCard>
          )}
        </div>
      )}
    </AdminShell>
  );
}
