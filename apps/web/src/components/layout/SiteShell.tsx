'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { CartDrawer } from '@/components/cart/CartDrawer';
import { OrderingModal } from '@/components/ordering/OrderingModal';
import { ToastViewport } from './ToastViewport';

export function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const isAdminRoute = pathname.startsWith('/admin');

  if (isAdminRoute) {
    return (
      <>
        <main className="flex-1 min-h-screen">{children}</main>
        <ToastViewport />
      </>
    );
  }

  return (
    <>
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
      <CartDrawer />
      <OrderingModal />
      <ToastViewport />
    </>
  );
}
