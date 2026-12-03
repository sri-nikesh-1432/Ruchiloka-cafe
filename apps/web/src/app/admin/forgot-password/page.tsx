'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Mail } from 'lucide-react';
import { api } from '@/lib/api/endpoints';
import { AdminAuthFrame } from '@/components/admin/AdminAuthFrame';

export default function AdminForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.adminAuth.forgotPassword(email.trim().toLowerCase());
      setSentMessage(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminAuthFrame
      title="Reset Staff Password"
      subtitle="Enter your registered Ruchiloka team email address to receive a time-limited reset link."
    >
      {sentMessage ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#3F6A4A]" />
          <p className="text-sm text-coffee leading-relaxed">{sentMessage}</p>
          <Link
            href="/admin/login"
            className="inline-flex rounded-full bg-dark-brown px-6 py-3 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-coffee transition-colors"
          >
            Return to Staff Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-cognac/40 bg-cognac-light/20 p-3 text-xs text-dark-brown">
              {errorMsg}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Registered Work Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="team@ruchilokacafe.in"
              className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-3 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-dark-brown px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-cream hover:bg-coffee disabled:opacity-60 transition-colors"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            <span>Send Reset Instructions</span>
          </button>
          <div className="text-center">
            <Link href="/admin/login" className="text-xs font-medium text-cognac hover:underline">
              ← Back to Sign In
            </Link>
          </div>
        </form>
      )}
    </AdminAuthFrame>
  );
}
