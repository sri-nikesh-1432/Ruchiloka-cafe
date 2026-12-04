'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  MessageSquare,
  PackageOpen,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { formatStockQuantity, type InventoryOverviewDto } from '@ruchiloka/shared';

type QuickPromptKey = 'BUY_NOW' | 'FAST_MOVING' | 'WASTAGE' | 'DELIVERIES_EXPIRY';

export function OverviewCoachCard({
  data,
  canAdjust,
  canPurchase,
  canHistory,
}: {
  data: InventoryOverviewDto;
  canAdjust: boolean;
  canPurchase: boolean;
  canHistory: boolean;
}) {
  const [selectedPrompt, setSelectedPrompt] = useState<QuickPromptKey | null>(null);

  const actionTasks = useMemo(() => {
    const tasks: Array<{
      id: string;
      title: string;
      detail: string;
      ctaLabel: string;
      href: string;
      tone: 'urgent' | 'amber' | 'calm';
      icon: React.ComponentType<{ className?: string }>;
    }> = [];

    const outItems = data.productsNeedingReplenishment.filter(
      (p) => p.stockHealth === 'OUT_OF_STOCK'
    );
    const critItems = data.productsNeedingReplenishment.filter(
      (p) => p.stockHealth === 'CRITICAL'
    );
    const topUrgent = outItems[0] || critItems[0];

    if (topUrgent) {
      const runway = data.productRunwayDays?.[topUrgent.id];
      const runwayHint =
        topUrgent.stockHealth === 'OUT_OF_STOCK'
          ? 'Shelf is empty'
          : runway !== null && runway !== undefined
            ? `About ${runway} day${runway === 1 ? '' : 's'} left`
            : 'Below safety minimum';
      tasks.push({
        id: 'urgent-refill',
        title:
          outItems.length > 0
            ? `Refill ${outItems.length} finished item${outItems.length === 1 ? '' : 's'}`
            : `Top up ${critItems.length} almost-finished item${critItems.length === 1 ? '' : 's'}`,
        detail: `Start with ${topUrgent.name} (${formatStockQuantity(topUrgent.currentQuantity ?? 0, topUrgent.unitAbbreviation)} left · ${runwayHint}).`,
        ctaLabel: canPurchase ? 'Buy needed items' : 'View urgent shelf',
        href: canPurchase
          ? '/admin/purchases'
          : `/admin/products?health=${topUrgent.stockHealth}`,
        tone: 'urgent',
        icon: ShoppingBag,
      });
    }

    const activeDelivery = data.pendingDeliveries.find(
      (p) => p.status === 'ORDERED' || p.status === 'PARTIALLY_RECEIVED' || p.status === 'CONFIRMED'
    );
    if (activeDelivery) {
      const totalOrdered = activeDelivery.items.length;
      const arrivedLines = activeDelivery.items.filter(
        (it) => it.remainingQuantity <= 0
      ).length;
      tasks.push({
        id: 'check-delivery',
        title:
          activeDelivery.status === 'PARTIALLY_RECEIVED'
            ? `Finish checking in ${activeDelivery.purchaseNumber}`
            : `Check in delivery ${activeDelivery.purchaseNumber}`,
        detail: `${activeDelivery.supplierName || 'Vendor order'} · ${arrivedLines} of ${totalOrdered} items marked arrived so far.`,
        ctaLabel: canPurchase ? 'Check in what arrived' : 'Inspect order',
        href: canPurchase ? `/admin/purchases?receive=${encodeURIComponent(activeDelivery.id)}` : '/admin/purchases',
        tone: 'amber',
        icon: PackageOpen,
      });
    }

    if (data.kpis.expiredCount > 0 || data.kpis.expiringSoonCount > 0) {
      tasks.push({
        id: 'expiry-review',
        title:
          data.kpis.expiredCount > 0
            ? `Clear ${data.kpis.expiredCount} expired batch${data.kpis.expiredCount === 1 ? '' : 'es'}`
            : `Check ${data.kpis.expiringSoonCount} batch${data.kpis.expiringSoonCount === 1 ? '' : 'es'} expiring soon`,
        detail: 'Use older kitchen stock first and clear any spoiled packs cleanly.',
        ctaLabel: 'Open alerts',
        href: '/admin/inventory/alerts',
        tone: data.kpis.expiredCount > 0 ? 'urgent' : 'amber',
        icon: ClipboardCheck,
      });
    }

    if (tasks.length === 0) {
      tasks.push({
        id: 'all-good',
        title: 'Everything on your shelves looks comfortable today',
        detail: `${data.kpis.healthyCount} items are well stocked. Do a 60-second evening shelf check before closing to stay ahead.`,
        ctaLabel: canAdjust ? 'Start shelf count' : 'View shelf list',
        href: canAdjust ? '/admin/products?quickCount=1' : '/admin/products',
        tone: 'calm',
        icon: CheckCircle2,
      });
    }

    return tasks;
  }, [data, canAdjust, canPurchase]);

  const promptReply = useMemo(() => {
    if (!selectedPrompt) return null;
    if (selectedPrompt === 'BUY_NOW') {
      const urgent = data.productsNeedingReplenishment.slice(0, 4);
      if (urgent.length === 0) {
        return {
          text: 'Nothing urgently needs buying right now — all tracked items are above their minimum shelf levels.',
          linkHref: '/admin/purchases',
          linkLabel: 'Open purchase list',
        };
      }
      const names = urgent
        .map(
          (u) =>
            `${u.name} (${formatStockQuantity(u.currentQuantity ?? 0, u.unitAbbreviation)} left)`
        )
        .join(', ');
      return {
        text: `Buy these first: ${names}. Your Smart Purchase List already calculates exact refill quantities minus open orders.`,
        linkHref: '/admin/purchases',
        linkLabel: 'Open Smart Purchase List',
      };
    }

    if (selectedPrompt === 'FAST_MOVING') {
      const fast = data.fastMovingProducts.slice(0, 3);
      if (fast.length === 0) {
        return {
          text: 'Not enough usage history in the last 30 days yet. Check back after a few days of daily kitchen updates.',
          linkHref: '/admin/products',
          linkLabel: 'Adjust product stock',
        };
      }
      const summary = fast
        .map((f) => `${f.productName} (${f.totalDecreased} ${f.unitAbbreviation} used)`)
        .join(', ');
      return {
        text: `Over the last 30 days your fastest-moving pantry items are: ${summary}.`,
        linkHref: canHistory ? '/admin/history' : '/admin/products',
        linkLabel: canHistory ? 'See movement history' : 'Inspect products',
      };
    }

    if (selectedPrompt === 'WASTAGE') {
      const wasteOnly = data.wastageBreakdown.filter(
        (w) => w.category !== 'INTERNAL_USE' && w.totalQty > 0
      );
      const totalLost = wasteOnly.reduce((acc, w) => acc + w.totalQty, 0);
      if (totalLost === 0) {
        return {
          text: 'Great news — zero spoilage, damage, or expired stock losses were recorded over the past 30 days.',
          linkHref: '/admin/history',
          linkLabel: 'Open stock history',
        };
      }
      const parts = wasteOnly.map((w) => `${w.label}: ${w.totalQty}`).join(' · ');
      return {
        text: `Across the last 30 days, total non-service losses came to ${totalLost} units (${parts}). Keeping evening shelf counts accurate helps cut this further.`,
        linkHref: canHistory ? '/admin/history?movementType=WASTAGE' : '/admin/inventory/reports',
        linkLabel: 'Review loss entries',
      };
    }

    // DELIVERIES_EXPIRY
    const dCount = data.pendingDeliveries.length;
    const expCount = data.kpis.expiredCount + data.kpis.expiringSoonCount;
    return {
      text: `${dCount > 0 ? `${dCount} vendor order${dCount === 1 ? '' : 's'} are currently open or partially arrived.` : 'No vendor orders are pending delivery right now.'} ${expCount > 0 ? `${data.kpis.expiredCount} expired and ${data.kpis.expiringSoonCount} soon-to-expire batches need a quick shelf check.` : 'No batches are nearing expiry soon.'}`,
      linkHref: dCount > 0 ? '/admin/purchases' : '/admin/inventory/alerts',
      linkLabel: dCount > 0 ? 'Go to deliveries' : 'View expiry alerts',
    };
  }, [selectedPrompt, data, canHistory]);

  return (
    <section
      aria-label="Daily kitchen assistant"
      className="rounded-3xl glass-panel p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-2xl bg-cognac/12 border border-cognac/25 flex items-center justify-center shrink-0">
            <Sparkles className="h-5 w-5 text-cognac" />
          </div>
          <div>
            <h2 className="font-serif text-xl sm:text-2xl font-semibold text-dark-brown">
              What to handle first today
            </h2>
            <p className="text-xs text-coffee-muted">
              Simple step-by-step priorities calculated live from your shelves and incoming boxes
            </p>
          </div>
        </div>

        {canAdjust && (
          <Link
            href="/admin/products?quickCount=1"
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac transition-colors"
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-cognac" />
            <span>60-sec shelf count</span>
          </Link>
        )}
      </div>

      {/* Prioritized Tasks */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {actionTasks.map((task, idx) => {
          const Icon = task.icon;
          const cardTone =
            task.tone === 'urgent'
              ? 'border-[#EEACA5] bg-[#FFF5F3]'
              : task.tone === 'amber'
                ? 'border-[#E4C28E] bg-[#FFF9ED]'
                : 'border-[#B6D0BD] bg-[#F4FAF5]';
          const btnTone =
            task.tone === 'urgent'
              ? 'bg-[#B42318] text-white hover:bg-[#911D12]'
              : task.tone === 'amber'
                ? 'bg-cognac text-white hover:bg-cognac-hover'
                : 'bg-[#2B5838] text-white hover:bg-[#21462C]';

          return (
            <div
              key={task.id}
              className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${cardTone}`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-medium text-coffee-muted">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-[11px] font-semibold text-dark-brown border border-[#DECDB6]">
                    {idx + 1}
                  </span>
                  <Icon className="h-3.5 w-3.5 text-dark-brown" />
                  <span className="font-semibold text-dark-brown">{task.title}</span>
                </div>
                <p className="text-xs text-coffee leading-relaxed">{task.detail}</p>
              </div>
              <Link
                href={task.href}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${btnTone}`}
              >
                <span>{task.ctaLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          );
        })}
      </div>

      {/* Interactive Quick Question Chips */}
      <div className="border-t border-[#DECDB6]/70 pt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-coffee-muted mr-1">
            <MessageSquare className="h-3.5 w-3.5 text-cognac" />
            Ask the kitchen helper:
          </span>
          {[
            { key: 'BUY_NOW' as const, label: 'What should I buy right now?' },
            { key: 'FAST_MOVING' as const, label: 'Which items move fastest?' },
            { key: 'WASTAGE' as const, label: 'How much did we waste?' },
            { key: 'DELIVERIES_EXPIRY' as const, label: 'Deliveries & expiry check' },
          ].map((chip) => {
            const active = selectedPrompt === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() =>
                  setSelectedPrompt((prev) => (prev === chip.key ? null : chip.key))
                }
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'border-dark-brown bg-dark-brown text-cream'
                    : 'border-[#DECDB6] bg-white/80 text-coffee hover:border-cognac hover:text-dark-brown'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {promptReply && (
          <div className="rounded-2xl border border-cognac/35 bg-white/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-dark-brown">
            <p className="leading-relaxed">{promptReply.text}</p>
            <Link
              href={promptReply.linkHref}
              className="shrink-0 inline-flex items-center gap-1 font-semibold text-cognac hover:underline"
            >
              <span>{promptReply.linkLabel}</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
