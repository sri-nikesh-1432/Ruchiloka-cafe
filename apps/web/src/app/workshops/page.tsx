'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  Clock,
  ExternalLink,
  MapPin,
  Sparkles,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import type { BranchDto, WorkshopDto } from '@ruchiloka/shared';
import { api } from '@/lib/api/endpoints';
import {
  BorderDrawReveal,
  EditorialReveal,
  PageTransitionWrapper,
  TextReveal,
} from '@/components/motion/MotionPrimitives';

export default function PublicWorkshopsPage() {
  const [workshops, setWorkshops] = useState<WorkshopDto[]>([]);
  const [branches, setBranches] = useState<BranchDto[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [selectedWorkshop, setSelectedWorkshop] = useState<WorkshopDto | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      api.workshops.listPublic(),
      api.branches.listPublic().catch(() => []),
    ])
      .then(([wsList, brList]) => {
        if (!active) return;
        const safeWorkshops = Array.isArray(wsList) ? wsList : [];
        const safeBranches = Array.isArray(brList) ? brList : [];
        setWorkshops(safeWorkshops);
        setBranches(safeBranches);

        if (typeof window !== 'undefined') {
          const slugParam = new URLSearchParams(window.location.search).get('slug');
          if (slugParam) {
            const match = safeWorkshops.find((w) => w.slug === slugParam);
            if (match) {
              setSelectedWorkshop(match);
            } else {
              api.workshops
                .getPublic(slugParam)
                .then((found) => {
                  if (active) setSelectedWorkshop(found);
                })
                .catch(() => {});
            }
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredWorkshops =
    selectedBranchId === 'ALL'
      ? workshops
      : workshops.filter((w) => w.branchId === selectedBranchId);

  const canRegister = (w: WorkshopDto) =>
    w.status === 'PUBLISHED' && !w.isFull && !w.isExpired && Boolean(w.googleFormUrl);

  const statusLabel = (w: WorkshopDto) => {
    if (w.status === 'CANCELLED') return 'Cancelled';
    if (w.status === 'REGISTRATION_CLOSED') return 'Registrations Closed';
    if (w.isExpired) return 'Registration Ended';
    if (w.isFull) return 'Seats Full';
    return `${w.remainingSeats} Seats Available`;
  };

  return (
    <PageTransitionWrapper className="pt-32 pb-24">
      <div className="editorial-container space-y-10">
        {/* Header */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <span className="editorial-kicker">Ruchiloka Workshops &amp; Gatherings</span>
            <h1 className="editorial-heading">
              <TextReveal>Coffee Tastings, Kitchen Crafts &amp; Courtyard Mornings</TextReveal>
            </h1>
            <p className="editorial-copy">
              Browse upcoming sessions across our Kukatpally and Miyapur cafés. Register via our
              official Google Form — once our team verifies your payment proof, we issue your verified
              QR entry pass.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedBranchId('ALL')}
              className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-all ${
                selectedBranchId === 'ALL'
                  ? 'bg-dark-brown text-cream'
                  : 'border border-beige-border bg-ivory text-coffee hover:border-cognac'
              }`}
            >
              All Branches ({workshops.length})
            </button>
            {branches.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBranchId(b.id)}
                className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-all ${
                  selectedBranchId === b.id
                    ? 'bg-cognac text-white'
                    : 'border border-beige-border bg-ivory text-coffee hover:border-cognac'
                }`}
              >
                {b.shortName || b.name}
              </button>
            ))}
          </div>
        </div>

        <BorderDrawReveal>
          <div className="h-px w-full bg-beige-border" />
        </BorderDrawReveal>

        {loading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-80 animate-pulse rounded-3xl border border-beige-border bg-ivory"
              />
            ))}
          </div>
        ) : filteredWorkshops.length === 0 ? (
          <div className="rounded-[2rem] border border-beige-border bg-ivory p-12 text-center space-y-4">
            <Sparkles className="mx-auto h-10 w-10 text-cognac" />
            <h2 className="font-serif text-2xl font-semibold text-dark-brown">
              New Workshops Announced Soon
            </h2>
            <p className="mx-auto max-w-md text-sm text-coffee-muted">
              No active workshops are currently scheduled for this branch. Follow @ruchilokacafe.in or
              visit our café to hear about upcoming tastings and creative mornings.
            </p>
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-cream"
            >
              Visit Ruchiloka Café
            </Link>
          </div>
        ) : (
          <div className="grid gap-7 md:grid-cols-2 lg:grid-cols-3">
            {filteredWorkshops.map((w, idx) => {
              const open = canRegister(w);
              return (
                <EditorialReveal
                  key={w.id}
                  delay={Math.min(idx * 0.06, 0.24)}
                  className="flex flex-col overflow-hidden rounded-[2rem] border border-beige-border bg-ivory shadow-editorial"
                >
                  {w.bannerImageUrl && (
                    <div className="aspect-[16/10] w-full overflow-hidden border-b border-beige-border bg-beige-soft">
                      <img
                        src={w.bannerImageUrl}
                        alt={w.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}

                  <div className="p-6 flex-1 flex flex-col justify-between space-y-5">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full bg-cream border border-beige-border px-3 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cognac">
                          {w.branchName || 'Ruchiloka Café'}
                        </span>
                        <span
                          className={`rounded-full px-3 py-0.5 text-[10px] font-semibold ${
                            w.status === 'CANCELLED' || w.isFull || w.isExpired
                              ? 'bg-[#FDE2DF] text-[#A82419]'
                              : 'bg-[#E8F2EA] text-[#2B5838]'
                          }`}
                        >
                          {statusLabel(w)}
                        </span>
                      </div>

                      <h2 className="font-serif text-2xl font-semibold text-dark-brown">{w.title}</h2>
                      <p className="text-xs leading-relaxed text-coffee-muted">
                        {w.shortDescription}
                      </p>

                      <div className="space-y-1.5 pt-1 text-xs text-coffee">
                        <p className="flex items-center gap-2">
                          <Calendar className="h-3.5 w-3.5 text-cognac shrink-0" />
                          <span>{w.workshopDate}</span>
                        </p>
                        <p className="flex items-center gap-2">
                          <Clock className="h-3.5 w-3.5 text-cognac shrink-0" />
                          <span>
                            {w.startTime} – {w.endTime} IST
                          </span>
                        </p>
                        <p className="flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5 text-cognac shrink-0" />
                          <span>{w.venue}</span>
                        </p>
                        <p className="flex items-center gap-2">
                          <Users className="h-3.5 w-3.5 text-cognac shrink-0" />
                          <span>
                            Capacity: {w.approvedCount} / {w.capacity} confirmed
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-beige-border pt-4">
                      <div>
                        <span className="block text-[10px] uppercase tracking-wider text-coffee-muted">
                          Registration Fee
                        </span>
                        <span className="font-mono text-lg font-bold text-dark-brown">
                          {w.feeInr > 0 ? `₹${w.feeInr}` : 'Free'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedWorkshop(w)}
                          className="rounded-full border border-beige-border bg-cream px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac"
                        >
                          Details
                        </button>
                        {open && w.googleFormUrl ? (
                          <a
                            href={w.googleFormUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-cognac transition-colors"
                          >
                            <span>Register</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="rounded-full bg-beige px-3.5 py-2 text-[11px] font-semibold text-coffee-muted">
                            {w.isFull ? 'Sold Out' : 'Closed'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </EditorialReveal>
              );
            })}
          </div>
        )}
      </div>

      {/* Workshop Detail Modal */}
      {selectedWorkshop && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedWorkshop(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-dark-brown/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[2rem] border border-beige-border bg-ivory p-6 sm:p-8 shadow-editorial space-y-5"
          >
            <div className="flex items-start justify-between gap-4 border-b border-beige-border pb-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-cognac">
                  {selectedWorkshop.branchName || 'Ruchiloka Café'} · {statusLabel(selectedWorkshop)}
                </span>
                <h2 className="mt-1 font-serif text-2xl sm:text-3xl font-semibold text-dark-brown">
                  {selectedWorkshop.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close workshop details"
                onClick={() => setSelectedWorkshop(null)}
                className="rounded-full border border-beige-border bg-cream p-2 text-dark-brown hover:border-cognac"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedWorkshop.bannerImageUrl && (
              <div className="overflow-hidden rounded-2xl border border-beige-border max-h-64">
                <img
                  src={selectedWorkshop.bannerImageUrl}
                  alt={selectedWorkshop.title}
                  className="h-60 w-full object-cover"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-beige-border bg-cream p-4 text-xs text-coffee">
              <p className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-cognac" />
                <span>{selectedWorkshop.workshopDate}</span>
              </p>
              <p className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-cognac" />
                <span>
                  {selectedWorkshop.startTime} – {selectedWorkshop.endTime} IST
                </span>
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-cognac" />
                <span>{selectedWorkshop.venue}</span>
              </p>
              <p className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-cognac" />
                <span>Fee: {selectedWorkshop.feeInr > 0 ? `₹${selectedWorkshop.feeInr}` : 'Free'}</span>
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="font-serif text-lg font-semibold text-dark-brown">About This Session</h3>
              <p className="whitespace-pre-line text-sm leading-relaxed text-coffee">
                {selectedWorkshop.fullDescription}
              </p>
            </div>

            {selectedWorkshop.termsAndConditions && (
              <div className="rounded-2xl border border-beige-border bg-beige-soft p-4 space-y-1">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-coffee">
                  Workshop Notes &amp; Terms
                </h4>
                <p className="whitespace-pre-line text-xs leading-relaxed text-coffee-muted">
                  {selectedWorkshop.termsAndConditions}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-beige-border pt-4">
              <p className="text-xs text-coffee-muted">
                Passes are issued by Ruchiloka Café after payment screenshot verification.
              </p>
              {canRegister(selectedWorkshop) && selectedWorkshop.googleFormUrl ? (
                <a
                  href={selectedWorkshop.googleFormUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-cognac"
                >
                  <span>Register via Google Form</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span className="rounded-full bg-beige px-5 py-2 text-xs font-semibold text-coffee-muted">
                  {selectedWorkshop.isFull
                    ? 'Workshop Full'
                    : selectedWorkshop.status === 'CANCELLED'
                      ? 'Workshop Cancelled'
                      : 'Registrations Unavailable'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </PageTransitionWrapper>
  );
}
