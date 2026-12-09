'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  User,
  X,
} from 'lucide-react';
import type { SupplierDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';

interface SupplierFormState {
  name: string;
  company: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  notes: string;
  isActive: boolean;
}

const EMPTY_FORM: SupplierFormState = {
  name: '',
  company: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  notes: '',
  isActive: true,
};

export default function InventorySuppliersPage() {
  const { user, pushToast, effectiveBranchId, branches, activeBranchScope } = useApp();
  const canManage = canUser(user, 'inventory.suppliers.manage');

  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierDto | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.inventory.listSuppliers(effectiveBranchId);
      setSuppliers(list);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load suppliers', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, pushToast]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);

  const openCreateModal = () => {
    setEditingSupplier(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (supplier: SupplierDto) => {
    setEditingSupplier(supplier);
    setForm({
      name: supplier.name,
      company: supplier.company,
      contactPerson: supplier.contactPerson || '',
      phone: supplier.phone,
      email: supplier.email || '',
      address: supplier.address || '',
      gstin: supplier.gstin || '',
      notes: supplier.notes || '',
      isActive: supplier.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        company: form.company.trim(),
        contactPerson: form.contactPerson.trim() || undefined,
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        address: form.address.trim() || undefined,
        gstin: form.gstin.trim() || undefined,
        notes: form.notes.trim() || undefined,
        isActive: form.isActive,
      };

      if (editingSupplier) {
        await api.inventory.updateSupplier(editingSupplier.id, payload);
        pushToast({ title: `Updated vendor "${payload.name}"`, tone: 'accent' });
      } else {
        await api.inventory.createSupplier({
          ...payload,
          branchId:
            effectiveBranchId ??
            (user?.staff?.isSuperAdmin && activeBranchScope === 'ALL' ? branches[0]?.id : undefined),
        });
        pushToast({ title: `Added vendor "${payload.name}"`, tone: 'accent' });
      }
      setModalOpen(false);
      await loadSuppliers();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to save supplier', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const filtered = suppliers.filter((s) => {
    if (statusFilter === 'ACTIVE' && !s.isActive) return false;
    if (statusFilter === 'INACTIVE' && s.isActive) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.company.toLowerCase().includes(q) ||
      (s.contactPerson || '').toLowerCase().includes(q) ||
      s.phone.toLowerCase().includes(q) ||
      (s.gstin || '').toLowerCase().includes(q)
    );
  });

  return (
    <AdminShell
      title="Suppliers & Trusted Vendors"
      subtitle="Manage Ruchiloka's dairy farms, coffee roasters, spice merchants, and packaging suppliers linked to catalog SKUs and purchase receipts."
      breadcrumbs={[
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'Suppliers' },
      ]}
      requiredAnyPermissions={['inventory.suppliers.view', 'inventory.suppliers.manage']}
      actions={
        canManage ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-full bg-[#24160E] px-4 py-2 font-sans text-xs font-medium uppercase tracking-wider text-[#FBF5E6] hover:bg-[#B46233]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Supplier
          </button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {/* Search & Status Filter */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#967865]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search supplier name, company, phone, or GSTIN..."
              className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] py-2 pl-9 pr-3 font-sans text-xs text-[#24160E] focus:border-[#B46233] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['ACTIVE', 'ALL', 'INACTIVE'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-full px-3.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                  statusFilter === tab
                    ? 'bg-[#24160E] text-[#FBF5E6]'
                    : 'border border-[#DECDB6] bg-[#FBF5E6] text-[#4B2E1E] hover:border-[#B46233]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Supplier Directory */}
        {loading ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center font-sans text-xs text-[#755746]">
            Loading suppliers directory...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center">
            <Building2 className="mx-auto h-8 w-8 text-[#967865]" />
            <p className="mt-2 font-serif text-lg font-semibold text-[#24160E]">
              No matching suppliers found
            </p>
            <p className="mt-1 font-sans text-xs text-[#755746]">
              Add a supplier to start associating SKUs and recording purchase invoices.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${
                            s.isActive
                              ? 'border-[#B7CEBD] bg-[#E7EFE9] text-[#2F5839]'
                              : 'border-[#DECDB6] bg-[#F1E6D2] text-[#755746]'
                          }`}
                        >
                          {s.isActive ? 'Active Vendor' : 'Inactive'}
                        </span>
                        {s.gstin && (
                          <span className="font-mono text-[10px] text-[#755746]">
                            GSTIN: {s.gstin}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 font-serif text-xl font-semibold text-[#24160E]">
                        {s.name}
                      </h3>
                      <p className="font-sans text-xs font-medium text-[#B46233]">{s.company}</p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openEditModal(s)}
                        aria-label={`Edit ${s.name}`}
                        className="rounded-full border border-[#DECDB6] bg-[#FBF5E6] p-2 text-[#4B2E1E] hover:border-[#B46233] hover:text-[#B46233]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5 border-t border-[#DECDB6]/60 pt-3 font-sans text-xs text-[#4B2E1E]">
                    {s.contactPerson && (
                      <p className="flex items-center gap-2">
                        <User className="h-3.5 w-3.5 text-[#967865]" />
                        {s.contactPerson}
                      </p>
                    )}
                    <p className="flex items-center gap-2 font-mono">
                      <Phone className="h-3.5 w-3.5 text-[#967865]" />
                      {s.phone}
                    </p>
                    {s.email && (
                      <p className="flex items-center gap-2">
                        <Mail className="h-3.5 w-3.5 text-[#967865]" />
                        {s.email}
                      </p>
                    )}
                    {s.address && (
                      <p className="flex items-start gap-2 text-[#755746]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#967865]" />
                        <span>{s.address}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#DECDB6]/60 pt-3 font-mono text-[11px] text-[#755746]">
                  <span>{s.productCount} Linked SKU(s)</span>
                  <span>{s.purchaseCount} Purchase Order(s)</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setModalOpen(false)}
          ariaLabel={editingSupplier ? `Edit ${editingSupplier.name}` : 'Add New Supplier'}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                  Vendor Directory
                </p>
                <h3 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                  {editingSupplier ? `Edit ${editingSupplier.name}` : 'Add New Supplier'}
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

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Supplier Display Name *
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Deccan Dairy Collective"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Legal Company Name *
                </label>
                <input
                  required
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder="Deccan Agro Foods Pvt Ltd"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Contact Person
                </label>
                <input
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  placeholder="Ramesh Rao"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Phone Number *
                </label>
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91 98480 00000"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="orders@supplier.in"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  GSTIN
                </label>
                <input
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                  placeholder="36AAAAA0000A1Z5"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Address
                </label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Kukatpally Industrial Estate, Hyderabad"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Delivery Notes
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Morning milk & seasonal pulp drop at 6:00 AM"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="flex cursor-pointer items-center gap-2 font-sans text-xs text-[#24160E]">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="h-4 w-4 rounded border-[#CBB497] text-[#B46233]"
                  />
                  Active Supplier (available in product &amp; purchase dropdowns)
                </label>
              </div>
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
                disabled={saving}
                className="rounded-full bg-[#24160E] px-5 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingSupplier ? 'Save Changes' : 'Create Supplier'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
