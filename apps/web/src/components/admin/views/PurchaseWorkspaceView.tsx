'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Coffee,
  Copy,
  Download,
  Loader2,
  PackageCheck,
  PackagePlus,
  ShoppingCart,
  Split,
  Truck,
  X,
} from 'lucide-react';
import {
  formatMoneyInr,
  formatStockQuantity,
  type InventoryProductDto,
  type PurchaseDto,
  type PurchaseListSuggestionDto,
  type SupplierDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { emitInventoryChanged } from '@/lib/inventorySync';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';

const PURCHASE_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft list', cls: 'bg-beige text-coffee border-[#DECDB6]' },
  CONFIRMED: { label: 'Confirmed', cls: 'bg-[#E6F0F5] text-[#2F5B73] border-[#B4D0DF]' },
  ORDERED: { label: 'On the way', cls: 'bg-[#FDF1DE] text-[#8E5316] border-[#E4C28E]' },
  PARTIALLY_RECEIVED: { label: 'Part arrived', cls: 'bg-[#FDF1DE] text-[#963C1A] border-[#E0A992]' },
  RECEIVED: { label: 'Completed', cls: 'bg-[#E8F2EA] text-[#2B5838] border-[#B6D0BD]' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-[#FDE2DF] text-[#A82419] border-[#EEACA5]' },
};

type TrayItemMode = 'ALL' | 'SOME' | 'NOT_SENT' | 'DAMAGED';
type UnreceivedAction = 'BACKORDER' | 'SPLIT_TO_NEW_ORDER' | 'CLOSE_SHORT';

interface ReceiveItemDraft {
  mode: TrayItemMode;
  recv: string;
  rej: string;
  reason: string;
}

export function PurchaseWorkspaceView() {
  const { user, pushToast, effectiveBranchId, branches, activeBranchScope } = useApp();
  const canSeeCosts = canUser(user, 'inventory.cost.view');

  const [tab, setTab] = useState<'list' | 'orders'>('list');
  const [suggestions, setSuggestions] = useState<PurchaseListSuggestionDto[]>([]);
  const [purchases, setPurchases] = useState<PurchaseDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [allProducts, setAllProducts] = useState<InventoryProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingDeepLinkReceiveId, setPendingDeepLinkReceiveId] = useState<string | null>(null);

  // Editable Purchase List builder state
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [orderQtys, setOrderQtys] = useState<Record<string, string>>({});
  const [unitCosts, setUnitCosts] = useState<Record<string, string>>({});
  const [manualItems, setManualItems] = useState<PurchaseListSuggestionDto[]>([]);
  const [addManualId, setAddManualId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [purchaseTitle, setPurchaseTitle] = useState('');
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Delivery Tray Modal state
  const [receivingPurchase, setReceivingPurchase] = useState<PurchaseDto | null>(null);
  const [receiveDrafts, setReceiveDrafts] = useState<Record<string, ReceiveItemDraft>>({});
  const [unreceivedAction, setUnreceivedAction] = useState<UnreceivedAction>('BACKORDER');
  const [splitTargetStatus, setSplitTargetStatus] = useState<'DRAFT' | 'CONFIRMED'>('CONFIRMED');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveKey, setReceiveKey] = useState('');
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [busyPurchaseId, setBusyPurchaseId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const receiveId = sp.get('receive');
    const qTab = sp.get('tab');
    if (receiveId) {
      setTab('orders');
      setPendingDeepLinkReceiveId(receiveId);
    } else if (qTab === 'orders') {
      setTab('orders');
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [sugList, purList, supList, prodList] = await Promise.all([
        api.inventory.getPurchaseSuggestions(effectiveBranchId),
        api.inventory.listPurchases(effectiveBranchId),
        canUser(user, 'inventory.suppliers.view')
          ? api.inventory.listSuppliers(effectiveBranchId).catch(() => [])
          : Promise.resolve([]),
        api.inventory
          .listProducts({
            page: 1,
            pageSize: 100,
            branchId: effectiveBranchId,
            active: 'active',
            sort: 'number',
          })
          .then((r) => r.items),
      ]);

      setSuggestions(sugList);
      setPurchases(purList);
      setSuppliers(supList);
      setAllProducts(prodList);

      const nextSel: Record<string, boolean> = {};
      const nextQtys: Record<string, string> = {};
      const nextCosts: Record<string, string> = {};
      for (const s of sugList) {
        nextSel[s.productId] = true;
        nextQtys[s.productId] = String(s.suggestedQuantity);
        if (s.estimatedUnitCost !== null) {
          nextCosts[s.productId] = String(s.estimatedUnitCost);
        }
      }
      setSelectedIds(nextSel);
      setOrderQtys(nextQtys);
      setUnitCosts(nextCosts);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load purchase workspace',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [user, pushToast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const openReceiveModal = useCallback((p: PurchaseDto) => {
    const drafts: Record<string, ReceiveItemDraft> = {};
    for (const item of p.items) {
      drafts[item.id] = {
        mode: 'ALL',
        recv: String(item.remainingQuantity),
        rej: '0',
        reason: '',
      };
    }
    setReceiveDrafts(drafts);
    setUnreceivedAction('BACKORDER');
    setSplitTargetStatus('CONFIRMED');
    setReceiveNotes('');
    setReceiveKey(
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `rcv-${Date.now()}`
    );
    setReceivingPurchase(p);
  }, []);

  // Automatically open Delivery Tray when navigated with ?receive=<id>
  useEffect(() => {
    if (!pendingDeepLinkReceiveId || loading || purchases.length === 0) return;
    const match = purchases.find((p) => p.id === pendingDeepLinkReceiveId);
    if (
      match &&
      ['CONFIRMED', 'ORDERED', 'PARTIALLY_RECEIVED', 'DRAFT'].includes(match.status)
    ) {
      openReceiveModal(match);
    }
    setPendingDeepLinkReceiveId(null);
  }, [pendingDeepLinkReceiveId, loading, purchases, openReceiveModal]);

  const combinedList = useMemo(() => {
    const existingIds = new Set(suggestions.map((s) => s.productId));
    return [...suggestions, ...manualItems.filter((m) => !existingIds.has(m.productId))];
  }, [suggestions, manualItems]);

  const groupedSuggestions = useMemo(() => {
    const food = combinedList.filter((i) => i.categoryGroupKind === 'FOOD_BEVERAGES');
    const nonFood = combinedList.filter((i) => i.categoryGroupKind === 'NON_FOOD');
    const custom = combinedList.filter(
      (i) => i.categoryGroupKind !== 'FOOD_BEVERAGES' && i.categoryGroupKind !== 'NON_FOOD'
    );
    return [
      { title: 'Food & Beverages', kind: 'FOOD_BEVERAGES', items: food },
      { title: 'Cleaning & Housekeeping', kind: 'NON_FOOD', items: nonFood },
      { title: 'Other Categories', kind: 'CUSTOM', items: custom },
    ].filter((g) => g.items.length > 0);
  }, [combinedList]);

  const handleAddManualProduct = () => {
    if (!addManualId) return;
    const prod = allProducts.find((p) => p.id === addManualId);
    if (!prod) return;
    if (combinedList.some((c) => c.productId === prod.id)) {
      setSelectedIds((prev) => ({ ...prev, [prod.id]: true }));
      setAddManualId('');
      return;
    }
    const newEntry: PurchaseListSuggestionDto = {
      productId: prod.id,
      productNumber: prod.productNumber,
      productName: prod.name,
      companyName: prod.companyName,
      categoryId: prod.categoryId,
      categoryName: prod.categoryName,
      categoryGroupKind: prod.categoryGroupKind,
      subcategoryId: prod.subcategoryId,
      subcategoryName: prod.subcategory,
      unitId: prod.unitId,
      unitAbbreviation: prod.unitAbbreviation,
      currentQuantity: prod.currentQuantity ?? 0,
      minimumStock: prod.minimumStock,
      criticalStock: prod.criticalStock,
      restockTarget: prod.restockTarget,
      pendingOrderedQuantity: 0,
      suggestedQuantity:
        prod.reorderQuantity > 0 ? prod.reorderQuantity : Math.max(1, prod.minimumStock),
      estimatedUnitCost: prod.purchaseCost,
      estimatedLineTotal:
        prod.purchaseCost !== null
          ? prod.purchaseCost *
            (prod.reorderQuantity > 0 ? prod.reorderQuantity : Math.max(1, prod.minimumStock))
          : null,
      supplierId: prod.primarySupplierId,
      supplierName: prod.primarySupplierName,
      stockHealth: prod.stockHealth,
      priority:
        prod.stockHealth === 'OUT_OF_STOCK'
          ? 'OUT_OF_STOCK'
          : prod.stockHealth === 'CRITICAL'
            ? 'CRITICAL'
            : 'LOW',
    };
    setManualItems((prev) => [...prev, newEntry]);
    setSelectedIds((prev) => ({ ...prev, [prod.id]: true }));
    setOrderQtys((prev) => ({ ...prev, [prod.id]: String(newEntry.suggestedQuantity) }));
    if (prod.purchaseCost !== null) {
      setUnitCosts((prev) => ({ ...prev, [prod.id]: String(prod.purchaseCost) }));
    }
    setAddManualId('');
  };

  const selectedItemsSummary = useMemo(() => {
    const selected = combinedList.filter(
      (i) => selectedIds[i.productId] && Number(orderQtys[i.productId] || 0) > 0
    );
    let totalEstimated = 0;
    for (const item of selected) {
      const q = Number(orderQtys[item.productId] || 0);
      const c = Number(unitCosts[item.productId] ?? item.estimatedUnitCost ?? 0);
      totalEstimated += q * c;
    }
    return { count: selected.length, selected, totalEstimated };
  }, [combinedList, selectedIds, orderQtys, unitCosts]);

  const handleCopyWhatsApp = async () => {
    if (selectedItemsSummary.count === 0) {
      pushToast({ title: 'Pick at least one item before copying for WhatsApp.', tone: 'error' });
      return;
    }
    const todayLabel = new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const supplier = suppliers.find((s) => s.id === supplierId);
    const header = purchaseTitle.trim()
      ? `*Ruchiloka Restock List — ${purchaseTitle.trim()}* (${todayLabel})`
      : `*Ruchiloka Café Restock List* (${todayLabel})`;
    const lines = [header];
    if (supplier) {
      lines.push(`Vendor: ${supplier.name} (${supplier.company})`);
    }
    lines.push('');

    for (const grp of groupedSuggestions) {
      const grpItems = grp.items.filter(
        (it) => selectedIds[it.productId] && Number(orderQtys[it.productId] || 0) > 0
      );
      if (grpItems.length === 0) continue;
      lines.push(`*${grp.title}*`);
      for (const it of grpItems) {
        const q = Number(orderQtys[it.productId] || 0);
        lines.push(`• ${q} ${it.unitAbbreviation} ${it.productName} (${it.companyName})`);
      }
      lines.push('');
    }
    if (purchaseNotes.trim()) {
      lines.push(`Note: ${purchaseNotes.trim()}`);
    }

    const message = lines.join('\n').trim();
    try {
      await navigator.clipboard.writeText(message);
      pushToast({
        title: `Copied ${selectedItemsSummary.count} items — paste straight into WhatsApp!`,
        tone: 'accent',
      });
    } catch {
      pushToast({
        title: 'Clipboard access blocked by browser. Use Download Excel instead.',
        tone: 'error',
      });
    }
  };

  const handleCreatePurchase = async (status: 'DRAFT' | 'CONFIRMED' | 'ORDERED') => {
    if (selectedItemsSummary.count === 0) {
      pushToast({ title: 'Select at least one product with quantity > 0.', tone: 'error' });
      return;
    }
    setSubmittingOrder(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const targetBranchId =
        effectiveBranchId ??
        (user?.staff?.isSuperAdmin && activeBranchScope === 'ALL' ? branches[0]?.id : undefined);
      const created = await api.inventory.createPurchase({
        branchId: targetBranchId,
        supplierId: supplierId || undefined,
        purchaseTitle: purchaseTitle.trim() || `Restock List (${today})`,
        purchaseDate: today,
        status,
        notes: purchaseNotes.trim() || undefined,
        items: selectedItemsSummary.selected.map((it) => ({
          productId: it.productId,
          quantity: Number(orderQtys[it.productId]),
          ...(canSeeCosts && unitCosts[it.productId] !== undefined
            ? { unitCost: Number(unitCosts[it.productId]) }
            : {}),
        })),
      });
      pushToast({
        title: `Created ${created.purchaseNumber}. Stock stays unchanged until delivery is checked in.`,
        tone: 'accent',
      });
      setPurchaseTitle('');
      setPurchaseNotes('');
      setManualItems([]);
      setTab('orders');
      emitInventoryChanged('purchase-created');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to save purchase',
        tone: 'error',
      });
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleStatusChange = async (
    purchaseId: string,
    status: 'CONFIRMED' | 'ORDERED' | 'CANCELLED'
  ) => {
    setBusyPurchaseId(purchaseId);
    try {
      const updated = await api.inventory.updatePurchaseStatus(purchaseId, { status });
      pushToast({
        title: `${updated.purchaseNumber} marked ${PURCHASE_STATUS_BADGE[status]?.label.toLowerCase() ?? status.toLowerCase()}.`,
        tone: 'accent',
      });
      emitInventoryChanged('purchase-status');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Status update failed',
        tone: 'error',
      });
    } finally {
      setBusyPurchaseId(null);
    }
  };

  const applyItemMode = (
    purchaseItemId: string,
    remaining: number,
    mode: TrayItemMode
  ) => {
    setReceiveDrafts((prev) => {
      const existing = prev[purchaseItemId] ?? {
        mode: 'ALL',
        recv: String(remaining),
        rej: '0',
        reason: '',
      };
      if (mode === 'ALL') {
        return {
          ...prev,
          [purchaseItemId]: { mode, recv: String(remaining), rej: '0', reason: '' },
        };
      }
      if (mode === 'NOT_SENT') {
        return {
          ...prev,
          [purchaseItemId]: { mode, recv: '0', rej: '0', reason: '' },
        };
      }
      if (mode === 'DAMAGED') {
        const currentRecv = Number(existing.recv || 0);
        const currentRej = Number(existing.rej || 0);
        const suggestedRej =
          currentRej > 0 ? currentRej : Math.min(remaining, remaining >= 1 ? 1 : remaining);
        const suggestedRecv = Math.max(0, Number((remaining - suggestedRej).toFixed(3)));
        return {
          ...prev,
          [purchaseItemId]: {
            mode,
            recv: String(currentRecv + suggestedRej <= remaining ? currentRecv : suggestedRecv),
            rej: String(suggestedRej),
            reason: existing.reason,
          },
        };
      }
      // SOME
      const currentRecv = Number(existing.recv || 0);
      const suggestedRecv =
        currentRecv > 0 && currentRecv < remaining
          ? currentRecv
          : remaining > 1
            ? Math.floor(remaining / 2)
            : Number((remaining / 2).toFixed(3));
      return {
        ...prev,
        [purchaseItemId]: {
          mode: 'SOME',
          recv: String(suggestedRecv),
          rej: existing.rej || '0',
          reason: existing.reason,
        },
      };
    });
  };

  // Live calculation of Delivery Tray progress and missing quantities
  const traySummary = useMemo(() => {
    if (!receivingPurchase) {
      return {
        openItems: [] as PurchaseDto['items'],
        arrivedItemsCount: 0,
        arrivedUnits: 0,
        damagedUnits: 0,
        missingItemsCount: 0,
        missingLines: [] as Array<{ productName: string; missingQty: number; unit: string }>,
        hasOverflowError: false,
      };
    }

    const openItems = receivingPurchase.items.filter((i) => i.remainingQuantity > 0);
    let arrivedItemsCount = 0;
    let arrivedUnits = 0;
    let damagedUnits = 0;
    const missingLines: Array<{ productName: string; missingQty: number; unit: string }> = [];
    let hasOverflowError = false;

    for (const item of openItems) {
      const draft = receiveDrafts[item.id];
      const recv = Math.max(0, Number(draft?.recv || 0));
      const rej = Math.max(0, Number(draft?.rej || 0));
      if (!Number.isFinite(recv) || !Number.isFinite(rej) || recv + rej > item.remainingQuantity + 0.0001) {
        hasOverflowError = true;
      }
      if (recv > 0) arrivedItemsCount += 1;
      arrivedUnits += recv;
      damagedUnits += rej;
      const missing = Math.max(0, Number((item.remainingQuantity - recv - rej).toFixed(3)));
      if (missing > 0.0001) {
        missingLines.push({
          productName: item.productName,
          missingQty: missing,
          unit: item.unitAbbreviation,
        });
      }
    }

    return {
      openItems,
      arrivedItemsCount,
      arrivedUnits: Number(arrivedUnits.toFixed(3)),
      damagedUnits: Number(damagedUnits.toFixed(3)),
      missingItemsCount: missingLines.length,
      missingLines,
      hasOverflowError,
    };
  }, [receivingPurchase, receiveDrafts]);

  const handleSubmitReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPurchase) return;

    if (traySummary.hasOverflowError) {
      pushToast({
        title: 'Usable + damaged quantity cannot be higher than the remaining amount.',
        tone: 'error',
      });
      return;
    }

    const lines = traySummary.openItems
      .map((item) => {
        const d = receiveDrafts[item.id];
        const qtyRecv = Number(d?.recv || 0);
        const qtyRej = Number(d?.rej || 0);
        return {
          purchaseItemId: item.id,
          quantityReceived: qtyRecv,
          quantityRejected: qtyRej,
          rejectionReason: d?.reason?.trim() || undefined,
        };
      })
      .filter((l) => l.quantityReceived > 0 || (l.quantityRejected ?? 0) > 0);

    const hasMissing = traySummary.missingItemsCount > 0;
    if (lines.length === 0 && (!hasMissing || unreceivedAction === 'BACKORDER')) {
      pushToast({
        title: 'Mark at least one arrived item, or choose Split / Close Short for missing items.',
        tone: 'error',
      });
      return;
    }

    setSavingReceipt(true);
    try {
      const updated = await api.inventory.receivePurchaseStock(receivingPurchase.id, {
        idempotencyKey: receiveKey,
        notes: receiveNotes.trim() || undefined,
        unreceivedAction: hasMissing ? unreceivedAction : 'BACKORDER',
        splitTargetStatus: hasMissing && unreceivedAction === 'SPLIT_TO_NEW_ORDER' ? splitTargetStatus : 'CONFIRMED',
        items: lines,
      });

      if (updated.splitPurchase) {
        pushToast({
          title: `Checked in ${updated.purchaseNumber} & created split order ${updated.splitPurchase.purchaseNumber} for the missing items.`,
          tone: 'accent',
        });
      } else if (hasMissing && unreceivedAction === 'CLOSE_SHORT') {
        pushToast({
          title: `Checked in arrived items and closed ${updated.purchaseNumber} without adding missing stock.`,
          tone: 'accent',
        });
      } else {
        pushToast({
          title: `Delivery saved for ${updated.purchaseNumber} (${PURCHASE_STATUS_BADGE[updated.status]?.label ?? updated.status}).`,
          tone: 'accent',
        });
      }

      setReceivingPurchase(null);
      emitInventoryChanged('delivery-received');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to check in delivery',
        tone: 'error',
      });
    } finally {
      setSavingReceipt(false);
    }
  };

  return (
    <AdminShell
      title="Purchase List & Deliveries"
      subtitle="See what needs buying automatically, share on WhatsApp or Excel, and check in partial or full vendor deliveries."
      requiredPermission="inventory.purchases.manage"
      breadcrumbs={[{ label: 'Purchase List' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyWhatsApp()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#B6D0BD] bg-[#F4FAF5] px-4 py-2 text-xs font-semibold text-[#2B5838] hover:border-[#3F6A4A] transition-colors"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy for WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getPurchaseListExportUrl('xlsx', effectiveBranchId);
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getPurchaseListExportUrl('csv', effectiveBranchId);
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>CSV</span>
          </button>
        </div>
      }
    >
      {/* Segmented Workspace Tabs */}
      <div className="inline-flex rounded-2xl glass-panel p-1.5 gap-1">
        <button
          type="button"
          onClick={() => setTab('list')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
            tab === 'list' ? 'bg-dark-brown text-cream shadow-xs' : 'text-coffee hover:text-dark-brown'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          <span>Shopping List ({combinedList.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
            tab === 'orders' ? 'bg-dark-brown text-cream shadow-xs' : 'text-coffee hover:text-dark-brown'
          }`}
        >
          <Truck className="h-4 w-4" />
          <span>Orders &amp; Receiving ({purchases.length})</span>
        </button>
      </div>

      {loading ? (
        <div className="rounded-3xl glass-panel p-12 text-center text-xs text-coffee-muted">
          Calculating what needs restocking…
        </div>
      ) : tab === 'list' ? (
        <div className="space-y-6">
          {/* Builder Controls */}
          <div className="rounded-3xl glass-panel p-5 grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-coffee mb-1">
                Order name or note
              </label>
              <input
                type="text"
                value={purchaseTitle}
                onChange={(e) => setPurchaseTitle(e.target.value)}
                placeholder="e.g. Morning Dairy & Coffee Restock"
                className="w-full rounded-xl border border-[#DECDB6] bg-white/90 px-3.5 py-2 text-xs text-dark-brown"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-coffee mb-1">
                Vendor or shop (optional)
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-xl border border-[#DECDB6] bg-white/90 px-3 py-2 text-xs text-dark-brown"
              >
                <option value="">Local market / mixed vendors</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.company})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4 flex gap-2">
              <select
                value={addManualId}
                onChange={(e) => setAddManualId(e.target.value)}
                aria-label="Add additional product to list"
                className="flex-1 rounded-xl border border-[#DECDB6] bg-white/90 px-3 py-2 text-xs text-dark-brown min-w-0"
              >
                <option value="">+ Add another product manually…</option>
                {allProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.productNumber} {p.name} ({p.companyName})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!addManualId}
                onClick={handleAddManualProduct}
                className="rounded-xl bg-beige px-3.5 py-2 text-xs font-semibold text-dark-brown hover:bg-beige-dark disabled:opacity-40"
              >
                Add
              </button>
            </div>
          </div>

          {groupedSuggestions.length === 0 ? (
            <div className="rounded-3xl glass-panel p-10 text-center space-y-2">
              <CheckCircle2 className="mx-auto h-8 w-8 text-[#3F6A4A]" />
              <p className="font-serif text-xl text-dark-brown">Nothing urgently needs buying</p>
              <p className="text-xs text-coffee-muted">
                All active products meet their target levels or already have open vendor orders covering the shortfall.
              </p>
            </div>
          ) : (
            groupedSuggestions.map((grp) => {
              const groupEstimated = grp.items.reduce((acc, item) => {
                if (!selectedIds[item.productId]) return acc;
                const q = Number(orderQtys[item.productId] || 0);
                const c = Number(unitCosts[item.productId] ?? item.estimatedUnitCost ?? 0);
                return acc + q * c;
              }, 0);

              return (
                <div key={grp.kind} className="rounded-3xl glass-panel overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F7F0DF]/85 px-5 py-3.5 border-b border-[#DECDB6]/80">
                    <div className="flex items-center gap-2">
                      {grp.kind === 'FOOD_BEVERAGES' ? (
                        <Coffee className="h-4 w-4 text-cognac" />
                      ) : (
                        <PackageCheck className="h-4 w-4 text-coffee" />
                      )}
                      <h2 className="font-serif text-xl font-semibold text-dark-brown">{grp.title}</h2>
                      <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-medium text-coffee">
                        {grp.items.length} item{grp.items.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {canSeeCosts && (
                      <span className="font-mono text-xs font-semibold text-dark-brown tabular-nums">
                        Est. {formatMoneyInr(groupEstimated)}
                      </span>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#DECDB6]/70 text-xs font-semibold text-coffee-muted bg-white/40">
                          <th className="py-2.5 px-4 w-10">Pick</th>
                          <th className="py-2.5 px-4">Item</th>
                          <th className="py-2.5 px-4">Shelf status</th>
                          <th className="py-2.5 px-4 text-right">Left / Target</th>
                          <th className="py-2.5 px-4 text-right">On order</th>
                          <th className="py-2.5 px-4 text-right">Order qty</th>
                          {canSeeCosts && <th className="py-2.5 px-4 text-right">Unit cost</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DECDB6]/60">
                        {grp.items.map((item) => {
                          const checked = Boolean(selectedIds[item.productId]);
                          return (
                            <tr
                              key={item.productId}
                              className={
                                item.priority === 'OUT_OF_STOCK' || item.priority === 'CRITICAL'
                                  ? 'bg-[#FFF5F4]/80'
                                  : 'bg-white/55'
                              }
                            >
                              <td className="py-3 px-4">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedIds((prev) => ({
                                      ...prev,
                                      [item.productId]: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 rounded border-[#CBB497] text-cognac"
                                />
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-semibold text-dark-brown">
                                  <span className="font-mono text-xs text-coffee-muted mr-1.5">
                                    #{item.productNumber}
                                  </span>
                                  {item.productName}
                                </div>
                                <div className="text-xs text-coffee-muted">
                                  {item.companyName}
                                  {item.subcategoryName ? ` · ${item.subcategoryName}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <StockHealthBadge health={item.stockHealth} compact />
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                                <span
                                  className={
                                    item.priority !== 'LOW' ? 'font-bold text-[#B42318]' : 'text-dark-brown'
                                  }
                                >
                                  {item.currentQuantity}
                                </span>{' '}
                                / {item.restockTarget ?? item.minimumStock} {item.unitAbbreviation}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs text-coffee-muted tabular-nums">
                                {item.pendingOrderedQuantity > 0
                                  ? `${item.pendingOrderedQuantity} ${item.unitAbbreviation}`
                                  : '—'}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.001"
                                    value={orderQtys[item.productId] ?? ''}
                                    onChange={(e) =>
                                      setOrderQtys((prev) => ({
                                        ...prev,
                                        [item.productId]: e.target.value,
                                      }))
                                    }
                                    className="w-20 rounded-xl border border-[#DECDB6] bg-white px-2.5 py-1.5 text-right font-mono text-xs font-semibold text-dark-brown tabular-nums"
                                  />
                                  <span className="font-mono text-xs text-coffee-muted">
                                    {item.unitAbbreviation}
                                  </span>
                                </div>
                              </td>
                              {canSeeCosts && (
                                <td className="py-3 px-4 text-right">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={unitCosts[item.productId] ?? item.estimatedUnitCost ?? 0}
                                    onChange={(e) =>
                                      setUnitCosts((prev) => ({
                                        ...prev,
                                        [item.productId]: e.target.value,
                                      }))
                                    }
                                    className="w-24 rounded-xl border border-[#DECDB6] bg-white px-2.5 py-1.5 text-right font-mono text-xs text-dark-brown tabular-nums"
                                  />
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}

          {/* Sticky Bottom Purchase Confirmation Bar */}
          {combinedList.length > 0 && (
            <div className="rounded-3xl glass-modal p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-dark-brown">
                  {selectedItemsSummary.count} item{selectedItemsSummary.count === 1 ? '' : 's'} picked
                  {canSeeCosts
                    ? ` · Est. Total ${formatMoneyInr(selectedItemsSummary.totalEstimated)}`
                    : ''}
                </p>
                <p className="text-xs text-coffee-muted">
                  Confirming saves your buying plan — shelf quantities only go up after you check in the delivery.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyWhatsApp()}
                  disabled={selectedItemsSummary.count === 0}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#B6D0BD] bg-[#F4FAF5] px-4 py-2.5 text-xs font-semibold text-[#2B5838] hover:border-[#3F6A4A] disabled:opacity-45"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy WhatsApp</span>
                </button>
                <button
                  type="button"
                  disabled={submittingOrder || selectedItemsSummary.count === 0}
                  onClick={() => void handleCreatePurchase('DRAFT')}
                  className="rounded-full border border-[#DECDB6] bg-white px-4 py-2.5 text-xs font-semibold text-coffee hover:border-cognac disabled:opacity-45"
                >
                  Save draft
                </button>
                <button
                  type="button"
                  disabled={submittingOrder || selectedItemsSummary.count === 0}
                  onClick={() => void handleCreatePurchase('CONFIRMED')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-5 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-45"
                >
                  {submittingOrder && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <Check className="h-3.5 w-3.5" />
                  <span>Confirm order</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Active Orders & Receiving Tab */
        <div className="space-y-4">
          {purchases.length === 0 ? (
            <div className="rounded-3xl glass-panel p-12 text-center space-y-3">
              <ShoppingCart className="mx-auto h-8 w-8 text-cognac" />
              <p className="font-serif text-xl text-dark-brown">No purchase orders yet</p>
              <p className="text-xs text-coffee-muted">
                Pick items on your Shopping List to create an order and check off deliveries as boxes arrive.
              </p>
            </div>
          ) : (
            purchases.map((p) => {
              const badge = PURCHASE_STATUS_BADGE[p.status] ?? PURCHASE_STATUS_BADGE.DRAFT;
              const isBusy = busyPurchaseId === p.id;
              const canReceive = ['CONFIRMED', 'ORDERED', 'PARTIALLY_RECEIVED', 'DRAFT'].includes(
                p.status
              );
              const arrivedLines = p.items.filter((i) => i.remainingQuantity <= 0).length;

              return (
                <div key={p.id} className="rounded-3xl glass-panel p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-dark-brown">
                          {p.purchaseNumber}
                        </span>
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        <span className="rounded-full border border-[#DECDB6] bg-white/80 px-2.5 py-0.5 text-xs font-medium text-coffee tabular-nums">
                          {arrivedLines} of {p.items.length} arrived
                        </span>
                        {p.splitFromPurchaseNumber && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F0F5] px-2.5 py-0.5 text-xs font-medium text-[#2F5B73]">
                            <Split className="h-3 w-3" />
                            Split from {p.splitFromPurchaseNumber}
                          </span>
                        )}
                        {p.splitChildPurchases?.map((child) => (
                          <span
                            key={child.id}
                            className="inline-flex items-center gap-1 rounded-full bg-[#FDF1DE] px-2.5 py-0.5 text-xs font-medium text-[#8E5316]"
                          >
                            <Split className="h-3 w-3" />
                            Missing items -&gt; {child.purchaseNumber}
                          </span>
                        ))}
                      </div>
                      {p.purchaseTitle && (
                        <p className="mt-1 text-sm font-medium text-dark-brown">{p.purchaseTitle}</p>
                      )}
                      <p className="mt-0.5 text-xs text-coffee-muted">
                        {p.supplierName
                          ? `${p.supplierName} (${p.supplierCompany})`
                          : 'Local market purchase'}{' '}
                        · {p.purchaseDate} · Created by {p.createdByEmail}
                        {canSeeCosts && p.totalAmount !== null
                          ? ` · Total ${formatMoneyInr(p.totalAmount)}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {p.status === 'DRAFT' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(p.id, 'CONFIRMED')}
                          className="rounded-full border border-[#B4D0DF] bg-[#E6F0F5] px-3.5 py-1.5 text-xs font-semibold text-[#2F5B73]"
                        >
                          Confirm list
                        </button>
                      )}
                      {(p.status === 'DRAFT' || p.status === 'CONFIRMED') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(p.id, 'ORDERED')}
                          className="rounded-full border border-[#E4C28E] bg-[#FDF1DE] px-3.5 py-1.5 text-xs font-semibold text-[#8E5316]"
                        >
                          Mark ordered
                        </button>
                      )}
                      {canReceive && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openReceiveModal(p)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee"
                        >
                          <PackagePlus className="h-3.5 w-3.5 text-cognac-light" />
                          <span>
                            {p.status === 'PARTIALLY_RECEIVED'
                              ? 'Check in remaining'
                              : 'Check in delivery'}
                          </span>
                        </button>
                      )}
                      {p.status !== 'RECEIVED' &&
                        p.status !== 'CANCELLED' &&
                        p.status !== 'PARTIALLY_RECEIVED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(p.id, 'CANCELLED')}
                            className="rounded-full border border-[#EEACA5] px-3 py-1.5 text-xs font-semibold text-[#A82419] hover:bg-[#FFF0EE]"
                          >
                            Cancel
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Line Items Progress */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#DECDB6]/60 text-xs font-semibold text-coffee-muted">
                          <th className="py-2 pr-4">Item</th>
                          <th className="py-2 px-3 text-right">Ordered</th>
                          <th className="py-2 px-3 text-right">Arrived usable</th>
                          <th className="py-2 px-3 text-right">Damaged</th>
                          <th className="py-2 pl-3 text-right">Still waiting</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DECDB6]/50">
                        {p.items.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2.5 pr-4">
                              <span className="font-mono text-[11px] text-coffee-muted mr-1.5">
                                #{item.productNumber}
                              </span>
                              <span className="font-semibold text-dark-brown">
                                {item.productName}
                              </span>
                              <span className="ml-1.5 text-coffee-muted">({item.companyName})</span>
                              {item.shortClosedQuantity > 0 && (
                                <span className="ml-2 inline-flex rounded-full bg-beige px-2 py-0.5 text-[11px] text-coffee">
                                  {formatStockQuantity(item.shortClosedQuantity, item.unitAbbreviation)}{' '}
                                  moved / closed
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {formatStockQuantity(item.quantity, item.unitAbbreviation)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#2B5838] tabular-nums">
                              {formatStockQuantity(item.receivedQuantity, item.unitAbbreviation)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-[#A82419] tabular-nums">
                              {item.rejectedQuantity > 0
                                ? formatStockQuantity(item.rejectedQuantity, item.unitAbbreviation)
                                : '—'}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-mono tabular-nums">
                              {item.remainingQuantity > 0
                                ? formatStockQuantity(item.remainingQuantity, item.unitAbbreviation)
                                : item.shortClosedQuantity > 0 && item.receivedQuantity === 0
                                  ? 'Moved / closed'
                                  : 'Done'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Past Delivery Receipts */}
                  {p.receipts.length > 0 && (
                    <div className="rounded-2xl bg-cream/65 border border-[#DECDB6]/65 p-3.5 space-y-2">
                      <p className="text-xs font-semibold text-coffee-muted">
                        Delivery check-ins logged ({p.receipts.length})
                      </p>
                      <div className="space-y-1.5">
                        {p.receipts.map((rec) => (
                          <div
                            key={rec.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-mono font-semibold text-dark-brown">
                              {rec.receiptNumber}
                            </span>
                            <span className="text-coffee-muted">
                              Checked in by {rec.receivedByEmail} ·{' '}
                              {new Date(rec.receivedAt).toLocaleString('en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Delivery Tray & Smart Split Modal */}
      {receivingPurchase && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setReceivingPurchase(null)}
          ariaLabel={`Delivery check-in for ${receivingPurchase.purchaseNumber}`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-2xl rounded-3xl glass-modal p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
              <div>
                <span className="font-mono text-xs text-cognac font-semibold">
                  Order {receivingPurchase.purchaseNumber}
                </span>
                <h3 className="font-serif text-2xl font-semibold text-dark-brown">
                  What arrived in today&apos;s delivery?
                </h3>
                <p className="mt-0.5 text-xs text-coffee-muted">
                  Tap <strong>All here</strong>, <strong>Only some</strong>, or{' '}
                  <strong>Not sent yet</strong> for each item. Only good items are added to your shelves.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceivingPurchase(null)}
                aria-label="Close delivery check-in"
                className="rounded-full p-1.5 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Live Tray Tally Strip */}
            <div className="rounded-2xl border border-[#DECDB6]/80 bg-[#F7F0DF]/75 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-[#2B5838] tabular-nums">
                  {traySummary.arrivedItemsCount} of {traySummary.openItems.length} item
                  {traySummary.openItems.length === 1 ? '' : 's'} arriving now
                </span>
                {traySummary.damagedUnits > 0 && (
                  <span className="font-semibold text-[#A82419] tabular-nums">
                    · {traySummary.damagedUnits} damaged
                  </span>
                )}
              </div>
              {traySummary.missingItemsCount > 0 ? (
                <span className="rounded-full bg-[#FDF1DE] px-2.5 py-0.5 font-medium text-[#8E5316]">
                  {traySummary.missingItemsCount} item
                  {traySummary.missingItemsCount === 1 ? '' : 's'} still missing
                </span>
              ) : (
                <span className="rounded-full bg-[#E8F2EA] px-2.5 py-0.5 font-medium text-[#2B5838]">
                  Everything accounted for
                </span>
              )}
            </div>

            <form onSubmit={(e) => void handleSubmitReceiveStock(e)} className="space-y-4">
              <div className="space-y-3">
                {traySummary.openItems.map((item) => {
                  const draft = receiveDrafts[item.id] ?? {
                    mode: 'ALL' as TrayItemMode,
                    recv: String(item.remainingQuantity),
                    rej: '0',
                    reason: '',
                  };
                  const numRecv = Number(draft.recv || 0);
                  const numRej = Number(draft.rej || 0);
                  const lineOverflow = numRecv + numRej > item.remainingQuantity + 0.0001;

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                        lineOverflow
                          ? 'border-[#C93B2B] bg-[#FFF0EE]'
                          : draft.mode === 'NOT_SENT'
                            ? 'border-[#E4C28E] bg-[#FFF9ED]'
                            : 'border-[#DECDB6] bg-white/85'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-dark-brown">
                            <span className="font-mono text-xs text-coffee-muted mr-1.5">
                              #{item.productNumber}
                            </span>
                            {item.productName}
                          </p>
                          <p className="text-xs text-coffee-muted">
                            Expected now:{' '}
                            <strong className="font-mono text-dark-brown">
                              {formatStockQuantity(item.remainingQuantity, item.unitAbbreviation)}
                            </strong>
                          </p>
                        </div>

                        {/* 1-Tap Friendly Mode Pills */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: 'ALL', label: 'All here' },
                              { id: 'SOME', label: 'Only some' },
                              { id: 'NOT_SENT', label: 'Not sent yet' },
                              { id: 'DAMAGED', label: 'Damaged' },
                            ] as const
                          ).map((pill) => {
                            const active = draft.mode === pill.id;
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                onClick={() =>
                                  applyItemMode(item.id, item.remainingQuantity, pill.id)
                                }
                                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                                  active
                                    ? pill.id === 'DAMAGED'
                                      ? 'border-[#C93B2B] bg-[#C93B2B] text-white'
                                      : pill.id === 'NOT_SENT'
                                        ? 'border-[#C9822B] bg-[#C9822B] text-white'
                                        : 'border-dark-brown bg-dark-brown text-cream'
                                    : 'border-[#DECDB6] bg-white text-coffee hover:border-cognac'
                                }`}
                              >
                                {pill.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-[#2B5838] mb-1">
                            Arrived good ({item.unitAbbreviation})
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={item.remainingQuantity}
                            step="0.001"
                            value={draft.recv}
                            onChange={(e) =>
                              setReceiveDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...draft,
                                  mode:
                                    Number(e.target.value || 0) === item.remainingQuantity
                                      ? 'ALL'
                                      : Number(e.target.value || 0) === 0
                                        ? 'NOT_SENT'
                                        : 'SOME',
                                  recv: e.target.value,
                                },
                              }))
                            }
                            className="w-full rounded-xl border border-[#B6D0BD] bg-[#F5FAF6] px-3 py-2 font-mono text-xs font-bold text-[#2B5838] tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-[#A82419] mb-1">
                            Damaged / spoiled ({item.unitAbbreviation})
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={item.remainingQuantity}
                            step="0.001"
                            value={draft.rej}
                            onChange={(e) =>
                              setReceiveDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...draft,
                                  mode:
                                    Number(e.target.value || 0) > 0 ? 'DAMAGED' : draft.mode,
                                  rej: e.target.value,
                                },
                              }))
                            }
                            className="w-full rounded-xl border border-[#EEACA5] bg-[#FFF0EE] px-3 py-2 font-mono text-xs font-semibold text-[#A82419] tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-coffee mb-1">
                            Damage note (if any)
                          </label>
                          <input
                            type="text"
                            value={draft.reason}
                            onChange={(e) =>
                              setReceiveDrafts((prev) => ({
                                ...prev,
                                [item.id]: { ...draft, reason: e.target.value },
                              }))
                            }
                            placeholder="e.g. Leaking packet"
                            className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                          />
                        </div>
                      </div>

                      {lineOverflow && (
                        <p className="text-xs font-medium text-[#B42318]">
                          Arrived + damaged cannot exceed {item.remainingQuantity} {item.unitAbbreviation}.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 3-Way Missing Items Decision Panel when partial */}
              {traySummary.missingItemsCount > 0 && (
                <div className="rounded-2xl border border-[#E4C28E] bg-[#FFF8EB] p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-[#C9822B] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-dark-brown">
                        What should happen to the {traySummary.missingItemsCount} missing item
                        {traySummary.missingItemsCount === 1 ? '' : 's'}?
                      </p>
                      <p className="text-xs text-coffee-muted mt-0.5">
                        Missing:{' '}
                        {traySummary.missingLines
                          .map((m) => `${m.missingQty} ${m.unit} ${m.productName}`)
                          .join(', ')}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <label
                      className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                        unreceivedAction === 'BACKORDER'
                          ? 'border-dark-brown bg-white'
                          : 'border-[#DECDB6] bg-white/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="unreceivedAction"
                        checked={unreceivedAction === 'BACKORDER'}
                        onChange={() => setUnreceivedAction('BACKORDER')}
                        className="mt-0.5 accent-dark-brown"
                      />
                      <div className="text-xs">
                        <p className="font-semibold text-dark-brown">Keep waiting on this order</p>
                        <p className="text-coffee-muted">
                          Leave the missing quantities open here so you can check them in later today.
                        </p>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                        unreceivedAction === 'SPLIT_TO_NEW_ORDER'
                          ? 'border-cognac bg-white'
                          : 'border-[#DECDB6] bg-white/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="unreceivedAction"
                        checked={unreceivedAction === 'SPLIT_TO_NEW_ORDER'}
                        onChange={() => setUnreceivedAction('SPLIT_TO_NEW_ORDER')}
                        className="mt-0.5 accent-cognac"
                      />
                      <div className="text-xs space-y-2 flex-1">
                        <div>
                          <p className="font-semibold text-dark-brown">
                            Move missing items to a separate new order
                          </p>
                          <p className="text-coffee-muted">
                            Close this delivery now and create a fresh order for the missing items so you can buy from another vendor.
                          </p>
                        </div>

                        {unreceivedAction === 'SPLIT_TO_NEW_ORDER' && (
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <span className="font-medium text-coffee">New order status:</span>
                            <button
                              type="button"
                              onClick={() => setSplitTargetStatus('CONFIRMED')}
                              className={`rounded-full px-3 py-1 text-xs font-medium border ${
                                splitTargetStatus === 'CONFIRMED'
                                  ? 'border-dark-brown bg-dark-brown text-cream'
                                  : 'border-[#DECDB6] bg-white text-coffee'
                              }`}
                            >
                              Confirmed right away
                            </button>
                            <button
                              type="button"
                              onClick={() => setSplitTargetStatus('DRAFT')}
                              className={`rounded-full px-3 py-1 text-xs font-medium border ${
                                splitTargetStatus === 'DRAFT'
                                  ? 'border-dark-brown bg-dark-brown text-cream'
                                  : 'border-[#DECDB6] bg-white text-coffee'
                              }`}
                            >
                              Save as draft
                            </button>
                          </div>
                        )}
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                        unreceivedAction === 'CLOSE_SHORT'
                          ? 'border-[#C93B2B] bg-white'
                          : 'border-[#DECDB6] bg-white/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="unreceivedAction"
                        checked={unreceivedAction === 'CLOSE_SHORT'}
                        onChange={() => setUnreceivedAction('CLOSE_SHORT')}
                        className="mt-0.5 accent-[#C93B2B]"
                      />
                      <div className="text-xs">
                        <p className="font-semibold text-dark-brown">
                          Vendor won&apos;t send the rest — close order now
                        </p>
                        <p className="text-coffee-muted">
                          Complete this order with only what arrived. Missing quantities won&apos;t be added to stock.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-coffee mb-1">
                  Delivery slip or van note (optional)
                </label>
                <input
                  type="text"
                  value={receiveNotes}
                  onChange={(e) => setReceiveNotes(e.target.value)}
                  placeholder="e.g. Driver Ramesh morning delivery"
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2 text-xs text-dark-brown"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#DECDB6]/70 pt-4">
                <button
                  type="button"
                  onClick={() => setReceivingPurchase(null)}
                  className="rounded-full border border-[#DECDB6] bg-white px-5 py-2.5 text-xs font-semibold text-coffee"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReceipt || traySummary.hasOverflowError}
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
                >
                  {savingReceipt && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {traySummary.missingItemsCount > 0 && unreceivedAction === 'SPLIT_TO_NEW_ORDER'
                        ? 'Save delivery & split missing'
                        : traySummary.missingItemsCount > 0 && unreceivedAction === 'CLOSE_SHORT'
                          ? 'Save delivery & close order'
                          : 'Save arrived stock'}
                    </span>
                  </button>
                </div>
              </form>
            </motion.div>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
