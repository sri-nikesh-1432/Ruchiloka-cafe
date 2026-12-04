'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';
import { ToranBorderStrip } from '@/components/brand/TraditionalOrnaments';
import { EDITORIAL_EASE, MOTION_TIMINGS } from '@/components/motion/MotionPrimitives';

const SESSION_KEY = 'ruchiloka_curtain_seen_v1';
const REPLAY_EVENT = 'ruchiloka:replay-curtain';
const CURTAIN_EASE: [number, number, number, number] = [0.74, 0, 0.22, 1];

export function triggerCurtainReplay(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage restrictions
  }
  window.dispatchEvent(new CustomEvent(REPLAY_EVENT));
}

export function TheatreCurtainEntrance() {
  const prefersReduced = useReducedMotion();
  const [stage, setStage] = useState<'idle' | 'opening' | 'done'>('idle');
  const [hydrated, setHydrated] = useState(false);
  const timerRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Respect session persistence & explicit ?curtain=1 / ?curtain=0 URL overrides
  useEffect(() => {
    setHydrated(true);
    try {
      const sp = new URLSearchParams(window.location.search);
      const forceShow = sp.get('curtain') === '1' || sp.get('replayCurtain') === '1';
      const forceSkip = sp.get('curtain') === '0';
      if (forceSkip) {
        window.sessionStorage.setItem(SESSION_KEY, '1');
        setStage('done');
        return;
      }
      if (!forceShow && window.sessionStorage.getItem(SESSION_KEY) === '1') {
        setStage('done');
        return;
      }
    } catch {
      // Proceed gracefully if sessionStorage is unavailable
    }

    const onReplay = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      window.scrollTo({ top: 0, behavior: 'auto' });
      setStage('idle');
    };
    window.addEventListener(REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(REPLAY_EVENT, onReplay);
  }, []);

  // Lock page scroll only while curtain is covering the stage; always restore cleanly
  useEffect(() => {
    if (stage === 'done') {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      return undefined;
    }

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    };
  }, [stage]);

  const finishCurtain = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage failures
    }
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    setStage('done');
  }, []);

  const openCurtain = useCallback(
    (skipImmediately = false) => {
      if (stage !== 'idle') return;
      if (skipImmediately || prefersReduced) {
        finishCurtain();
        return;
      }
      setStage('opening');
      const totalMs = Math.round(MOTION_TIMINGS.curtainOpen * 1000) + 180;
      timerRef.current = window.setTimeout(finishCurtain, totalMs);
    },
    [stage, prefersReduced, finishCurtain]
  );

  useEffect(() => {
    if (stage !== 'idle') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        openCurtain(false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        openCurtain(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, openCurtain]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Do not show overlay if completed
  if (hydrated && stage === 'done') {
    return null;
  }

  const isOpening = stage === 'opening';

  return (
    <AnimatePresence>
      {stage !== 'done' && (
        <motion.div
          ref={stageRef}
          role="dialog"
          aria-modal="true"
          aria-label="Ruchiloka Café Grand Entrance — Tap anywhere or press Enter to open"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.35, ease: EDITORIAL_EASE } }}
          onClick={() => openCurtain(false)}
          className="fixed inset-0 z-[100] select-none cursor-pointer overflow-hidden bg-[#1D0B0D]"
        >
          {/* Warm Ivory & Antique Brass Light Spill Revealed Behind the Center Opening */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0.08, scaleX: 0.15 }}
            animate={
              isOpening
                ? { opacity: [0.25, 0.95, 0], scaleX: [0.2, 1.35, 1.8] }
                : { opacity: 0.08, scaleX: 0.15 }
            }
            transition={{ duration: 1.7, ease: CURTAIN_EASE }}
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 48%, rgba(255, 252, 246, 0.95) 0%, rgba(248, 244, 236, 0.72) 26%, rgba(182, 154, 104, 0.32) 48%, transparent 72%)',
            }}
          />

          {/* LEFT VELVET PANEL */}
          <motion.div
            aria-hidden="true"
            initial={{ x: '0%', scaleX: 1 }}
            animate={isOpening ? { x: '-104%', scaleX: 0.86 } : { x: '0%', scaleX: 1 }}
            transition={{ duration: MOTION_TIMINGS.curtainOpen, ease: CURTAIN_EASE, delay: 0.12 }}
            className="velvet-curtain-surface-left pointer-events-none absolute inset-y-0 left-0 w-[51%] origin-left will-change-transform shadow-[18px_0_48px_rgba(12,4,5,0.72)]"
          >
            {/* Dynamic secondary fabric drape layer that gathers naturally when sliding */}
            <div
              className="absolute inset-0 opacity-70"
              style={{
                background:
                  'radial-gradient(ellipse at 72% 40%, rgba(182, 154, 104, 0.14) 0%, transparent 60%), linear-gradient(90deg, rgba(16, 5, 6, 0.55) 0%, transparent 25%, transparent 88%, rgba(18, 6, 7, 0.5) 100%)',
              }}
            />
            {/* Antique Brass Inner Seam Trim (softly dimmed behind central title) */}
            <div
              className="absolute inset-y-0 right-0 w-[2px]"
              style={{
                background:
                  'linear-gradient(to bottom, rgba(182,154,104,0.6) 0%, rgba(228,201,152,0.75) 26%, rgba(182,154,104,0.08) 38%, rgba(182,154,104,0.08) 68%, rgba(228,201,152,0.75) 80%, rgba(182,154,104,0.5) 100%)',
              }}
            />
          </motion.div>

          {/* RIGHT VELVET PANEL */}
          <motion.div
            aria-hidden="true"
            initial={{ x: '0%', scaleX: 1 }}
            animate={isOpening ? { x: '104%', scaleX: 0.86 } : { x: '0%', scaleX: 1 }}
            transition={{ duration: MOTION_TIMINGS.curtainOpen, ease: CURTAIN_EASE, delay: 0.12 }}
            className="velvet-curtain-surface-right pointer-events-none absolute inset-y-0 right-0 w-[51%] origin-right will-change-transform shadow-[-18px_0_48px_rgba(12,4,5,0.72)]"
          >
            <div
              className="absolute inset-0 opacity-70"
              style={{
                background:
                  'radial-gradient(ellipse at 28% 40%, rgba(182, 154, 104, 0.14) 0%, transparent 60%), linear-gradient(270deg, rgba(16, 5, 6, 0.55) 0%, transparent 25%, transparent 88%, rgba(18, 6, 7, 0.5) 100%)',
              }}
            />
            {/* Antique Brass Inner Seam Trim (softly dimmed behind central title) */}
            <div
              className="absolute inset-y-0 left-0 w-[2px]"
              style={{
                background:
                  'linear-gradient(to bottom, rgba(182,154,104,0.6) 0%, rgba(228,201,152,0.75) 26%, rgba(182,154,104,0.08) 38%, rgba(182,154,104,0.08) 68%, rgba(228,201,152,0.75) 80%, rgba(182,154,104,0.5) 100%)',
              }}
            />
          </motion.div>

          {/* TOP SCULPTED STAGE VALANCE WITH TRADITIONAL TORAN */}
          <motion.div
            aria-hidden="true"
            initial={{ y: 0, opacity: 1 }}
            animate={isOpening ? { y: '-110%', opacity: 0.4 } : { y: 0, opacity: 1 }}
            transition={{ duration: 1.45, ease: CURTAIN_EASE, delay: 0.18 }}
            className="pointer-events-none absolute inset-x-0 top-0 z-20"
          >
            <div className="h-9 sm:h-12 bg-gradient-to-b from-[#2A0E11] via-[#4A1C21] to-[#632E32] border-b border-[#B69A68]/55 shadow-[0_12px_28px_rgba(10,3,4,0.65)] flex items-end overflow-hidden">
              <ToranBorderStrip tone="light" className="opacity-35 translate-y-1" />
            </div>
          </motion.div>

          {/* STAGE SPOTLIGHT & VIGNETTE OVERLAY */}
          <motion.div
            aria-hidden="true"
            animate={isOpening ? { opacity: 0 } : { opacity: 1 }}
            transition={{ duration: 0.55, ease: EDITORIAL_EASE }}
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              background:
                'radial-gradient(circle at 50% 47%, rgba(182, 154, 104, 0.16) 0%, rgba(45, 16, 19, 0.25) 44%, rgba(14, 5, 6, 0.65) 100%)',
            }}
          />

          {/* SKIP / DIRECT ENTRANCE BUTTON (Keyboard + Reduced Motion + Returning Accessibility) */}
          <div className="absolute right-4 top-4 sm:right-7 sm:top-6 z-40">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openCurtain(true);
              }}
              aria-label="Skip theatre curtain entrance and enter website"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#B69A68]/45 bg-[#2A1012]/80 px-3.5 py-1.5 text-xs font-medium tracking-wide text-[#F8F4EC] backdrop-blur-md transition-colors hover:border-[#E4C998] hover:bg-[#3B171B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E4C998]"
            >
              <span>Skip</span>
              <X className="h-3.5 w-3.5 text-[#B69A68]" />
            </button>
          </div>

          {/* CENTER OFFICIAL RUCHILOKA BRANDING & INVITATION */}
          <div className="relative z-30 flex h-full w-full flex-col items-center justify-center px-6 text-center pointer-events-none">
            <motion.div
              animate={
                isOpening
                  ? { opacity: 0, scale: 1.04 }
                  : { opacity: 1, scale: 1 }
              }
              transition={{ duration: 0.45, delay: isOpening ? 0.24 : 0, ease: EDITORIAL_EASE }}
              className="flex flex-col items-center max-w-md space-y-5"
            >
              {/* Official Medallion framed in Antique Brass */}
              <div className="relative flex items-center justify-center">
                <div
                  aria-hidden="true"
                  className="brass-breathe absolute -inset-3 rounded-full border border-[#B69A68]/35 bg-[#B69A68]/10 blur-[1px]"
                />
                <div className="relative h-24 w-24 sm:h-28 sm:w-28 rounded-full border-2 border-[#B69A68]/80 bg-[#FFF6D5] p-1.5 shadow-[0_18px_46px_rgba(12,4,5,0.65)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/brand/ruchiloka-logo.png"
                    alt="Ruchiloka Café official emblem"
                    className="h-full w-full rounded-full object-contain"
                  />
                </div>
              </div>

              {/* Brand Name & Heritage Tagline */}
              <div className="space-y-2">
                <p className="font-sans text-[11px] font-medium uppercase tracking-[0.28em] text-[#D7BF93]">
                  Kukatpally · Hyderabad
                </p>
                <h1 className="font-serif text-4xl sm:text-6xl font-semibold tracking-[0.08em] text-[#FFFCF6] drop-shadow-[0_4px_20px_rgba(10,3,4,0.7)]">
                  RUCHILOKA
                </h1>
                <div className="mx-auto flex items-center justify-center gap-3 pt-1">
                  <span className="h-px w-8 bg-gradient-to-r from-transparent to-[#B69A68]/75" />
                  <Sparkles className="h-3.5 w-3.5 text-[#D7BF93]" aria-hidden="true" />
                  <span className="h-px w-8 bg-gradient-to-l from-transparent to-[#B69A68]/75" />
                </div>
              </div>

              {/* Invitation + Subtle Interactive Cue */}
              <motion.div
                animate={isOpening ? { opacity: 0, y: 6 } : { opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                className="space-y-4"
              >
                <p className="font-serif italic text-xl sm:text-2xl text-[#F8F4EC]/95">
                  “A little world of flavour awaits.”
                </p>

                <div className="pt-2 flex flex-col items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#B69A68]/50 bg-[#2C1113]/65 px-5 py-2 text-xs font-medium tracking-[0.18em] uppercase text-[#F1E8DA] shadow-sm">
                    <span className="brass-breathe h-1.5 w-1.5 rounded-full bg-[#D7BF93]" />
                    <span>Tap anywhere to enter</span>
                  </span>
                </div>
              </motion.div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
