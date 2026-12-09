'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Mail,
  MessageCircle,
  Plus,
  ShieldAlert,
  TicketCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { WorkshopDto, WorkshopRegistrationDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';

export default function AdminWorkshopRegistrationsPage() {
  const { user, pushToast, effectiveBranchId } = useApp();
  const canIssuePasses = canUser(user, 'workshops.passes.issue');

  const [workshops, setWorkshops] = useState<WorkshopDto[]>([]);
  const [registrations, setRegistrations] = useState<WorkshopRegistrationDto[]>([]);
  const [selectedWorkshopId, setSelectedWorkshopId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);

  // Manual registration modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    workshopId: '',
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    paymentMethod: 'UPI',
    paymentReference: '',
    notes: '',
  });
  const [submittingManual, setSubmittingManual] = useState(false);

  // CSV Import state
  const [importingCsv, setImportingCsv] = useState(false);

  // Proof & Review modals
  const [proofModalReg, setProofModalReg] = useState<WorkshopRegistrationDto | null>(null);
  const [approveModalReg, setApproveModalReg] = useState<WorkshopRegistrationDto | null>(null);
  const [proofVerifiedCheck, setProofVerifiedCheck] = useState(false);
  const [sendEmailCheck, setSendEmailCheck] = useState(true);
  const [sendWhatsappCheck, setSendWhatsappCheck] = useState(false);
  const [whatsappConsentCheck, setWhatsappConsentCheck] = useState(false);
  const [approveNotes, setApproveNotes] = useState('');
  const [approving, setApproving] = useState(false);

  const [rejectModalReg, setRejectModalReg] = useState<WorkshopRegistrationDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const wId = sp.get('workshopId');
    if (wId) setSelectedWorkshopId(wId);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [wsList, regList] = await Promise.all([
        api.adminWorkshops.list(effectiveBranchId),
        api.adminWorkshops.listRegistrations({
          branchId: effectiveBranchId,
          workshopId: selectedWorkshopId || undefined,
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
        }),
      ]);
      setWorkshops(wsList);
      setRegistrations(regList);
      setManualForm((prev) => ({
        ...prev,
        workshopId: prev.workshopId || selectedWorkshopId || wsList[0]?.id || '',
      }));
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load workshop registrations',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, selectedWorkshopId, statusFilter, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingManual(true);
    try {
      await api.adminWorkshops.createRegistration({
        ...manualForm,
        paymentReference: manualForm.paymentReference.trim() || null,
        notes: manualForm.notes.trim() || null,
      });
      pushToast({ title: 'Registration added cleanly', tone: 'accent' });
      setManualOpen(false);
      setManualForm((prev) => ({
        ...prev,
        customerName: '',
        customerEmail: '',
        customerPhone: '',
        paymentReference: '',
        notes: '',
      }));
      await loadData();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to create registration',
        tone: 'error',
      });
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleCsvImport = async (file: File | undefined) => {
    if (!file) return;
    const targetWorkshopId = selectedWorkshopId || workshops[0]?.id;
    if (!targetWorkshopId) {
      pushToast({ title: 'Select a workshop before importing responses.', tone: 'error' });
      return;
    }
    setImportingCsv(true);
    try {
      const res = await api.adminWorkshops.importCsv(targetWorkshopId, file);
      pushToast({
        title: `Imported ${res.imported} registration(s) (${res.skippedDuplicates} duplicates skipped)`,
        tone: 'accent',
      });
      await loadData();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'CSV/Excel import failed',
        tone: 'error',
      });
    } finally {
      setImportingCsv(false);
    }
  };

  const handleProofUpload = async (regId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const updated = await api.adminWorkshops.uploadProof(regId, file);
      setProofModalReg(updated);
      pushToast({ title: 'Private payment proof attached', tone: 'accent' });
      await loadData();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Proof upload failed',
        tone: 'error',
      });
    }
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveModalReg || !proofVerifiedCheck) return;
    setApproving(true);
    try {
      const res = await api.adminWorkshops.approveRegistration(approveModalReg.id, {
        proofVerified: true,
        notes: approveNotes.trim() || undefined,
        sendEmail: sendEmailCheck,
        sendWhatsapp: sendWhatsappCheck,
        whatsappConsent: whatsappConsentCheck,
      });
      const passCode = res.registration.pass?.passCode;
      pushToast({
        title: `Approved! Issued Pass ${passCode ?? ''}`,
        description: res.emailResult
          ? `Email: ${res.emailResult.status}${res.whatsappResult ? ` · WhatsApp: ${res.whatsappResult.status}` : ''}`
          : undefined,
        tone: 'accent',
      });
      setApproveModalReg(null);
      await loadData();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Approval failed',
        tone: 'error',
      });
    } finally {
      setApproving(false);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalReg || !rejectReason.trim()) return;
    setRejecting(true);
    try {
      await api.adminWorkshops.rejectRegistration(rejectModalReg.id, rejectReason.trim());
      pushToast({ title: 'Registration rejected cleanly', tone: 'accent' });
      setRejectModalReg(null);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Rejection failed', tone: 'error' });
    } finally {
      setRejecting(false);
    }
  };

  const handleDownloadPassPdf = async (passId: string, passCode: string) => {
    try {
      const res = await fetch(api.adminWorkshops.getPassPdfUrl(passId), {
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = `${passCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'PDF download failed', tone: 'error' });
    }
  };

  const handleResendEmail = async (passId: string) => {
    try {
      const res = await api.adminWorkshops.resendNotification(passId, 'EMAIL', false);
      pushToast({
        title: `Email dispatch status: ${res.status}`,
        description: res.error ?? undefined,
        tone: res.status === 'SENT' ? 'accent' : 'info',
      });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Resend failed', tone: 'error' });
    }
  };

  const handleRevokePass = async (passId: string) => {
    const reason = window.prompt('Revoke this workshop pass? Enter reason:');
    if (reason === null) return;
    try {
      await api.adminWorkshops.revokePass(passId, reason);
      pushToast({ title: 'Workshop pass revoked immediately', tone: 'accent' });
      await loadData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Revoke failed', tone: 'error' });
    }
  };

  const buildManualWhatsappUrl = (reg: WorkshopRegistrationDto): string => {
    const digits = reg.customerPhone.replace(/[^\d]/g, '');
    const phone = digits.length === 10 ? `91${digits}` : digits;
    const verifyLink =
      typeof window !== 'undefined' && reg.pass
        ? `${window.location.origin}/workshop-pass/verify/${encodeURIComponent(
            reg.pass.verificationToken
          )}`
        : '';
    const msg = `Hi ${reg.customerName}, your Ruchiloka Café Workshop Pass for "${reg.workshopTitle}" on ${reg.workshopDate} (${reg.workshopStartTime}) is confirmed! Pass Code: ${reg.pass?.passCode}. Digital Entry Pass: ${verifyLink}`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  };

  return (
    <AdminShell
      title="Workshop Registrations & Passes"
      subtitle="Verify Google Form or manual payments privately before issuing unique QR Workshop Passes."
      requiredPermission="workshops.registrations.review"
      breadcrumbs={[
        { label: 'Workshops', href: '/admin/workshops' },
        { label: 'Registrations' },
      ]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac">
            <FileSpreadsheet className="h-3.5 w-3.5 text-cognac" />
            <span>{importingCsv ? 'Importing…' : 'Import Google Sheets CSV/XLSX'}</span>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => void handleCsvImport(e.target.files?.[0])}
            />
          </label>
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Manual Registration</span>
          </button>
        </div>
      }
    >
      {/* Filters */}
      <div className="rounded-3xl glass-panel p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-coffee-muted">
            Workshop
          </label>
          <select
            value={selectedWorkshopId}
            onChange={(e) => setSelectedWorkshopId(e.target.value)}
            className="w-full rounded-2xl border border-[#DECDB6] bg-white px-3.5 py-2 text-xs font-medium text-dark-brown"
          >
            <option value="">All Branch Workshops</option>
            {workshops.map((w) => (
              <option key={w.id} value={w.id}>
                {w.title} ({w.workshopDate})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-coffee-muted">
            Review Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-2xl border border-[#DECDB6] bg-white px-3.5 py-2 text-xs font-medium text-dark-brown"
          >
            <option value="ALL">All Registrations ({registrations.length})</option>
            <option value="PENDING">Pending Payment Review</option>
            <option value="APPROVED">Approved &amp; Pass Issued</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="rounded-3xl glass-panel p-12 text-center text-sm text-coffee-muted">
          Loading workshop registrations…
        </div>
      ) : registrations.length === 0 ? (
        <div className="rounded-3xl glass-panel p-12 text-center space-y-2">
          <TicketCheck className="mx-auto h-9 w-9 text-cognac" />
          <p className="font-serif text-xl text-dark-brown">No registrations match this filter</p>
        </div>
      ) : (
        <div className="space-y-4">
          {registrations.map((reg) => (
            <div key={reg.id} className="rounded-3xl glass-panel p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        reg.reviewStatus === 'APPROVED'
                          ? 'bg-[#E8F2EA] text-[#2B5838]'
                          : reg.reviewStatus === 'REJECTED'
                            ? 'bg-[#FDE2DF] text-[#A82419]'
                            : 'bg-[#FAF0DF] text-[#8E5316]'
                      }`}
                    >
                      {reg.reviewStatus}
                    </span>
                    <span className="rounded-full bg-[#FBF5E6] border border-[#DECDB6] px-2.5 py-0.5 text-[10px] font-semibold text-coffee">
                      {reg.source.replace(/_/g, ' ')}
                    </span>
                    {reg.branchName && (
                      <span className="text-[11px] font-medium text-cognac">{reg.branchName}</span>
                    )}
                  </div>
                  <h3 className="font-serif text-lg font-semibold text-dark-brown">
                    {reg.customerName}
                  </h3>
                  <p className="text-xs text-coffee-muted">
                    {reg.customerEmail} · {reg.customerPhone} ·{' '}
                    <span className="font-semibold text-coffee">{reg.workshopTitle}</span> ({reg.workshopDate})
                  </p>
                  {(reg.paymentMethod || reg.paymentReference) && (
                    <p className="text-xs font-mono text-dark-brown">
                      Payment: {reg.paymentMethod || 'N/A'}{' '}
                      {reg.paymentReference ? `• Ref: ${reg.paymentReference}` : ''}
                    </p>
                  )}
                  {reg.rejectionReason && (
                    <p className="text-xs text-[#A82419]">
                      Rejection note: {reg.rejectionReason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProofModalReg(reg)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white px-3.5 py-1.5 text-xs font-semibold text-coffee hover:border-cognac"
                  >
                    <Eye className="h-3.5 w-3.5 text-cognac" />
                    <span>{reg.hasPaymentProof ? 'Inspect Proof' : 'Attach Proof'}</span>
                  </button>

                  {reg.reviewStatus === 'PENDING' && canIssuePasses && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setApproveModalReg(reg);
                          setProofVerifiedCheck(false);
                          setApproveNotes('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#2B5838] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#23482E]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Issue Pass</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectModalReg(reg);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#F3B7B1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#A82419] hover:bg-[#FDE2DF]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Issued Pass Summary Bar */}
              {reg.pass && (
                <div className="rounded-2xl border border-[#DECDB6]/80 bg-white/80 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-mono font-bold text-dark-brown">{reg.pass.passCode}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        reg.pass.status === 'ACTIVE'
                          ? 'bg-[#E8F2EA] text-[#2B5838]'
                          : 'bg-[#FDE2DF] text-[#A82419]'
                      }`}
                    >
                      Pass: {reg.pass.status}
                    </span>
                    <span className="text-[11px] text-coffee-muted">
                      Email: <strong>{reg.pass.emailStatus}</strong> · WhatsApp:{' '}
                      <strong>{reg.pass.whatsappStatus}</strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadPassPdf(reg.pass!.id, reg.pass!.passCode)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-3 py-1 text-[11px] font-semibold text-dark-brown hover:border-cognac"
                    >
                      <Download className="h-3 w-3 text-cognac" />
                      <span>Pass PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResendEmail(reg.pass!.id)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-white px-3 py-1 text-[11px] font-semibold text-coffee hover:border-cognac"
                    >
                      <Mail className="h-3 w-3 text-cognac" />
                      <span>Resend Email</span>
                    </button>
                    <a
                      href={buildManualWhatsappUrl(reg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#B7CEBD] bg-[#F4FAF5] px-3 py-1 text-[11px] font-semibold text-[#2B5838]"
                    >
                      <MessageCircle className="h-3 w-3" />
                      <span>WhatsApp Share</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    {reg.pass.status === 'ACTIVE' && canIssuePasses && (
                      <button
                        type="button"
                        onClick={() => void handleRevokePass(reg.pass!.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#F3B7B1] bg-white px-3 py-1 text-[11px] font-semibold text-[#A82419]"
                      >
                        <Ban className="h-3 w-3" />
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Proof Viewer & Private Attachment Modal */}
      {proofModalReg && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setProofModalReg(null)}
          ariaLabel="Payment Proof Viewer"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-cognac">
                  Private Staff Inspection
                </p>
                <h3 className="font-serif text-xl font-semibold text-dark-brown">
                  {proofModalReg.customerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setProofModalReg(null)}
                className="rounded-full p-1 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#FBF5E6] border border-[#DECDB6] p-3 text-xs space-y-1">
              <p>
                <strong>Email:</strong> {proofModalReg.customerEmail}
              </p>
              <p>
                <strong>Phone:</strong> {proofModalReg.customerPhone}
              </p>
              <p>
                <strong>Reference:</strong> {proofModalReg.paymentReference || 'Not entered'}
              </p>
            </div>

            {proofModalReg.paymentProofUrl ? (
              proofModalReg.paymentProofUrl.includes('drive.google.com') ? (
                <a
                  href={proofModalReg.paymentProofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open Google Drive Payment Proof</span>
                </a>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-[#DECDB6] bg-white">
                  <img
                    src={proofModalReg.paymentProofUrl}
                    alt="Private workshop payment proof"
                    className="max-h-80 w-full object-contain"
                  />
                </div>
              )
            ) : (
              <p className="text-xs text-coffee-muted italic">
                No payment screenshot uploaded yet. You can attach a verified proof image or PDF below.
              </p>
            )}

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[#DECDB6] bg-white px-4 py-3 text-xs font-semibold text-coffee hover:border-cognac">
              <Upload className="h-4 w-4 text-cognac" />
              <span>Upload Private Payment Proof (JPG / PNG / WebP / PDF)</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => void handleProofUpload(proofModalReg.id, e.target.files?.[0])}
              />
            </label>
          </div>
        </AdminOverlayPortal>
      )}

      {/* Approve & Issue Pass Modal */}
      {approveModalReg && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setApproveModalReg(null)}
          ariaLabel="Confirm Payment Proof and Issue Pass"
        >
          <form
            onSubmit={(e) => void handleApproveSubmit(e)}
            className="w-full max-w-md rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <h3 className="font-serif text-xl font-semibold text-dark-brown">
                Approve &amp; Issue Pass
              </h3>
              <button
                type="button"
                onClick={() => setApproveModalReg(null)}
                className="rounded-full p-1 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-coffee-muted">
              Issuing a confirmed QR pass for <strong>{approveModalReg.customerName}</strong> (
              {approveModalReg.workshopTitle}).
            </p>

            <label className="flex items-start gap-2.5 rounded-xl border border-[#B7CEBD] bg-[#F4FAF5] p-3 text-xs font-semibold text-[#2B5838]">
              <input
                required
                type="checkbox"
                checked={proofVerifiedCheck}
                onChange={(e) => setProofVerifiedCheck(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm I have inspected the payment proof / transaction reference and verified payment receipt.
              </span>
            </label>

            <div className="space-y-2 text-xs text-dark-brown">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={sendEmailCheck}
                  onChange={(e) => setSendEmailCheck(e.target.checked)}
                />
                <span>Email PDF Pass to {approveModalReg.customerEmail}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={sendWhatsappCheck}
                  onChange={(e) => setSendWhatsappCheck(e.target.checked)}
                />
                <span>Attempt WhatsApp Cloud API notification (if configured)</span>
              </label>
              {sendWhatsappCheck && (
                <label className="flex items-center gap-2 pl-5 text-coffee-muted">
                  <input
                    type="checkbox"
                    checked={whatsappConsentCheck}
                    onChange={(e) => setWhatsappConsentCheck(e.target.checked)}
                  />
                  <span>Customer consented to WhatsApp updates</span>
                </label>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Internal Verification Notes</label>
              <input
                value={approveNotes}
                onChange={(e) => setApproveNotes(e.target.value)}
                placeholder="Verified UPI payment in HDFC statement"
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-[#DECDB6]/70 pt-3">
              <button
                type="button"
                onClick={() => setApproveModalReg(null)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={approving || !proofVerifiedCheck}
                className="rounded-full bg-[#2B5838] px-5 py-2 text-xs font-semibold text-white hover:bg-[#23482E] disabled:opacity-50"
              >
                {approving ? 'Issuing Pass…' : 'Confirm & Issue Pass'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}

      {/* Reject Modal */}
      {rejectModalReg && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setRejectModalReg(null)}
          ariaLabel="Reject Workshop Registration"
        >
          <form
            onSubmit={(e) => void handleRejectSubmit(e)}
            className="w-full max-w-md rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <h3 className="font-serif text-xl font-semibold text-dark-brown flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-[#A82419]" />
                <span>Reject Registration</span>
              </h3>
              <button
                type="button"
                onClick={() => setRejectModalReg(null)}
                className="rounded-full p-1 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Rejection Reason *</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Payment proof unreadable / UTR does not match bank statement"
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalReg(null)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejecting}
                className="rounded-full bg-[#A82419] px-5 py-2 text-xs font-semibold text-white"
              >
                {rejecting ? 'Rejecting…' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}

      {/* Manual Registration Modal */}
      {manualOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setManualOpen(false)}
          ariaLabel="Add Manual Workshop Registration"
        >
          <form
            onSubmit={(e) => void handleManualSubmit(e)}
            className="w-full max-w-lg rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <h3 className="font-serif text-xl font-semibold text-dark-brown">
                Add Manual / Walk-in Registration
              </h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="rounded-full p-1 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Workshop *</label>
              <select
                required
                value={manualForm.workshopId}
                onChange={(e) => setManualForm({ ...manualForm, workshopId: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
              >
                {workshops.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title} ({w.workshopDate})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Customer Name *</label>
                <input
                  required
                  value={manualForm.customerName}
                  onChange={(e) => setManualForm({ ...manualForm, customerName: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Phone *</label>
                <input
                  required
                  value={manualForm.customerPhone}
                  onChange={(e) => setManualForm({ ...manualForm, customerPhone: e.target.value })}
                  placeholder="+91 98490 00001"
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Email *</label>
              <input
                required
                type="email"
                value={manualForm.customerEmail}
                onChange={(e) => setManualForm({ ...manualForm, customerEmail: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Payment Method</label>
                <input
                  value={manualForm.paymentMethod}
                  onChange={(e) => setManualForm({ ...manualForm, paymentMethod: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Payment Reference / UTR</label>
                <input
                  value={manualForm.paymentReference}
                  onChange={(e) => setManualForm({ ...manualForm, paymentReference: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DECDB6]/70">
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingManual}
                className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream"
              >
                {submittingManual ? 'Adding…' : 'Create Pending Entry'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
