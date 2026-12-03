'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type {
  InventoryProductDto,
  PurchaseDto,
  SupplierDto,
} from '@ruchiloka/shared';
import { formatMoneyInr, formatStockQuantity } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';

interface PurchaseLineDraft {
  productId: string;
  quantity: string;
  unitCost: string;
  batchNumber: string;
  expiryDate: string;
}

export default function InventoryPurchasesPage() {
  const { user, pushToast } = useApp();
  const canManage = canUser(user, 'inventory.purchases.manage');
  const canViewCosts = canUser(user, 'inventory.cost.view');

  const [purchases, setPurchases] = useState<PurchaseDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [products, setProducts] = useState<InventoryProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'RECEIVED'>('RECEIVED');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<PurchaseLineDraft[]>([
    { productId: '', quantity: '10', unitCost: '0', batchNumber: '', expiryDate: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [poList, supList, prodPage] = await Promise.all([
        api.inventory.listPurchases(),
        api.inventory.listSuppliers(),
        api.inventory.listProducts({ pageSize: 200 }),
      ]);
      setPurchases(poList);
      setSuppliers(supList.filter((s) => s.isActive));
      setProducts(prodPage.items);
      if (supList.length > 0 && !supplierId) {
        setSupplierId(supList[0].id);
      }
      if (prodPage.items.length > 0 && items[0] && !items[0].productId) {
        const first = prodPage.items[0];
        setItems([
          {
            productId: first.id,
            quantity: String(first.reorderQuantity || 10),
            unitCost: String(first.purchaseCost ?? 0),
            batchNumber: '',
            expiryDate: '',
          },
        ]);
      }
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load purchases', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [items, pushToast, supplierId]);

  useEffect(() => {
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addLineItem = () => {
    const fallbackProd = products[0];
    setItems((prev) => [
      ...prev,
      {
        productId: fallbackProd?.id || '',
        quantity: String(fallbackProd?.reorderQuantity || 1),
        unitCost: String(fallbackProd?.purchaseCost ?? 0),
        batchNumber: '',
        expiryDate: '',
      },
    ]);
  };

  const removeLineItem = (idx: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateLine = (idx: number, patch: Partial<PurchaseLineDraft>) => {
    setItems((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.productId && patch.productId !== line.productId) {
          const matched = products.find((p) => p.id === patch.productId);
          if (matched && matched.purchaseCost !== null) {
            next.unitCost = String(matched.purchaseCost);
          }
        }
        return next;
      })
    );
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        supplierId,
        invoiceNumber: invoiceNumber.trim() || undefined,
        purchaseDate,
        status,
        notes: notes.trim() || undefined,
        items: items.map((line) => ({
          productId: line.productId,
          quantity: Number(line.quantity),
          unitCost: Number(line.unitCost || 0),
          batchNumber: line.batchNumber.trim() || undefined,
          expiryDate: line.expiryDate || undefined,
        })),
      };

      const created = await api.inventory.createPurchase(payload);
      pushToast({ title: created.status === 'RECEIVED'
          ? `Received ${created.purchaseNumber} — stock quantities & batches updated.`
          : `Saved draft order ${created.purchaseNumber}.`, tone: 'accent' });
      setModalOpen(false);
      setInvoiceNumber('');
      setNotes('');
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to save purchase order', tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReceipt = async (purchase: PurchaseDto) => {
    setConfirmingId(purchase.id);
    try {
      await api.inventory.confirmPurchaseReceipt(purchase.id);
      pushToast({ title: `Confirmed goods receipt for ${purchase.purchaseNumber} — inventory incremented.`, tone: 'accent' });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to receive purchase', tone: 'error' });
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <AdminShell
      title="Purchase Orders & Goods Receipts"
      subtitle="Log supplier deliveries as Draft Orders or Immediate Goods Receipts. Receiving stock creates batches, updates weighted average cost, and logs ledger movements."
      breadcrumbs={[
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'Purchases' },
      ]}
      requiredAnyPermissions={['inventory.purchases.manage', 'inventory.view']}
      actions={
        canManage ? (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#24160E] px-4 py-2 font-sans text-xs font-medium uppercase tracking-wider text-[#FBF5E6] hover:bg-[#B46233]"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Purchase
          </button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {loading ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center font-sans text-xs text-[#755746]">
            Loading purchase orders &amp; receipts...
          </div>
        ) : purchases.length === 0 ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center">
            <Truck className="mx-auto h-8 w-8 text-[#967865]" />
            <p className="mt-2 font-serif text-lg font-semibold text-[#24160E]">
              No purchase orders recorded yet
            </p>
            <p className="mt-1 font-sans text-xs text-[#755746]">
              Click &ldquo;Record Purchase&rdquo; when receiving ingredients or packaging from a
              supplier.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {purchases.map((po) => (
              <div
                key={po.id}
                className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5"
              >
                <div className="flex flex-col gap-3 border-b border-[#DECDB6]/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#B46233]">
                        {po.purchaseNumber}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          po.status === 'RECEIVED'
                            ? 'border-[#B7CEBD] bg-[#E7EFE9] text-[#2F5839]'
                            : po.status === 'DRAFT'
                              ? 'border-[#DFBE8C] bg-[#FAF0DF] text-[#8E5316]'
                              : 'border-[#DECDB6] bg-[#F1E6D2] text-[#755746]'
                        }`}
                      >
                        {po.status === 'RECEIVED' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <ClipboardList className="h-3 w-3" />
                        )}
                        {po.status}
                      </span>
                      {po.invoiceNumber && (
                        <span className="font-mono text-[11px] text-[#755746]">
                          Inv: {po.invoiceNumber}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 font-serif text-lg font-semibold text-[#24160E]">
                      {po.supplierName}{' '}
                      <span className="font-sans text-xs font-normal text-[#755746]">
                        ({po.supplierCompany})
                      </span>
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] text-[#755746]">
                      Date: {new Date(po.purchaseDate).toLocaleDateString('en-IN')} · Created by{' '}
                      {po.createdByEmail}
                      {po.receivedByEmail ? ` · Received by ${po.receivedByEmail}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {canViewCosts && po.totalAmount !== null && (
                      <div className="text-right">
                        <p className="font-mono text-[10px] uppercase text-[#755746]">
                          Total Value
                        </p>
                        <p className="font-serif text-xl font-semibold text-[#24160E]">
                          {formatMoneyInr(po.totalAmount)}
                        </p>
                      </div>
                    )}
                    {canManage && po.status === 'DRAFT' && (
                      <button
                        type="button"
                        disabled={confirmingId === po.id}
                        onClick={() => void handleConfirmReceipt(po)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#3F6A4A] px-4 py-2 font-sans text-xs font-medium text-[#FEFBF3] hover:bg-[#2F5839] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {confirmingId === po.id ? 'Receiving...' : 'Confirm Goods Receipt'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-left font-sans text-xs">
                    <thead className="font-mono text-[10px] uppercase text-[#755746]">
                      <tr>
                        <th className="py-1.5 pr-4">Item / SKU</th>
                        <th className="py-1.5 pr-4 text-right">Quantity</th>
                        {canViewCosts && <th className="py-1.5 pr-4 text-right">Unit Cost</th>}
                        {canViewCosts && <th className="py-1.5 pr-4 text-right">Line Total</th>}
                        <th className="py-1.5 pr-4">Batch #</th>
                        <th className="py-1.5">Expiry</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DECDB6]/40">
                      {po.items.map((line) => (
                        <tr key={line.id}>
                          <td className="py-2 pr-4">
                            <span className="font-medium text-[#24160E]">
                              {line.productName}
                            </span>{' '}
                            <span className="font-mono text-[10px] text-[#B46233]">
                              ({line.productSku})
                            </span>
                          </td>
                          <td className="py-2 pr-4 text-right font-mono text-[#24160E]">
                            {formatStockQuantity(line.quantity, line.unitAbbreviation)}
                          </td>
                          {canViewCosts && (
                            <td className="py-2 pr-4 text-right font-mono text-[#4B2E1E]">
                              {line.unitCost !== null ? formatMoneyInr(line.unitCost) : '—'}
                            </td>
                          )}
                          {canViewCosts && (
                            <td className="py-2 pr-4 text-right font-mono font-semibold text-[#24160E]">
                              {line.lineTotal !== null ? formatMoneyInr(line.lineTotal) : '—'}
                            </td>
                          )}
                          <td className="py-2 pr-4 font-mono text-[11px] text-[#755746]">
                            {line.batchNumber || '—'}
                          </td>
                          <td className="py-2 font-mono text-[11px] text-[#755746]">
                            {line.expiryDate
                              ? new Date(line.expiryDate).toLocaleDateString('en-IN')
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Purchase Order Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#24160E]/45 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => void handleCreatePurchase(e)}
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-[#DECDB6]/70 pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                  Procurement &amp; Intake
                </p>
                <h3 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                  Record Supplier Purchase
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full p-1 text-[#755746] hover:bg-[#F1E6D2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Supplier *
                </label>
                <select
                  required
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                >
                  <option value="">Select Supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.company}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Invoice #
                </label>
                <input
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="INV-2026-014"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Purchase Date *
                </label>
                <input
                  required
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4">
              <span className="font-mono text-[10px] uppercase text-[#755746]">Intake Status:</span>
              <label className="flex cursor-pointer items-center gap-1.5 font-sans text-xs text-[#24160E]">
                <input
                  type="radio"
                  name="po-status"
                  checked={status === 'RECEIVED'}
                  onChange={() => setStatus('RECEIVED')}
                />
                Receive Immediately (adds stock now)
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-sans text-xs text-[#24160E]">
                <input
                  type="radio"
                  name="po-status"
                  checked={status === 'DRAFT'}
                  onChange={() => setStatus('DRAFT')}
                />
                Save as Draft PO
              </label>
            </div>

            {/* Line Items */}
            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Line Items ({items.length})
                </span>
                <button
                  type="button"
                  onClick={addLineItem}
                  className="inline-flex items-center gap-1 rounded-full border border-[#B46233] px-3 py-1 font-sans text-xs font-medium text-[#B46233] hover:bg-[#B46233] hover:text-[#FEFBF3]"
                >
                  <Plus className="h-3 w-3" /> Add Item
                </button>
              </div>

              {items.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2.5 rounded-lg border border-[#DECDB6] bg-[#FBF5E6] p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-4">
                    <label className="mb-1 block font-mono text-[9px] uppercase text-[#755746]">
                      Product
                    </label>
                    <select
                      required
                      value={line.productId}
                      onChange={(e) => updateLine(idx, { productId: e.target.value })}
                      className="w-full rounded border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-sans text-xs text-[#24160E]"
                    >
                      <option value="">Select Product</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} · {p.name} ({p.unitAbbreviation})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-mono text-[9px] uppercase text-[#755746]">
                      Qty *
                    </label>
                    <input
                      required
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={line.quantity}
                      onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                      className="w-full rounded border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-mono text-xs text-[#24160E]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-mono text-[9px] uppercase text-[#755746]">
                      Unit Cost (₹)
                    </label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.unitCost}
                      onChange={(e) => updateLine(idx, { unitCost: e.target.value })}
                      className="w-full rounded border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-mono text-xs text-[#24160E]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-mono text-[9px] uppercase text-[#755746]">
                      Batch #
                    </label>
                    <input
                      value={line.batchNumber}
                      onChange={(e) => updateLine(idx, { batchNumber: e.target.value })}
                      placeholder="B-01"
                      className="w-full rounded border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-mono text-xs text-[#24160E]"
                    />
                  </div>
                  <div className="flex items-end gap-1.5 sm:col-span-2">
                    <div className="flex-1">
                      <label className="mb-1 block font-mono text-[9px] uppercase text-[#755746]">
                        Expiry
                      </label>
                      <input
                        type="date"
                        value={line.expiryDate}
                        onChange={(e) => updateLine(idx, { expiryDate: e.target.value })}
                        className="w-full rounded border border-[#DECDB6] bg-[#FEFBF3] px-2 py-1.5 font-mono text-[11px] text-[#24160E]"
                      />
                    </div>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLineItem(idx)}
                        aria-label="Remove item"
                        className="rounded border border-[#D99D94] p-1.5 text-[#7D2218] hover:bg-[#F4DFDC]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4">
              <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                Order Notes
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Morning dairy & roasted coffee shipment"
                className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
              />
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#DECDB6]/70 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full border border-[#DECDB6] px-4 py-2 font-sans text-xs font-medium text-[#4B2E1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !supplierId}
                className="rounded-full bg-[#24160E] px-5 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
              >
                {submitting
                  ? 'Processing...'
                  : status === 'RECEIVED'
                    ? 'Save & Receive Stock'
                    : 'Save Draft Order'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminShell>
  );
}
