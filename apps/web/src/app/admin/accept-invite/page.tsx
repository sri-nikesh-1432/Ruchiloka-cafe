'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, UserCheck } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { AdminAuthFrame } from '@/components/admin/AdminAuthFrame';

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshAuth, pushToast } = useApp();
  const token = searchParams.get('token') ?? '';

  const [verifying, setVerifying] = useState(true);
  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    fullName: string;
    phone: string | null;
    department: string | null;
    roleName: string;
    expiresAt: string;
    hasExistingAccount: boolean;
  } | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setVerifyError('Missing invitation token in link.');
      setVerifying(false);
      return;
    }

    api.staff
      .verifyInvite(token)
      .then((info) => {
        setInviteInfo(info);
        setFullName(info.fullName);
        setPhone(info.phone ?? '');
      })
      .catch((err) => {
        setVerifyError(
          err instanceof Error ? err.message : 'This staff invitation link is invalid or expired.'
        );
      })
      .finally(() => setVerifying(false));
  }, [token]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);

    if (!inviteInfo?.hasExistingAccount && password.length < 8) {
      setVerifyError('Please choose a password of at least 8 characters.');
      return;
    }
    if (password && password !== confirm) {
      setVerifyError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await api.staff.acceptInvite({
        token,
        fullName: fullName.trim(),
        phone: phone.trim() || undefined,
        password: password || undefined,
      });
      await refreshAuth();
      pushToast({
        title: `Welcome to Ruchiloka, ${fullName.trim()}!`,
        description: `Active role: ${inviteInfo?.roleName}`,
        tone: 'accent',
      });
      router.push('/admin/dashboard');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Could not activate staff account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminAuthFrame
      title="Team Invitation"
      subtitle="Activate your authorized Ruchiloka Café staff account."
    >
      {verifying ? (
        <div className="py-8 flex flex-col items-center gap-3 text-xs text-coffee-muted">
          <Loader2 className="h-7 w-7 animate-spin text-cognac" />
          <span>Verifying encrypted invitation token…</span>
        </div>
      ) : !inviteInfo ? (
        <div className="space-y-4 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-cognac" />
          <p className="text-sm text-coffee">{verifyError}</p>
          <Link
            href="/admin/login"
            className="inline-flex rounded-full bg-dark-brown px-6 py-3 text-xs font-semibold uppercase tracking-wider text-cream"
          >
            Go to Staff Login
          </Link>
        </div>
      ) : (
        <form onSubmit={handleAccept} className="space-y-4">
          <div className="rounded-2xl border border-beige-border bg-beige-soft/75 p-4 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-coffee-muted">Invited Email</span>
              <span className="font-mono font-semibold text-dark-brown">{inviteInfo.email}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-coffee-muted">Assigned Role</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-cognac/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-cognac">
                <CheckCircle2 className="h-3 w-3" />
                {inviteInfo.roleName}
              </span>
            </div>
            {inviteInfo.department && (
              <div className="flex items-center justify-between">
                <span className="text-coffee-muted">Department</span>
                <span className="text-dark-brown font-medium">{inviteInfo.department}</span>
              </div>
            )}
          </div>

          {verifyError && (
            <div className="flex items-start gap-2 rounded-xl border border-cognac/40 bg-cognac-light/20 p-3 text-xs text-dark-brown">
              <AlertCircle className="mt-0.5 h-4 w-4 text-cognac shrink-0" />
              <span>{verifyError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Full Name
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Phone Number
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              {inviteInfo.hasExistingAccount ? 'New Password (Optional)' : 'Set Password (min 8 chars)'}
            </label>
            <input
              type="password"
              required={!inviteInfo.hasExistingAccount}
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={inviteInfo.hasExistingAccount ? 'Leave blank to keep existing' : 'At least 8 characters'}
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>

          {password && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                Confirm Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-dark-brown px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-cream hover:bg-coffee disabled:opacity-60 transition-colors"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4 text-cognac-light" />}
            <span>Accept Invitation &amp; Open Portal</span>
          </button>
        </form>
      )}
    </AdminAuthFrame>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-cream flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-cognac" />
        </div>
      }
    >
      <AcceptInviteContent />
    </Suspense>
  );
}
