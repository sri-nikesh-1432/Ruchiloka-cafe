'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  Calendar,
  Copy,
  Edit3,
  ExternalLink,
  MapPin,
  Plus,
  TicketCheck,
  Upload,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import type { WorkshopDto, WorkshopIntegrationStatusDto, WorkshopStatus } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';

interface WorkshopFormState {
  title: string;
  slug: string;
  branchId: string;
  shortDescription: string;
  fullDescription: string;
  bannerImageUrl: string;
  workshopDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  feeInr: string;
  capacity: string;
  reservePendingSeats: boolean;
  termsAndConditions: string;
  googleFormUrl: string;
  googleSheetId: string;
  isFeatured: boolean;
  status: WorkshopStatus;
}

const EMPTY_FORM: WorkshopFormState = {
  title: '',
  slug: '',
  branchId: '',
  shortDescription: '',
  fullDescription: '',
  bannerImageUrl: '',
  workshopDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
  startTime: '10:00',
  endTime: '12:30',
  venue: 'Ruchiloka Courtyard Studio',
  feeInr: '499',
  capacity: '20',
  reservePendingSeats: false,
  termsAndConditions: 'Registrations are confirmed only after payment screenshot verification.',
  googleFormUrl: '',
  googleSheetId: '',
  isFeatured: true,
  status: 'PUBLISHED',
};

export default function AdminWorkshopsPage() {
  const { user, pushToast, branches, effectiveBranchId, activeBranchScope } = useApp();
  const canManage = canUser(user, 'workshops.manage');
  const canReview = canUser(user, 'workshops.registrations.review');

  const [workshops, setWorkshops] = useState<WorkshopDto[]>([]);
  const [integration, setIntegration] = useState<WorkshopIntegrationStatusDto | null>(null);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WorkshopDto | null>(null);
  const [form, setForm] = useState<WorkshopFormState>(EMPTY_FORM);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [wsList, intStatus] = await Promise.all([
        api.adminWorkshops.list(effectiveBranchId),
        api.adminWorkshops.integrationStatus().catch(() => null),
      ]);
      setWorkshops(wsList);
      setIntegration(intStatus);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load workshops',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    const defaultBranchId =
      effectiveBranchId ??
      (user?.staff?.isSuperAdmin && activeBranchScope === 'ALL'
        ? branches[0]?.id ?? ''
        : user?.staff?.branchId ?? '');
    setForm({
      ...EMPTY_FORM,
      branchId: defaultBranchId,
    });
    setModalOpen(true);
  };

  const openEdit = (ws: WorkshopDto) => {
    setEditing(ws);
    setForm({
      title: ws.title,
      slug: ws.slug,
      branchId: ws.branchId ?? branches[0]?.id ?? '',
      shortDescription: ws.shortDescription,
      fullDescription: ws.fullDescription,
      bannerImageUrl: ws.bannerImageUrl || '',
      workshopDate: ws.workshopDate,
      startTime: ws.startTime,
      endTime: ws.endTime,
      venue: ws.venue,
      feeInr: String(ws.feeInr),
      capacity: String(ws.capacity),
      reservePendingSeats: ws.reservePendingSeats,
      termsAndConditions: ws.termsAndConditions || '',
      googleFormUrl: ws.googleFormUrl || '',
      googleSheetId: ws.googleSheetId || '',
      isFeatured: ws.isFeatured,
      status: ws.status,
    });
    setModalOpen(true);
  };

  const handleBannerUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingBanner(true);
    try {
      const res = await api.adminWorkshops.uploadBanner(file);
      setForm((prev) => ({ ...prev, bannerImageUrl: res.imageUrl }));
      pushToast({ title: 'Workshop banner uploaded', tone: 'accent' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Banner upload failed',
        tone: 'error',
      });
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
        branchId: form.branchId || undefined,
        shortDescription: form.shortDescription.trim(),
        fullDescription: form.fullDescription.trim(),
        bannerImageUrl: form.bannerImageUrl.trim() || null,
        workshopDate: form.workshopDate,
        startTime: form.startTime,
        endTime: form.endTime,
        venue: form.venue.trim(),
        feeInr: Number(form.feeInr || 0),
        capacity: Number(form.capacity || 20),
        reservePendingSeats: form.reservePendingSeats,
        termsAndConditions: form.termsAndConditions.trim() || null,
        googleFormUrl: form.googleFormUrl.trim() || null,
        googleSheetId: form.googleSheetId.trim() || null,
        isFeatured: form.isFeatured,
        status: form.status,
      };
      if (editing) {
        await api.adminWorkshops.update(editing.id, payload);
        pushToast({ title: `Updated "${payload.title}"`, tone: 'accent' });
      } else {
        await api.adminWorkshops.create(payload);
        pushToast({ title: `Created workshop "${payload.title}"`, tone: 'accent' });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to save workshop',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCancelWorkshop = async (ws: WorkshopDto) => {
    const reason = window.prompt(
      `Cancel workshop "${ws.title}"? All active entry passes will be revoked immediately. Enter cancellation note:`,
      'Cancelled due to schedule update'
    );
    if (reason === null) return;
    try {
      const res = await api.adminWorkshops.cancel(ws.id, reason);
      pushToast({
        title: `Workshop cancelled (${res.revokedPassesCount} passes revoked)`,
        tone: 'accent',
      });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Cancel failed', tone: 'error' });
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      pushToast({ title: `${label} copied`, tone: 'accent' });
    } catch {
      pushToast({ title: 'Copy failed', tone: 'info' });
    }
  };

  return (
    <AdminShell
      title="Workshops & Community Sessions"
      subtitle="Publish café workshops per branch, connect Google Forms registration links, track live seat capacity, and review attendee passes."
      requiredPermission="workshops.view"
      breadcrumbs={[{ label: 'Workshops' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canReview && (
            <Link
              href="/admin/workshops/registrations"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac"
            >
              <TicketCheck className="h-3.5 w-3.5 text-cognac" />
              <span>Review Registrations</span>
            </Link>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Workshop</span>
            </button>
          )}
        </div>
      }
    >
      {/* Google Forms Webhook & Provider Status Strip */}
      {integration && (
        <div className="rounded-3xl glass-panel p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Webhook className="h-4 w-4 text-cognac" />
              <h2 className="font-serif text-lg font-semibold text-dark-brown">
                Google Forms &amp; Pass Notification Setup
              </h2>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
              <span
                className={`rounded-full px-3 py-1 ${
                  integration.googleFormsWebhookSecretConfigured
                    ? 'bg-[#E8F2EA] text-[#2B5838]'
                    : 'bg-[#FAF0DF] text-[#8E5316]'
                }`}
              >
                Webhook Secret:{' '}
                {integration.googleFormsWebhookSecretConfigured ? 'Configured' : 'Set GOOGLE_FORMS_WEBHOOK_SECRET'}
              </span>
              <span
                className={`rounded-full px-3 py-1 ${
                  integration.emailProviderConfigured
                    ? 'bg-[#E8F2EA] text-[#2B5838]'
                    : 'bg-[#FAF0DF] text-[#8E5316]'
                }`}
              >
                Email: {integration.emailProviderName || 'Not configured'}
              </span>
              <span
                className={`rounded-full px-3 py-1 ${
                  integration.whatsappCloudApiConfigured
                    ? 'bg-[#E8F2EA] text-[#2B5838]'
                    : 'bg-[#FAF0DF] text-[#8E5316]'
                }`}
              >
                WhatsApp Cloud API:{' '}
                {integration.whatsappCloudApiConfigured ? 'Connected' : 'Manual Share Fallback'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DECDB6]/70 bg-white/80 px-4 py-2.5 text-xs">
            <div className="min-w-0">
              <span className="font-semibold text-coffee">Webhook Endpoint: </span>
              <code className="font-mono text-dark-brown break-all">
                {integration.googleFormsWebhookUrl}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void copyText(integration.googleFormsWebhookUrl, 'Webhook URL')}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-3 py-1 text-[11px] font-semibold text-dark-brown hover:border-cognac"
            >
              <Copy className="h-3 w-3" />
              <span>Copy URL</span>
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-3xl glass-panel p-12 text-center text-sm text-coffee-muted">
          Loading workshops…
        </div>
      ) : workshops.length === 0 ? (
        <div className="rounded-3xl glass-panel p-12 text-center space-y-3">
          <Calendar className="mx-auto h-10 w-10 text-cognac" />
          <h3 className="font-serif text-xl font-semibold text-dark-brown">No workshops created yet</h3>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream"
            >
              Create First Workshop
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {workshops.map((ws) => (
            <div key={ws.id} className="rounded-3xl glass-panel overflow-hidden flex flex-col">
              {ws.bannerImageUrl && (
                <div className="h-40 w-full bg-beige-soft overflow-hidden border-b border-[#DECDB6]/60">
                  <img src={ws.bannerImageUrl} alt={ws.title} className="h-full w-full object-cover" />
                </div>
              )}
              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-[#FBF5E6] border border-[#DECDB6] px-2.5 py-0.5 text-[10px] font-semibold text-cognac">
                      {ws.branchName || 'Ruchiloka Café'}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        ws.status === 'PUBLISHED'
                          ? 'bg-[#E8F2EA] text-[#2B5838]'
                          : ws.status === 'CANCELLED'
                            ? 'bg-[#FDE2DF] text-[#A82419]'
                            : 'bg-[#FAF0DF] text-[#8E5316]'
                      }`}
                    >
                      {ws.status}
                    </span>
                  </div>

                  <h3 className="font-serif text-xl font-semibold text-dark-brown">{ws.title}</h3>
                  <p className="text-xs text-coffee-muted line-clamp-2">{ws.shortDescription}</p>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-coffee">
                    <p className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-cognac" />
                      <span>
                        {ws.workshopDate} · {ws.startTime}–{ws.endTime}
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-cognac" />
                      <span>
                        {ws.approvedCount}/{ws.capacity} approved ({ws.pendingCount} pending)
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5 col-span-2">
                      <MapPin className="h-3.5 w-3.5 text-cognac shrink-0" />
                      <span className="truncate">{ws.venue}</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DECDB6]/70 pt-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-dark-brown">
                      {ws.feeInr > 0 ? `₹${ws.feeInr}` : 'Free'}
                    </span>
                    {ws.googleFormUrl && (
                      <a
                        href={ws.googleFormUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-cognac hover:underline"
                      >
                        <span>Google Form</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canReview && (
                      <Link
                        href={`/admin/workshops/registrations?workshopId=${encodeURIComponent(ws.id)}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[#FBF5E6] border border-[#DECDB6] px-3 py-1.5 text-[11px] font-semibold text-dark-brown hover:border-cognac"
                      >
                        <TicketCheck className="h-3 w-3 text-cognac" />
                        <span>Registrations</span>
                      </Link>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openEdit(ws)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-white px-3 py-1.5 text-[11px] font-semibold text-coffee hover:border-cognac"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                    {canManage && ws.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => void handleCancelWorkshop(ws)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#F3B7B1] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#A82419] hover:bg-[#FDE2DF]"
                      >
                        <Ban className="h-3 w-3" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setModalOpen(false)}
          ariaLabel={editing ? 'Edit Workshop' : 'Create Workshop'}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <h3 className="font-serif text-xl font-semibold text-dark-brown">
                {editing ? `Edit "${editing.title}"` : 'Create New Workshop'}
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
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-coffee">Workshop Title *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Sunday Filter Coffee Brewing & Latte Art"
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Branch *</label>
                <select
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                  disabled={!user?.staff?.isSuperAdmin}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown disabled:opacity-70"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as WorkshopStatus })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                >
                  <option value="DRAFT">Draft (Hidden from Public)</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="REGISTRATION_CLOSED">Registrations Closed</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Date *</label>
                <input
                  required
                  type="date"
                  value={form.workshopDate}
                  onChange={(e) => setForm({ ...form, workshopDate: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Start Time *</label>
                <input
                  required
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">End Time *</label>
                <input
                  required
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs font-medium text-coffee">Fee (₹ INR) *</label>
                <input
                  required
                  type="number"
                  min={0}
                  value={form.feeInr}
                  onChange={(e) => setForm({ ...form, feeInr: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs font-medium text-coffee">Seat Capacity *</label>
                <input
                  required
                  type="number"
                  min={1}
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs font-medium text-coffee">Venue *</label>
                <input
                  required
                  value={form.venue}
                  onChange={(e) => setForm({ ...form, venue: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Short Summary (for card) *</label>
              <input
                required
                minLength={10}
                value={form.shortDescription}
                onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Full Description *</label>
              <textarea
                required
                minLength={20}
                rows={3}
                value={form.fullDescription}
                onChange={(e) => setForm({ ...form, fullDescription: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">
                Google Form Registration URL (external signup form)
              </label>
              <input
                type="url"
                value={form.googleFormUrl}
                onChange={(e) => setForm({ ...form, googleFormUrl: e.target.value })}
                placeholder="https://docs.google.com/forms/..."
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Banner Image</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={form.bannerImageUrl}
                  onChange={(e) => setForm({ ...form, bannerImageUrl: e.target.value })}
                  placeholder="Upload image or paste URL..."
                  className="flex-1 rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DECDB6] bg-[#FBF5E6] px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac">
                  <Upload className="h-3.5 w-3.5 text-cognac" />
                  <span>{uploadingBanner ? 'Uploading…' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleBannerUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Terms &amp; Conditions</label>
              <textarea
                rows={2}
                value={form.termsAndConditions}
                onChange={(e) => setForm({ ...form, termsAndConditions: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-medium text-dark-brown">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isFeatured}
                  onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                />
                <span>Feature on Homepage</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.reservePendingSeats}
                  onChange={(e) => setForm({ ...form, reservePendingSeats: e.target.checked })}
                />
                <span>Hold seats during pending proof review</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#DECDB6]/70 pt-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingBanner}
                className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-60"
              >
                {saving ? 'Saving…' : editing ? 'Save Changes' : 'Publish Workshop'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
