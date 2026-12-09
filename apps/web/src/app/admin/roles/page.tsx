'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Lock, Plus, Save, Shield, X } from 'lucide-react';
import type { PermissionKey, RoleDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';

interface PermissionItemMeta {
  id: string;
  key: PermissionKey;
  module: string;
  label: string;
  description: string;
}

export default function RolesPermissionsPage() {
  const { user, pushToast } = useApp();
  const canManageRoles = canUser(user, 'roles.manage');

  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [permissions, setPermissions] = useState<PermissionItemMeta[]>([]);
  const [loading, setLoading] = useState(true);

  const [draftPerms, setDraftPerms] = useState<Record<string, PermissionKey[]>>({});
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);

  // New custom role modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPerms, setNewPerms] = useState<PermissionKey[]>(['inventory.view']);
  const [creating, setCreating] = useState(false);

  const loadRolesMatrix = useCallback(async () => {
    setLoading(true);
    try {
      const [rolesList, permsList] = await Promise.all([
        api.staff.listRoles(),
        api.staff.listPermissions(),
      ]);
      setRoles(rolesList);
      setPermissions(permsList);
      const map: Record<string, PermissionKey[]> = {};
      for (const r of rolesList) {
        map[r.id] = [...r.permissions];
      }
      setDraftPerms(map);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load roles', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadRolesMatrix();
  }, [loadRolesMatrix]);

  const toggleRolePermission = (role: RoleDto, permKey: PermissionKey) => {
    if (!canManageRoles || role.isSuperAdmin) return;
    setDraftPerms((prev) => {
      const current = prev[role.id] || [];
      const next = current.includes(permKey)
        ? current.filter((k) => k !== permKey)
        : [...current, permKey];
      return { ...prev, [role.id]: next };
    });
  };

  const handleSaveRole = async (role: RoleDto) => {
    setSavingRoleId(role.id);
    try {
      await api.staff.updateRole(role.id, {
        permissions: draftPerms[role.id] || [],
      });
      pushToast({ title: `Saved permission matrix for "${role.name}".`, tone: 'accent' });
      await loadRolesMatrix();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to save role', tone: 'error' });
    } finally {
      setSavingRoleId(null);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPerms.length === 0) {
      pushToast({ title: 'Select at least one permission for the custom role.', tone: 'error' });
      return;
    }
    setCreating(true);
    try {
      await api.staff.createRole({
        name: newName.trim(),
        description: newDescription.trim() || undefined,
        permissions: newPerms,
      });
      pushToast({ title: `Created custom role "${newName.trim()}".`, tone: 'accent' });
      setCreateOpen(false);
      setNewName('');
      setNewDescription('');
      setNewPerms(['inventory.view']);
      await loadRolesMatrix();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to create custom role', tone: 'error' });
    } finally {
      setCreating(false);
    }
  };

  const groupedPermissions = permissions.reduce<Record<string, PermissionItemMeta[]>>(
    (acc, item) => {
      if (!acc[item.module]) acc[item.module] = [];
      acc[item.module].push(item);
      return acc;
    },
    {}
  );

  const isRoleDirty = (role: RoleDto) => {
    const draft = new Set(draftPerms[role.id] || []);
    const saved = new Set(role.permissions);
    if (draft.size !== saved.size) return true;
    for (const k of draft) {
      if (!saved.has(k)) return true;
    }
    return false;
  };

  return (
    <AdminShell
      title="Roles & Granular Permission Matrix"
      subtitle="Control exact backend and UI capabilities across Owner, Manager, Inventory Staff, Waiter, and custom Ruchiloka operational roles."
      breadcrumbs={[
        { label: 'Staff & Access', href: '/admin/staff' },
        { label: 'Roles & Permissions' },
      ]}
      requiredAnyPermissions={['roles.manage', 'roles.view']}
      actions={
        canManageRoles ? (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#24160E] px-4 py-2 font-sans text-xs font-medium uppercase tracking-wider text-[#FBF5E6] hover:bg-[#B46233]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Custom Role
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {/* Role Cards Summary */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {roles.map((role) => {
            const dirty = isRoleDirty(role);
            return (
              <div
                key={role.id}
                className="flex flex-col justify-between rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                      {role.isSuperAdmin
                        ? 'Super Admin'
                        : role.isSystem
                          ? 'Default Role'
                          : 'Custom Role'}
                    </span>
                    <span className="font-mono text-[10px] text-[#755746]">
                      {role.staffCount} staff
                    </span>
                  </div>
                  <h3 className="mt-1 flex items-center gap-1.5 font-serif text-lg font-semibold text-[#24160E]">
                    {role.isSuperAdmin && <Shield className="h-4 w-4 text-[#B46233]" />}
                    {role.name}
                  </h3>
                  <p className="mt-1 font-sans text-xs text-[#755746]">
                    {role.description || 'Operational Ruchiloka role.'}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#DECDB6]/60 pt-3">
                  <span className="font-mono text-[11px] text-[#4B2E1E]">
                    {(draftPerms[role.id] || role.permissions).length} / {permissions.length}{' '}
                    permissions
                  </span>
                  {dirty && canManageRoles && !role.isSuperAdmin && (
                    <button
                      type="button"
                      disabled={savingRoleId === role.id}
                      onClick={() => void handleSaveRole(role)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#3F6A4A] px-3 py-1 font-sans text-[11px] font-medium text-[#FEFBF3] hover:bg-[#2F5839]"
                    >
                      <Save className="h-3 w-3" />
                      {savingRoleId === role.id ? 'Saving...' : 'Save'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Full Permission Comparison Matrix */}
        {loading ? (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] py-12 text-center font-sans text-xs text-[#755746]">
            Loading RBAC capability matrix...
          </div>
        ) : (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-4 sm:p-6">
            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                  Permission Matrix Across Roles
                </h2>
                <p className="font-sans text-xs text-[#755746]">
                  Enforced simultaneously in Express API guards and PostgreSQL Row Level Security.
                </p>
              </div>
              {roles.some((r) => isRoleDirty(r) && !r.isSuperAdmin) && canManageRoles && (
                <div className="flex flex-wrap gap-2">
                  {roles
                    .filter((r) => isRoleDirty(r) && !r.isSuperAdmin)
                    .map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        disabled={savingRoleId === r.id}
                        onClick={() => void handleSaveRole(r)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#3F6A4A] px-4 py-1.5 font-sans text-xs font-medium text-[#FEFBF3] hover:bg-[#2F5839]"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save {r.name}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#DECDB6]">
              <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  <tr>
                    <th className="px-4 py-3">Capability / Permission Key</th>
                    {roles.map((r) => (
                      <th key={r.id} className="whitespace-nowrap px-3.5 py-3 text-center">
                        {r.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/50 font-sans text-xs">
                  {Object.entries(groupedPermissions).map(([moduleName, perms]) => (
                    <React.Fragment key={moduleName}>
                      <tr className="bg-[#FBF5E6]">
                        <td
                          colSpan={1 + roles.length}
                          className="px-4 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B46233]"
                        >
                          {moduleName}
                        </td>
                      </tr>
                      {perms.map((perm) => (
                        <tr key={perm.key} className="hover:bg-[#FBF5E6]/50">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-[#24160E]">{perm.label}</div>
                            <div className="font-mono text-[10px] text-[#755746]">{perm.key}</div>
                          </td>
                          {roles.map((role) => {
                            const checked =
                              role.isSuperAdmin ||
                              (draftPerms[role.id] || []).includes(perm.key);
                            return (
                              <td key={role.id} className="px-3.5 py-2.5 text-center">
                                {role.isSuperAdmin ? (
                                  <span
                                    title="Owner retains full authority permanently"
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#E9CDBE]/60 text-[#B46233]"
                                  >
                                    <Lock className="h-3.5 w-3.5" />
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canManageRoles}
                                    onClick={() => toggleRolePermission(role, perm.key)}
                                    aria-label={`Toggle ${perm.key} for ${role.name}`}
                                    className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
                                      checked
                                        ? 'border-[#3F6A4A] bg-[#3F6A4A] text-[#FEFBF3]'
                                        : 'border-[#DECDB6] bg-[#FBF5E6] text-transparent hover:border-[#B46233]'
                                    } disabled:cursor-default`}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create Custom Role Modal */}
      {createOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setCreateOpen(false)}
          ariaLabel="Create Custom Role"
        >
          <form
            onSubmit={(e) => void handleCreateCustomRole(e)}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-[#DECDB6]/70 pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                  Custom RBAC Role
                </p>
                <h3 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                  Create Custom Role
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-full p-1 text-[#755746] hover:bg-[#F1E6D2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Role Name *
                </label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Head Barista / Storekeeper"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Description
                </label>
                <input
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Manages coffee bean & dairy counts without financial visibility"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>

              <div>
                <label className="mb-2 block font-mono text-[10px] uppercase text-[#755746]">
                  Select Permissions ({newPerms.length} selected)
                </label>
                <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border border-[#DECDB6] bg-[#FBF5E6] p-3">
                  {permissions.map((perm) => {
                    const active = newPerms.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 hover:bg-[#FEFBF3]"
                      >
                        <span className="font-sans text-xs text-[#24160E]">{perm.label}</span>
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() =>
                            setNewPerms((prev) =>
                              active ? prev.filter((k) => k !== perm.key) : [...prev, perm.key]
                            )
                          }
                          className="h-4 w-4 rounded border-[#CBB497] text-[#B46233]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#DECDB6]/70 pt-4">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-full border border-[#DECDB6] px-4 py-2 font-sans text-xs font-medium text-[#4B2E1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-full bg-[#24160E] px-5 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
              >
                {creating ? 'Creating...' : 'Create Role'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
