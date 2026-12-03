'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRightLeft,
  Bell,
  Boxes,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  FolderPlus,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Package,
  PlusSquare,
  Settings,
  Shield,
  Sliders,
  Truck,
  Upload,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import type { PermissionKey, StockAlertDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser, canUserAny, isActiveStaff } from '@/lib/auth/permissions';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { LotusMandalaWatermark, ToranBorderStrip } from '@/components/brand/TraditionalOrnaments';

interface NavGroup {
  title: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ReactNode;
    permission?: PermissionKey;
    anyPermissions?: PermissionKey[];
    badgeCount?: number;
  }>;
}

interface AdminShellProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
  requiredPermission?: PermissionKey;
  requiredAnyPermissions?: PermissionKey[];
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function AdminShell({
  title,
  subtitle,
  breadcrumbs,
  requiredPermission,
  requiredAnyPermissions,
  actions,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, authLoading, logout, pushToast } = useApp();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [activeAlerts, setActiveAlerts] = useState<StockAlertDto[]>([]);

  const loadNotifications = useCallback(async () => {
    if (!canUser(user, 'inventory.view')) return;
    try {
      const list = await api.inventory.listAlerts({ status: 'ACTIVE' });
      setActiveAlerts(list);
    } catch {
      // Quietly ignore transient network failure in top notification indicator
    }
  }, [user]);

  useEffect(() => {
    setMobileNavOpen(false);
    setNotifOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!authLoading && !isActiveStaff(user)) {
      router.replace(`/admin/login?next=${encodeURIComponent(pathname || '/admin/dashboard')}`);
    }
  }, [authLoading, user, pathname, router]);

  useEffect(() => {
    if (isActiveStaff(user) && canUser(user, 'inventory.view')) {
      void loadNotifications();
    }
  }, [user, loadNotifications]);

  if (authLoading || !isActiveStaff(user)) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-6">
        <BrandLogo variant="light" layout="badge" size="lg" href="/" showSubtext />
        <div className="mt-6 flex items-center gap-3 rounded-full border border-beige-border bg-ivory px-6 py-3 shadow-card">
          <Loader2 className="h-4 w-4 animate-spin text-cognac" />
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-coffee">
            Verifying Staff Credentials…
          </span>
        </div>
      </div>
    );
  }

  const authorized = requiredPermission
    ? canUser(user, requiredPermission)
    : requiredAnyPermissions
      ? canUserAny(user, requiredAnyPermissions)
      : true;

  const navGroups: NavGroup[] = [
    {
      title: 'Overview',
      items: [
        {
          href: '/admin/dashboard',
          label: 'Dashboard Overview',
          icon: <LayoutDashboard className="h-4 w-4" />,
        },
      ],
    },
    {
      title: 'Inventory & Stockroom',
      items: [
        {
          href: '/admin/inventory',
          label: 'Quick Stock (+/-)',
          icon: <Sliders className="h-4 w-4" />,
          permission: 'inventory.view',
        },
        {
          href: '/admin/inventory/products',
          label: 'All Products',
          icon: <Package className="h-4 w-4" />,
          permission: 'inventory.view',
        },
        {
          href: '/admin/inventory/products/new',
          label: 'Add Product',
          icon: <PlusSquare className="h-4 w-4" />,
          permission: 'inventory.create',
        },
        {
          href: '/admin/inventory/uploads',
          label: 'Bulk Upload (Excel/CSV)',
          icon: <Upload className="h-4 w-4" />,
          permission: 'inventory.upload',
        },
        {
          href: '/admin/inventory/alerts',
          label: 'Stock & Expiry Alerts',
          icon: <AlertTriangle className="h-4 w-4" />,
          permission: 'inventory.view',
          badgeCount: activeAlerts.length,
        },
        {
          href: '/admin/inventory/movements',
          label: 'Stock Movement History',
          icon: <ArrowRightLeft className="h-4 w-4" />,
          permission: 'inventory.history.view',
        },
        {
          href: '/admin/inventory/suppliers',
          label: 'Suppliers',
          icon: <Truck className="h-4 w-4" />,
          permission: 'inventory.suppliers.view',
        },
        {
          href: '/admin/inventory/purchases',
          label: 'Purchases & Receipts',
          icon: <FolderPlus className="h-4 w-4" />,
          permission: 'inventory.purchases.manage',
        },
        {
          href: '/admin/inventory/reports',
          label: 'Reports & Exports',
          icon: <FileSpreadsheet className="h-4 w-4" />,
          permission: 'inventory.reports.view',
        },
      ],
    },
    {
      title: 'Team & Governance',
      items: [
        {
          href: '/admin/staff',
          label: 'Staff & Invitations',
          icon: <Users className="h-4 w-4" />,
          permission: 'staff.view',
        },
        {
          href: '/admin/roles',
          label: 'Roles & Permissions',
          icon: <Shield className="h-4 w-4" />,
          permission: 'roles.view',
        },
      ],
    },
    {
      title: 'Café & Settings',
      items: [
        {
          href: '/admin',
          label: 'Menu, Bookings & Gallery',
          icon: <Utensils className="h-4 w-4" />,
          anyPermissions: [
            'cafe.menu.manage',
            'cafe.reservations.manage',
            'cafe.reviews.moderate',
            'cafe.gallery.manage',
            'audit.view',
          ],
        },
        {
          href: '/admin/settings',
          label: 'Inventory & Café Settings',
          icon: <Settings className="h-4 w-4" />,
          permission: 'settings.view',
        },
      ],
    },
  ];

  const filterItem = (item: NavGroup['items'][number]) => {
    if (item.permission) return canUser(user, item.permission);
    if (item.anyPermissions) return canUserAny(user, item.anyPermissions);
    return true;
  };

  const handleLogout = async () => {
    await logout();
    pushToast({ title: 'Signed out safely', tone: 'info' });
    router.replace('/admin/login');
  };

  const isNavItemActive = (href: string) => {
    if (href === '/admin' || href === '/admin/dashboard' || href === '/admin/inventory') {
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const renderSidebarInner = () => (
    <div className="flex h-full flex-col justify-between bg-ivory/95 border-r border-beige-border/80">
      <div>
        <div className="border-b border-beige-border/70 px-5 py-4">
          <BrandLogo variant="light" layout="badge" size="md" href="/admin/dashboard" showSubtext />
          <div className="mt-3 rounded-xl border border-beige-border/80 bg-beige-soft/70 px-3 py-2">
            <p className="font-serif text-sm font-semibold text-dark-brown truncate">
              {user?.name}
            </p>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-cognac truncate">
                {user?.staff?.roleName || 'Owner / Admin'}
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#3F6A4A]" title="Active session" />
            </div>
          </div>
        </div>

        <nav aria-label="Staff dashboard navigation" className="px-3 py-4 space-y-5 overflow-y-auto max-h-[calc(100vh-230px)]">
          {navGroups.map((group) => {
            const visibleItems = group.items.filter(filterItem);
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.title} className="space-y-1">
                <p className="px-3 text-[10px] font-mono font-semibold uppercase tracking-[0.2em] text-coffee-soft">
                  {group.title}
                </p>
                {visibleItems.map((item) => {
                  const active = isNavItemActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-all ${
                        active
                          ? 'bg-coffee text-cream shadow-sm'
                          : 'text-dark-brown hover:bg-beige-soft hover:text-cognac'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={active ? 'text-cognac-light' : 'text-cognac'}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                            active
                              ? 'bg-cognac text-white'
                              : 'bg-cognac/15 text-cognac border border-cognac/25'
                          }`}
                        >
                          {item.badgeCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-beige-border/70 p-3 space-y-1.5 bg-cream/60">
        <Link
          href="/"
          className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-coffee hover:bg-beige-soft transition-colors"
        >
          <span>View Public Website</span>
          <ExternalLink className="h-3.5 w-3.5 text-cognac" />
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-cognac hover:bg-cognac-light/25 transition-colors"
        >
          <span>Sign Out</span>
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cream text-dark-brown flex flex-col">
      {/* Traditional knotted scalloped top accent */}
      <div className="sticky top-0 z-40 bg-cream/95 backdrop-blur-md border-b border-beige-border/80">
        <ToranBorderStrip className="opacity-75 h-6" />
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open staff navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-beige-border bg-ivory text-dark-brown lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="min-w-0">
              {breadcrumbs && breadcrumbs.length > 0 && (
                <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-coffee-soft">
                  {breadcrumbs.map((b, i) => (
                    <React.Fragment key={b.label}>
                      {i > 0 && <ChevronRight className="h-3 w-3" />}
                      {b.href ? (
                        <Link href={b.href} className="hover:text-cognac transition-colors">
                          {b.label}
                        </Link>
                      ) : (
                        <span className="text-coffee font-medium">{b.label}</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <Boxes className="h-4 w-4 text-cognac lg:hidden shrink-0" />
                <span className="font-serif text-lg sm:text-xl font-semibold text-dark-brown truncate">
                  Ruchiloka Operations
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {canUser(user, 'inventory.view') && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label="Stock alert notifications"
                  className="relative inline-flex h-9 items-center gap-2 rounded-full border border-beige-border bg-ivory px-3 text-xs font-medium text-dark-brown hover:border-cognac transition-colors"
                >
                  <Bell className="h-4 w-4 text-cognac" />
                  <span className="hidden sm:inline">Alerts</span>
                  {activeAlerts.length > 0 && (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-cognac px-1.5 font-mono text-[10px] font-bold text-white">
                      {activeAlerts.length}
                    </span>
                  )}
                </button>

                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-beige-dark bg-ivory p-4 shadow-modal z-50"
                    >
                      <div className="flex items-center justify-between pb-2.5 border-b border-beige-border/70">
                        <span className="font-serif text-base font-semibold text-dark-brown">
                          Active Stock Notifications
                        </span>
                        <Link
                          href="/admin/inventory/alerts"
                          className="text-xs font-semibold text-cognac hover:underline"
                        >
                          View all →
                        </Link>
                      </div>
                      {activeAlerts.length === 0 ? (
                        <p className="py-6 text-center text-xs text-coffee-muted">
                          All tracked stock items are currently within healthy levels.
                        </p>
                      ) : (
                        <ul className="mt-2 divide-y divide-beige-border/60 max-h-72 overflow-y-auto">
                          {activeAlerts.slice(0, 6).map((a) => (
                            <li key={a.id} className="py-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-dark-brown">
                                  {a.productName}
                                </span>
                                <span className="rounded-full bg-cognac/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-cognac">
                                  {a.alertType.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <p className="mt-1 text-coffee-muted">{a.message}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            <Link
              href="/admin/inventory"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-cream hover:bg-coffee transition-colors"
            >
              <Sliders className="h-3.5 w-3.5 text-cognac-light" />
              <span>Quick Stock</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex flex-1">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-68 xl:w-72 shrink-0 sticky top-[74px] self-start h-[calc(100vh-74px)]">
          {renderSidebarInner()}
        </aside>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMobileNavOpen(false)}
                className="fixed inset-0 bg-dark-brown/40 backdrop-blur-xs"
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.25 }}
                className="relative z-10 w-72 max-w-[85vw] h-full bg-ivory shadow-modal"
              >
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close staff menu"
                  className="absolute right-3 top-3 rounded-full p-1.5 text-coffee hover:bg-beige"
                >
                  <X className="h-4 w-4" />
                </button>
                {renderSidebarInner()}
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Main Content Canvas with subtle watermark ornament */}
        <div className="relative flex-1 min-w-0 overflow-x-hidden">
          <LotusMandalaWatermark className="pointer-events-none absolute right-6 top-6 h-56 w-56 text-coffee/[0.04]" />

          <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-10 py-7 sm:py-9 space-y-6">
            {/* Editorial Page Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-beige-border/75 pb-5">
              <div>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-dark-brown">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-1.5 max-w-2xl text-sm text-coffee-muted">{subtitle}</p>
                )}
              </div>
              {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
            </div>

            {authorized ? (
              children
            ) : (
              <div className="rounded-[24px] border border-cognac/35 bg-ivory p-10 text-center shadow-card max-w-xl mx-auto">
                <Shield className="mx-auto h-10 w-10 text-cognac" />
                <h2 className="mt-4 font-serif text-2xl font-semibold text-dark-brown">
                  Module Access Restricted
                </h2>
                <p className="mt-2 text-sm text-coffee-muted">
                  Your current role (<strong>{user?.staff?.roleName}</strong>) does not include
                  permission for this section. Contact the Ruchiloka Café Owner if you need access.
                </p>
                <div className="mt-6">
                  <Link
                    href="/admin/dashboard"
                    className="inline-flex rounded-full bg-coffee px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-dark-brown transition-colors"
                  >
                    Return to Authorized Dashboard
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
