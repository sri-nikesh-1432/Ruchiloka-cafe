'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Coffee,
  FileSpreadsheet,
  PackageCheck,
  Plus,
  RefreshCw,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  formatMoneyInr,
  formatStockQuantity,
  type InventoryOverviewDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { subscribeInventoryChanges } from '@/lib/inventorySync';
import { AdminShell } from '@/components/admin/AdminShell';
import { AnimatedCounter } from '@/components/admin/AnimatedCounter';
import { getStockHealthStyle, StockHealthBadge } from '@/components/admin/StockHealthBadge';
import { OverviewAnalyticsCharts } from './OverviewAnalyticsCharts';
import { OverviewCoachCard } from './OverviewCoachCard';

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatPurchaseStatusFriendly(status: string): string {
  switch (status) {
    case 'DRAFT':
      return 'Draft list';
    case 'CONFIRMED':
      return 'Confirmed';
    case 'ORDERED':
      return 'On the way';
    case 'PARTIALLY_RECEIVED':
      return 'Part arrived';
    case 'RECEIVED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function OverviewView() {
  const { user, pushToast, effectiveBranchId } = useApp();
  const [data, setData] = useState<InventoryOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const canAdjust = canUser(user, 'inventory.adjust');
  const canCreate = canUser(user, 'inventory.create');
  const canUpload = canUser(user, 'inventory.upload');
  const canPurchase = canUser(user, 'inventory.purchases.manage');
  const canHistory = canUser(user, 'inventory.history.view');
  const canSeeCosts = canUser(user, 'inventory.cost.view');

  const loadOverview = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (opts?.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const overview = await api.inventory.overview(effectiveBranchId);
        setData(overview);
      } catch (err) {
        if (!opts?.silent) {
          pushToast({
            title: err instanceof Error ? err.message : 'Unable to load inventory overview',
            tone: 'error',
          });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pushToast, effectiveBranchId]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Real-time sync: cross-tab updates + visibility-aware 20s background polling
  useEffect(() => {
    const unsubscribe = subscribeInventoryChanges(() => {
      void loadOverview({ silent: true });
    });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOverview({ silent: true });
      }
    }, 20_000);

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadOverview({ silent: true });
      }
    };
    window.addEventListener('focus', onFocus);

    return () => {
      unsubscribe();
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadOverview]);

  return (
    <AdminShell
      title={`${getTimeGreeting()}, ${user?.name?.split(' ')[0] || 'Team'}`}
      subtitle="Your daily café stock overview — what needs attention, live graphs, and incoming deliveries."
      requiredPermission="inventory.view"
      breadcrumbs={[{ label: 'Overview' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {data?.generatedAt && (
            <button
              type="button"
              onClick={() => void loadOverview({ silent: true })}
              className="inline-flex items-center gap-2 rounded-full border border-[#DECDB6] bg-white/80 px-3.5 py-2 text-xs font-medium text-coffee hover:border-cognac transition-colors"
              title="Refresh live kitchen numbers now"
            >
              <span className="h-2 w-2 rounded-full bg-[#3F6A4A] animate-pulse" aria-hidden="true" />
              <span>
                Live ·{' '}
                {new Date(data.generatedAt).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
              <RefreshCw
                className={`h-3.5 w-3.5 text-cognac ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
          )}
          {canCreate && (
            <Link
              href="/admin/products?new=1"
              className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee shadow-xs transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add product</span>
            </Link>
          )}
          {canPurchase && (
            <Link
              href="/admin/purchases"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/80 px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac transition-colors"
            >
              <ShoppingCart className="h-3.5 w-3.5 text-cognac" />
              <span>Purchase list</span>
            </Link>
          )}
          {canUpload && (
            <Link
              href="/admin/uploads"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/80 px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-cognac" />
              <span>Upload sheet</span>
            </Link>
          )}
        </div>
      }
    >
      {loading || !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-3xl glass-panel animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Guided Morning Helper / Daily Coach */}
          <OverviewCoachCard
            data={data}
            canAdjust={canAdjust}
            canPurchase={canPurchase}
            canHistory={canHistory}
          />

          {/* 5 Clean Humanistic KPI Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Link
              href="/admin/products"
              className="rounded-3xl glass-card p-5 group hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between text-coffee-muted">
                <span className="text-xs font-medium">Total items</span>
                <Boxes className="h-4 w-4 text-cognac" />
              </div>
              <div className="mt-2.5 font-serif text-3xl sm:text-4xl font-semibold text-dark-brown">
                <AnimatedCounter value={data.kpis.activeProducts} />
              </div>
              <p className="mt-1 text-xs text-coffee-muted tabular-nums">
                {data.kpis.totalUnitsInStock.toLocaleString('en-IN')} units on shelves
              </p>
            </Link>

            <Link
              href="/admin/products?health=HEALTHY"
              className="rounded-3xl border border-[#B6D0BD]/80 bg-[#F3FAF4]/80 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#2B5838]">
                <span className="text-xs font-medium">Well stocked</span>
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="mt-2.5 font-serif text-3xl sm:text-4xl font-semibold text-[#2B5838]">
                <AnimatedCounter value={data.kpis.healthyCount} />
              </div>
              <p className="mt-1 text-xs text-[#3F6A4A]">Safe above minimum</p>
            </Link>

            <Link
              href="/admin/products?health=LOW"
              className="rounded-3xl border border-[#E4C28E]/90 bg-[#FFF8EB]/85 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#8E5316]">
                <span className="text-xs font-medium">Getting low</span>
                <TrendingDown className="h-4 w-4" />
              </div>
              <div className="mt-2.5 font-serif text-3xl sm:text-4xl font-semibold text-[#8E5316]">
                <AnimatedCounter value={data.kpis.lowStockCount} />
              </div>
              <p className="mt-1 text-xs text-[#9B6321]">Plan refill soon</p>
            </Link>

            <Link
              href="/admin/products?health=CRITICAL"
              className="rounded-3xl border border-[#EEACA5] bg-[#FFF0EE]/90 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#B42318]">
                <span className="text-xs font-medium">Almost finished</span>
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="mt-2.5 font-serif text-3xl sm:text-4xl font-semibold text-[#B42318]">
                <AnimatedCounter value={data.kpis.criticalStockCount} />
              </div>
              <p className="mt-1 text-xs text-[#9E2B21]">Order urgently</p>
            </Link>

            <Link
              href="/admin/products?health=OUT_OF_STOCK"
              className="col-span-2 lg:col-span-1 rounded-3xl border border-[#DF9890] bg-[#FDE5E2]/95 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#84180E]">
                <span className="text-xs font-medium">Finished</span>
                <Clock className="h-4 w-4" />
              </div>
              <div className="mt-2.5 font-serif text-3xl sm:text-4xl font-semibold text-[#84180E]">
                <AnimatedCounter value={data.kpis.outOfStockCount} />
              </div>
              <p className="mt-1 text-xs text-[#84180E] tabular-nums">
                {canSeeCosts && data.kpis.totalInventoryValuationInr !== null
                  ? `Stock value ${formatMoneyInr(data.kpis.totalInventoryValuationInr)}`
                  : `${data.kpis.pendingDeliveriesCount} order${data.kpis.pendingDeliveriesCount === 1 ? '' : 's'} arriving`}
              </p>
            </Link>
          </div>

          {/* Interactive Real-Time Analytics Charts */}
          <OverviewAnalyticsCharts
            data={data}
            canSeeCosts={canSeeCosts}
            canHistory={canHistory}
          />

          {/* Main Category Cards + Incoming Vendor Deliveries */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-3xl glass-panel p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Kitchen sections
                  </h2>
                  <p className="text-xs text-coffee-muted">
                    Tap Food &amp; Beverages or Cleaning &amp; Housekeeping to see everything in that group
                  </p>
                </div>
                {canSeeCosts && data.kpis.totalInventoryValuationInr !== null && (
                  <div className="rounded-2xl border border-[#DECDB6] bg-white/80 px-4 py-2 text-right">
                    <span className="block text-[11px] font-medium text-coffee-muted">
                      On-hand stock value
                    </span>
                    <span className="font-serif text-lg font-semibold text-dark-brown tabular-nums">
                      {formatMoneyInr(data.kpis.totalInventoryValuationInr)}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {data.categorySummaries.map((cat) => {
                  const urgentInCat =
                    cat.criticalStockCount + cat.outOfStockCount + cat.lowStockCount;
                  return (
                    <Link
                      key={cat.categoryId}
                      href={`/admin/products?categoryId=${encodeURIComponent(cat.categoryId)}`}
                      className="rounded-2xl border border-[#DECDB6]/85 bg-white/75 p-4 hover:border-cognac transition-all flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {cat.groupKind === 'FOOD_BEVERAGES' ? (
                            <Coffee className="h-4 w-4 text-cognac shrink-0" />
                          ) : (
                            <PackageCheck className="h-4 w-4 text-coffee shrink-0" />
                          )}
                          <span className="font-serif text-lg font-semibold text-dark-brown truncate">
                            {cat.name}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-coffee-muted tabular-nums">
                          {cat.totalProducts} item{cat.totalProducts === 1 ? '' : 's'} tracked
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        {urgentInCat > 0 ? (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                              cat.criticalStockCount + cat.outOfStockCount > 0
                                ? 'bg-[#FDE2DF] text-[#A82419]'
                                : 'bg-[#FDF1DE] text-[#8E5316]'
                            }`}
                          >
                            {urgentInCat} running low
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-[#E8F2EA] px-2.5 py-1 text-xs font-medium text-[#2B5838]">
                            All good
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Incoming Orders */}
            <div className="rounded-3xl glass-panel p-6 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-cognac" />
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Incoming deliveries
                  </h2>
                </div>
                {canPurchase && (
                  <Link href="/admin/purchases" className="text-xs font-semibold text-cognac hover:underline">
                    Open all →
                  </Link>
                )}
              </div>

              {data.pendingDeliveries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DECDB6] p-6 text-center text-xs text-coffee-muted">
                  No open vendor orders waiting for delivery right now.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {data.pendingDeliveries.slice(0, 4).map((p) => {
                    const arrivedLines = p.items.filter(
                      (i) => i.remainingQuantity <= 0
                    ).length;
                    return (
                      <li
                        key={p.id}
                        className="rounded-2xl border border-[#DECDB6]/80 bg-white/80 p-3.5 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-dark-brown">
                            {p.purchaseNumber}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              p.status === 'PARTIALLY_RECEIVED'
                                ? 'bg-[#FDE2DF] text-[#A82419]'
                                : 'bg-[#FDF1DE] text-[#8E5316]'
                            }`}
                          >
                            {formatPurchaseStatusFriendly(p.status)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-coffee-muted">
                          <span className="truncate">
                            {p.supplierName || 'Local vendor'} · {arrivedLines}/{p.items.length} arrived
                          </span>
                          {canPurchase && (
                            <Link
                              href={`/admin/purchases?receive=${encodeURIComponent(p.id)}`}
                              className="shrink-0 font-semibold text-cognac hover:underline"
                            >
                              Check in →
                            </Link>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {(data.kpis.expiringSoonCount > 0 || data.kpis.expiredCount > 0) && (
                <Link
                  href="/admin/inventory/alerts"
                  className="rounded-2xl border border-[#EEACA5] bg-[#FFF0EE] p-3.5 text-xs text-[#A82419] flex items-center justify-between"
                >
                  <span>
                    {data.kpis.expiredCount > 0
                      ? `${data.kpis.expiredCount} expired batch${data.kpis.expiredCount === 1 ? '' : 'es'} to clear`
                      : `${data.kpis.expiringSoonCount} item${data.kpis.expiringSoonCount === 1 ? '' : 's'} nearing expiry`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
              )}
            </div>
          </div>

          {/* Needs Your Attention Now + Recent Activity & Fast Movers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl glass-panel p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Items running low
                  </h2>
                  <p className="text-xs text-coffee-muted">
                    Empty and almost-finished items shown at the top
                  </p>
                </div>
                <Link
                  href="/admin/products"
                  className="text-xs font-semibold text-cognac hover:underline"
                >
                  All products →
                </Link>
              </div>

              {data.productsNeedingReplenishment.length === 0 ? (
                <div className="rounded-2xl border border-[#B6D0BD] bg-[#F5FAF6] p-6 text-center text-xs text-[#2B5838]">
                  Everything is stocked safely above minimum thresholds.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.productsNeedingReplenishment.slice(0, 6).map((item) => {
                    const style = getStockHealthStyle(item.stockHealth);
                    const runwayDays = data.productRunwayDays?.[item.id];
                    return (
                      <div
                        key={item.id}
                        className={`rounded-2xl border border-[#DECDB6]/80 px-4 py-3 flex items-center justify-between gap-3 transition-colors ${style.rowClass}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-coffee-muted">
                              #{item.productNumber}
                            </span>
                            <span className="font-semibold text-sm text-dark-brown truncate">
                              {item.name}
                            </span>
                          </div>
                          <p className="text-xs text-coffee-muted truncate">
                            {item.companyName} · Keep min{' '}
                            {formatStockQuantity(item.minimumStock, item.unitAbbreviation)}
                            {runwayDays !== null && runwayDays !== undefined
                              ? ` · ~${runwayDays} day${runwayDays === 1 ? '' : 's'} left`
                              : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right">
                            <div className={`font-mono text-sm tabular-nums ${style.qtyTextClass}`}>
                              {item.currentQuantity !== null
                                ? formatStockQuantity(item.currentQuantity, item.unitAbbreviation)
                                : 'Low'}
                            </div>
                          </div>
                          <StockHealthBadge health={item.stockHealth} compact />
                          {canAdjust && (
                            <Link
                              href={`/admin/products?search=${encodeURIComponent(item.name)}`}
                              className="rounded-full bg-white/85 border border-[#DECDB6] px-2.5 py-1 text-xs font-medium text-dark-brown hover:border-cognac"
                            >
                              Update
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-6">
              {/* Recent Stock Changes */}
              <div className="rounded-3xl glass-panel p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-dark-brown">
                      What changed in the kitchen
                    </h2>
                    <p className="text-xs text-coffee-muted">
                      Recent shelf updates showing who changed what and why
                    </p>
                  </div>
                  {canHistory && (
                    <Link href="/admin/history" className="text-xs font-semibold text-cognac hover:underline">
                      Full log →
                    </Link>
                  )}
                </div>

                {data.recentMovements.length === 0 ? (
                  <p className="py-6 text-center text-xs text-coffee-muted">
                    No stock updates logged yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#DECDB6]/60">
                    {data.recentMovements.slice(0, 5).map((m) => {
                      const isPositive = m.quantityChange >= 0;
                      return (
                        <li key={m.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-dark-brown truncate">
                              #{m.productNumber || '—'} {m.productName}
                              <span className="font-normal text-coffee-muted"> · {m.reason}</span>
                            </p>
                            <p className="mt-0.5 text-coffee-muted truncate">
                              {m.employeeName} ·{' '}
                              {new Date(m.createdAt).toLocaleString('en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              isPositive ? 'bg-[#E8F2EA] text-[#2B5838]' : 'bg-[#FDE2DF] text-[#A82419]'
                            }`}
                          >
                            {isPositive ? '+' : ''}
                            {m.quantityChange} {m.unitAbbreviation}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Fast Moving Usage Snapshot */}
              {data.fastMovingProducts.length > 0 && (
                <div className="rounded-3xl glass-panel p-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-cognac" />
                    <h2 className="font-serif text-lg font-semibold text-dark-brown">
                      Used most over the last 30 days
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {data.fastMovingProducts.slice(0, 4).map((fm) => (
                      <div
                        key={fm.productId}
                        className="rounded-2xl border border-[#DECDB6]/75 bg-white/75 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-dark-brown truncate">{fm.productName}</p>
                          <p className="text-[11px] text-coffee-muted truncate">{fm.companyName}</p>
                        </div>
                        <span className="font-mono font-semibold text-cognac shrink-0 tabular-nums">
                          {fm.totalDecreased} {fm.unitAbbreviation}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
