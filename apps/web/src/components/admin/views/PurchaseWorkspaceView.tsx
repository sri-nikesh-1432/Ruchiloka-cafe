'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Coffee,
  Download,
  Loader2,
  PackageCheck,
  PackagePlus,
  Plus,
  ShoppingCart,
  Trash2,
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
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';

const PURCHASE_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-beige text-coffee border-[#DECDB6]' },
  CONFIRMED: { label: 'Confirmed', cls: 'bg-[#E6F0F5] text-[#2F5B73] border-[#B4D0DF]' },
  ORDERED: { label: 'Ordered', cls: 'bg-[#FDF1DE] text-[#8E5316] border-[#E4C28E]' },
  PARTIALLY_RECEIVED: { label: 'Partially Received', cls: 'bg-[#FDF1DE] text-[#963C1A] border-[#E0A992]' },
  RECEIVED: { label: 'Received', cls: 'bg-[#E8F2EA] text-[#2B5838] border-[#B6D0BD]' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-[#FDE2DF] text-[#A82419] border-[#EEACA5]' },
};

export function PurchaseWorkspaceView() {
  const { user, pushToast } = useApp();
  const canSeeCosts = canUser(user, 'inventory.cost.view');

  const [tab, setTab] = useState<'list' | 'orders'>('list');
  const [suggestions, setSuggestions] = useState<PurchaseListSuggestionDto[]>([]);
  const [purchases, setPurchases] = useState<PurchaseDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [allProducts, setAllProducts] = useState<InventoryProductDto[]>([]);
  const [loading, setLoading] = useState(true);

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

  // Receive Stock Modal state
  const [receivingPurchase, setReceivingPurchase] = useState<PurchaseDto | null>(null);
  const [receiveDrafts, setReceiveDrafts] = useState<
    Record<string, { recv: string; rej: string; reason: string }>
  >({});
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveKey, setReceiveKey] = useState('');
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [busyPurchaseId, setBusyPurchaseId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [sugList, purList, supList, prodList] = await Promise.all([
        api.inventory.getPurchaseSuggestions(),
        api.inventory.listPurchases(),
        canUser(user, 'inventory.suppliers.view') ? api.inventory.listSuppliers().catch(() => []) : Promise.resolve([]),
        api.inventory.listProducts({ page: 1, pageSize: 100, active: 'active', sort: 'number' }).then((r) => r.items),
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
      { title: 'Non-Food & Kitchen Supplies', kind: 'NON_FOOD', items: nonFood },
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
      suggestedQuantity: prod.reorderQuantity > 0 ? prod.reorderQuantity : Math.max(1, prod.minimumStock),
      estimatedUnitCost: prod.purchaseCost,
      estimatedLineTotal:
        prod.purchaseCost !== null
          ? prod.purchaseCost * (prod.reorderQuantity > 0 ? prod.reorderQuantity : Math.max(1, prod.minimumStock))
          : null,
      supplierId: prod.primarySupplierId,
      supplierName: prod.primarySupplierName,
      stockHealth: prod.stockHealth,
      priority: prod.stockHealth === 'OUT_OF_STOCK' ? 'OUT_OF_STOCK' : prod.stockHealth === 'CRITICAL' ? 'CRITICAL' : 'LOW',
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

  const handleCreatePurchase = async (status: 'DRAFT' | 'CONFIRMED' | 'ORDERED') => {
    if (selectedItemsSummary.count === 0) {
      pushToast({ title: 'Select at least one product with quantity > 0.', tone: 'error' });
      return;
    }
    setSubmittingOrder(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const created = await api.inventory.createPurchase({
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
        title: `Created ${created.purchaseNumber} (${status}). Stock only increases once delivered & received.`,
        tone: 'accent',
      });
      setPurchaseTitle('');
      setPurchaseNotes('');
      setManualItems([]);
      setTab('orders');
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

  const handleStatusChange = async (purchaseId: string, status: 'CONFIRMED' | 'ORDERED' | 'CANCELLED') => {
    setBusyPurchaseId(purchaseId);
    try {
      const updated = await api.inventory.updatePurchaseStatus(purchaseId, { status });
      pushToast({
        title: `${updated.purchaseNumber} marked ${status.toLowerCase()}.`,
        tone: 'accent',
      });
      await loadWorkspace();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Status update failed', tone: 'error' });
    } finally {
      setBusyPurchaseId(null);
    }
  };

  const openReceiveModal = (p: PurchaseDto) => {
    const drafts: Record<string, { recv: string; rej: string; reason: string }> = {};
    for (const item of p.items) {
      drafts[item.id] = {
        recv: String(item.remainingQuantity),
        rej: '0',
        reason: '',
      };
    }
    setReceiveDrafts(drafts);
    setReceiveNotes('');
    setReceiveKey(typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `rcv-${Date.now()}`);
    setReceivingPurchase(p);
  };

  const handleSubmitReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPurchase) return;
    const lines = receivingPurchase.items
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

    if (lines.length === 0) {
      pushToast({ title: 'Enter at least one received or damaged quantity > 0.', tone: 'error' });
      return;
    }

    setSavingReceipt(true);
    try {
      const updated = await api.inventory.receivePurchaseStock(receivingPurchase.id, {
        idempotencyKey: receiveKey,
        notes: receiveNotes.trim() || undefined,
        items: lines,
      });
      pushToast({
        title: `Delivery logged for ${updated.purchaseNumber} (${updated.status.replace(/_/g, ' ')}).`,
        tone: 'accent',
      });
      setReceivingPurchase(null);
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to receive delivery',
        tone: 'error',
      });
    } finally {
      setSavingReceipt(false);
    }
  };

  return (
    <AdminShell
      title="Purchase List & Receiving"
      subtitle="See automatically what needs buying, download a shopping sheet, confirm orders without altering stock, and check in partial or full vendor deliveries."
      requiredPermission="inventory.purchases.manage"
      breadcrumbs={[{ label: 'Purchase List' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getPurchaseListExportUrl('xlsx');
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>Download Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getPurchaseListExportUrl('csv');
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
          <span>Smart Purchase List ({combinedList.length})</span>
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
          Preparing purchase calculations…
        </div>
      ) : tab === 'list' ? (
        <div className="space-y-6">
          {/* Builder Controls */}
          <div className="rounded-3xl glass-panel p-5 grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-coffee mb-1">
                Order Label / Note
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
              <label className="block text-[11px] font-semibold text-coffee mb-1">
                Vendor / Supplier (Optional)
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-xl border border-[#DECDB6] bg-white/90 px-3 py-2 text-xs text-dark-brown"
              >
                <option value="">Direct / Mixed Market Purchase</option>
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
              <p className="font-serif text-xl text-dark-brown">No Urgent Replenishment Needed</p>
              <p className="text-xs text-coffee-muted">
                All active products meet their target minimum levels or already have open vendor orders covering the shortfall.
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
                      <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-coffee">
                        {grp.items.length} item{grp.items.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {canSeeCosts && (
                      <span className="font-mono text-xs font-semibold text-dark-brown tabular-nums">
                        Group Est: {formatMoneyInr(groupEstimated)}
                      </span>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#DECDB6]/70 font-mono text-[10px] uppercase tracking-wider text-coffee-muted bg-white/40">
                          <th className="py-2.5 px-4 w-10">Pick</th>
                          <th className="py-2.5 px-4">Product</th>
                          <th className="py-2.5 px-4">Priority</th>
                          <th className="py-2.5 px-4 text-right">Stock / Target</th>
                          <th className="py-2.5 px-4 text-right">On Order</th>
                          <th className="py-2.5 px-4 text-right">Buy Quantity</th>
                          {canSeeCosts && <th className="py-2.5 px-4 text-right">Unit Cost</th>}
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
                                  #{item.productNumber} {item.productName}
                                </div>
                                <div className="text-[11px] text-coffee-muted">
                                  {item.companyName}
                                  {item.subcategoryName ? ` · ${item.subcategoryName}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <StockHealthBadge health={item.stockHealth} compact />
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                                <span className={item.priority !== 'LOW' ? 'font-bold text-[#B42318]' : 'text-dark-brown'}>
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
                  {selectedItemsSummary.count} item{selectedItemsSummary.count === 1 ? '' : 's'} selected
                  {canSeeCosts ? ` · Est. Total ${formatMoneyInr(selectedItemsSummary.totalEstimated)}` : ''}
                </p>
                <p className="text-xs text-coffee-muted">
                  Confirming or marking Ordered reserves your shopping plan without altering usable stock until delivery arrives.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submittingOrder || selectedItemsSummary.count === 0}
                  onClick={() => void handleCreatePurchase('DRAFT')}
                  className="rounded-full border border-[#DECDB6] bg-white px-4 py-2.5 text-xs font-semibold text-coffee hover:border-cognac disabled:opacity-45"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={submittingOrder || selectedItemsSummary.count === 0}
                  onClick={() => void handleCreatePurchase('CONFIRMED')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-5 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-45"
                >
                  {submittingOrder && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <Check className="h-3.5 w-3.5" />
                  <span>Confirm Purchase</span>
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
                Confirm items from your Smart Purchase List to track vendor orders and incoming deliveries.
              </p>
            </div>
          ) : (
            purchases.map((p) => {
              const badge = PURCHASE_STATUS_BADGE[p.status] ?? PURCHASE_STATUS_BADGE.DRAFT;
              const isBusy = busyPurchaseId === p.id;
              const canReceive = ['CONFIRMED', 'ORDERED', 'PARTIALLY_RECEIVED', 'DRAFT'].includes(p.status);
              return (
                <div key={p.id} className="rounded-3xl glass-panel p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-dark-brown">
                          {p.purchaseNumber}
                        </span>
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {p.purchaseTitle && (
                          <span className="text-sm font-medium text-coffee">· {p.purchaseTitle}</span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-coffee-muted">
                        {p.supplierName ? `${p.supplierName} (${p.supplierCompany})` : 'Direct Market Purchase'} ·{' '}
                        {p.purchaseDate} · Created by {p.createdByEmail}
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
                          Confirm List
                        </button>
                      )}
                      {(p.status === 'DRAFT' || p.status === 'CONFIRMED') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(p.id, 'ORDERED')}
                          className="rounded-full border border-[#E4C28E] bg-[#FDF1DE] px-3.5 py-1.5 text-xs font-semibold text-[#8E5316]"
                        >
                          Mark Ordered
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
                          <span>{p.status === 'PARTIALLY_RECEIVED' ? 'Receive Remaining' : 'Receive Stock'}</span>
                        </button>
                      )}
                      {p.status !== 'RECEIVED' && p.status !== 'CANCELLED' && p.status !== 'PARTIALLY_RECEIVED' && (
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
                        <tr className="border-b border-[#DECDB6]/60 font-mono text-[10px] uppercase text-coffee-muted">
                          <th className="py-2 pr-4">Item</th>
                          <th className="py-2 px-3 text-right">Ordered</th>
                          <th className="py-2 px-3 text-right">Usable Received</th>
                          <th className="py-2 px-3 text-right">Damaged / Rejected</th>
                          <th className="py-2 pl-3 text-right">Remaining</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DECDB6]/50">
                        {p.items.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2.5 pr-4">
                              <span className="font-semibold text-dark-brown">
                                #{item.productNumber} {item.productName}
                              </span>
                              <span className="ml-1.5 text-coffee-muted">({item.companyName})</span>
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
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-coffee-muted">
                        Delivery Receipts Logged ({p.receipts.length})
                      </p>
                      <div className="space-y-1.5">
                        {p.receipts.map((rec) => (
                          <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-semibold text-dark-brown">{rec.receiptNumber}</span>
                            <span className="text-coffee-muted">
                              Received by {rec.receivedByEmail} ·{' '}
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

      {/* Receive Stock Partial / Rejected Delivery Modal */}
      {receivingPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-dark-brown/40 backdrop-blur-xs p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-2xl rounded-3xl glass-modal p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-widest text-cognac">
                  Goods Receipt · {receivingPurchase.purchaseNumber}
                </span>
                <h3 className="font-serif text-2xl font-semibold text-dark-brown">
                  Check In Delivered Stock
                </h3>
                <p className="mt-0.5 text-xs text-coffee-muted">
                  Only <strong>Good Received</strong> quantities are added to usable inventory. Damaged or rejected goods are recorded separately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceivingPurchase(null)}
                className="rounded-full p-1.5 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitReceiveStock(e)} className="space-y-4">
              <div className="space-y-3">
                {receivingPurchase.items
                  .filter((i) => i.remainingQuantity > 0)
                  .map((item) => {
                    const draft = receiveDrafts[item.id] ?? { recv: '0', rej: '0', reason: '' };
                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#DECDB6] bg-white/80 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-sm text-dark-brown">
                              #{item.productNumber} {item.productName}
                            </p>
                            <p className="text-xs text-coffee-muted">
                              Ordered: {item.quantity} · Already Received: {item.receivedQuantity} ·{' '}
                              <strong>Remaining: {item.remainingQuantity} {item.unitAbbreviation}</strong>
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#2B5838] mb-1">
                              Good Stock Received ({item.unitAbbreviation})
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
                                  [item.id]: { ...draft, recv: e.target.value },
                                }))
                              }
                              className="w-full rounded-xl border border-[#B6D0BD] bg-[#F5FAF6] px-3 py-2 font-mono text-xs font-bold text-[#2B5838] tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-[#A82419] mb-1">
                              Damaged / Rejected ({item.unitAbbreviation})
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.001"
                              value={draft.rej}
                              onChange={(e) =>
                                setReceiveDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: { ...draft, rej: e.target.value },
                                }))
                              }
                              className="w-full rounded-xl border border-[#EEACA5] bg-[#FFF0EE] px-3 py-2 font-mono text-xs font-semibold text-[#A82419] tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-coffee mb-1">
                              Damage Reason (If Any)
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
                              placeholder="e.g. Torn bag, spoiled"
                              className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-coffee mb-1">
                  Delivery Note / Challan Reference (Optional)
                </label>
                <input
                  type="text"
                  value={receiveNotes}
                  onChange={(e) => setReceiveNotes(e.target.value)}
                  placeholder="e.g. Morning delivery van #1"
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
                  disabled={savingReceipt}
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
                >
                  {savingReceipt && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Confirm Received Stock</span>
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AdminShell>
  );
}
