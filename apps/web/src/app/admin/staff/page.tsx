'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Mail,
  RefreshCw,
  Shield,
  Sliders,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  PermissionKey,
  RoleDto,
  StaffInvitationDto,
  StaffMemberDto,
  StaffPermissionOverrideDto,
  StaffStatus,
} from '@ruchiloka/shared';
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

export default function StaffManagementPage() {
  const { user, pushToast, branches, effectiveBranchId, activeBranchScope } = useApp();
  const isSuperAdmin = Boolean(user?.staff?.isSuperAdmin);
  const canInvite = canUser(user, 'staff.invite');
  const canManage = canUser(user, 'staff.edit');
  const canRevoke = canUser(user, 'staff.suspend');

  const [staff, setStaff] = useState<StaffMemberDto[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitationDto[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [permissionsCatalog, setPermissionsCatalog] = useState<PermissionItemMeta[]>([]);
  const [loading, setLoading] = useState(true);

  const [generatedInviteBanner, setGeneratedInviteBanner] = useState<{
    email: string;
    url: string;
    emailSent: boolean;
  } | null>(null);

  // Invite modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRoleId, setInviteRoleId] = useState('');
  const [inviteBranchId, setInviteBranchId] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteDept, setInviteDept] = useState('');
  const [inviteNotes, setInviteNotes] = useState('');
  const [inviteOverrides, setInviteOverrides] = useState<Record<string, 'ALLOW' | 'DENY'>>({});
  const [inviteSendEmail, setInviteSendEmail] = useState(true);
  const [inviting, setInviting] = useState(false);

  // Override editor drawer for existing staff member
  const [editingMember, setEditingMember] = useState<StaffMemberDto | null>(null);
  const [memberRoleId, setMemberRoleId] = useState('');
  const [memberBranchId, setMemberBranchId] = useState('');
  const [memberDept, setMemberDept] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberOverrides, setMemberOverrides] = useState<Record<string, 'ALLOW' | 'DENY'>>({});
  const [savingMember, setSavingMember] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [staffRes, rolesRes, permsRes] = await Promise.all([
        api.staff.list(effectiveBranchId),
        api.staff.listRoles(),
        api.staff.listPermissions(),
      ]);
      setStaff(staffRes.staff);
      setInvitations(staffRes.invitations);
      setRoles(rolesRes);
      setPermissionsCatalog(permsRes);
      if (rolesRes.length > 0 && !inviteRoleId) {
        const defaultRole =
          rolesRes.find((r) => r.slug === 'inventory_staff') ||
          rolesRes.find((r) => !r.isSuperAdmin) ||
          rolesRes[0];
        setInviteRoleId(defaultRole.id);
      }
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load team directory', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [inviteRoleId, effectiveBranchId, pushToast]);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveBranchId]);

  useEffect(() => {
    if (!inviteBranchId) {
      setInviteBranchId(
        effectiveBranchId ??
          (isSuperAdmin && activeBranchScope === 'ALL' ? branches[0]?.id ?? '' : user?.staff?.branchId ?? '')
      );
    }
  }, [inviteBranchId, effectiveBranchId, isSuperAdmin, activeBranchScope, branches, user?.staff?.branchId]);

  const permissionsByModule = permissionsCatalog.reduce<Record<string, PermissionItemMeta[]>>(
    (acc, perm) => {
      if (!acc[perm.module]) acc[perm.module] = [];
      acc[perm.module].push(perm);
      return acc;
    },
    {}
  );

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      pushToast({ title: 'Invitation link copied to clipboard.', tone: 'accent' });
    } catch {
      pushToast({ title: 'Copy manually from the banner below.', tone: 'info' });
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      const customOverrides: StaffPermissionOverrideDto[] = Object.entries(inviteOverrides).map(
        ([permissionKey, effect]) => ({
          permissionKey: permissionKey as PermissionKey,
          effect,
        })
      );

      const resolvedInviteBranchId = isSuperAdmin
        ? inviteBranchId || effectiveBranchId || branches[0]?.id || null
        : undefined;

      const res = await api.staff.invite({
        fullName: inviteName.trim(),
        email: inviteEmail.trim(),
        roleId: inviteRoleId,
        branchId: resolvedInviteBranchId,
        phone: invitePhone.trim() || undefined,
        department: inviteDept.trim() || undefined,
        notes: inviteNotes.trim() || undefined,
        sendEmail: inviteSendEmail,
        customOverrides,
      });

      const link = res.fallbackAcceptUrl || res.invitation.acceptUrl;
      if (link) {
        setGeneratedInviteBanner({
          email: res.invitation.email,
          url: link,
          emailSent: res.emailSent,
        });
      }

      pushToast({ title: res.emailSent
          ? `Invitation email dispatched to ${res.invitation.email}.`
          : `Invitation created for ${res.invitation.email}. Copy the onboarding link above.`, tone: 'accent' });

      setInviteOpen(false);
      setInviteName('');
      setInviteEmail('');
      setInvitePhone('');
      setInviteDept('');
      setInviteNotes('');
      setInviteOverrides({});
      setInviteSendEmail(true);
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to send invitation', tone: 'error' });
    } finally {
      setInviting(false);
    }
  };

  const openEditDrawer = (member: StaffMemberDto) => {
    setEditingMember(member);
    setMemberRoleId(member.roleId);
    setMemberBranchId(member.branchId || '');
    setMemberDept(member.department || '');
    setMemberPhone(member.phone || '');
    const map: Record<string, 'ALLOW' | 'DENY'> = {};
    for (const ov of member.overrides) {
      map[ov.permissionKey] = ov.effect;
    }
    setMemberOverrides(map);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setSavingMember(true);
    try {
      const customOverrides: StaffPermissionOverrideDto[] = Object.entries(memberOverrides).map(
        ([permissionKey, effect]) => ({
          permissionKey: permissionKey as PermissionKey,
          effect,
        })
      );

      await api.staff.update(editingMember.id, {
        roleId: editingMember.isSuperAdmin ? undefined : memberRoleId,
        ...(isSuperAdmin && !editingMember.isSuperAdmin
          ? { branchId: memberBranchId || null }
          : {}),
        department: memberDept.trim() || null,
        phone: memberPhone.trim() || null,
        customOverrides: editingMember.isSuperAdmin ? undefined : customOverrides,
      });

      pushToast({ title: `Updated access profile for ${editingMember.fullName}.`, tone: 'accent' });
      setEditingMember(null);
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to update team member', tone: 'error' });
    } finally {
      setSavingMember(false);
    }
  };

  const handleStatusChange = async (member: StaffMemberDto, nextStatus: StaffStatus) => {
    if (
      !window.confirm(
        `Change ${member.fullName} (${member.email}) status to ${nextStatus}? Active sessions will be blocked immediately if suspended or revoked.`
      )
    ) {
      return;
    }
    try {
      await api.staff.update(member.id, { status: nextStatus });
      pushToast({ title: `${member.fullName} is now ${nextStatus}.`, tone: 'accent' });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Status update failed', tone: 'error' });
    }
  };

  const handleResendInvite = async (inv: StaffInvitationDto) => {
    try {
      const res = await api.staff.resendInvite(inv.id);
      const link = res.fallbackAcceptUrl || res.invitation.acceptUrl;
      if (link) {
        setGeneratedInviteBanner({
          email: inv.email,
          url: link,
          emailSent: res.emailSent,
        });
      }
      pushToast({ title: `Invitation refreshed for ${inv.email}.`, tone: 'accent' });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to resend invitation', tone: 'error' });
    }
  };

  const handleCancelInvite = async (inv: StaffInvitationDto) => {
    try {
      await api.staff.cancelInvite(inv.id);
      pushToast({ title: `Cancelled invitation for ${inv.email}.`, tone: 'info' });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to cancel invitation', tone: 'error' });
    }
  };

  return (
    <AdminShell
      title="Team Members & Staff Invitations"
      subtitle="Invite Ruchiloka staff by email, assign predefined or custom roles, apply individual permission overrides, or suspend access immediately."
      breadcrumbs={[{ label: 'Staff & Access' }]}
      requiredAnyPermissions={['staff.view', 'staff.invite', 'staff.edit', 'staff.suspend']}
      actions={
        canInvite ? (
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#24160E] px-4 py-2 font-sans text-xs font-medium uppercase tracking-wider text-[#FBF5E6] hover:bg-[#B46233]"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Invite Team Member
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {generatedInviteBanner && (
          <div className="rounded-xl border border-[#B7CEBD] bg-[#E7EFE9] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#2F5839]">
                  {generatedInviteBanner.emailSent
                    ? 'Invitation Email Sent · Direct Onboarding Link Ready'
                    : 'Direct Onboarding Link Ready (Copy & Share)'}
                </p>
                <p className="font-sans text-xs text-[#24160E]">
                  Single-use onboarding link for <strong>{generatedInviteBanner.email}</strong>:
                </p>
                <p className="break-all font-mono text-[11px] text-[#2F5839]">
                  {generatedInviteBanner.url}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl(generatedInviteBanner.url)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2F5839] px-4 py-2 font-sans text-xs font-medium text-[#FEFBF3] hover:bg-[#24160E]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratedInviteBanner(null)}
                  className="rounded-full p-1.5 text-[#2F5839] hover:bg-[#B7CEBD]/50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Active & Suspended Staff Directory */}
        <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#B46233]" />
              <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                Staff Directory ({staff.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 font-sans text-xs text-[#755746] hover:text-[#B46233]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center font-sans text-xs text-[#755746]">
              Loading team access records...
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#DECDB6]">
              <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  <tr>
                    <th className="px-3.5 py-2.5">Team Member</th>
                    <th className="px-3.5 py-2.5">Assigned Role</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5">Permissions</th>
                    <th className="px-3.5 py-2.5">Last Sign In</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/50 font-sans text-xs">
                  {staff.map((m) => (
                    <tr key={m.id} className="hover:bg-[#FBF5E6]/60">
                      <td className="px-3.5 py-3">
                        <div className="font-medium text-[#24160E]">{m.fullName}</div>
                        <div className="font-mono text-[11px] text-[#755746]">{m.email}</div>
                        {m.department && (
                          <div className="text-[11px] text-[#B46233]">{m.department}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            m.isSuperAdmin
                              ? 'border-[#B46233] bg-[#E9CDBE]/60 text-[#24160E]'
                              : 'border-[#DECDB6] bg-[#FBF5E6] text-[#4B2E1E]'
                          }`}
                        >
                          {m.isSuperAdmin && <Shield className="h-3 w-3 text-[#B46233]" />}
                          {m.roleName}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            m.status === 'ACTIVE'
                              ? 'border-[#B7CEBD] bg-[#E7EFE9] text-[#2F5839]'
                              : m.status === 'SUSPENDED'
                                ? 'border-[#DFBE8C] bg-[#FAF0DF] text-[#8E5316]'
                                : 'border-[#D99D94] bg-[#F4DFDC] text-[#7D2218]'
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 font-mono text-[11px] text-[#4B2E1E]">
                        <div>{m.effectivePermissions.length} granted</div>
                        {m.overrides.length > 0 && (
                          <div className="text-[10px] text-[#B46233]">
                            {m.overrides.length} custom override(s)
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[11px] text-[#755746]">
                        {m.lastLoginAt
                          ? new Date(m.lastLoginAt).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })
                          : 'Never'}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {canManage && !m.isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => openEditDrawer(m)}
                              className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-1 font-sans text-[11px] font-medium text-[#24160E] hover:border-[#B46233]"
                            >
                              <Sliders className="h-3 w-3" />
                              Role &amp; Overrides
                            </button>
                          )}
                          {canRevoke && !m.isSuperAdmin && m.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(m, 'SUSPENDED')}
                              className="rounded-full border border-[#DFBE8C] bg-[#FAF0DF] px-2.5 py-1 font-sans text-[11px] font-medium text-[#8E5316]"
                            >
                              Suspend
                            </button>
                          )}
                          {canRevoke && !m.isSuperAdmin && m.status !== 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(m, 'ACTIVE')}
                              className="rounded-full border border-[#B7CEBD] bg-[#E7EFE9] px-2.5 py-1 font-sans text-[11px] font-medium text-[#2F5839]"
                            >
                              Reactivate
                            </button>
                          )}
                          {canRevoke && !m.isSuperAdmin && m.status !== 'REVOKED' && (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(m, 'REVOKED')}
                              className="rounded-full border border-[#D99D94] bg-[#F4DFDC] px-2.5 py-1 font-sans text-[11px] font-medium text-[#7D2218]"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Invitations Table */}
        <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <Mail className="h-4 w-4 text-[#B46233]" />
            <h2 className="font-serif text-xl font-semibold text-[#24160E]">
              Staff Invitations ({invitations.length})
            </h2>
          </div>

          {invitations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DECDB6] bg-[#FBF5E6]/50 py-8 text-center font-sans text-xs text-[#755746]">
              No pending or past invitations yet. Click &ldquo;Invite Team Member&rdquo; above to
              onboard employees securely.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#DECDB6]">
              <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  <tr>
                    <th className="px-3.5 py-2.5">Invitee</th>
                    <th className="px-3.5 py-2.5">Assigned Role</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5">Expires</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/50 font-sans text-xs">
                  {invitations.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#FBF5E6]/60">
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium text-[#24160E]">{inv.fullName}</div>
                        <div className="font-mono text-[11px] text-[#755746]">{inv.email}</div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-medium text-[#4B2E1E]">{inv.roleName}</span>
                        {inv.customOverrides.length > 0 && (
                          <div className="font-mono text-[10px] text-[#B46233]">
                            +{inv.customOverrides.length} override(s)
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {inv.status === 'ACCEPTED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#B7CEBD] bg-[#E7EFE9] px-2 py-0.5 font-mono text-[10px] text-[#2F5839]">
                            <CheckCircle2 className="h-3 w-3" /> Accepted
                          </span>
                        ) : inv.status === 'CANCELLED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-[#F1E6D2] px-2 py-0.5 font-mono text-[10px] text-[#755746]">
                            <XCircle className="h-3 w-3" /> Cancelled
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full border border-[#DFBE8C] bg-[#FAF0DF] px-2 py-0.5 font-mono text-[10px] text-[#8E5316]">
                            {inv.status}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-[#755746]">
                        {new Date(inv.expiresAt).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {inv.status === 'PENDING' && canInvite && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleResendInvite(inv)}
                              className="rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-1 font-sans text-[11px] font-medium text-[#24160E] hover:border-[#B46233]"
                            >
                              Resend / Copy Link
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCancelInvite(inv)}
                              className="rounded-full border border-[#D99D94] px-2.5 py-1 font-sans text-[11px] font-medium text-[#7D2218]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Invite Modal */}
      {inviteOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setInviteOpen(false)}
          ariaLabel="Invite Team Member"
        >
          <form
            onSubmit={(e) => void handleInviteSubmit(e)}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-[#DECDB6]/70 pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                  Employee Onboarding
                </p>
                <h3 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                  Invite Team Member
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="rounded-full p-1 text-[#755746] hover:bg-[#F1E6D2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Full Name *
                </label>
                <input
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Ananya Sharma"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Employee Email *
                </label>
                <input
                  required
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="employee@example.com"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Assign Role *
                </label>
                <select
                  required
                  value={inviteRoleId}
                  onChange={(e) => setInviteRoleId(e.target.value)}
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                >
                  {roles
                    .filter((r) => isSuperAdmin || !r.isSuperAdmin)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.permissions.length} permissions)
                      </option>
                    ))}
                </select>
              </div>
              {isSuperAdmin && (
                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                    Assigned Branch *
                  </label>
                  <select
                    value={inviteBranchId}
                    onChange={(e) => setInviteBranchId(e.target.value)}
                    className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Department / Station
                </label>
                <input
                  value={inviteDept}
                  onChange={(e) => setInviteDept(e.target.value)}
                  placeholder="Kitchen / Coffee Bar / Floor"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Phone (Optional)
                </label>
                <input
                  value={invitePhone}
                  onChange={(e) => setInvitePhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Internal Note
                </label>
                <input
                  value={inviteNotes}
                  onChange={(e) => setInviteNotes(e.target.value)}
                  placeholder="Morning tiffin counter supervisor"
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
            </div>

            <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#DECDB6] bg-[#FBF5E6]/60 px-3.5 py-2.5">
              <input
                type="checkbox"
                checked={inviteSendEmail}
                onChange={(e) => setInviteSendEmail(e.target.checked)}
                className="h-4 w-4 rounded border-[#DECDB6] accent-[#24160E]"
              />
              <span className="font-sans text-xs text-[#24160E]">
                Send invitation email automatically (uncheck to generate a one-time onboarding link manually)
              </span>
            </label>

            {/* Optional Per-Employee Permission Overrides during invite */}
            <details className="mt-4 rounded-lg border border-[#DECDB6] bg-[#FBF5E6]/70 p-3.5">
              <summary className="cursor-pointer font-sans text-xs font-semibold text-[#24160E]">
                Customize Individual Permissions (Optional Overrides)
              </summary>
              <div className="mt-3 space-y-3">
                {Object.entries(permissionsByModule).map(([moduleName, perms]) => (
                  <div key={moduleName}>
                    <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B46233]">
                      {moduleName}
                    </p>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {perms.map((p) => {
                        const val = inviteOverrides[p.key] || 'INHERIT';
                        return (
                          <div
                            key={p.key}
                            className="flex items-center justify-between gap-2 rounded border border-[#DECDB6]/70 bg-[#FEFBF3] px-2.5 py-1.5"
                          >
                            <span className="truncate font-sans text-[11px] text-[#24160E]">
                              {p.label}
                            </span>
                            <select
                              value={val}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setInviteOverrides((prev) => {
                                  const copy = { ...prev };
                                  if (nextVal === 'INHERIT') delete copy[p.key];
                                  else copy[p.key] = nextVal as 'ALLOW' | 'DENY';
                                  return copy;
                                });
                              }}
                              className="rounded border border-[#DECDB6] bg-[#FBF5E6] px-1.5 py-0.5 font-mono text-[10px] text-[#24160E]"
                            >
                              <option value="INHERIT">Role Default</option>
                              <option value="ALLOW">+ Allow</option>
                              <option value="DENY">- Deny</option>
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </details>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#DECDB6]/70 pt-4">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="rounded-full border border-[#DECDB6] px-4 py-2 font-sans text-xs font-medium text-[#4B2E1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={inviting}
                className="rounded-full bg-[#24160E] px-5 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
              >
                {inviting ? 'Sending Invitation...' : 'Create & Send Invitation'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}

      {/* Edit Role & Overrides Drawer/Modal */}
      {editingMember && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setEditingMember(null)}
          ariaLabel={`Customize Team Access for ${editingMember.fullName}`}
        >
          <form
            onSubmit={(e) => void handleSaveMember(e)}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-[#DECDB6]/70 pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#B46233]">
                  Customize Team Access
                </p>
                <h3 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                  {editingMember.fullName} ({editingMember.email})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="rounded-full p-1 text-[#755746] hover:bg-[#F1E6D2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Role
                </label>
                <select
                  value={memberRoleId}
                  onChange={(e) => setMemberRoleId(e.target.value)}
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                >
                  {roles
                    .filter((r) => isSuperAdmin || !r.isSuperAdmin)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
              {isSuperAdmin && !editingMember.isSuperAdmin && (
                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                    Branch
                  </label>
                  <select
                    value={memberBranchId}
                    onChange={(e) => setMemberBranchId(e.target.value)}
                    className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Department
                </label>
                <input
                  value={memberDept}
                  onChange={(e) => setMemberDept(e.target.value)}
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-sans text-xs text-[#24160E]"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                  Phone
                </label>
                <input
                  value={memberPhone}
                  onChange={(e) => setMemberPhone(e.target.value)}
                  className="w-full rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 font-mono text-xs text-[#24160E]"
                />
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#755746]">
                Granular Per-Employee Permission Overrides
              </p>
              {Object.entries(permissionsByModule).map(([moduleName, perms]) => (
                <div key={moduleName}>
                  <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B46233]">
                    {moduleName}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {perms.map((p) => {
                      const val = memberOverrides[p.key] || 'INHERIT';
                      const selectedRole = roles.find((r) => r.id === memberRoleId);
                      const roleHas = selectedRole?.permissions.includes(p.key);
                      return (
                        <div
                          key={p.key}
                          className="flex items-center justify-between gap-2 rounded border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-sans text-[11px] font-medium text-[#24160E]">
                              {p.label}
                            </div>
                            <div className="font-mono text-[9px] text-[#755746]">
                              Role: {roleHas ? 'Allowed' : 'Denied'}
                            </div>
                          </div>
                          <select
                            value={val}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setMemberOverrides((prev) => {
                                const copy = { ...prev };
                                if (nextVal === 'INHERIT') delete copy[p.key];
                                else copy[p.key] = nextVal as 'ALLOW' | 'DENY';
                                return copy;
                              });
                            }}
                            className="rounded border border-[#DECDB6] bg-[#FEFBF3] px-1.5 py-1 font-mono text-[10px] text-[#24160E]"
                          >
                            <option value="INHERIT">Inherit</option>
                            <option value="ALLOW">+ Allow</option>
                            <option value="DENY">- Deny</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#DECDB6]/70 pt-4">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="rounded-full border border-[#DECDB6] px-4 py-2 font-sans text-xs font-medium text-[#4B2E1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMember}
                className="rounded-full bg-[#24160E] px-5 py-2 font-sans text-xs font-medium text-[#FBF5E6] hover:bg-[#B46233] disabled:opacity-50"
              >
                {savingMember ? 'Saving...' : 'Save Access Changes'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
