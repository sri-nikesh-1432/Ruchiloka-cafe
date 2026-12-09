'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { ToranBorderStrip } from '@/components/brand/TraditionalOrnaments';
import { EDITORIAL_EASE, ScrollProgressBar } from '@/components/motion/MotionPrimitives';

const MENU_DROPDOWN = [
  { href: '/menu', label: 'All Menu & Printed Cards' },
  { href: '/menu/tiffins', label: 'Tiffins (6:30 AM – 11:30 AM)' },
  { href: '/menu/beverages', label: 'Tea & Coffee (6:30 AM – 11:00 PM)' },
  { href: '/menu/continental', label: 'Continental (3:00 PM – 11:00 PM)' },
  { href: '/menu/snacks', label: 'Fries, Burgers & Snacks (3:00 PM – 11:00 PM)' },
];

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/menu', label: 'Our Menu', hasDropdown: true },
  { href: '/about', label: 'About Us' },
  { href: '/gallery', label: 'Gallery' },
  { href: '/workshops', label: 'Workshops' },
  { href: '/reviews', label: 'Reviews' },
  { href: '/timings', label: 'Timings' },
  { href: '/contact', label: 'Contact' },
];

export function Navbar() {
  const pathname = usePathname();
  const isHome = pathname === '/';
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuDropdownOpen, setMenuDropdownOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 28);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setMenuDropdownOpen(false);
  }, [pathname]);

  const overHero = isHome && !scrolled && !mobileOpen;

  const isRouteActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-all duration-300 ${
          overHero
            ? 'bg-cream/65 backdrop-blur-sm text-dark-brown border-b border-beige-border/45'
            : 'liquid-glass-nav text-dark-brown'
        }`}
      >
        {/* Traditional toran border along the top edge matching Ruchiloka's brand artwork */}
        <div className="bg-cream/95 border-b border-beige-border/40">
          <ToranBorderStrip className="opacity-85" />
        </div>

        <div className="editorial-container flex items-center justify-between gap-4 py-2.5">
          <motion.div
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
          >
            <BrandLogo variant="light" layout="lockup" size="md" showSubtext />
          </motion.div>

          {/* Desktop Navigation */}
          <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-7">
            {NAV_LINKS.map((link, idx) => {
              const active = isRouteActive(link.href);

              if (link.hasDropdown) {
                return (
                  <motion.div
                    key={link.href}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: 0.05 * idx, ease: EDITORIAL_EASE }}
                    className="relative"
                    onMouseEnter={() => setMenuDropdownOpen(true)}
                    onMouseLeave={() => setMenuDropdownOpen(false)}
                  >
                    <Link
                      href={link.href}
                      className={`relative inline-flex items-center gap-1 py-1.5 text-sm font-medium tracking-wide transition-colors ${
                        active ? 'text-cognac' : 'text-coffee hover:text-cognac'
                      }`}
                    >
                      <span>{link.label}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 ${
                          menuDropdownOpen ? 'rotate-180 text-cognac' : ''
                        }`}
                      />
                      {active && (
                        <motion.span
                          layoutId="nav-active-underline"
                          transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
                          className="absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full bg-cognac"
                        />
                      )}
                    </Link>

                    <AnimatePresence>
                      {menuDropdownOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 6 }}
                          transition={{ duration: 0.18 }}
                          className="absolute left-0 top-full pt-2 w-72 z-50"
                        >
                          <div className="rounded-2xl border border-beige-border bg-ivory p-2 shadow-editorial">
                            {MENU_DROPDOWN.map((sub) => (
                              <Link
                                key={sub.href}
                                href={sub.href}
                                className="block rounded-xl px-3.5 py-2.5 text-xs font-medium text-dark-brown transition-colors hover:bg-beige-soft hover:text-cognac"
                              >
                                {sub.label}
                              </Link>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              }

              return (
                <motion.div
                  key={link.href}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.05 * idx, ease: EDITORIAL_EASE }}
                >
                  <Link
                    href={link.href}
                    className={`relative inline-block py-1.5 text-sm font-medium tracking-wide transition-colors ${
                      active ? 'text-cognac' : 'text-coffee hover:text-cognac'
                    }`}
                  >
                    {link.label}
                    {active && (
                      <motion.span
                        layoutId="nav-active-underline"
                        transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
                        className="absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full bg-cognac"
                      />
                    )}
                  </Link>
                </motion.div>
              );
            })}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-beige-border bg-ivory text-dark-brown transition-colors hover:bg-beige lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        <ScrollProgressBar />
      </header>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
            className="fixed inset-x-0 top-[92px] z-30 border-b border-beige-border bg-cream/98 px-6 pb-8 pt-6 shadow-editorial backdrop-blur-lg lg:hidden"
          >
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => {
                const active = isRouteActive(link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`flex items-center justify-between rounded-xl px-4 py-3 text-base font-medium transition-colors ${
                      active ? 'bg-beige text-cognac' : 'text-dark-brown hover:bg-beige-soft'
                    }`}
                  >
                    <span>{link.label}</span>
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-cognac" />}
                  </Link>
                );
              })}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
