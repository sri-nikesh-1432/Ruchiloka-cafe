'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { BarChart3, PieChart as PieChartIcon, TrendingUp, Trash2 } from 'lucide-react';
import {
  formatMoneyInr,
  type InventoryOverviewDto,
  type InventoryStockHealth,
} from '@ruchiloka/shared';

type HealthSlice = {
  key: InventoryStockHealth;
  label: string;
  sublabel: string;
  count: number;
  color: string;
  href: string;
};

export function OverviewAnalyticsCharts({
  data,
  canSeeCosts,
  canHistory,
}: {
  data: InventoryOverviewDto;
  canSeeCosts: boolean;
  canHistory: boolean;
}) {
  const [hoveredHealth, setHoveredHealth] = useState<InventoryStockHealth | null>(null);
  const [activeDayIdx, setActiveDayIdx] = useState<number | null>(null);

  const healthSlices: HealthSlice[] = useMemo(
    () => [
      {
        key: 'HEALTHY',
        label: 'Well stocked',
        sublabel: 'Safe above minimum',
        count: data.kpis.healthyCount,
        color: '#3F6A4A',
        href: '/admin/products?health=HEALTHY',
      },
      {
        key: 'LOW',
        label: 'Getting low',
        sublabel: 'Plan to reorder soon',
        count: data.kpis.lowStockCount,
        color: '#C9822B',
        href: '/admin/products?health=LOW',
      },
      {
        key: 'CRITICAL',
        label: 'Almost finished',
        sublabel: 'Needs quick refill',
        count: data.kpis.criticalStockCount,
        color: '#C93B2B',
        href: '/admin/products?health=CRITICAL',
      },
      {
        key: 'OUT_OF_STOCK',
        label: 'Finished',
        sublabel: 'Empty on shelf',
        count: data.kpis.outOfStockCount,
        color: '#84180E',
        href: '/admin/products?health=OUT_OF_STOCK',
      },
    ],
    [data.kpis]
  );

  const totalHealthCount = useMemo(
    () => healthSlices.reduce((sum, s) => sum + s.count, 0),
    [healthSlices]
  );

  const focusedSlice = useMemo(() => {
    if (hoveredHealth) {
      return healthSlices.find((s) => s.key === hoveredHealth) || null;
    }
    return null;
  }, [hoveredHealth, healthSlices]);

  // SVG Donut ring geometry
  const donutSegments = useMemo(() => {
    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    if (totalHealthCount <= 0) return { radius, circumference, arcs: [] };
    let offset = 0;
    const arcs = healthSlices
      .filter((s) => s.count > 0)
      .map((s) => {
        const fraction = s.count / totalHealthCount;
        const dash = fraction * circumference;
        const arc = {
          ...s,
          dash,
          offset: -offset,
          pct: Math.round(fraction * 100),
        };
        offset += dash;
        return arc;
      });
    return { radius, circumference, arcs };
  }, [healthSlices, totalHealthCount]);

  // 14-day stock flow scales
  const dailyFlow = useMemo(() => {
    const points = data.dailyTrend || [];
    const maxVal = Math.max(
      1,
      ...points.map((d) => Math.max(d.stockIn, d.stockOut))
    );
    const hasAnyActivity = points.some((d) => d.stockIn > 0 || d.stockOut > 0);
    const selected =
      activeDayIdx !== null && points[activeDayIdx]
        ? points[activeDayIdx]
        : points.length > 0
          ? points[points.length - 1]
          : null;
    const totals = points.reduce(
      (acc, d) => ({
        in: acc.in + d.stockIn,
        out: acc.out + d.stockOut,
        waste: acc.waste + d.wastageOut,
      }),
      { in: 0, out: 0, waste: 0 }
    );
    return { points, maxVal, hasAnyActivity, selected, totals };
  }, [data.dailyTrend, activeDayIdx]);

  // Wastage & usage breakdown
  const wastageStats = useMemo(() => {
    const items = data.wastageBreakdown || [];
    const total = items.reduce((acc, w) => acc + w.totalQty, 0);
    const colorMap: Record<string, string> = {
      INTERNAL_USE: '#3F6A4A',
      WASTAGE: '#C9822B',
      DAMAGED: '#C93B2B',
      EXPIRED: '#84180E',
    };
    return {
      items: items.map((item) => ({
        ...item,
        color: colorMap[item.category] || '#8C7A6B',
        pct: total > 0 ? Math.round((item.totalQty / total) * 100) : 0,
      })),
      total,
    };
  }, [data.wastageBreakdown]);

  // Subcategory bars
  const topSubcategories = useMemo(() => {
    const list = data.subcategoryBreakdown || [];
    const maxCount = Math.max(1, ...list.map((s) => s.productCount));
    return { list: list.slice(0, 7), maxCount };
  }, [data.subcategoryBreakdown]);

  return (
    <div className="space-y-6">
      {/* Row 1: Stock Health Donut + 14-Day Stock Flow Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Interactive Donut Chart */}
        <div className="lg:col-span-5 rounded-3xl glass-panel p-6 flex flex-col justify-between space-y-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <PieChartIcon className="h-4 w-4 text-cognac" />
                <h2 className="font-serif text-xl font-semibold text-dark-brown">
                  Kitchen stock mix
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-coffee-muted">
                Hover a slice or tap any status to view those products
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative h-40 w-40 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 156 156" className="h-40 w-40 -rotate-90" role="img" aria-label="Kitchen stock health breakdown donut chart">
                <circle
                  cx="78"
                  cy="78"
                  r={donutSegments.radius}
                  fill="none"
                  stroke="#EFE5D6"
                  strokeWidth="20"
                />
                {donutSegments.arcs.map((arc) => {
                  const isDimmed = hoveredHealth !== null && hoveredHealth !== arc.key;
                  const isFocused = hoveredHealth === arc.key;
                  return (
                    <circle
                      key={arc.key}
                      cx="78"
                      cy="78"
                      r={donutSegments.radius}
                      fill="none"
                      stroke={arc.color}
                      strokeWidth={isFocused ? 24 : 20}
                      strokeDasharray={`${arc.dash} ${donutSegments.circumference}`}
                      strokeDashoffset={arc.offset}
                      strokeLinecap="butt"
                      className="cursor-pointer transition-all duration-200"
                      style={{ opacity: isDimmed ? 0.35 : 1 }}
                      onMouseEnter={() => setHoveredHealth(arc.key)}
                      onMouseLeave={() => setHoveredHealth(null)}
                    />
                  );
                })}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                {focusedSlice ? (
                  <>
                    <span className="font-serif text-2xl font-semibold text-dark-brown tabular-nums leading-none">
                      {focusedSlice.count}
                    </span>
                    <span className="mt-1 text-[11px] font-medium text-coffee-muted leading-tight">
                      {focusedSlice.label}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-serif text-2xl font-semibold text-dark-brown tabular-nums leading-none">
                      {totalHealthCount}
                    </span>
                    <span className="mt-1 text-[11px] font-medium text-coffee-muted leading-tight">
                      Active items
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex-1 w-full space-y-2">
              {healthSlices.map((slice) => {
                const pct =
                  totalHealthCount > 0 ? Math.round((slice.count / totalHealthCount) * 100) : 0;
                return (
                  <Link
                    key={slice.key}
                    href={slice.href}
                    onMouseEnter={() => setHoveredHealth(slice.key)}
                    onMouseLeave={() => setHoveredHealth(null)}
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-3 py-2 text-xs transition-all ${
                      hoveredHealth === slice.key
                        ? 'border-cognac bg-white shadow-xs'
                        : 'border-[#DECDB6]/70 bg-white/65 hover:border-cognac/70'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="font-medium text-dark-brown truncate">{slice.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs font-semibold text-dark-brown tabular-nums">
                      {slice.count}{' '}
                      <span className="font-sans font-normal text-coffee-muted">({pct}%)</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* 14-Day Stock In vs Kitchen Use & Loss Chart */}
        <div className="lg:col-span-7 rounded-3xl glass-panel p-6 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-cognac" />
                <h2 className="font-serif text-xl font-semibold text-dark-brown">
                  14-day stock movement
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-coffee-muted">
                Stock arriving vs stock used, spoiled, or removed each day
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-coffee-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#3F6A4A]" />
                Stock in ({Math.round(dailyFlow.totals.in * 10) / 10})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#C9822B]" />
                Used ({Math.round(dailyFlow.totals.out * 10) / 10})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#C93B2B]" />
                Wasted ({Math.round(dailyFlow.totals.waste * 10) / 10})
              </span>
            </div>
          </div>

          {!dailyFlow.hasAnyActivity ? (
            <div className="rounded-2xl border border-dashed border-[#DECDB6] bg-white/50 p-8 text-center text-xs text-coffee-muted">
              No stock deliveries or usage logged in the last 14 days yet. Once your team updates shelves or checks in deliveries, daily bars appear here live.
            </div>
          ) : (
            <div className="space-y-3">
              {/* Interactive Day Detail Strip */}
              {dailyFlow.selected && (
                <div className="rounded-2xl border border-[#DECDB6]/75 bg-white/75 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-dark-brown">
                    {dailyFlow.selected.label}
                    <span className="ml-2 text-coffee-muted font-normal">
                      ({dailyFlow.selected.eventsCount} update{dailyFlow.selected.eventsCount === 1 ? '' : 's'})
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
                    <span className="text-[#2B5838] font-semibold">
                      +{dailyFlow.selected.stockIn} in
                    </span>
                    <span className="text-[#8E5316] font-semibold">
                      −{dailyFlow.selected.stockOut} out
                    </span>
                    {dailyFlow.selected.wastageOut > 0 && (
                      <span className="text-[#A82419] font-semibold">
                        ({dailyFlow.selected.wastageOut} wasted/lost)
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Responsive Dual-Bar SVG Column Chart */}
              <div className="w-full overflow-x-auto">
                <div
                  className="min-w-[460px] h-40 grid gap-1.5 items-end pt-3 pb-1 px-1"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, dailyFlow.points.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {dailyFlow.points.map((point, idx) => {
                    const inPct = Math.max(
                      point.stockIn > 0 ? 8 : 0,
                      Math.round((point.stockIn / dailyFlow.maxVal) * 100)
                    );
                    const regularOut = Math.max(0, point.stockOut - point.wastageOut);
                    const totalOutPct = Math.max(
                      point.stockOut > 0 ? 8 : 0,
                      Math.round((point.stockOut / dailyFlow.maxVal) * 100)
                    );
                    const wasteShare =
                      point.stockOut > 0
                        ? Math.round((point.wastageOut / point.stockOut) * 100)
                        : 0;
                    const regularShare = Math.max(0, 100 - wasteShare);
                    const isActive =
                      activeDayIdx === idx ||
                      (activeDayIdx === null && idx === dailyFlow.points.length - 1);

                    return (
                      <button
                        key={point.date}
                        type="button"
                        onMouseEnter={() => setActiveDayIdx(idx)}
                        onFocus={() => setActiveDayIdx(idx)}
                        onClick={() => setActiveDayIdx(idx)}
                        aria-label={`${point.label}: stock in ${point.stockIn}, stock out ${point.stockOut}`}
                        className={`group flex flex-col items-center justify-end h-full rounded-xl px-0.5 py-1 transition-colors ${
                          isActive ? 'bg-cognac/10' : 'hover:bg-white/60'
                        }`}
                      >
                        <div className="w-full flex-1 flex items-end justify-center gap-0.5 px-0.5">
                          {/* Incoming Bar */}
                          <div className="w-1/2 max-w-[11px] h-full flex items-end">
                            <div
                              className="w-full rounded-t-md bg-[#3F6A4A] transition-all duration-300"
                              style={{ height: `${inPct}%` }}
                              title={`${point.label} Stock In: ${point.stockIn}`}
                            />
                          </div>
                          {/* Outgoing (Usage + Wastage stacked) Bar */}
                          <div className="w-1/2 max-w-[11px] h-full flex items-end">
                            <div
                              className="w-full rounded-t-md overflow-hidden flex flex-col justify-end transition-all duration-300"
                              style={{ height: `${totalOutPct}%` }}
                              title={`${point.label} Out: ${point.stockOut} (Used: ${regularOut}, Wasted: ${point.wastageOut})`}
                            >
                              {point.wastageOut > 0 && (
                                <div
                                  className="w-full bg-[#C93B2B]"
                                  style={{ height: `${wasteShare}%` }}
                                />
                              )}
                              {regularOut > 0 && (
                                <div
                                  className="w-full bg-[#C9822B]"
                                  style={{ height: `${regularShare}%` }}
                                />
                              )}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`mt-1.5 text-[10px] tabular-nums whitespace-nowrap ${
                            isActive ? 'font-semibold text-dark-brown' : 'text-coffee-muted'
                          }`}
                        >
                          {point.label.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Shelf/Subcategory Breakdown + 30-Day Usage & Wastage Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Subcategory Horizontal Bars */}
        <div className="lg:col-span-7 rounded-3xl glass-panel p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-cognac" />
                <h2 className="font-serif text-xl font-semibold text-dark-brown">
                  Stock by kitchen shelf
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-coffee-muted">
                Item count{canSeeCosts ? ' and stock value' : ''} across your top categories
              </p>
            </div>
            <Link href="/admin/products" className="text-xs font-semibold text-cognac hover:underline">
              Browse all →
            </Link>
          </div>

          {topSubcategories.list.length === 0 ? (
            <p className="py-6 text-center text-xs text-coffee-muted">
              Categories will show up here once products are added.
            </p>
          ) : (
            <div className="space-y-3">
              {topSubcategories.list.map((sub) => {
                const widthPct = Math.max(
                  10,
                  Math.round((sub.productCount / topSubcategories.maxCount) * 100)
                );
                const urgentPct =
                  sub.productCount > 0
                    ? Math.round((sub.urgentCount / sub.productCount) * 100)
                    : 0;
                const healthyShare = Math.max(0, 100 - urgentPct);
                return (
                  <Link
                    key={sub.categoryId}
                    href={`/admin/products?subcategoryId=${encodeURIComponent(sub.categoryId)}`}
                    className="block rounded-2xl border border-[#DECDB6]/65 bg-white/65 px-3.5 py-2.5 hover:border-cognac transition-all"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-medium text-dark-brown truncate">{sub.name}</span>
                        {sub.parentName && (
                          <span className="hidden sm:inline text-coffee-muted truncate">
                            · {sub.parentName}
                          </span>
                        )}
                      </div>
                      <div className="shrink-0 flex items-center gap-2.5 tabular-nums">
                        {sub.urgentCount > 0 && (
                          <span className="rounded-full bg-[#FDE2DF] px-2 py-0.5 text-[11px] font-medium text-[#A82419]">
                            {sub.urgentCount} low
                          </span>
                        )}
                        <span className="font-mono font-semibold text-dark-brown">
                          {sub.productCount} {sub.productCount === 1 ? 'item' : 'items'}
                        </span>
                        {canSeeCosts && sub.valuationInr !== null && (
                          <span className="font-mono text-coffee-muted">
                            {formatMoneyInr(sub.valuationInr)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 h-2 w-full rounded-full bg-[#EFE5D6] overflow-hidden">
                      <div
                        className="h-full flex rounded-full overflow-hidden"
                        style={{ width: `${widthPct}%` }}
                      >
                        <div
                          className="h-full bg-[#3F6A4A]"
                          style={{ width: `${healthyShare}%` }}
                        />
                        {sub.urgentCount > 0 && (
                          <div
                            className="h-full bg-[#C9822B]"
                            style={{ width: `${urgentPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* 30-Day Usage & Wastage Breakdown */}
        <div className="lg:col-span-5 rounded-3xl glass-panel p-6 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Trash2 className="h-4 w-4 text-cognac" />
                <h2 className="font-serif text-xl font-semibold text-dark-brown">
                  30-day usage & loss
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-coffee-muted">
                Where stock went over the past month
              </p>
            </div>
            {canHistory && (
              <Link href="/admin/history" className="text-xs font-semibold text-cognac hover:underline">
                Logs →
              </Link>
            )}
          </div>

          {wastageStats.total === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DECDB6] bg-white/50 p-6 text-center text-xs text-coffee-muted">
              No usage, spillage, damage, or expiry write-offs logged in the last 30 days.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Proportional Stacked Bar */}
              <div className="h-3.5 w-full rounded-full bg-[#EFE5D6] overflow-hidden flex">
                {wastageStats.items
                  .filter((w) => w.totalQty > 0)
                  .map((w) => (
                    <div
                      key={w.category}
                      className="h-full transition-all"
                      style={{
                        width: `${Math.max(4, (w.totalQty / wastageStats.total) * 100)}%`,
                        backgroundColor: w.color,
                      }}
                      title={`${w.label}: ${w.totalQty} (${w.pct}%)`}
                    />
                  ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {wastageStats.items.map((w) => (
                  <div
                    key={w.category}
                    className="rounded-2xl border border-[#DECDB6]/70 bg-white/70 px-3 py-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-dark-brown truncate">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: w.color }}
                        />
                        {w.label}
                      </span>
                      <span className="font-mono text-[11px] text-coffee-muted tabular-nums">
                        {w.pct}%
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="font-serif text-lg font-semibold text-dark-brown">
                        {w.totalQty}
                      </span>
                      <span className="text-[11px] text-coffee-muted">
                        {w.eventsCount} {w.eventsCount === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
