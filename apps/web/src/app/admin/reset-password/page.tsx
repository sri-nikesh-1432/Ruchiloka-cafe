'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { api } from '@/lib/api/endpoints';
import { AdminAuthFrame } from '@/components/admin/AdminAuthFrame';

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirm) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.adminAuth.resetPassword({ token, password });
      setDoneMessage(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <AdminAuthFrame
        title="Invalid Reset Link"
        subtitle="The password reset token is missing from this URL."
      >
        <div className="text-center">
          <Link
            href="/admin/forgot-password"
            className="inline-flex rounded-full bg-dark-brown px-6 py-3 text-xs font-semibold uppercase tracking-wider text-cream"
          >
            Request New Reset Link
          </Link>
        </div>
      </AdminAuthFrame>
    );
  }

  return (
    <AdminAuthFrame
      title="Set New Password"
      subtitle="Choose a strong new password for your Ruchiloka staff account."
    >
      {doneMessage ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#3F6A4A]" />
          <p className="text-sm text-coffee">{doneMessage}</p>
          <Link
            href="/admin/login"
            className="inline-flex rounded-full bg-dark-brown px-6 py-3 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-coffee transition-colors"
          >
            Proceed to Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-cognac/40 bg-cognac-light/20 p-3 text-xs text-dark-brown">
              <AlertCircle className="mt-0.5 h-4 w-4 text-cognac shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-3 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-3 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-dark-brown px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-cream hover:bg-coffee disabled:opacity-60 transition-colors"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            <span>Update Password</span>
          </button>
        </form>
      )}
    </AdminAuthFrame>
  );
}

export default function AdminResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-cream flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-cognac" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
