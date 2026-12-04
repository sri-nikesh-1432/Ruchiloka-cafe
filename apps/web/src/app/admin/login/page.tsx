'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { isActiveStaff } from '@/lib/auth/permissions';
import { buildGoogleOAuthStartUrl, validateSafeInternalRedirect } from '@/config/urls';
import { AdminAuthFrame } from '@/components/admin/AdminAuthFrame';

function AdminLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, refreshAuth, pushToast } = useApp();

  const rawNext = searchParams.get('next');
  const nextUrl = validateSafeInternalRedirect(rawNext, '/admin/dashboard');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Initial Owner Onboarding state (shown ONLY when 0 active owners exist in PostgreSQL)
  const [bootstrapStatus, setBootstrapStatus] = useState<{
    needsOwnerSetup: boolean;
    webClaimEnabled: boolean;
  }>({ needsOwnerSetup: false, webClaimEnabled: false });
  const [claimMode, setClaimMode] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');

  useEffect(() => {
    if (isActiveStaff(user)) {
      const isWaiterOnly =
        user?.staff?.roleSlug === 'waiter' &&
        !user?.staff?.isSuperAdmin &&
        !(user?.staff?.permissions ?? []).includes('inventory.adjust');
      const target =
        isWaiterOnly && (!rawNext || nextUrl === '/admin/dashboard') ? '/admin/products' : nextUrl;
      router.replace(target);
    }
  }, [user, nextUrl, rawNext, router]);

  useEffect(() => {
    api.adminAuth
      .bootstrapStatus()
      .then((res) => {
        setBootstrapStatus(res);
      })
      .catch(() => undefined);
  }, []);

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await api.adminAuth.login({ email: email.trim().toLowerCase(), password });
      await refreshAuth();
      pushToast({ title: 'Welcome to Ruchiloka Operations', tone: 'accent' });
      const staff = res.user?.staff;
      const isWaiterOnly =
        staff?.roleSlug === 'waiter' &&
        !staff?.isSuperAdmin &&
        !(staff?.permissions ?? []).includes('inventory.adjust');
      const target =
        isWaiterOnly && (!rawNext || nextUrl === '/admin/dashboard') ? '/admin/products' : nextUrl;
      router.push(target);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOwnerClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await api.adminAuth.bootstrapOwner({
        setupToken: setupToken.trim(),
        name: ownerName.trim(),
        email: ownerEmail.trim().toLowerCase(),
        phone: ownerPhone.trim() || undefined,
        password: ownerPassword,
      });
      await refreshAuth();
      pushToast({ title: 'Owner / Super Admin account provisioned', tone: 'accent' });
      router.push('/admin/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Owner provisioning failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleStaffLogin = () => {
    try {
      window.location.href = buildGoogleOAuthStartUrl('/admin/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in unavailable.');
    }
  };

  return (
    <AdminAuthFrame
      title={claimMode ? 'Initial Owner Setup' : 'Staff & Inventory Sign In'}
      subtitle={
        claimMode
          ? 'Provision the primary Ruchiloka Café Owner account using your deployment setup token.'
          : 'Restricted back-of-house workspace for Ruchiloka Café owners, managers, inventory staff, and floor team.'
      }
    >
      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-cognac/35 bg-cognac-light/25 p-3.5 text-xs text-dark-brown">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-cognac" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!claimMode ? (
        <form onSubmit={handleStaffLogin} className="space-y-4">
          <div>
            <label htmlFor="admin-email" className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Work Email
            </label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@ruchilokacafe.in"
              className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-3 text-sm text-dark-brown placeholder:text-coffee-soft focus:border-cognac focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="admin-password" className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                Password
              </label>
              <Link
                href="/admin/forgot-password"
                className="text-xs font-medium text-cognac hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative mt-1.5">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-3 pr-11 text-sm text-dark-brown placeholder:text-coffee-soft focus:border-cognac focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-coffee-muted hover:text-dark-brown"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-dark-brown px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.18em] text-cream shadow-card hover:bg-coffee disabled:opacity-60 transition-colors"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4 text-cognac-light" />}
            <span>{submitting ? 'Authenticating…' : 'Enter Ruchiloka Portal'}</span>
          </button>

          <button
            type="button"
            onClick={handleGoogleStaffLogin}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-beige-border bg-cream px-5 py-2.5 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <span>Continue with Invited Google Account</span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleOwnerClaim} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Server Setup Token (OWNER_BOOTSTRAP_TOKEN)
            </label>
            <input
              type="password"
              required
              value={setupToken}
              onChange={(e) => setSetupToken(e.target.value)}
              placeholder="Enter deployment setup secret"
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Owner Full Name
            </label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="e.g. Srinikesh Reddy"
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Owner Email
            </label>
            <input
              type="email"
              required
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
              placeholder="owner@example.com"
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Phone (Optional)
            </label>
            <input
              type="tel"
              value={ownerPhone}
              onChange={(e) => setOwnerPhone(e.target.value)}
              placeholder="+91 91216 78449"
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
              Strong Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-cognac px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-white hover:bg-cognac-hover disabled:opacity-60 transition-colors"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            <span>Claim Super Admin &amp; Initialize Portal</span>
          </button>
        </form>
      )}

      {bootstrapStatus.needsOwnerSetup && (
        <div className="border-t border-beige-border/75 pt-4 text-center space-y-2">
          {bootstrapStatus.webClaimEnabled ? (
            <button
              type="button"
              onClick={() => {
                setClaimMode((prev) => !prev);
                setErrorMsg(null);
              }}
              className="text-xs font-semibold text-cognac hover:underline"
            >
              {claimMode
                ? '← Back to Standard Staff Sign In'
                : 'First-Time Deployment? Provision Initial Owner Account →'}
            </button>
          ) : (
            <p className="text-xs text-coffee-muted">
              No Super Admin provisioned yet. Run <code className="font-mono bg-beige px-1.5 py-0.5 rounded">npm --workspace=@ruchiloka/api run bootstrap:owner</code> or configure <code className="font-mono bg-beige px-1.5 py-0.5 rounded">OWNER_BOOTSTRAP_TOKEN</code>.
            </p>
          )}
        </div>
      )}

      <p className="text-center text-[11px] text-coffee-soft leading-relaxed">
        Staff accounts are strictly invitation-only. Uninvited customer accounts cannot access
        operations or inventory modules.
      </p>
    </AdminAuthFrame>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-cream flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-cognac" />
        </div>
      }
    >
      <AdminLoginContent />
    </Suspense>
  );
}
