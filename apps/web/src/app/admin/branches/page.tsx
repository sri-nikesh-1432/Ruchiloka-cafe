'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CheckCircle2, Edit3, MapPin, Package, Phone, Plus, Shield, Users, X } from 'lucide-react';
import type { BranchDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';

interface BranchFormState {
  name: string;
  shortName: string;
  slug: string;
  locationLabel: string;
  address: string;
  phone: string;
  email: string;
  isActive: boolean;
}

const EMPTY_FORM: BranchFormState = {
  name: '',
  shortName: '',
  slug: '',
  locationLabel: '',
  address: '',
  phone: '',
  email: '',
  isActive: true,
};

export default function AdminBranchesPage() {
  const { user, pushToast, refreshBranches, setActiveBranchScope } = useApp();
  const isSuperAdmin = Boolean(user?.staff?.isSuperAdmin);

  const [branches, setBranches] = useState<BranchDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchDto | null>(null);
  const [form, setForm] = useState<BranchFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadBranches = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.branches.listAdmin();
      setBranches(list);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load café branches',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (branch: BranchDto) => {
    setEditing(branch);
    setForm({
      name: branch.name,
      shortName: branch.shortName,
      slug: branch.slug,
      locationLabel: branch.locationLabel,
      address: branch.address,
      phone: branch.phone || '',
      email: branch.email || '',
      isActive: branch.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.branches.update(editing.id, {
          name: form.name.trim(),
          shortName: form.shortName.trim(),
          locationLabel: form.locationLabel.trim(),
          address: form.address.trim(),
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          isActive: form.isActive,
        });
        pushToast({ title: `Updated ${form.shortName || form.name}`, tone: 'accent' });
      } else {
        await api.branches.create({
          name: form.name.trim(),
          shortName: form.shortName.trim(),
          slug: form.slug.trim() || undefined,
          locationLabel: form.locationLabel.trim(),
          address: form.address.trim(),
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          isActive: form.isActive,
        });
        pushToast({ title: `Created branch ${form.shortName || form.name}`, tone: 'accent' });
      }
      setModalOpen(false);
      await Promise.all([loadBranches(), refreshBranches()]);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to save branch',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell
      title="Branches & Multi-Outlet Control"
      subtitle="Manage Ruchiloka Café branches (Kukatpally, Miyapur, and expansions). Inventory, staff, alerts, and workshops remain strictly isolated per branch."
      requiredAnyPermissions={['branches.view', 'branches.manage']}
      breadcrumbs={[{ label: 'Branches' }]}
      actions={
        isSuperAdmin ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Branch</span>
          </button>
        ) : undefined
      }
    >
      {!isSuperAdmin ? (
        <div className="rounded-3xl glass-panel p-10 text-center max-w-xl mx-auto">
          <Shield className="mx-auto h-10 w-10 text-cognac" />
          <h2 className="mt-4 font-serif text-2xl font-semibold text-dark-brown">
            Super Admin Restricted
          </h2>
          <p className="mt-2 text-sm text-coffee-muted">
            Only the Owner / Super Admin can view across multiple branches or create new branches.
          </p>
        </div>
      ) : loading ? (
        <div className="rounded-3xl glass-panel p-12 text-center text-sm text-coffee-muted">
          Loading café branches…
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {branches.map((branch) => (
            <div key={branch.id} className="rounded-3xl glass-panel p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-cognac" />
                    <span className="font-mono text-[11px] uppercase tracking-wider text-cognac font-semibold">
                      {branch.slug}
                    </span>
                    {branch.isDefault && (
                      <span className="rounded-full bg-[#E8F2EA] px-2 py-0.5 text-[10px] font-semibold text-[#2B5838]">
                        Flagship
                      </span>
                    )}
                    {!branch.isActive && (
                      <span className="rounded-full bg-[#FDE2DF] px-2 py-0.5 text-[10px] font-semibold text-[#A82419]">
                        Inactive
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 font-serif text-xl font-semibold text-dark-brown">
                    {branch.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => openEdit(branch)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-white px-3 py-1.5 text-xs font-semibold text-coffee hover:border-cognac"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
              </div>

              <div className="space-y-1.5 text-xs text-coffee-muted">
                <p className="flex items-start gap-2">
                  <MapPin className="h-3.5 w-3.5 text-cognac shrink-0 mt-0.5" />
                  <span>{branch.address}</span>
                </p>
                {branch.phone && (
                  <p className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 text-cognac shrink-0" />
                    <span>{branch.phone}</span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="rounded-2xl border border-[#DECDB6]/70 bg-white/75 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-coffee-muted">
                    <Package className="h-3.5 w-3.5 text-cognac" />
                    <span>Inventory Items</span>
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-dark-brown">
                    {branch.productCount ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#DECDB6]/70 bg-white/75 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-coffee-muted">
                    <Users className="h-3.5 w-3.5 text-cognac" />
                    <span>Assigned Staff</span>
                  </div>
                  <p className="mt-1 font-mono text-lg font-bold text-dark-brown">
                    {branch.staffCount ?? 0}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DECDB6]/60 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveBranchScope(branch.id);
                    pushToast({ title: `Workspace scoped to ${branch.shortName}`, tone: 'accent' });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF5E6] border border-[#DECDB6] px-3.5 py-1.5 text-xs font-semibold text-dark-brown hover:border-cognac"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-cognac" />
                  <span>Focus Workspace on {branch.shortName}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setModalOpen(false)}
          ariaLabel={editing ? 'Edit Branch' : 'Add Branch'}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="w-full max-w-lg rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <h3 className="font-serif text-xl font-semibold text-dark-brown">
                {editing ? `Edit ${editing.shortName}` : 'Add Café Branch'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full p-1 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Branch Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ruchiloka Café — Miyapur"
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Short Name *</label>
                <input
                  required
                  value={form.shortName}
                  onChange={(e) => setForm({ ...form, shortName: e.target.value })}
                  placeholder="Miyapur"
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
                />
              </div>
            </div>

            {!editing && (
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">URL Slug (optional)</label>
                <input
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  placeholder="miyapur"
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs text-dark-brown"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Location Label *</label>
              <input
                required
                value={form.locationLabel}
                onChange={(e) => setForm({ ...form, locationLabel: e.target.value })}
                placeholder="Miyapur Main Road, Hyderabad"
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Full Address *</label>
              <textarea
                required
                rows={2}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Phone</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-dark-brown">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="rounded border-[#DECDB6]"
              />
              <span>Branch Active</span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DECDB6]/70">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-60"
              >
                {saving ? 'Saving…' : editing ? 'Save Branch' : 'Create Branch'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
