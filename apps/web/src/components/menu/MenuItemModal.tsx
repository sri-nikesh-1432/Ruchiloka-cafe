'use client';

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Clock, X } from 'lucide-react';
import type { MenuItemDto } from '@ruchiloka/shared';
import { DietaryBadge } from './MenuItemCard';
import { EDITORIAL_EASE } from '@/components/motion/MotionPrimitives';

interface MenuItemModalProps {
  item: MenuItemDto | null;
  onClose: () => void;
}

export function MenuItemModal({ item, onClose }: MenuItemModalProps) {
  if (!item) return null;

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-detail-title"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
        />

        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.97 }}
          transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
          className="glass-modal relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl"
        >
          <div className="relative h-56 shrink-0 overflow-hidden bg-beige sm:h-64">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.imageUrl ?? '/images/placeholder.webp'}
              alt={item.name}
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close item details"
              className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-cream/95 text-dark-brown shadow-md transition-colors hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6 sm:px-8">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <DietaryBadge isVegetarian={item.isVegetarian} />
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-coffee-muted">
                  {item.categoryName}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-coffee-muted">
                  <Clock className="h-3.5 w-3.5 text-cognac" />~{item.prepTimeMinutes} min
                </span>
                {!item.isAvailable && (
                  <span className="rounded-full bg-dark-brown/85 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cream">
                    Sold Out
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex items-baseline justify-between gap-4">
                <h2
                  id="item-detail-title"
                  className="font-serif text-3xl font-semibold text-dark-brown"
                >
                  {item.name}
                </h2>
                <span className="font-mono text-xl font-bold text-dark-brown">
                  ₹{item.priceInr}
                </span>
              </div>

              <p className="mt-2 text-sm leading-relaxed text-coffee-muted">{item.description}</p>
            </div>

            {item.variants.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-coffee">
                  Preparations &amp; Sizes
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {item.variants.map((variant) => (
                    <div
                      key={variant.id}
                      className="flex items-center justify-between rounded-2xl border border-beige-border bg-beige-soft/60 px-4 py-3 text-sm text-coffee"
                    >
                      <span className="font-medium">{variant.name}</span>
                      <span className="font-mono text-xs text-coffee-muted">
                        {variant.priceDeltaInr > 0
                          ? `+₹${variant.priceDeltaInr}`
                          : variant.priceDeltaInr < 0
                            ? `-₹${Math.abs(variant.priceDeltaInr)}`
                            : 'Standard'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {item.addons.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-coffee">
                  Optional Add-ons
                </h3>
                <div className="space-y-2">
                  {item.addons.map((addon) => (
                    <div
                      key={addon.id}
                      className="flex w-full items-center justify-between rounded-2xl border border-beige-border bg-beige-soft/50 px-4 py-3 text-sm text-coffee"
                    >
                      <span className="font-medium">{addon.name}</span>
                      <span className="font-mono text-xs text-coffee-muted">+₹{addon.priceInr}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-beige-border bg-ivory px-6 py-4 sm:px-8">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-full bg-dark-brown px-6 py-3.5 text-xs font-semibold uppercase tracking-wider text-cream transition-colors hover:bg-cognac"
            >
              Close
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
