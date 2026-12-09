'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

let activePortalCount = 0;
let savedBodyOverflow: string | null = null;

function lockBodyScroll() {
  if (typeof document === 'undefined') return () => undefined;
  if (activePortalCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activePortalCount += 1;

  return () => {
    activePortalCount = Math.max(0, activePortalCount - 1);
    if (activePortalCount === 0 && typeof document !== 'undefined') {
      document.body.style.overflow = savedBodyOverflow ?? '';
      savedBodyOverflow = null;
    }
  };
}

export interface AdminOverlayPortalProps {
  variant?: 'modal' | 'drawer';
  onClose: () => void;
  ariaLabel?: string;
  children: React.ReactNode;
}

/**
 * Renders admin dialogs and slide-over drawers directly in document.body above
 * sticky headers and sidebars, with consistent backdrop-click, Escape-key,
 * and scroll-lock handling.
 */
export function AdminOverlayPortal({
  variant = 'modal',
  onClose,
  ariaLabel,
  children,
}: AdminOverlayPortalProps) {
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  const pointerStartedOnBackdrop = useRef(false);

  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
    const unlock = lockBodyScroll();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unlock();
    };
  }, []);

  if (!mounted || typeof document === 'undefined') {
    return null;
  }

  const containerClassName =
    variant === 'drawer'
      ? 'fixed inset-0 z-[75] flex justify-end bg-dark-brown/45 backdrop-blur-[3px]'
      : 'fixed inset-0 z-[75] flex items-center justify-center bg-dark-brown/45 backdrop-blur-[3px] p-4';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      className={containerClassName}
      onMouseDown={(e) => {
        pointerStartedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pointerStartedOnBackdrop.current && e.target === e.currentTarget) {
          onCloseRef.current();
        }
        pointerStartedOnBackdrop.current = false;
      }}
    >
      {children}
    </div>,
    document.body
  );
}
