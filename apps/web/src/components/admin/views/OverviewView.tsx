'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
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
  ShoppingCart,
  Sparkles,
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
import { AdminShell } from '@/components/admin/AdminShell';
import { AnimatedCounter } from '@/components/admin/AnimatedCounter';
import { getStockHealthStyle, StockHealthBadge } from '@/components/admin/StockHealthBadge';

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function OverviewView() {
  const { user, pushToast } = useApp();
  const [data, setData] = useState<InventoryOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);

  const canAdjust = canUser(user, 'inventory.adjust');
  const canCreate = canUser(user, 'inventory.create');
  const canUpload = canUser(user, 'inventory.upload');
  const canPurchase = canUser(user, 'inventory.purchases.manage');
  const canHistory = canUser(user, 'inventory.history.view');
  const canSeeCosts = canUser(user, 'inventory.cost.view');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await api.inventory.overview();
      setData(overview);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load inventory overview',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const urgentSummarySentence = useMemo(() => {
    if (!data) return '';
    const { outOfStockCount, criticalStockCount, lowStockCount, pendingDeliveriesCount } = data.kpis;
    const totalUrgent = outOfStockCount + criticalStockCount + lowStockCount;
    const parts: string[] = [];
    if (totalUrgent === 0) {
      parts.push('All pantry & kitchen items are comfortably stocked right now.');
    } else {
      parts.push(
        `${totalUrgent} product${totalUrgent === 1 ? '' : 's'} need attention (${criticalStockCount + outOfStockCount} critical or out of stock).`
      );
      const topOut = data.productsNeedingReplenishment.find((p) => p.stockHealth === 'OUT_OF_STOCK');
      const topCrit = data.productsNeedingReplenishment.find((p) => p.stockHealth === 'CRITICAL');
      if (topOut) {
        parts.push(`${topOut.name} is completely out of stock.`);
      } else if (topCrit) {
        parts.push(`${topCrit.name} is running critically low.`);
      }
    }
    if (pendingDeliveriesCount > 0) {
      parts.push(
        `${pendingDeliveriesCount} purchase order${pendingDeliveriesCount === 1 ? '' : 's'} awaiting delivery.`
      );
    }
    return parts.join(' ');
  }, [data]);

  const distributionPercents = useMemo(() => {
    if (!data) return { healthy: 0, low: 0, critical: 0, out: 0 };
    const total = Math.max(1, data.kpis.activeProducts);
    return {
      healthy: (data.kpis.healthyCount / total) * 100,
      low: (data.kpis.lowStockCount / total) * 100,
      critical: (data.kpis.criticalStockCount / total) * 100,
      out: (data.kpis.outOfStockCount / total) * 100,
    };
  }, [data]);

  return (
    <AdminShell
      title={`${getTimeGreeting()}, ${user?.name?.split(' ')[0] || 'Team'}`}
      subtitle="A clear daily picture of your kitchen stock, urgent refills, pending vendor deliveries, and recent changes."
      requiredPermission="inventory.view"
      breadcrumbs={[{ label: 'Overview' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <Link
              href="/admin/products?new=1"
              className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee shadow-xs transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Product</span>
            </Link>
          )}
          {canPurchase && (
            <Link
              href="/admin/purchases"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/80 px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac transition-colors"
            >
              <ShoppingCart className="h-3.5 w-3.5 text-cognac" />
              <span>Purchase List</span>
            </Link>
          )}
          {canUpload && (
            <Link
              href="/admin/uploads"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/80 px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-cognac" />
              <span>Upload Sheet</span>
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
          {/* Smart Café Operations Insight Banner */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-3xl glass-panel p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <div className="h-10 w-10 rounded-2xl bg-cognac/12 border border-cognac/25 flex items-center justify-center shrink-0">
                <Sparkles className="h-5 w-5 text-cognac" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cognac">
                  Today&apos;s Stock Pulse
                </p>
                <p className="mt-1 text-sm sm:text-base font-medium text-dark-brown leading-relaxed">
                  {urgentSummarySentence}
                </p>
              </div>
            </div>
            {canPurchase && data.kpis.outOfStockCount + data.kpis.criticalStockCount + data.kpis.lowStockCount > 0 && (
              <Link
                href="/admin/purchases"
                className="shrink-0 inline-flex items-center justify-center gap-2 rounded-full bg-cognac px-5 py-2.5 text-xs font-semibold text-white hover:bg-cognac-hover shadow-xs transition-colors"
              >
                <span>Open Smart Purchase List</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </motion.div>

          {/* 5 Frosted Glass KPI Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Link
              href="/admin/products"
              className="rounded-3xl glass-card p-5 group hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between text-coffee-muted">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Active Products</span>
                <Boxes className="h-4 w-4 text-cognac" />
              </div>
              <div className="mt-3 font-serif text-3xl sm:text-4xl font-semibold text-dark-brown">
                <AnimatedCounter value={data.kpis.activeProducts} />
              </div>
              <p className="mt-1 text-xs text-coffee-muted tabular-nums">
                {data.kpis.totalUnitsInStock.toLocaleString('en-IN')} total units counted
              </p>
            </Link>

            <Link
              href="/admin/products?health=HEALTHY"
              className="rounded-3xl border border-[#B6D0BD]/80 bg-[#F3FAF4]/80 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#2B5838]">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Healthy</span>
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="mt-3 font-serif text-3xl sm:text-4xl font-semibold text-[#2B5838]">
                <AnimatedCounter value={data.kpis.healthyCount} />
              </div>
              <p className="mt-1 text-xs text-[#3F6A4A]">Well above minimum</p>
            </Link>

            <Link
              href="/admin/products?health=LOW"
              className="rounded-3xl border border-[#E4C28E]/90 bg-[#FFF8EB]/85 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#8E5316]">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Low Stock</span>
                <TrendingDown className="h-4 w-4" />
              </div>
              <div className="mt-3 font-serif text-3xl sm:text-4xl font-semibold text-[#8E5316]">
                <AnimatedCounter value={data.kpis.lowStockCount} />
              </div>
              <p className="mt-1 text-xs text-[#9B6321]">Plan refill soon</p>
            </Link>

            <Link
              href="/admin/products?health=CRITICAL"
              className="rounded-3xl border border-[#EEACA5] bg-[#FFF0EE]/90 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#B42318]">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Critical</span>
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="mt-3 font-serif text-3xl sm:text-4xl font-semibold text-[#B42318]">
                <AnimatedCounter value={data.kpis.criticalStockCount} />
              </div>
              <p className="mt-1 text-xs text-[#9E2B21]">Buy urgently</p>
            </Link>

            <Link
              href="/admin/products?health=OUT_OF_STOCK"
              className="col-span-2 lg:col-span-1 rounded-3xl border border-[#DF9890] bg-[#FDE5E2]/95 backdrop-blur-md p-5 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between text-[#84180E]">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Out of Stock</span>
                <Clock className="h-4 w-4" />
              </div>
              <div className="mt-3 font-serif text-3xl sm:text-4xl font-semibold text-[#84180E]">
                <AnimatedCounter value={data.kpis.outOfStockCount} />
              </div>
              <p className="mt-1 text-xs text-[#84180E]">
                {canSeeCosts && data.kpis.totalInventoryValuationInr !== null
                  ? `Stock value ${formatMoneyInr(data.kpis.totalInventoryValuationInr)}`
                  : `${data.kpis.pendingDeliveriesCount} deliveries incoming`}
              </p>
            </Link>
          </div>

          {/* Animated Stock Health Distribution Bar + Group Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-3xl glass-panel p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Overall Kitchen Health
                  </h2>
                  <p className="text-xs text-coffee-muted">
                    Tap any segment to inspect matching products right away
                  </p>
                </div>
                {canSeeCosts && data.kpis.totalInventoryValuationInr !== null && (
                  <div className="rounded-2xl border border-[#DECDB6] bg-white/80 px-4 py-2 text-right">
                    <span className="block font-mono text-[10px] uppercase tracking-wider text-coffee-muted">
                      On-Hand Inventory Value
                    </span>
                    <span className="font-serif text-lg font-semibold text-dark-brown tabular-nums">
                      {formatMoneyInr(data.kpis.totalInventoryValuationInr)}
                    </span>
                  </div>
                )}
              </div>

              <div className="h-4 w-full overflow-hidden rounded-full bg-beige/70 flex">
                {distributionPercents.healthy > 0 && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${distributionPercents.healthy}%` }}
                    transition={{ duration: 0.6 }}
                    className="h-full bg-[#3F6A4A]"
                    title={`Healthy: ${data.kpis.healthyCount}`}
                  />
                )}
                {distributionPercents.low > 0 && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${distributionPercents.low}%` }}
                    transition={{ duration: 0.6, delay: 0.08 }}
                    className="h-full bg-[#C9822B]"
                    title={`Low: ${data.kpis.lowStockCount}`}
                  />
                )}
                {distributionPercents.critical > 0 && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${distributionPercents.critical}%` }}
                    transition={{ duration: 0.6, delay: 0.16 }}
                    className="h-full bg-[#C93B2B]"
                    title={`Critical: ${data.kpis.criticalStockCount}`}
                  />
                )}
                {distributionPercents.out > 0 && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${distributionPercents.out}%` }}
                    transition={{ duration: 0.6, delay: 0.24 }}
                    className="h-full bg-[#84180E]"
                    title={`Out of Stock: ${data.kpis.outOfStockCount}`}
                  />
                )}
              </div>

              {/* Food & Beverages vs Non-Food Group Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                {data.categorySummaries.map((cat) => {
                  const urgentInCat = cat.criticalStockCount + cat.outOfStockCount + cat.lowStockCount;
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
                            className={`inline-flex rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold ${
                              cat.criticalStockCount + cat.outOfStockCount > 0
                                ? 'bg-[#FDE2DF] text-[#A82419]'
                                : 'bg-[#FDF1DE] text-[#8E5316]'
                            }`}
                          >
                            {urgentInCat} need action
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-[#E8F2EA] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#2B5838]">
                            All good
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Incoming Deliveries */}
            <div className="rounded-3xl glass-panel p-6 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-cognac" />
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Incoming Orders
                  </h2>
                </div>
                {canPurchase && (
                  <Link href="/admin/purchases" className="text-xs font-semibold text-cognac hover:underline">
                    Manage →
                  </Link>
                )}
              </div>

              {data.pendingDeliveries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DECDB6] p-6 text-center text-xs text-coffee-muted">
                  No open vendor orders waiting for delivery right now.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {data.pendingDeliveries.slice(0, 4).map((p) => (
                    <li
                      key={p.id}
                      className="rounded-2xl border border-[#DECDB6]/80 bg-white/80 p-3.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-dark-brown">
                          {p.purchaseNumber}
                        </span>
                        <span className="rounded-full bg-[#FDF1DE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#8E5316]">
                          {p.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-coffee-muted truncate">
                        {p.supplierName || 'Direct Purchase'} · {p.items.length} item{p.items.length === 1 ? '' : 's'}
                      </p>
                    </li>
                  ))}
                </ul>
              )}

              {(data.kpis.expiringSoonCount > 0 || data.kpis.expiredCount > 0) && (
                <Link
                  href="/admin/inventory/alerts"
                  className="rounded-2xl border border-[#EEACA5] bg-[#FFF0EE] p-3.5 text-xs text-[#A82419] flex items-center justify-between"
                >
                  <span>
                    {data.kpis.expiredCount > 0
                      ? `${data.kpis.expiredCount} expired batch(es) need write-off`
                      : `${data.kpis.expiringSoonCount} item(s) nearing expiry`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
              )}
            </div>
          </div>

          {/* Needs Your Attention Right Now + Fast/Slow & Recent Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl glass-panel p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-dark-brown">
                    Needs Your Attention Now
                  </h2>
                  <p className="text-xs text-coffee-muted">
                    Out-of-stock and critical kitchen supplies listed first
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
                            {item.companyName} · Min {formatStockQuantity(item.minimumStock, item.unitAbbreviation)}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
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
                              className="rounded-full bg-white/85 border border-[#DECDB6] px-2.5 py-1 text-[11px] font-semibold text-dark-brown hover:border-cognac"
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
                      Recent Stock Updates
                    </h2>
                    <p className="text-xs text-coffee-muted">
                      Every quantity change with who made it and why
                    </p>
                  </div>
                  {canHistory && (
                    <Link href="/admin/history" className="text-xs font-semibold text-cognac hover:underline">
                      Full history →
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
                              {m.employeeName} · {new Date(m.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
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
                      Most Used Over Last 30 Days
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
