'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type HTMLMotionProps,
  type Variants,
} from 'framer-motion';

/**
 * Hydration-safe reduced-motion hook: returns `false` on SSR & initial client hydration
 * so Framer Motion static-exported DOM never diverges (avoiding React #418), then
 * immediately syncs to the user's `prefers-reduced-motion` media preference after mount.
 */
export function useSafeReducedMotion(): boolean {
  const prefersReduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return mounted && Boolean(prefersReduced);
}

export const EDITORIAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const MOTION_TIMINGS = {
  fast: 0.15,
  hover: 0.19,
  micro: 0.2,
  dropdown: 0.22,
  interactive: 0.24,
  modal: 0.28,
  page: 0.5,
  reveal: 0.58,
  hero: 1.0,
  curtainOpen: 1.9,
} as const;

export const MOTION_VARIANTS: Record<string, Variants> = {
  fadeUp: {
    hidden: { opacity: 0, y: 22 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_TIMINGS.reveal, ease: EDITORIAL_EASE },
    },
  },
  fadeDown: {
    hidden: { opacity: 0, y: -16 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.5, ease: EDITORIAL_EASE },
    },
  },
  fadeIn: {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { duration: MOTION_TIMINGS.reveal, ease: EDITORIAL_EASE },
    },
  },
  staggerChildren: {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: 0.09,
        delayChildren: 0.04,
      },
    },
  },
  imageReveal: {
    hidden: {
      opacity: 0,
      clipPath: 'inset(10% 0% 10% 0% round 18px)',
      scale: 1.06,
    },
    visible: {
      opacity: 1,
      clipPath: 'inset(0% 0% 0% 0% round 18px)',
      scale: 1,
      transition: { duration: 0.85, ease: EDITORIAL_EASE },
    },
  },
  scaleReveal: {
    hidden: { opacity: 0, scale: 0.94 },
    visible: {
      opacity: 1,
      scale: 1,
      transition: { duration: 0.6, ease: EDITORIAL_EASE },
    },
  },
  slideFromLeft: {
    hidden: { opacity: 0, x: -24 },
    visible: {
      opacity: 1,
      x: 0,
      transition: { duration: MOTION_TIMINGS.reveal, ease: EDITORIAL_EASE },
    },
  },
  slideFromRight: {
    hidden: { opacity: 0, x: 24 },
    visible: {
      opacity: 1,
      x: 0,
      transition: { duration: MOTION_TIMINGS.reveal, ease: EDITORIAL_EASE },
    },
  },
  textReveal: {
    hidden: { opacity: 0, y: '105%' },
    visible: {
      opacity: 1,
      y: '0%',
      transition: { duration: 0.72, ease: EDITORIAL_EASE },
    },
  },
  subtleParallax: {
    hidden: { opacity: 0, y: 28 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_TIMINGS.hero, ease: EDITORIAL_EASE },
    },
  },
};

export function ScrollProgressBar({ className = '' }: { className?: string }) {
  const prefersReduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  if (prefersReduced) {
    return null;
  }

  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className={`h-[2px] w-full origin-left bg-cognac/85 will-change-transform ${className}`}
    />
  );
}

export function PageTransitionWrapper({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface EditorialRevealProps extends Omit<HTMLMotionProps<'div'>, 'children'> {
  children: React.ReactNode;
  delay?: number;
  yOffset?: number;
}

export function EditorialReveal({
  children,
  delay = 0,
  yOffset = 22,
  className = '',
  ...rest
}: EditorialRevealProps) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{ duration: 0.65, delay, ease: EDITORIAL_EASE }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function SlideReveal({
  children,
  direction = 'left',
  delay = 0,
  className = '',
}: {
  children: React.ReactNode;
  direction?: 'left' | 'right';
  delay?: number;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  const xStart = direction === 'left' ? -24 : 24;

  return (
    <motion.div
      initial={{ opacity: 0, x: xStart }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: MOTION_TIMINGS.reveal, delay, ease: EDITORIAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function TextReveal({
  children,
  delay = 0,
  immediate = false,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  immediate?: boolean;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <span className={`inline-block ${className}`}>{children}</span>;
  }

  return (
    <span className={`inline-block overflow-hidden align-bottom ${className}`}>
      <motion.span
        className="inline-block will-change-transform"
        initial={{ opacity: 0, y: '105%' }}
        {...(immediate
          ? { animate: { opacity: 1, y: '0%' } }
          : {
              whileInView: { opacity: 1, y: '0%' },
              viewport: { once: true, amount: 0.25 },
            })}
        transition={{ duration: 0.72, delay, ease: EDITORIAL_EASE }}
      >
        {children}
      </motion.span>
    </span>
  );
}

export function ImageMaskReveal({
  children,
  delay = 0,
  immediate = false,
  roundedClass = 'rounded-[18px]',
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  immediate?: boolean;
  roundedClass?: string;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={`${roundedClass} overflow-hidden ${className}`}>{children}</div>;
  }

  return (
    <motion.div
      initial={{
        opacity: 0.2,
        clipPath: 'inset(10% 0% 10% 0% round 18px)',
        scale: 1.07,
      }}
      {...(immediate
        ? {
            animate: {
              opacity: 1,
              clipPath: 'inset(0% 0% 0% 0% round 18px)',
              scale: 1,
            },
          }
        : {
            whileInView: {
              opacity: 1,
              clipPath: 'inset(0% 0% 0% 0% round 18px)',
              scale: 1,
            },
            viewport: { once: true, amount: 0.16 },
          })}
      transition={{ duration: 0.9, delay, ease: EDITORIAL_EASE }}
      className={`${roundedClass} overflow-hidden will-change-transform ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function BorderDrawReveal({
  children,
  delay = 0,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0.25, clipPath: 'inset(0% 100% 0% 0%)' }}
      whileInView={{ opacity: 1, clipPath: 'inset(0% 0% 0% 0%)' }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.95, delay, ease: EDITORIAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerContainer({
  children,
  className = '',
  staggerDelay = 0.08,
}: {
  children: React.ReactNode;
  className?: string;
  staggerDelay?: number;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.1 }}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: staggerDelay,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 18 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.55, ease: EDITORIAL_EASE },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function ParallaxFrame({
  children,
  className = '',
  offset = 36,
}: {
  children: React.ReactNode;
  className?: string;
  offset?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-offset, offset]);

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div ref={ref} className={`overflow-hidden ${className}`}>
      <motion.div style={{ y }} className="h-full w-full will-change-transform">
        {children}
      </motion.div>
    </div>
  );
}

export function SubtleFloat({
  children,
  className = '',
  amplitude = 6,
  duration = 5.5,
}: {
  children: React.ReactNode;
  className?: string;
  amplitude?: number;
  duration?: number;
}) {
  const prefersReduced = useSafeReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      animate={{ y: [-amplitude, amplitude, -amplitude] }}
      transition={{ duration, repeat: Infinity, ease: 'easeInOut' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * PourScrollRibbon — Atmospheric thin amber coffee-pour vertical stream running
 * along editorial homepage sections based on natural scroll progress (no scroll lock).
 */
export function PourScrollRibbon({
  targetRef,
  className = '',
}: {
  targetRef: React.RefObject<HTMLElement | null>;
  className?: string;
}) {
  const prefersReduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll({
    target: targetRef,
    offset: ['start center', 'end center'],
  });
  const scaleY = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 26,
    restDelta: 0.001,
  });

  if (prefersReduced) {
    return (
      <div
        aria-hidden="true"
        className={`w-[1.5px] bg-gradient-to-b from-cognac/15 via-cognac/55 to-cognac/15 ${className}`}
      />
    );
  }

  return (
    <div aria-hidden="true" className={`relative w-[2px] overflow-hidden rounded-full bg-beige-border/45 ${className}`}>
      <motion.div
        style={{ scaleY }}
        className="h-full w-full origin-top rounded-full bg-gradient-to-b from-brass via-cognac to-terracotta will-change-transform"
      />
    </div>
  );
}

/**
 * SilkPageReveal — Soft billowing ivory/champagne SVG silk ribbon & fabric shadow unveil
 * for brand storytelling (/about), keeping underlying text crisp & accessible immediately.
 */
export function SilkPageReveal({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const prefersReduced = useSafeReducedMotion();
  const gradientId = React.useId();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <motion.div
        initial={{ opacity: 0.9, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.08 }}
        transition={{ duration: 0.78, delay, ease: EDITORIAL_EASE }}
      >
        {children}
      </motion.div>
      <motion.div
        aria-hidden="true"
        initial={{ x: '-22%', opacity: 0.65 }}
        whileInView={{ x: '115%', opacity: 0 }}
        viewport={{ once: true, amount: 0.08 }}
        transition={{ duration: 1.15, delay, ease: EDITORIAL_EASE }}
        className="pointer-events-none absolute inset-y-0 left-0 w-3/4 will-change-transform"
      >
        <svg viewBox="0 0 400 400" preserveAspectRatio="none" className="h-full w-full">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(255, 252, 246, 0)" />
              <stop offset="42%" stopColor="rgba(248, 244, 236, 0.72)" />
              <stop offset="56%" stopColor="rgba(241, 232, 218, 0.85)" />
              <stop offset="72%" stopColor="rgba(182, 154, 104, 0.16)" />
              <stop offset="100%" stopColor="rgba(255, 252, 246, 0)" />
            </linearGradient>
          </defs>
          <path
            d="M40,0 C110,120 10,260 95,400 L355,400 C275,260 375,120 305,0 Z"
            fill={`url(#${gradientId})`}
          />
        </svg>
      </motion.div>
    </div>
  );
}

/**
 * PondRippleSurface — Emits concentric dual-ring watercolor ripple from the user's
 * exact pointer/tap coordinates (never continuous, zero layout shift, accessible fallback).
 */
export function PondRippleSurface({
  children,
  className = '',
  rippleColor = 'rgba(180, 98, 51, 0.36)',
}: {
  children: React.ReactNode;
  className?: string;
  rippleColor?: string;
}) {
  const prefersReduced = useSafeReducedMotion();
  const [ripple, setRipple] = React.useState<{ id: number; x: number; y: number; size: number } | null>(null);

  const triggerRipple = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX > 0 ? e.clientX - rect.left : rect.width / 2;
    const y = e.clientY > 0 ? e.clientY - rect.top : rect.height / 2;
    const size = Math.max(rect.width, rect.height) * 1.5;
    setRipple({ id: Date.now(), x, y, size });
  };

  return (
    <div
      onPointerDown={triggerRipple}
      className={`relative overflow-hidden ${className}`}
    >
      {children}
      {ripple && (
        <React.Fragment key={ripple.id}>
          <span
            aria-hidden="true"
            onAnimationEnd={() => setRipple((curr) => (curr?.id === ripple.id ? null : curr))}
            className="pond-ripple-ring pointer-events-none absolute z-20 rounded-full"
            style={{
              left: ripple.x,
              top: ripple.y,
              width: ripple.size,
              height: ripple.size,
              border: '1.5px solid rgba(255, 252, 246, 0.72)',
              background: `radial-gradient(circle, ${rippleColor} 0%, rgba(182, 154, 104, 0.14) 48%, transparent 72%)`,
            }}
          />
          <span
            aria-hidden="true"
            className="pond-ripple-ring pointer-events-none absolute z-20 rounded-full"
            style={{
              left: ripple.x,
              top: ripple.y,
              width: ripple.size * 0.65,
              height: ripple.size * 0.65,
              animationDelay: '75ms',
              border: '1px solid rgba(182, 154, 104, 0.65)',
            }}
          />
        </React.Fragment>
      )}
    </div>
  );
}
