'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '@/components/brand/BrandLogo';
import {
  BotanicalLeafSprig,
  LotusMandalaWatermark,
  ToranBorderStrip,
} from '@/components/brand/TraditionalOrnaments';

export function AdminAuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-cream flex flex-col relative overflow-hidden">
      <ToranBorderStrip className="opacity-85 shrink-0" />
      <BotanicalLeafSprig className="pointer-events-none absolute -left-4 top-28 hidden sm:block h-40 w-32 text-coffee/15" />
      <LotusMandalaWatermark className="pointer-events-none absolute right-[-60px] bottom-[-40px] h-72 w-72 text-coffee/[0.08]" />

      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="mb-5 flex items-center justify-between">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-coffee-muted hover:text-cognac transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Public Café Site</span>
            </Link>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-cognac">
              Staff Portal
            </span>
          </div>

          <div className="relative overflow-hidden rounded-[2rem] border border-beige-dark/80 bg-ivory p-7 sm:p-9 shadow-editorial">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[6px] rounded-[26px] border border-beige-border/55"
            />
            <div className="relative z-10 space-y-6">
              <div className="flex flex-col items-center text-center space-y-3">
                <BrandLogo variant="light" layout="badge" size="lg" href="/" showSubtext />
                <div>
                  <h1 className="font-serif text-3xl font-semibold text-dark-brown">{title}</h1>
                  <p className="mt-1 text-sm text-coffee-muted leading-relaxed">{subtitle}</p>
                </div>
              </div>

              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
