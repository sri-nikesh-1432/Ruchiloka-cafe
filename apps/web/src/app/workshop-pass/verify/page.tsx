'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MapPin,
  ShieldAlert,
  Ticket,
  UserCheck,
} from 'lucide-react';
import type { WorkshopPassVerificationDto } from '@ruchiloka/shared';
import { api } from '@/lib/api/endpoints';
import { PageTransitionWrapper } from '@/components/motion/MotionPrimitives';

function extractVerificationToken(): string {
  if (typeof window === 'undefined') return '';
  const queryToken = new URLSearchParams(window.location.search).get('token');
  if (queryToken && queryToken.trim()) return queryToken.trim();

  const segments = window.location.pathname.replace(/\/+$/, '').split('/');
  const last = segments[segments.length - 1] || '';
  if (last && last !== 'verify' && last !== 'verify.html') {
    return decodeURIComponent(last);
  }
  return '';
}

export default function WorkshopPassVerifyPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<WorkshopPassVerificationDto | null>(null);

  useEffect(() => {
    const resolvedToken = extractVerificationToken();
    setToken(resolvedToken);
    if (!resolvedToken) {
      setLoading(false);
      setResult({
        valid: false,
        reason: 'Missing workshop pass verification token.',
        passCode: null,
        passStatus: null,
        workshopStatus: null,
        workshopTitle: null,
        workshopDate: null,
        startTime: null,
        endTime: null,
        venue: null,
        branchName: null,
        participantMaskedName: null,
        issuedAt: null,
      });
      return;
    }

    setLoading(true);
    api.workshops
      .verifyPass(resolvedToken)
      .then(setResult)
      .catch(() => {
        setResult({
          valid: false,
          reason: 'Unable to verify this workshop pass right now.',
          passCode: null,
          passStatus: null,
          workshopStatus: null,
          workshopTitle: null,
          workshopDate: null,
          startTime: null,
          endTime: null,
          venue: null,
          branchName: null,
          participantMaskedName: null,
          issuedAt: null,
        });
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageTransitionWrapper className="pt-32 pb-24">
      <div className="editorial-container max-w-xl">
        <div className="rounded-[2rem] border border-beige-border bg-ivory p-7 sm:p-10 shadow-editorial space-y-6">
          <div className="text-center space-y-2">
            <span className="editorial-kicker">Ruchiloka Entry Verification</span>
            <h1 className="font-serif text-3xl font-semibold text-dark-brown">
              Workshop Pass Check
            </h1>
          </div>

          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-coffee-muted">
              <Loader2 className="h-8 w-8 animate-spin text-cognac" />
              <p className="text-sm">Checking pass authenticity…</p>
            </div>
          ) : result?.valid ? (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#B7CEBD] bg-[#E8F2EA] p-5 text-center space-y-2">
                <CheckCircle2 className="mx-auto h-10 w-10 text-[#2B5838]" />
                <p className="font-serif text-2xl font-semibold text-[#2B5838]">
                  VALID WORKSHOP PASS
                </p>
                <p className="font-mono text-sm font-bold text-dark-brown">{result.passCode}</p>
              </div>

              <div className="rounded-2xl border border-beige-border bg-cream p-5 space-y-3 text-sm text-dark-brown">
                <div>
                  <span className="text-[11px] uppercase tracking-wider text-coffee-muted block">
                    Workshop
                  </span>
                  <p className="font-serif text-xl font-semibold">{result.workshopTitle}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs text-coffee">
                  <p className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-cognac" />
                    <span>Attendee: {result.participantMaskedName}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Ticket className="h-4 w-4 text-cognac" />
                    <span>Status: {result.passStatus}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-cognac" />
                    <span>{result.workshopDate}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-cognac" />
                    <span>
                      {result.startTime} – {result.endTime} IST
                    </span>
                  </p>
                  <p className="flex items-center gap-2 sm:col-span-2">
                    <MapPin className="h-4 w-4 text-cognac" />
                    <span>
                      {result.branchName} — {result.venue}
                    </span>
                  </p>
                </div>
              </div>

              {token && (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <a
                    href={api.workshops.getPublicPassPdfUrl(token)}
                    className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-3 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-cognac transition-colors"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download PDF Pass</span>
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#F3B7B1] bg-[#FDE2DF] p-6 text-center space-y-2">
                <ShieldAlert className="mx-auto h-10 w-10 text-[#A82419]" />
                <p className="font-serif text-2xl font-semibold text-[#A82419]">
                  PASS NOT VALID
                </p>
                <p className="text-xs font-medium text-[#7D2218]">
                  {result?.reason || 'Pass could not be verified.'}
                </p>
                {result?.passCode && (
                  <p className="font-mono text-xs text-coffee-muted pt-1">
                    Pass Code: {result.passCode} ({result.passStatus})
                  </p>
                )}
              </div>
              <div className="text-center">
                <Link
                  href="/workshops"
                  className="inline-flex items-center gap-2 rounded-full border border-beige-border bg-cream px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac"
                >
                  Browse Active Workshops
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </PageTransitionWrapper>
  );
}
