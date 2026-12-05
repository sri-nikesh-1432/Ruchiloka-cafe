'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';
import { ToranBorderStrip } from '@/components/brand/TraditionalOrnaments';
import { EDITORIAL_EASE, useSafeReducedMotion } from '@/components/motion/MotionPrimitives';

const SESSION_KEY = 'ruchiloka_curtain_seen_v1';
const REPLAY_EVENT = 'ruchiloka:replay-curtain';

// Total stage parting duration (~2.3s) tuned for weighted tie-back velvet physics
const OPEN_DURATION_MS = 2300;
const FAILSAFE_TIMEOUT_MS = 3300;

export function triggerCurtainReplay(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(REPLAY_EVENT));
}

function easeTheatreDrapery(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Generates organic, non-uniform pleat intervals [0..1] so folds never look
 * like mechanical uniform accordion stripes.
 */
function buildPleatSplits(count: number, seedOffset: number): number[] {
  const weights: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    // Broad plush bellies interspersed with deeper tucked pleats near waist/center
    const w =
      0.86 +
      0.24 * Math.sin(i * 1.65 + seedOffset) +
      0.12 * Math.cos(i * 2.9 + seedOffset * 1.4);
    const clamped = Math.max(0.58, w);
    weights.push(clamped);
    sum += clamped;
  }
  const splits: number[] = [0];
  let acc = 0;
  for (let i = 0; i < count; i++) {
    acc += weights[i] / sum;
    splits.push(i === count - 1 ? 1 : acc);
  }
  return splits;
}

const DESKTOP_SPLITS_L = buildPleatSplits(16, 0.2);
const DESKTOP_SPLITS_R = buildPleatSplits(16, 1.8);
const MOBILE_SPLITS_L = buildPleatSplits(10, 0.4);
const MOBILE_SPLITS_R = buildPleatSplits(10, 1.5);

/**
 * Tileable brushed-velvet nap weave pattern created once per session.
 */
function createVelvetGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 96;
  tile.height = 96;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  const img = tctx.createImageData(96, 96);
  const d = img.data;
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < 96; x++) {
      const idx = (y * 96 + x) * 4;
      const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const frac = n - Math.floor(n);
      const streak = Math.sin(y * 0.42 + x * 0.08) * 0.5 + 0.5;
      const val = Math.round(124 + (frac - 0.5) * 34 + streak * 18);
      d[idx] = val;
      d[idx + 1] = Math.round(val * 0.2);
      d[idx + 2] = Math.round(val * 0.24);
      d[idx + 3] = 20;
    }
  }
  tctx.putImageData(img, 0, 0);
  return ctx.createPattern(tile, 'repeat');
}

/**
 * Renders one theatrical velvet drape panel (`left` or `right`) faithfully
 * reproducing the physical stage tie-back reference:
 *  - progress = 0: Closed plumb vertical velvet folds meeting cleanly at center seam
 *    with plush layered floor puddles along the bottom stage edge (no hard strokes).
 *  - 0 < progress < 1: Upper panel pulls toward the wings while gathering into a
 *    deep, rounded overhanging J/U tie-back belly (~52% height) cinched into a tight
 *    pinch cuff, casting shadow across the flaring lower skirt and crumpled floor heaps.
 */
function drawVelvetHalfCurtain(
  ctx: CanvasRenderingContext2D,
  grainPattern: CanvasPattern | null,
  side: 'left' | 'right',
  W: number,
  H: number,
  progress: number,
  isMobile: boolean
) {
  const dir = side === 'left' ? -1 : 1;
  const centerX = W / 2;
  const splits = isMobile
    ? side === 'left'
      ? MOBILE_SPLITS_L
      : MOBILE_SPLITS_R
    : side === 'left'
      ? DESKTOP_SPLITS_L
      : DESKTOP_SPLITS_R;
  const numPleats = splits.length - 1;
  const rows = 14;
  const wingX = side === 'left' ? -52 : W + 52;

  const pSmooth = easeTheatreDrapery(progress);
  const swagBell = Math.sin(progress * Math.PI);
  const travelSpan = W * 0.56 + 92;
  const basePull = pSmooth * travelSpan;
  const floorLift = swagBell * (isMobile ? 12 : 20);

  // Inner edge boundary matching the exact uploaded theatre reference proportions:
  // At p=0: straight vertical center seam (x = centerX).
  // At p=0.5 (1440px): Top opens to ~30%W, Waist pinches back to ~15%W, Lower tail flares to ~26%W!
  const xTopInner = centerX + dir * Math.max(0, basePull - W * (isMobile ? 0.08 : 0.11) * swagBell);
  const xWaistPinch = centerX + dir * (basePull + W * (isMobile ? 0.05 : 0.045) * swagBell);
  const xFloorEdge = centerX + dir * Math.max(0, basePull - W * (isMobile ? 0.055 : 0.07) * swagBell);

  const getColumnInnerX = (v: number): number => {
    const waistV = 0.53;
    let baseX: number;
    if (v <= waistV) {
      const u = v / waistV;
      // Smooth proscenium arch sweep from upper rod down to waist pinch
      const curve = Math.pow(u, 0.85);
      baseX = xTopInner + (xWaistPinch - xTopInner) * curve;
    } else {
      const u = (v - waistV) / (1 - waistV);
      // Natural heavy velvet cascade flaring forward down to stage floor
      const flare = Math.sin(u * (Math.PI / 2)) * 0.92 + u * 0.08;
      baseX = xWaistPinch + (xFloorEdge - xWaistPinch) * flare;
    }
    const gentleRipple = swagBell * Math.sin(v * 5.2 + (side === 'left' ? 0 : 1.1)) * 3;
    const overlapClosed = (1 - Math.min(1, progress * 5)) * 2.5;
    return baseX - dir * overlapClosed + dir * gentleRipple;
  };

  // --- LAYER 1: FULL-HEIGHT DRAPED VELVET COLUMN & LOWER FLARED TAIL ---
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(wingX, -4);
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    ctx.lineTo(getColumnInnerX(v), v * (H - floorLift));
  }
  ctx.lineTo(wingX, H + 4);
  ctx.closePath();
  ctx.clip();

  // Deep oxblood cavity base preventing any anti-aliasing seams between folds
  ctx.fillStyle = '#1E0306';
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < numPleats; i++) {
    const f0 = splits[i];
    const f1 = splits[i + 1];

    const getRibbonX = (f: number, v: number) => {
      const inner = getColumnInnerX(v);
      const outer = wingX;
      // Cinch folds smoothly toward waist tie-back strictly during parting
      const pinch = Math.exp(-Math.pow((v - 0.53) / 0.24, 2)) * 0.34 * swagBell;
      const sway = Math.sin(v * 3.2 + i * 0.9) * (0.008 * (1 - swagBell * 0.5));
      const fPinched = Math.min(1, Math.max(0, Math.pow(f, Math.max(0.68, 1 - pinch)) + sway));
      return outer + (inner - outer) * fPinched;
    };

    ctx.beginPath();
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const x = getRibbonX(f0, v);
      if (r === 0) ctx.moveTo(x, v * (H - floorLift));
      else ctx.lineTo(x, v * (H - floorLift));
    }
    for (let r = rows; r >= 0; r--) {
      const v = r / rows;
      const x = getRibbonX(f1, v);
      ctx.lineTo(x, v * (H - floorLift));
    }
    ctx.closePath();

    const xWaist1 = getRibbonX(f0, 0.5);
    const xWaist2 = getRibbonX(f1, 0.5);
    const xFloor1 = getRibbonX(f0, 0.9);
    const xFloor2 = getRibbonX(f1, 0.9);
    // Use the wider fold span (lower flare vs waist) so gradient never clamps to flat dark past waist pinch
    const useFloor = Math.abs(xFloor2 - xFloor1) >= Math.abs(xWaist2 - xWaist1);
    const x1 = useFloor ? xFloor1 : xWaist1;
    const x2 = useFloor ? xFloor2 : xWaist2;
    if (Math.abs(x2 - x1) < 1) continue;
    const grad = ctx.createLinearGradient(x1, 0, x2, 0);
    const tone = Math.sin(i * 1.9 + (side === 'left' ? 0.2 : 1.4));
    const midCrimson = Math.round(118 + tone * 14);
    const crestVelvet = Math.round(188 + tone * 18);
    const sheenRim = Math.round(218 + tone * 14);
    const deepCrease = Math.round(52 + tone * 8);

    if (side === 'left') {
      grad.addColorStop(0, '#140204');
      grad.addColorStop(0.22, `rgb(${deepCrease}, 7, 12)`);
      grad.addColorStop(0.54, `rgb(${midCrimson}, 15, 23)`);
      grad.addColorStop(0.74, `rgb(${crestVelvet}, 29, 41)`);
      grad.addColorStop(0.84, `rgb(${sheenRim}, 48, 59)`);
      grad.addColorStop(0.95, `rgb(${deepCrease}, 8, 13)`);
      grad.addColorStop(1, '#120204');
    } else {
      grad.addColorStop(0, '#120204');
      grad.addColorStop(0.05, `rgb(${deepCrease}, 8, 13)`);
      grad.addColorStop(0.16, `rgb(${sheenRim}, 48, 59)`);
      grad.addColorStop(0.26, `rgb(${crestVelvet}, 29, 41)`);
      grad.addColorStop(0.46, `rgb(${midCrimson}, 15, 23)`);
      grad.addColorStop(0.78, `rgb(${deepCrease}, 7, 12)`);
      grad.addColorStop(1, '#140204');
    }

    ctx.fillStyle = grad;
    ctx.fill();
  }

  // Stage proscenium chiaroscuro lighting: gentle warm overhead spotlight, rich peripheral shadow
  const vertShade = ctx.createLinearGradient(0, 0, 0, H);
  vertShade.addColorStop(0, 'rgba(14, 2, 4, 0.56)');
  vertShade.addColorStop(0.18, 'rgba(72, 10, 16, 0.04)');
  vertShade.addColorStop(0.5, 'rgba(184, 34, 46, 0.05)');
  vertShade.addColorStop(0.86, 'rgba(26, 4, 7, 0.28)');
  vertShade.addColorStop(1, 'rgba(14, 2, 4, 0.58)');
  ctx.fillStyle = vertShade;
  ctx.fillRect(0, 0, W, H);

  if (grainPattern) {
    ctx.fillStyle = grainPattern;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();

  // Soft center vertical shadow where left and right drapes meet when closed
  if (progress < 0.08) {
    const seamAlpha = (1 - progress / 0.08) * 0.55;
    const seamGrad = ctx.createLinearGradient(centerX - 18, 0, centerX + 18, 0);
    seamGrad.addColorStop(0, 'rgba(12, 2, 4, 0)');
    seamGrad.addColorStop(0.5, `rgba(12, 2, 4, ${seamAlpha})`);
    seamGrad.addColorStop(1, 'rgba(12, 2, 4, 0)');
    ctx.fillStyle = seamGrad;
    ctx.fillRect(centerX - 18, 0, 36, H - 18);
  }

  // --- LAYER 2: MONOTONIC OVERHANGING TIED-BACK SWAG POUCH (Zero Self-Intersection!) ---
  const pouchEngage = Math.min(1, Math.max(0, (progress - 0.05) / 0.14));
  if (swagBell > 0.05 && pouchEngage > 0.01) {
    const waistV = 0.53;
    const waistY = H * waistV;
    const swagRibbons = isMobile ? 7 : 9;
    const steps = 14;
    const bandWidthTop = (W * (isMobile ? 0.34 : 0.28)) * pouchEngage;
    const bandWidthWaist = (W * (isMobile ? 0.14 : 0.11)) * pouchEngage;

    // Strictly ordered from s=0 (outer wing side of pouch) to s=1 (innermost sunlit rim)
    // Guaranteed zero ribbon crossings because at every t, x moves strictly from outer -> inner!
    const getSwagBoundariesX = (t: number): [number, number] => {
      const u = 1 - t;
      const p0In = xTopInner;
      const p1In = xWaistPinch;
      const c1In = p0In - dir * (W * 0.014 * swagBell * pouchEngage);
      const c2In = p1In - dir * (W * (isMobile ? 0.068 : 0.06) * swagBell * pouchEngage);
      const innerX = u * u * u * p0In + 3 * u * u * t * c1In + 3 * u * t * t * c2In + t * t * t * p1In;

      const p0Out = xTopInner + dir * bandWidthTop;
      const p1Out = xWaistPinch + dir * bandWidthWaist;
      const c1Out = p0Out;
      const c2Out = p1Out + dir * (W * 0.02 * swagBell * pouchEngage);
      const outerX = u * u * u * p0Out + 3 * u * u * t * c1Out + 3 * u * t * t * c2Out + t * t * t * p1Out;
      return [outerX, innerX];
    };

    const pouchPoint = (s: number, t: number): [number, number] => {
      const [outerX, innerX] = getSwagBoundariesX(t);
      const mappedS = Math.pow(s, 0.92);
      const x = outerX + (innerX - outerX) * mappedS;
      // Smooth monotonic teardrop sag along crescent without upward foldback
      const sagDrop = Math.sin(t * Math.PI) * (H * 0.088) * Math.pow(s, 0.85) * swagBell * pouchEngage;
      const y = -6 + t * (waistY + 12) + sagDrop;
      return [x, y];
    };

    // Cast localized soft drop-shadow directly beneath the lower overhanging belly rim
    ctx.save();
    ctx.beginPath();
    for (let st = 4; st <= steps; st++) {
      const [x, y] = pouchPoint(1, st / steps);
      if (st === 4) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let st = steps; st >= 4; st--) {
      const t = st / steps;
      const [x, y] = pouchPoint(1, t);
      const drop = (isMobile ? 16 : 24) * swagBell * ((t - 0.2) / 0.8);
      ctx.lineTo(x - dir * 4, y + drop);
    }
    ctx.closePath();
    ctx.fillStyle = `rgba(12, 2, 4, ${0.42 * swagBell})`;
    ctx.fill();
    ctx.restore();

    // Paint rich ruby-crimson foreground swag pleats (gradient always aligned wing->center)
    ctx.save();
    ctx.globalAlpha = pouchEngage;
    for (let k = 0; k < swagRibbons; k++) {
      const s0 = k / swagRibbons;
      const s1 = (k + 1) / swagRibbons;

      ctx.beginPath();
      for (let st = 0; st <= steps; st++) {
        const [x, y] = pouchPoint(s0, st / steps);
        if (st === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let st = steps; st >= 0; st--) {
        const [x, y] = pouchPoint(s1, st / steps);
        ctx.lineTo(x, y);
      }
      ctx.closePath();

    const [gx0, gy0] = pouchPoint(s0, 0.42);
    const [gx1, gy1] = pouchPoint(s1, 0.42);
    const sGrad = ctx.createLinearGradient(
      Math.abs(gx1 - gx0) > 1 ? gx0 : gx0 - dir * 12,
      gy0,
      gx1,
      gy1
    );
      const boost = Math.sin(k * 1.65) * 16;
      const rimGlow = Math.round(k >= swagRibbons - 2 ? 22 : 0);
      // s0 is outer wing edge, s1 is inner sunlit edge -> highlight blooms toward center light
      sGrad.addColorStop(0, '#1A0306');
      sGrad.addColorStop(0.22, `rgb(${Math.round(92 + boost * 0.5)}, 12, 18)`);
      sGrad.addColorStop(0.55, `rgb(${Math.round(164 + boost + rimGlow)}, 24, 34)`);
      sGrad.addColorStop(0.78, `rgb(${Math.round(212 + boost + rimGlow)}, 42, 54)`);
      sGrad.addColorStop(0.92, `rgb(${Math.round(138 + boost * 0.5)}, 18, 26)`);
      sGrad.addColorStop(1, '#260408');
      ctx.fillStyle = sGrad;
      ctx.fill();
    }

    // Subtle burnished brass-crimson waist tie-back cord accent around the cinched waist
    if (swagBell > 0.16) {
      const [knotInX, knotInY] = pouchPoint(0.95, 0.98);
      const [knotOutX, knotOutY] = pouchPoint(0.08, 0.96);
      ctx.beginPath();
      ctx.moveTo(knotInX, knotInY - 2);
      ctx.quadraticCurveTo(
        (knotInX + knotOutX) / 2,
        Math.max(knotInY, knotOutY) + 9,
        knotOutX,
        knotOutY
      );
      ctx.strokeStyle = `rgba(182, 154, 104, ${0.76 * swagBell})`;
      ctx.lineWidth = isMobile ? 2.5 : 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- LAYER 3: ORGANIC PAINTERLY POOLED FLOOR VELVET HEAPS (Zero Wireframe Strokes!) ---
  const floorBaseX = getColumnInnerX(1);
  if ((side === 'left' && floorBaseX > -140) || (side === 'right' && floorBaseX < W + 140)) {
    ctx.save();
    const puddleHeight = isMobile ? 30 : 48;
    const isClosed = progress < 0.04;
    const inwardTrail = isClosed ? 8 : (isMobile ? 24 : 38) * Math.min(1, 0.45 + swagBell);
    const floorInnerTipX = Math.max(-40, Math.min(W + 40, floorBaseX - dir * inwardTrail));

    // 3 lush overlapping S-curve fabric lobes with contoured shadow (zero rectangular box edge)
    const lobes = [
      { ext: 1.0, heightScale: 0.72, phase: 0.0, topRgb: '148, 22, 32', midRgb: '78, 10, 16' },
      { ext: 0.86, heightScale: 0.92, phase: 1.2, topRgb: '176, 30, 42', midRgb: '96, 14, 21' },
      { ext: 0.68, heightScale: 0.64, phase: 2.3, topRgb: '198, 42, 52', midRgb: '112, 16, 24' },
    ];

    for (let li = 0; li < lobes.length; li++) {
      const lobe = lobes[li];
      const lobeTipX = floorBaseX - dir * (inwardTrail * lobe.ext);
      const maxH = puddleHeight * lobe.heightScale;

      ctx.beginPath();
      ctx.moveTo(wingX, H + 4);
      ctx.lineTo(wingX, H - maxH * 0.58);

      const wavePts = 10;
      for (let wi = 1; wi <= wavePts; wi++) {
        const u = wi / wavePts;
        const nextX = wingX + (lobeTipX - wingX) * u;
        const prevX = wingX + (lobeTipX - wingX) * ((wi - 0.5) / wavePts);
        const swell =
          Math.abs(Math.sin(u * Math.PI * 2.5 + progress * 4.2 + lobe.phase)) * maxH * 0.68;
        const taper = u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
        const crestY = H - (maxH * 0.32 + swell) * taper;
        ctx.quadraticCurveTo(prevX, Math.min(H - 2, crestY - 6 * taper), nextX, Math.min(H, crestY));
      }

      ctx.lineTo(lobeTipX, H + 4);
      ctx.closePath();

      if (li === 0) {
        ctx.shadowColor = 'rgba(12, 2, 4, 0.7)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = -4;
      } else {
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }

      const pGrad = ctx.createLinearGradient(0, H - maxH, 0, H);
      pGrad.addColorStop(0, `rgb(${lobe.topRgb})`);
      pGrad.addColorStop(0.45, `rgb(${lobe.midRgb})`);
      pGrad.addColorStop(1, '#1A0306');
      ctx.fillStyle = pGrad;
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.restore();
  }
}

export function TheatreCurtainEntrance() {
  const prefersReduced = useSafeReducedMotion();
  const [stage, setStage] = useState<'idle' | 'opening' | 'done'>('idle');
  const [hydrated, setHydrated] = useState(false);
  const [canvasFailed, setCanvasFailed] = useState(false);
  const [fadeLabel, setFadeLabel] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const grainRef = useRef<CanvasPattern | null>(null);
  const progressRef = useRef(0);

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
      // Proceed gracefully
    }

    const onReplay = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      progressRef.current = 0;
      setFadeLabel(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
      setStage('idle');
    };
    window.addEventListener(REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(REPLAY_EVENT, onReplay);
  }, []);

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
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage limits
    }
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    setStage('done');
  }, []);

  const renderScene = useCallback((progress: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCanvasFailed(true);
      return;
    }
    if (!grainRef.current) {
      grainRef.current = createVelvetGrainPattern(ctx);
    }

    // Cap backing DPR to 1.5 for locked 60fps performance across software & mobile GPUs
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Warm ivory theatrical stage plinth + radial ambient light spilling through opening drapes
    if (progress > 0.02 && progress < 0.94) {
      const stageAlpha = Math.sin(progress * Math.PI);
      const lipHeight = W < 640 ? 22 : 34;
      const lipGrad = ctx.createLinearGradient(0, H - lipHeight, 0, H);
      lipGrad.addColorStop(0, `rgba(244, 236, 224, ${stageAlpha * 0.92})`);
      lipGrad.addColorStop(0.45, `rgba(224, 207, 182, ${stageAlpha * 0.95})`);
      lipGrad.addColorStop(1, `rgba(176, 152, 122, ${stageAlpha * 0.96})`);
      ctx.fillStyle = lipGrad;
      ctx.fillRect(0, H - lipHeight, W, lipHeight);

      // Soft warm golden-cream radial bloom through central parting gap that clears cleanly
      const glowAlpha = Math.sin(Math.min(1, progress / 0.85) * Math.PI) * 0.34;
      if (glowAlpha > 0.01) {
        const glow = ctx.createRadialGradient(
          W / 2,
          H * 0.48,
          8,
          W / 2,
          H * 0.48,
          Math.max(W, H) * (0.24 + progress * 0.42)
        );
        glow.addColorStop(0, `rgba(255, 252, 246, ${glowAlpha})`);
        glow.addColorStop(0.55, `rgba(218, 192, 148, ${glowAlpha * 0.36})`);
        glow.addColorStop(1, 'rgba(255, 252, 246, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
      }
    }

    const isMobile = W < 640;
    drawVelvetHalfCurtain(ctx, grainRef.current, 'left', W, H, progress, isMobile);
    drawVelvetHalfCurtain(ctx, grainRef.current, 'right', W, H, progress, isMobile);
  }, []);

  useEffect(() => {
    if (stage === 'done') return undefined;
    if (stage === 'idle') {
      progressRef.current = 0;
      renderScene(0);
    }
    const onResize = () => {
      renderScene(progressRef.current);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [stage, renderScene]);

  const openCurtain = useCallback(
    (skipImmediately = false) => {
      if (stage !== 'idle') return;
      if (skipImmediately) {
        finishCurtain();
        return;
      }

      if (prefersReduced) {
        setStage('opening');
        setFadeLabel(true);
        timerRef.current = window.setTimeout(finishCurtain, 450);
        return;
      }

      setStage('opening');
      setFadeLabel(true);

      let elapsedMs = 0;
      let lastTs = performance.now();
      const pullDuration = OPEN_DURATION_MS - 120;
      timerRef.current = window.setTimeout(finishCurtain, FAILSAFE_TIMEOUT_MS);

      const step = (now: number) => {
        // Clamp frame dt so brief software rasterizer hitches never skip mid-stage drape sweep
        const dt = Math.min(48, Math.max(4, now - lastTs));
        lastTs = now;
        elapsedMs += dt;

        const pullElapsed = Math.max(0, elapsedMs - 100);
        const p = Math.min(1, pullElapsed / pullDuration);
        progressRef.current = p;
        renderScene(p);

        if (p < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          finishCurtain();
        }
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [stage, prefersReduced, renderScene, finishCurtain]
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
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  if (hydrated && stage === 'done') {
    return null;
  }

  return (
    <AnimatePresence>
      {stage !== 'done' && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Ruchiloka Café Grand Entrance — Tap anywhere or press Enter to enter"
          initial={{ opacity: 1 }}
          animate={
            prefersReduced && stage === 'opening'
              ? { opacity: 0, transition: { duration: 0.42, ease: 'easeOut' } }
              : { opacity: 1 }
          }
          exit={{ opacity: 0, transition: { duration: 0.35, ease: EDITORIAL_EASE } }}
          onClick={() => openCurtain(false)}
          className="fixed inset-0 z-[100] select-none cursor-pointer overflow-hidden"
        >
          {canvasFailed && (
            <div aria-hidden="true" className="absolute inset-0 velvet-curtain-surface-left" />
          )}

          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full block"
          />

          {/* Top Proscenium Toran Cornice lifting gracefully as curtains part */}
          <motion.div
            aria-hidden="true"
            initial={{ y: 0, opacity: 1 }}
            animate={fadeLabel ? { y: '-110%', opacity: 0 } : { y: 0, opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.25, ease: EDITORIAL_EASE }}
            className="pointer-events-none absolute inset-x-0 top-0 z-20"
          >
            <div className="h-8 sm:h-11 bg-gradient-to-b from-[#1E0608] via-[#450D12] to-[#5D131A]/90 border-b border-[#B69A68]/50 shadow-[0_10px_28px_rgba(12,3,4,0.7)] flex items-end overflow-hidden">
              <ToranBorderStrip tone="light" className="opacity-35 translate-y-1" />
            </div>
          </motion.div>

          {/* Accessible Skip Button */}
          <div className="absolute right-4 top-4 sm:right-7 sm:top-6 z-40">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openCurtain(true);
              }}
              aria-label="Skip theatre curtain entrance and enter website"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#B69A68]/50 bg-[#25080B]/85 px-3.5 py-1.5 text-xs font-medium tracking-wide text-[#F8F4EC] backdrop-blur-md transition-colors hover:border-[#E4C998] hover:bg-[#3B0D12] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E4C998]"
            >
              <span>Skip</span>
              <X className="h-3.5 w-3.5 text-[#D7BF93]" />
            </button>
          </div>

          {/* Centered Ruchiloka Medallion Seal & Invitation */}
          <div className="relative z-30 flex h-full w-full flex-col items-center justify-center px-6 text-center pointer-events-none">
            <motion.div
              animate={fadeLabel ? { opacity: 0, scale: 1.03 } : { opacity: 1, scale: 1 }}
              transition={{ duration: 0.42, ease: EDITORIAL_EASE }}
              className="flex flex-col items-center max-w-md space-y-5"
            >
              <div className="relative flex items-center justify-center">
                <div
                  aria-hidden="true"
                  className="brass-breathe absolute -inset-4 rounded-full bg-[radial-gradient(circle,rgba(182,154,104,0.3)_0%,transparent_72%)]"
                />
                <div className="relative h-24 w-24 sm:h-28 sm:w-28 rounded-full border-2 border-[#B69A68]/85 bg-[#FFF6D5] p-1.5 shadow-[0_20px_50px_rgba(10,2,3,0.75)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/brand/ruchiloka-logo.png"
                    alt="Ruchiloka Café official emblem"
                    className="h-full w-full rounded-full object-contain"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-sans text-[11px] font-medium uppercase tracking-[0.28em] text-[#E4C998]">
                  Kukatpally · Hyderabad
                </p>
                <h1 className="font-serif text-4xl sm:text-6xl font-semibold tracking-[0.08em] text-[#FFFCF6] drop-shadow-[0_6px_24px_rgba(8,2,2,0.85)]">
                  RUCHILOKA
                </h1>
                <div className="mx-auto flex items-center justify-center gap-3 pt-1">
                  <span className="h-px w-8 bg-gradient-to-r from-transparent to-[#B69A68]/80" />
                  <Sparkles className="h-3.5 w-3.5 text-[#E4C998]" aria-hidden="true" />
                  <span className="h-px w-8 bg-gradient-to-l from-transparent to-[#B69A68]/80" />
                </div>
              </div>

              <div className="space-y-4">
                <p className="font-serif italic text-xl sm:text-2xl text-[#F8F4EC] drop-shadow-[0_2px_10px_rgba(8,2,2,0.8)]">
                  “A little world of flavour awaits.”
                </p>

                <div className="pt-1 flex flex-col items-center">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#B69A68]/60 bg-[#23070A]/80 px-5 py-2 text-xs font-medium tracking-[0.18em] uppercase text-[#F8F4EC] shadow-[0_10px_28px_rgba(8,2,2,0.55)]">
                    <span className="brass-breathe h-1.5 w-1.5 rounded-full bg-[#E4C998]" />
                    <span>Tap anywhere to enter</span>
                  </span>
                </div>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
