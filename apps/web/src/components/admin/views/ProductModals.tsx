'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FolderKanban,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import {
  ADJUSTMENT_REASON_OPTIONS,
  formatMoneyInr,
  formatStockQuantity,
  resolveCriticalThreshold,
  type AdjustmentReasonDto,
  type CategoryGroupKind,
  type InventoryBatchDto,
  type InventoryCategoryDto,
  type InventoryProductDto,
  type InventoryUnitDto,
  type StockMovementDto,
  type SupplierDto,
} from '@ruchiloka/shared';
import { api } from '@/lib/api/endpoints';
import { useApp } from '@/context/AppContext';
import { emitInventoryChanged } from '@/lib/inventorySync';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';
import { getStockHealthStyle, StockHealthBadge } from '@/components/admin/StockHealthBadge';

// ---------------------------------------------------------------------------
// 1. Inline Stock Adjust Modal (+ / - / Physical Count Set Exact + 10 Reasons)
// ---------------------------------------------------------------------------
export function StockAdjustModal({
  product,
  initialMode = 'INCREMENT',
  reasons,
  onClose,
  onSuccess,
}: {
  product: InventoryProductDto;
  initialMode?: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT';
  reasons: AdjustmentReasonDto[];
  onClose: () => void;
  onSuccess: () => Promise<void>;
}) {
  const { pushToast } = useApp();
  const [mode, setMode] = useState<'INCREMENT' | 'DECREMENT' | 'SET_EXACT'>(initialMode);
  const [qtyInput, setQtyInput] = useState<string>(
    initialMode === 'SET_EXACT'
      ? String(product.currentQuantity ?? 0)
      : product.allowDecimal
        ? '1'
        : '1'
  );
  const [reasonCode, setReasonCode] = useState<string>(() => {
    if (initialMode === 'SET_EXACT') return 'PHYSICAL_STOCK_CORRECTION';
    if (initialMode === 'DECREMENT') return 'INTERNAL_CONSUMPTION';
    return 'STOCK_RECEIVED';
  });
  const [notes, setNotes] = useState('');
  const [isReusableReturn, setIsReusableReturn] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);

  const reasonList =
    reasons.length > 0
      ? reasons
      : ADJUSTMENT_REASON_OPTIONS.map((r, idx) => ({
          id: r.code,
          code: r.code,
          label: r.label,
          description: r.description,
          defaultDirection: r.defaultDirection,
          requiresExplanation: r.requiresExplanation,
          isSystem: true,
          isActive: true,
          displayOrder: idx + 1,
        }));

  const activeReason = reasonList.find((r) => r.code === reasonCode) ?? reasonList[0];
  const currentNum = product.currentQuantity ?? 0;
  const parsedVal = Number(qtyInput);
  const validNum = Number.isFinite(parsedVal) && parsedVal >= 0;

  let previewFinal = currentNum;
  if (validNum) {
    if (mode === 'INCREMENT') previewFinal = currentNum + parsedVal;
    else if (mode === 'DECREMENT') previewFinal = currentNum - parsedVal;
    else previewFinal = parsedVal;
  }
  const previewDelta = Number((previewFinal - currentNum).toFixed(3));

  const switchMode = (next: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT') => {
    setMode(next);
    if (next === 'SET_EXACT') {
      setQtyInput(String(currentNum));
      setReasonCode('PHYSICAL_STOCK_CORRECTION');
    } else if (next === 'DECREMENT') {
      setQtyInput('1');
      if (['STOCK_RECEIVED', 'CUSTOMER_RETURN', 'PHYSICAL_STOCK_CORRECTION'].includes(reasonCode)) {
        setReasonCode('INTERNAL_CONSUMPTION');
      }
    } else {
      setQtyInput('1');
      if (
        ['DAMAGED_PRODUCTS', 'EXPIRED_PRODUCTS', 'WASTAGE', 'INTERNAL_CONSUMPTION', 'PHYSICAL_STOCK_CORRECTION'].includes(
          reasonCode
        )
      ) {
        setReasonCode('STOCK_RECEIVED');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validNum) {
      pushToast({ title: 'Enter a valid quantity.', tone: 'error' });
      return;
    }
    if (reasonCode === 'NEW_PURCHASE') {
      pushToast({
        title: 'Create or confirm purchases under Purchase List; stock adds when received.',
        tone: 'error',
      });
      return;
    }
    if (reasonCode === 'CUSTOMER_RETURN' && !isReusableReturn) {
      pushToast({
        title: 'Unusable returns cannot return to shelf stock. Select Damaged or Wastage instead.',
        tone: 'error',
      });
      return;
    }
    if (activeReason?.requiresExplanation && notes.trim().length < 3) {
      pushToast({
        title: `Please add a short note explaining why "${activeReason.label}" is selected.`,
        tone: 'error',
      });
      return;
    }

    setSaving(true);
    try {
      await api.inventory.adjustStock(product.id, {
        mode,
        quantityValue: parsedVal,
        expectedVersion: product.version,
        reasonCode,
        notes: notes.trim() || undefined,
        isReusableReturn: reasonCode === 'CUSTOMER_RETURN' ? isReusableReturn : undefined,
      });
      pushToast({
        title: `Updated #${product.productNumber} ${product.name} to ${previewFinal} ${product.unitAbbreviation}.`,
        tone: 'accent',
      });
      emitInventoryChanged('product-adjust');
      await onSuccess();
      onClose();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to update stock',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminOverlayPortal
      variant="modal"
      onClose={onClose}
      ariaLabel={`Adjust stock for ${product.name}`}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-lg rounded-3xl glass-modal p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
          <div>
            <span className="font-mono text-[11px] uppercase tracking-wider text-cognac">
              Product #{product.productNumber} · {product.companyName}
            </span>
            <h3 className="font-serif text-2xl font-semibold text-dark-brown">{product.name}</h3>
            <p className="mt-0.5 text-xs text-coffee-muted">
              Current Stock:{' '}
              <strong className="text-dark-brown tabular-nums">
                {formatStockQuantity(currentNum, product.unitAbbreviation)}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stock update dialog"
            className="rounded-full p-1.5 text-coffee-muted hover:bg-beige"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {/* Segmented Mode Control */}
          <div className="grid grid-cols-3 rounded-2xl border border-[#DECDB6] bg-beige/55 p-1">
            <button
              type="button"
              onClick={() => switchMode('INCREMENT')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all ${
                mode === 'INCREMENT' ? 'bg-dark-brown text-cream shadow-xs' : 'text-coffee hover:text-dark-brown'
              }`}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
            <button
              type="button"
              onClick={() => switchMode('DECREMENT')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all ${
                mode === 'DECREMENT' ? 'bg-dark-brown text-cream shadow-xs' : 'text-coffee hover:text-dark-brown'
              }`}
            >
              <Minus className="h-3.5 w-3.5" /> Remove
            </button>
            <button
              type="button"
              onClick={() => switchMode('SET_EXACT')}
              className={`rounded-xl py-2 text-xs font-semibold transition-all ${
                mode === 'SET_EXACT' ? 'bg-dark-brown text-cream shadow-xs' : 'text-coffee hover:text-dark-brown'
              }`}
            >
              Count Shelf
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
            <div>
              <label className="block text-xs font-semibold text-coffee mb-1">
                {mode === 'INCREMENT'
                  ? `Add Quantity (${product.unitAbbreviation})`
                  : mode === 'DECREMENT'
                    ? `Remove Quantity (${product.unitAbbreviation})`
                    : `Actual Counted Quantity (${product.unitAbbreviation})`}
              </label>
              <input
                type="number"
                required
                min={mode === 'SET_EXACT' ? '0' : product.allowDecimal ? '0.001' : '1'}
                step={product.allowDecimal ? '0.001' : '1'}
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-4 py-2.5 font-mono text-base font-semibold text-dark-brown tabular-nums focus:border-cognac focus:outline-none"
              />
            </div>

            <div className="rounded-2xl border border-[#DECDB6]/85 bg-white/75 px-4 py-2.5 text-xs">
              <span className="block text-[10px] uppercase tracking-wider text-coffee-muted">
                Preview After Save
              </span>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono text-base font-bold tabular-nums ${
                    previewFinal < 0
                      ? 'text-[#B42318]'
                      : previewFinal <= product.criticalStock
                        ? 'text-[#B42318]'
                        : 'text-dark-brown'
                  }`}
                >
                  {previewFinal} {product.unitAbbreviation}
                </span>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    previewDelta > 0 ? 'text-[#2B5838]' : previewDelta < 0 ? 'text-[#A82419]' : 'text-coffee-muted'
                  }`}
                >
                  ({previewDelta > 0 ? '+' : ''}
                  {previewDelta})
                </span>
              </div>
            </div>
          </div>

          {/* Mandatory Reason Selector */}
          <div>
            <label className="block text-xs font-semibold text-coffee mb-1">
              Reason for Change
            </label>
            <select
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value)}
              className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            >
              {reasonList.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
            {activeReason?.description && (
              <p className="mt-1 text-[11px] text-coffee-muted">{activeReason.description}</p>
            )}
          </div>

          {/* Contextual Guardrail 1: NEW_PURCHASE guidance */}
          {reasonCode === 'NEW_PURCHASE' && (
            <div className="rounded-2xl border border-[#E4C28E] bg-[#FFF8EB] p-3.5 text-xs text-[#8E5316] space-y-2">
              <p className="font-semibold">Purchases don&apos;t add stock until goods physically arrive.</p>
              <p>
                Record orders under <strong>Purchase List</strong>, then use <strong>Receive Stock</strong> when delivered, or pick <strong>Stock received</strong> above.
              </p>
              <Link
                href="/admin/purchases"
                className="inline-flex rounded-full bg-dark-brown px-3.5 py-1.5 text-[11px] font-semibold text-cream"
              >
                Go to Purchase List →
              </Link>
            </div>
          )}

          {/* Contextual Guardrail 2: CUSTOMER_RETURN usable confirmation */}
          {reasonCode === 'CUSTOMER_RETURN' && (
            <div className="rounded-2xl border border-[#DECDB6] bg-white/80 p-3.5 space-y-2 text-xs">
              <p className="font-semibold text-dark-brown">
                Are the returned goods sealed and safe for reuse?
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setIsReusableReturn(true)}
                  className={`rounded-full px-3.5 py-1.5 font-semibold border transition-colors ${
                    isReusableReturn
                      ? 'bg-[#E8F2EA] text-[#2B5838] border-[#3F6A4A]'
                      : 'bg-white text-coffee border-[#DECDB6]'
                  }`}
                >
                  Yes, Sealed &amp; Reusable (+ Stock)
                </button>
                <button
                  type="button"
                  onClick={() => setIsReusableReturn(false)}
                  className={`rounded-full px-3.5 py-1.5 font-semibold border transition-colors ${
                    !isReusableReturn
                      ? 'bg-[#FDE2DF] text-[#A82419] border-[#C93B2B]'
                      : 'bg-white text-coffee border-[#DECDB6]'
                  }`}
                >
                  No, Opened / Damaged
                </button>
              </div>
              {!isReusableReturn && (
                <p className="text-[#A82419]">
                  Unusable items cannot be added back to shelf stock. Please switch the reason above to <strong>Damaged products</strong> or <strong>Wastage / spoilage</strong>.
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-coffee mb-1">
              {activeReason?.requiresExplanation ? 'Explanation Note (Required)' : 'Short Note (Optional)'}
            </label>
            <textarea
              rows={2}
              required={Boolean(activeReason?.requiresExplanation)}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                activeReason?.requiresExplanation
                  ? 'Write a brief explanation (e.g. evening physical count discrepancy)...'
                  : 'Optional note for team history...'
              }
              className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[#DECDB6]/70 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#DECDB6] bg-white px-5 py-2.5 text-xs font-semibold text-coffee hover:bg-beige"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                saving ||
                previewFinal < 0 ||
                previewDelta === 0 ||
                reasonCode === 'NEW_PURCHASE' ||
                (reasonCode === 'CUSTOMER_RETURN' && !isReusableReturn)
              }
              className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50 transition-colors"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save Stock Update</span>
            </button>
          </div>
        </form>
      </motion.div>
    </AdminOverlayPortal>
  );
}

// ---------------------------------------------------------------------------
// 2. Simple Add / Edit Product Modal (NO Images, Zero Tech Jargon!)
// ---------------------------------------------------------------------------
export function ProductFormModal({
  editingProduct,
  categories,
  units,
  suppliers,
  canSeeCosts,
  onClose,
  onSuccess,
}: {
  editingProduct: InventoryProductDto | null;
  categories: InventoryCategoryDto[];
  units: InventoryUnitDto[];
  suppliers: SupplierDto[];
  canSeeCosts: boolean;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}) {
  const { user, pushToast, branches, effectiveBranchId } = useApp();
  const isEdit = Boolean(editingProduct);
  const [selectedBranchId, setSelectedBranchId] = useState(
    editingProduct?.branchId ?? effectiveBranchId ?? branches[0]?.id ?? ''
  );

  const primaryCats = categories.filter((c) => !c.parentId && c.isActive);
  const defaultPrimary = primaryCats[0]?.id ?? '';

  const [name, setName] = useState(editingProduct?.name ?? '');
  const [companyName, setCompanyName] = useState(editingProduct?.companyName ?? '');
  const [categoryId, setCategoryId] = useState(editingProduct?.categoryId ?? defaultPrimary);
  const [subcategoryId, setSubcategoryId] = useState<string>(editingProduct?.subcategoryId ?? '');
  const [unitId, setUnitId] = useState(editingProduct?.unitId ?? units[0]?.id ?? '');
  const [openingQty, setOpeningQty] = useState(String(editingProduct?.openingQuantity ?? 0));
  const [minimumStock, setMinimumStock] = useState(String(editingProduct?.minimumStock ?? 5));
  const [restockTarget, setRestockTarget] = useState(
    editingProduct?.restockTarget !== null && editingProduct?.restockTarget !== undefined
      ? String(editingProduct.restockTarget)
      : ''
  );
  const [criticalStock, setCriticalStock] = useState(
    editingProduct ? String(editingProduct.criticalStock) : ''
  );
  const [purchaseCost, setPurchaseCost] = useState(String(editingProduct?.purchaseCost ?? 0));
  const [sellingPrice, setSellingPrice] = useState(String(editingProduct?.sellingPrice ?? 0));
  const [primarySupplierId, setPrimarySupplierId] = useState(
    editingProduct?.primarySupplierId ?? ''
  );
  const [storageLocation, setStorageLocation] = useState(editingProduct?.storageLocation ?? '');
  const [description, setDescription] = useState(editingProduct?.description ?? '');
  const [showMore, setShowMore] = useState(Boolean(editingProduct));
  const [saving, setSaving] = useState(false);

  const childSubcategories = categories.filter(
    (c) => c.parentId === categoryId && c.isActive
  );

  useEffect(() => {
    if (!categoryId && primaryCats.length > 0) {
      setCategoryId(primaryCats[0].id);
    }
    if (!unitId && units.length > 0) {
      setUnitId(units[0].id);
    }
  }, [categoryId, primaryCats, unitId, units]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !companyName.trim() || !categoryId || !unitId) {
      pushToast({ title: 'Please fill product name, company name, category, and unit.', tone: 'error' });
      return;
    }

    setSaving(true);
    try {
      const minVal = Number(minimumStock || 0);
      const critVal =
        criticalStock.trim() !== ''
          ? Number(criticalStock)
          : resolveCriticalThreshold(minVal, null);

      const basePayload: Record<string, unknown> = {
        name: name.trim(),
        companyName: companyName.trim(),
        brandName: companyName.trim(),
        categoryId,
        subcategoryId: subcategoryId || null,
        unitId,
        minimumStock: minVal,
        criticalStock: critVal,
        restockTarget: restockTarget.trim() !== '' ? Number(restockTarget) : null,
        ...(canSeeCosts
          ? {
              purchaseCost: Number(purchaseCost || 0),
              sellingPrice: Number(sellingPrice || 0),
            }
          : {}),
        primarySupplierId: primarySupplierId || null,
        storageLocation: storageLocation.trim() || null,
        description: description.trim() || null,
      };

      if (isEdit && editingProduct) {
        await api.inventory.updateProduct(editingProduct.id, {
          ...basePayload,
          expectedVersion: editingProduct.version,
        });
        pushToast({ title: `Saved changes to #${editingProduct.productNumber} ${name.trim()}.`, tone: 'accent' });
      } else {
        const created = await api.inventory.createProduct({
          ...basePayload,
          branchId: selectedBranchId || undefined,
          openingQuantity: Number(openingQty || 0),
        });
        pushToast({ title: `Added Product #${created.productNumber} (${created.name}).`, tone: 'accent' });
      }
      await onSuccess();
      emitInventoryChanged('product-save');
      onClose();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to save product',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminOverlayPortal
      variant="modal"
      onClose={onClose}
      ariaLabel={isEdit ? 'Edit Product Details' : 'Add a New Product'}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-xl rounded-3xl glass-modal p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-cognac">
              {isEdit ? `Product #${editingProduct?.productNumber}` : 'Quick Product Entry · ID Auto-Assigned'}
            </span>
            <h3 className="font-serif text-2xl font-semibold text-dark-brown">
              {isEdit ? 'Edit Product Details' : 'Add a New Product'}
            </h3>
            {isEdit && (
              <p className="mt-0.5 text-xs text-coffee-muted">
                Stock quantity is updated separately with + / - buttons so every count change stays logged.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product form"
            className="rounded-full p-1.5 text-coffee-muted hover:bg-beige"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-coffee mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Taaza Toned Milk"
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-coffee mb-1">
                Company / Brand Name *
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Amul"
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-coffee mb-1">
                Primary Category *
              </label>
              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setSubcategoryId('');
                }}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
              >
                {primaryCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-coffee mb-1">
                Subcategory
              </label>
              <select
                value={subcategoryId}
                onChange={(e) => setSubcategoryId(e.target.value)}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
              >
                <option value="">General ({primaryCats.find((c) => c.id === categoryId)?.name})</option>
                {childSubcategories.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-coffee mb-1">
                Unit *
              </label>
              <select
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.abbreviation})
                  </option>
                ))}
              </select>
            </div>

            {!isEdit ? (
              <div>
                <label className="block text-xs font-semibold text-coffee mb-1">
                  Starting Stock Quantity
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 font-mono text-sm text-dark-brown tabular-nums focus:border-cognac focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-coffee mb-1">
                  Minimum Stock Alert At
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  value={minimumStock}
                  onChange={(e) => setMinimumStock(e.target.value)}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 font-mono text-sm text-dark-brown tabular-nums focus:border-cognac focus:outline-none"
                />
              </div>
            )}

            {!isEdit && (
              <div>
                <label className="block text-xs font-semibold text-coffee mb-1">
                  Minimum Stock Alert At *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  required
                  value={minimumStock}
                  onChange={(e) => setMinimumStock(e.target.value)}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2.5 font-mono text-sm text-dark-brown tabular-nums focus:border-cognac focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Collapsible Optional Section */}
          <div className="rounded-2xl border border-[#DECDB6]/80 bg-white/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMore((prev) => !prev)}
              className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold text-coffee hover:text-dark-brown"
            >
              <span>More details (optional pricing, restock target &amp; supplier)</span>
              {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showMore && (
              <div className="px-4 pb-4 pt-1 border-t border-[#DECDB6]/60 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Restock Target Level (Optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={restockTarget}
                    onChange={(e) => setRestockTarget(e.target.value)}
                    placeholder={`Defaults to minimum (${minimumStock})`}
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-dark-brown"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Critical Threshold (Auto if blank)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={criticalStock}
                    onChange={(e) => setCriticalStock(e.target.value)}
                    placeholder={`Auto: ${resolveCriticalThreshold(Number(minimumStock || 5))}`}
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-dark-brown"
                  />
                </div>

                {canSeeCosts && (
                  <>
                    <div>
                      <label className="block text-[11px] font-semibold text-coffee mb-1">
                        Purchase Price (INR)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={purchaseCost}
                        onChange={(e) => setPurchaseCost(e.target.value)}
                        className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-dark-brown"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-coffee mb-1">
                        Selling Price (INR, if sold directly)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={sellingPrice}
                        onChange={(e) => setSellingPrice(e.target.value)}
                        className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-dark-brown"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Preferred Supplier
                  </label>
                  <select
                    value={primarySupplierId}
                    onChange={(e) => setPrimarySupplierId(e.target.value)}
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                  >
                    <option value="">No fixed supplier</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.company})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Shelf / Kitchen Area
                  </label>
                  <input
                    type="text"
                    value={storageLocation}
                    onChange={(e) => setStorageLocation(e.target.value)}
                    placeholder="e.g. Chiller 1, Dry Store"
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-coffee mb-1">
                    Notes
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional pack size or storage instruction"
                    className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[#DECDB6]/70 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#DECDB6] bg-white px-5 py-2.5 text-xs font-semibold text-coffee"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>{isEdit ? 'Save Details' : 'Add Product'}</span>
            </button>
          </div>
        </form>
      </motion.div>
    </AdminOverlayPortal>
  );
}

// ---------------------------------------------------------------------------
// 3. Category & Subcategory Governance Drawer (Create, Rename, Archive & Move)
// ---------------------------------------------------------------------------
export function CategoryManagerDrawer({
  categories,
  canCreate,
  canEdit,
  onClose,
  onRefresh,
}: {
  categories: InventoryCategoryDto[];
  canCreate: boolean;
  canEdit: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}) {
  const { pushToast } = useApp();
  const [newName, setNewName] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [groupKind, setGroupKind] = useState<CategoryGroupKind>('FOOD_BEVERAGES');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [archivingTarget, setArchivingTarget] = useState<InventoryCategoryDto | null>(null);
  const [moveToId, setMoveToId] = useState<string>('');

  const primaryCats = categories.filter((c) => !c.parentId);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusyId('create');
    try {
      await api.inventory.createCategory({
        name: newName.trim(),
        parentId: parentId || null,
        groupKind: parentId ? undefined : groupKind,
      });
      pushToast({ title: `Created "${newName.trim()}".`, tone: 'accent' });
      setNewName('');
      emitInventoryChanged('category-save');
      await onRefresh();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to create category', tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSave = async (cat: InventoryCategoryDto) => {
    if (!renameText.trim() || renameText.trim() === cat.name) {
      setRenamingId(null);
      return;
    }
    setBusyId(cat.id);
    try {
      await api.inventory.updateCategory(cat.id, { name: renameText.trim() });
      pushToast({ title: `Renamed to "${renameText.trim()}".`, tone: 'accent' });
      setRenamingId(null);
      emitInventoryChanged('category-save');
      await onRefresh();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Rename failed', tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!archivingTarget) return;
    setBusyId(archivingTarget.id);
    try {
      const res = await api.inventory.updateCategory(archivingTarget.id, {
        isActive: !archivingTarget.isActive,
        moveProductsToCategoryId: moveToId || undefined,
      });
      pushToast({
        title: archivingTarget.isActive
          ? `Archived "${archivingTarget.name}"${res.movedProductsCount ? ` & moved ${res.movedProductsCount} products` : ''}.`
          : `Restored "${archivingTarget.name}".`,
        tone: 'accent',
      });
      setArchivingTarget(null);
      setMoveToId('');
      emitInventoryChanged('category-save');
      await onRefresh();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to update category', tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = categories.filter((c) => c.isActive).length;
  const archivedCount = categories.length - activeCount;

  return (
    <AdminOverlayPortal
      variant="drawer"
      onClose={onClose}
      ariaLabel="Manage Categories"
    >
      <motion.div
        initial={{ opacity: 0.94 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="w-full max-w-lg h-full glass-modal flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Pinned Drawer Header (never covered by sticky page navbar) */}
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[#DECDB6]/80 bg-[#FEFBF3]/95 px-6 pt-6 pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-cognac">
              <FolderKanban className="h-4 w-4 shrink-0" />
              <span className="font-mono text-[10px] uppercase tracking-widest">
                Category Hierarchy
              </span>
            </div>
            <h3 className="mt-1 font-serif text-2xl font-semibold text-dark-brown">
              Manage Categories
            </h3>
            <p className="mt-1 text-xs text-coffee-muted leading-relaxed">
              Organize Food &amp; Beverages, Cleaning &amp; Housekeeping, or add your own custom groups without breaking product history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close category manager"
            title="Close (Esc)"
            className="shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#DECDB6] bg-white text-coffee hover:border-cognac hover:bg-beige hover:text-dark-brown transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {canCreate && (
            <form onSubmit={(e) => void handleCreate(e)} className="rounded-2xl border border-[#DECDB6] bg-white/80 p-4 space-y-3">
              <p className="text-xs font-semibold text-dark-brown">Add New Category or Subcategory</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                  className="rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                >
                  <option value="">Top-Level Category</option>
                  {primaryCats
                    .filter((p) => p.isActive)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        Subcategory under: {p.name}
                      </option>
                    ))}
                </select>
                {!parentId && (
                  <select
                    value={groupKind}
                    onChange={(e) => setGroupKind(e.target.value as CategoryGroupKind)}
                    className="rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                  >
                    <option value="FOOD_BEVERAGES">Group: Food &amp; Beverages</option>
                    <option value="NON_FOOD">Group: Cleaning &amp; Housekeeping</option>
                    <option value="CUSTOM">Group: Custom Section</option>
                  </select>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={parentId ? 'e.g. Syrups & Sauces' : 'e.g. Seasonal Merchandise'}
                  className="flex-1 rounded-xl border border-[#DECDB6] bg-white px-3.5 py-2 text-xs text-dark-brown focus:border-cognac focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyId === 'create'}
                  className="rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
                >
                  {busyId === 'create' ? 'Adding…' : 'Add'}
                </button>
              </div>
            </form>
          )}

          {archivingTarget && (
            <div className="rounded-2xl border border-[#EEACA5] bg-[#FFF0EE] p-4 space-y-3 text-xs">
              <div className="flex items-start gap-2 text-[#A82419]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    {archivingTarget.isActive
                      ? `Archive "${archivingTarget.name}"?`
                      : `Restore "${archivingTarget.name}"?`}
                  </p>
                  {archivingTarget.isActive && (archivingTarget.productCount ?? 0) > 0 && (
                    <p className="mt-1">
                      It currently contains {archivingTarget.productCount} products. You can move them to another category right now:
                    </p>
                  )}
                </div>
              </div>
              {archivingTarget.isActive && (
                <select
                  value={moveToId}
                  onChange={(e) => setMoveToId(e.target.value)}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                >
                  <option value="">Keep current references (only hide category)</option>
                  {categories
                    .filter((c) => c.id !== archivingTarget.id && c.isActive)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        Move products to: {c.parentName ? `${c.parentName} -> ${c.name}` : c.name}
                      </option>
                    ))}
                </select>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busyId === archivingTarget.id}
                  onClick={() => setArchivingTarget(null)}
                  className="rounded-full border border-[#DECDB6] bg-white px-3.5 py-1.5 font-semibold text-coffee"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyId === archivingTarget.id}
                  onClick={() => void handleArchiveConfirm()}
                  className="rounded-full bg-[#B42318] px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {busyId === archivingTarget.id ? 'Saving…' : 'Confirm'}
                </button>
              </div>
            </div>
          )}

          {/* Category Tree */}
          <div className="space-y-4">
            {primaryCats.map((primary) => {
              const subs = categories.filter((c) => c.parentId === primary.id);
              return (
                <div
                  key={primary.id}
                  className={`rounded-2xl border p-4 space-y-2.5 ${
                    primary.isActive ? 'border-[#DECDB6] bg-white/75' : 'border-dashed border-[#DECDB6] bg-beige/40 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    {renamingId === primary.id ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRenameSave(primary);
                            }
                          }}
                          className="flex-1 rounded-lg border border-cognac bg-white px-2.5 py-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId === primary.id}
                          onClick={() => void handleRenameSave(primary)}
                          className="rounded-full bg-dark-brown px-3 py-1 text-[11px] text-cream disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={busyId === primary.id}
                          onClick={() => setRenamingId(null)}
                          className="rounded-full border border-[#DECDB6] bg-white px-2.5 py-1 text-[11px] text-coffee"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <span className="font-serif text-lg font-semibold text-dark-brown">
                          {primary.name}
                        </span>
                        <span className="ml-2 font-mono text-[10px] text-coffee-muted">
                          ({primary.productCount ?? 0} direct)
                        </span>
                      </div>
                    )}

                    {canEdit && renamingId !== primary.id && (
                      <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(primary.id);
                            setRenameText(primary.name);
                          }}
                          className="rounded-full border border-[#DECDB6] px-2.5 py-1 text-coffee hover:border-cognac"
                        >
                          Rename
                        </button>
                        {!primary.isSystem && (
                          <button
                            type="button"
                            onClick={() => setArchivingTarget(primary)}
                            className="rounded-full border border-[#DECDB6] px-2.5 py-1 text-coffee hover:border-[#B42318]"
                          >
                            {primary.isActive ? 'Archive' : 'Restore'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {subs.length > 0 && (
                    <div className="pl-3 border-l-2 border-[#DECDB6]/80 space-y-1.5">
                      {subs.map((sub) => (
                        <div
                          key={sub.id}
                          className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs ${
                            sub.isActive ? 'bg-cream/65' : 'bg-beige/40 opacity-70'
                          }`}
                        >
                          {renamingId === sub.id ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <input
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleRenameSave(sub);
                                  }
                                }}
                                className="flex-1 rounded-lg border border-cognac bg-white px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                disabled={busyId === sub.id}
                                onClick={() => void handleRenameSave(sub)}
                                className="rounded-full bg-dark-brown px-2.5 py-1 text-[10px] text-cream disabled:opacity-50"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                disabled={busyId === sub.id}
                                onClick={() => setRenamingId(null)}
                                className="rounded-full border border-[#DECDB6] bg-white px-2 py-1 text-[10px] text-coffee"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <span className="text-dark-brown font-medium min-w-0 truncate">
                              {sub.name}
                              <span className="ml-1.5 font-mono text-[10px] text-coffee-muted">
                                ({sub.productCount ?? 0})
                              </span>
                            </span>
                          )}
                          {canEdit && renamingId !== sub.id && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(sub.id);
                                  setRenameText(sub.name);
                                }}
                                className="text-[11px] text-coffee-muted hover:text-cognac"
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => setArchivingTarget(sub)}
                                aria-label={sub.isActive ? `Archive ${sub.name}` : `Restore ${sub.name}`}
                                className="text-[11px] text-coffee-muted hover:text-[#B42318]"
                              >
                                {sub.isActive ? (
                                  <Archive className="h-3.5 w-3.5" />
                                ) : (
                                  <RotateCcw className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Pinned Drawer Footer */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-t border-[#DECDB6]/80 bg-[#FEFBF3]/95 px-6 py-3.5">
          <span className="text-xs text-coffee-muted">
            {activeCount} active{archivedCount > 0 ? ` · ${archivedCount} archived` : ''}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream hover:bg-coffee transition-colors"
          >
            Done
          </button>
        </div>
      </motion.div>
    </AdminOverlayPortal>
  );
}

// ---------------------------------------------------------------------------
// 4. Product History Drawer
// ---------------------------------------------------------------------------
export function ProductDetailDrawer({
  productId,
  canSeeCosts,
  onClose,
}: {
  productId: string;
  canSeeCosts: boolean;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<{
    product: InventoryProductDto;
    batches: InventoryBatchDto[];
    movements: StockMovementDto[];
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    api.inventory
      .getProduct(productId)
      .then((res) => setDetail(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [productId]);

  return (
    <AdminOverlayPortal
      variant="drawer"
      onClose={onClose}
      ariaLabel={detail?.product.name ? `${detail.product.name} stock history` : 'Product stock history'}
    >
      <motion.div
        initial={{ opacity: 0.94 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="w-full max-w-xl h-full glass-modal flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[#DECDB6]/80 bg-[#FEFBF3]/95 px-6 pt-6 pb-4">
          {detail ? (
            <div className="min-w-0">
              <span className="font-mono text-[11px] uppercase tracking-wider text-cognac">
                Product #{detail.product.productNumber} · {detail.product.companyName}
              </span>
              <h3 className="font-serif text-2xl font-semibold text-dark-brown">
                {detail.product.name}
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StockHealthBadge health={detail.product.stockHealth} />
                <span className="font-mono text-xs text-coffee-muted">
                  {detail.product.categoryName}
                  {detail.product.subcategory ? ` -> ${detail.product.subcategory}` : ''}
                </span>
              </div>
            </div>
          ) : (
            <div className="h-12 w-48 rounded-xl bg-beige animate-pulse" />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product history"
            title="Close (Esc)"
            className="shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#DECDB6] bg-white text-coffee hover:border-cognac hover:bg-beige hover:text-dark-brown transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        {loading || !detail ? (
          <div className="py-12 text-center text-xs text-coffee-muted">
            Loading product history…
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-2xl border border-[#DECDB6] bg-white/80 p-3">
                <span className="text-[10px] uppercase tracking-wider text-coffee-muted">Current</span>
                <div className={`mt-1 font-mono text-lg font-bold tabular-nums ${getStockHealthStyle(detail.product.stockHealth).qtyTextClass}`}>
                  {detail.product.currentQuantity !== null
                    ? formatStockQuantity(detail.product.currentQuantity, detail.product.unitAbbreviation)
                    : '—'}
                </div>
              </div>
              <div className="rounded-2xl border border-[#DECDB6] bg-white/80 p-3">
                <span className="text-[10px] uppercase tracking-wider text-coffee-muted">Minimum</span>
                <div className="mt-1 font-mono text-lg font-semibold text-dark-brown tabular-nums">
                  {formatStockQuantity(detail.product.minimumStock, detail.product.unitAbbreviation)}
                </div>
              </div>
              <div className="rounded-2xl border border-[#DECDB6] bg-white/80 p-3">
                <span className="text-[10px] uppercase tracking-wider text-coffee-muted">
                  {canSeeCosts ? 'Purchase Cost' : 'Critical At'}
                </span>
                <div className="mt-1 font-mono text-lg font-semibold text-dark-brown tabular-nums">
                  {canSeeCosts && detail.product.purchaseCost !== null
                    ? formatMoneyInr(detail.product.purchaseCost)
                    : formatStockQuantity(detail.product.criticalStock, detail.product.unitAbbreviation)}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="font-serif text-lg font-semibold text-dark-brown">
                Stock Change Log
              </h4>
              {detail.movements.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[#DECDB6] p-6 text-center text-xs text-coffee-muted">
                  No stock changes recorded for this product yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {detail.movements.map((m) => (
                    <li
                      key={m.id}
                      className="rounded-2xl border border-[#DECDB6]/75 bg-white/75 p-3.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-dark-brown">{m.reason}</span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            m.quantityChange >= 0 ? 'text-[#2B5838]' : 'text-[#A82419]'
                          }`}
                        >
                          {m.quantityChange >= 0 ? '+' : ''}
                          {m.quantityChange} {m.unitAbbreviation}
                        </span>
                      </div>
                      <p className="text-coffee-muted">
                        Before: {m.previousQuantity} -&gt; After: {m.finalQuantity} {m.unitAbbreviation} ·{' '}
                        {m.employeeName} ·{' '}
                        {new Date(m.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </p>
                      {m.notes && <p className="italic text-coffee">“{m.notes}”</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
        </div>
      </motion.div>
    </AdminOverlayPortal>
  );
}

// ---------------------------------------------------------------------------
// 5. Guided 60-Second Evening Shelf Count Modal
// ---------------------------------------------------------------------------
export function EveningCountModal({
  products,
  onClose,
  onSuccess,
}: {
  products: InventoryProductDto[];
  onClose: () => void;
  onSuccess: () => Promise<void>;
}) {
  const { pushToast } = useApp();
  const queue = React.useMemo(() => {
    const active = products.filter((p) => p.isActive);
    const weight = (h: InventoryProductDto['stockHealth']) =>
      h === 'OUT_OF_STOCK' ? 0 : h === 'CRITICAL' ? 1 : h === 'LOW' ? 2 : 3;
    return [...active]
      .sort((a, b) => weight(a.stockHealth) - weight(b.stockHealth))
      .slice(0, 15);
  }, [products]);

  const [index, setIndex] = useState(0);
  const [counts, setCounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of queue) {
      init[p.id] = String(p.currentQuantity ?? 0);
    }
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [updatedCount, setUpdatedCount] = useState(0);
  const [checkedCount, setCheckedCount] = useState(0);
  const [completed, setCompleted] = useState(queue.length === 0);

  const current = queue[index];

  const finishRound = async (changesMade: number) => {
    setCompleted(true);
    if (changesMade > 0) {
      emitInventoryChanged('evening-count');
      await onSuccess();
    }
  };

  const handleConfirmStep = async (skipChange = false) => {
    if (!current) {
      await finishRound(updatedCount);
      return;
    }

    const raw = counts[current.id] ?? '';
    const existing = current.currentQuantity ?? 0;

    if (!skipChange) {
      if (raw.trim() === '') {
        pushToast({ title: 'Enter how many you see on the shelf (0 or more).', tone: 'error' });
        return;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        pushToast({ title: 'Enter a valid non-negative count.', tone: 'error' });
        return;
      }
      if (!current.allowDecimal && !Number.isInteger(parsed)) {
        pushToast({
          title: `Whole numbers only for ${current.name} (${current.unitAbbreviation}).`,
          tone: 'error',
        });
        return;
      }

      if (Math.abs(parsed - existing) > 0.0001) {
        setSaving(true);
        try {
          await api.inventory.adjustStock(current.id, {
            mode: 'SET_EXACT',
            quantityValue: parsed,
            expectedVersion: current.version,
            reasonCode: 'PHYSICAL_STOCK_CORRECTION',
            notes: '60-second evening shelf count',
          });
          const nextUpdated = updatedCount + 1;
          setUpdatedCount(nextUpdated);
          setCheckedCount((c) => c + 1);
          emitInventoryChanged('evening-count');
          if (index + 1 >= queue.length) {
            await onSuccess();
            setCompleted(true);
            return;
          }
          setIndex((i) => i + 1);
        } catch (err) {
          pushToast({
            title: err instanceof Error ? err.message : 'Unable to save shelf count',
            tone: 'error',
          });
        } finally {
          setSaving(false);
        }
        return;
      }
    }

    setCheckedCount((c) => c + 1);
    if (index + 1 >= queue.length) {
      await finishRound(updatedCount);
    } else {
      setIndex((i) => i + 1);
    }
  };

  const handleClose = () => {
    if (updatedCount > 0) void onSuccess();
    onClose();
  };

  return (
    <AdminOverlayPortal
      variant="modal"
      onClose={handleClose}
      ariaLabel="60-second evening shelf count"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl glass-modal p-6 sm:p-7 space-y-5"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cognac">
              <ClipboardCheck className="h-3.5 w-3.5" />
              60-second evening shelf count
            </span>
            <h3 className="mt-0.5 font-serif text-2xl font-semibold text-dark-brown">
              {completed ? 'Shelf check finished' : `Item ${index + 1} of ${queue.length}`}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close evening shelf count"
            className="rounded-full p-1.5 text-coffee-muted hover:bg-beige"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {completed || !current ? (
          <div className="space-y-4 text-center py-4">
            <CheckCircle2 className="mx-auto h-10 w-10 text-[#3F6A4A]" />
            <div className="space-y-1">
              <p className="font-serif text-xl font-semibold text-dark-brown">
                Great job! Checked {checkedCount} item{checkedCount === 1 ? '' : 's'}
              </p>
              <p className="text-xs text-coffee-muted">
                {updatedCount > 0
                  ? `${updatedCount} shelf count${updatedCount === 1 ? '' : 's'} saved to your stock log.`
                  : 'Every checked item matched what was already on screen.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream hover:bg-coffee"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="h-1.5 w-full rounded-full bg-beige overflow-hidden">
              <div
                className="h-full bg-cognac transition-all duration-300"
                style={{ width: `${Math.round(((index + 1) / queue.length) * 100)}%` }}
              />
            </div>

            <div className="rounded-2xl border border-[#DECDB6] bg-white/85 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs text-coffee-muted">
                    #{current.productNumber} · {current.companyName}
                  </span>
                  <h4 className="font-serif text-xl font-semibold text-dark-brown">
                    {current.name}
                  </h4>
                  <p className="text-xs text-coffee-muted">
                    System currently says:{' '}
                    <strong className="font-mono text-dark-brown">
                      {formatStockQuantity(current.currentQuantity ?? 0, current.unitAbbreviation)}
                    </strong>
                  </p>
                </div>
                <StockHealthBadge health={current.stockHealth} compact />
              </div>

              <div>
                <label className="block text-xs font-medium text-coffee mb-1.5">
                  Actual count on shelf right now ({current.unitAbbreviation})
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const v = Math.max(0, Number(counts[current.id] ?? 0) - 1);
                      setCounts((prev) => ({
                        ...prev,
                        [current.id]: String(Number(v.toFixed(3))),
                      }));
                    }}
                    className="h-10 w-10 rounded-xl border border-[#DECDB6] bg-white flex items-center justify-center text-coffee hover:border-cognac"
                    aria-label="Decrease shelf count by 1"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    step={current.allowDecimal ? '0.001' : '1'}
                    value={counts[current.id] ?? ''}
                    onChange={(e) =>
                      setCounts((prev) => ({ ...prev, [current.id]: e.target.value }))
                    }
                    className="flex-1 rounded-xl border border-[#DECDB6] bg-white px-4 py-2 text-center font-mono text-lg font-bold text-dark-brown tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const v = Number(counts[current.id] ?? 0) + 1;
                      setCounts((prev) => ({
                        ...prev,
                        [current.id]: String(Number(v.toFixed(3))),
                      }));
                    }}
                    className="h-10 w-10 rounded-xl border border-[#DECDB6] bg-white flex items-center justify-center text-dark-brown hover:border-[#3F6A4A]"
                    aria-label="Increase shelf count by 1"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmStep(true)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2.5 text-xs font-semibold text-coffee hover:border-cognac"
              >
                Looks same · Skip
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmStep(false)}
                className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-5 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {index + 1 >= queue.length ? 'Save & finish' : 'Confirm & next'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </AdminOverlayPortal>
  );
}
