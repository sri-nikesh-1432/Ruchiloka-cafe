'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Bell,
  Boxes,
  Building2,
  Calendar,
  ChevronRight,
  Coffee,
  FileSpreadsheet,
  History,
  Images,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Package,
  Settings,
  Shield,
  ShoppingCart,
  Sliders,
  TicketCheck,
  Truck,
  Users,
  X,
  BarChart3,
} from 'lucide-react';
import type { PermissionKey, StockAlertDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser, canUserAny, isActiveStaff } from '@/lib/auth/permissions';
import { subscribeInventoryChanges } from '@/lib/inventorySync';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { LotusMandalaWatermark, ToranBorderStrip } from '@/components/brand/TraditionalOrnaments';

function formatAlertBadge(alertType: string): string {
  switch (alertType) {
    case 'OUT_OF_STOCK':
      return 'Finished';
    case 'CRITICAL_STOCK':
      return 'Almost finished';
    case 'LOW_STOCK':
      return 'Getting low';
    case 'EXPIRING_SOON':
      return 'Expiring soon';
    case 'EXPIRED':
      return 'Expired';
    default:
      return alertType.replace(/_/g, ' ');
  }
}

interface SidebarItem {
  label: string;
  href: string;
  matchPaths?: string[];
  icon: React.ComponentType<{ className?: string }>;
  permission?: PermissionKey;
  anyPermissions?: PermissionKey[];
  superAdminOnly?: boolean;
  badge?: number;
}

export function AdminShell({
  title,
  subtitle,
  requiredPermission,
  requiredAnyPermissions,
  breadcrumbs,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  requiredPermission?: PermissionKey;
  requiredAnyPermissions?: PermissionKey[];
  breadcrumbs?: Array<{ label: string; href?: string }>;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const {
    user,
    authLoading,
    logout,
    pushToast,
    branches,
    activeBranchScope,
    setActiveBranchScope,
    effectiveBranchId,
    activeBranchLabel,
  } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [activeAlerts, setActiveAlerts] = useState<StockAlertDto[]>([]);

  const staffActive = isActiveStaff(user);
  const isWaiterExperience =
    Boolean(user?.staff?.roleSlug === 'waiter') &&
    !user?.staff?.isSuperAdmin &&
    !canUser(user, 'inventory.adjust') &&
    !canUser(user, 'inventory.create') &&
    !canUser(user, 'staff.view');

  const authorized =
    staffActive &&
    (!requiredPermission || canUser(user, requiredPermission)) &&
    (!requiredAnyPermissions || canUserAny(user, requiredAnyPermissions));

  useEffect(() => {
    if (!authLoading && !staffActive) {
      router.replace(`/admin/login?next=${encodeURIComponent(pathname || '/admin/dashboard')}`);
    }
  }, [authLoading, staffActive, pathname, router]);

  useEffect(() => {
    if (!authLoading && staffActive && canUser(user, 'inventory.view') && !isWaiterExperience) {
      const fetchAlerts = () => {
        api.inventory
          .listAlerts({ status: 'ACTIVE', branchId: effectiveBranchId })
          .then(setActiveAlerts)
          .catch(() => {});
      };
      fetchAlerts();
      return subscribeInventoryChanges(fetchAlerts);
    }
    return undefined;
  }, [authLoading, staffActive, user, isWaiterExperience, effectiveBranchId]);

  useEffect(() => {
    setMobileNavOpen(false);
    setNotifOpen(false);
  }, [pathname]);

  const handleSignOut = async () => {
    await logout();
    pushToast({ title: 'Signed out of Ruchiloka Operations', tone: 'default' });
    router.replace('/admin/login');
  };

  if (authLoading || !staffActive) {
    return (
      <div className="min-h-screen ruchiloka-glass-canvas flex flex-col items-center justify-center p-6 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-cognac" />
        <p className="mt-3 font-serif text-xl text-dark-brown">Opening Ruchiloka Workspace…</p>
        <p className="mt-1 font-sans text-xs text-coffee-muted">
          Checking your staff permissions and session
        </p>
      </div>
    );
  }

  const coreWorkspaceItems: SidebarItem[] = isWaiterExperience
    ? [
        {
          label: 'Menu Availability',
          href: '/admin/products',
          matchPaths: ['/admin/products', '/admin/inventory', '/admin/inventory/products'],
          icon: Package,
          permission: 'inventory.view',
        },
      ]
    : [
        {
          label: 'Overview',
          href: '/admin/dashboard',
          icon: LayoutDashboard,
          permission: 'inventory.view',
        },
        {
          label: 'All Products',
          href: '/admin/products',
          matchPaths: ['/admin/products', '/admin/inventory', '/admin/inventory/products'],
          icon: Package,
          permission: 'inventory.view',
        },
        {
          label: 'Purchase List',
          href: '/admin/purchases',
          matchPaths: ['/admin/purchases', '/admin/inventory/purchases'],
          icon: ShoppingCart,
          permission: 'inventory.purchases.manage',
        },
        {
          label: 'Excel Upload',
          href: '/admin/uploads',
          matchPaths: ['/admin/uploads', '/admin/inventory/uploads'],
          icon: FileSpreadsheet,
          permission: 'inventory.upload',
        },
        {
          label: 'History',
          href: '/admin/history',
          matchPaths: ['/admin/history', '/admin/inventory/movements'],
          icon: History,
          permission: 'inventory.history.view',
        },
      ];

  const operationsItems: SidebarItem[] = isWaiterExperience
    ? []
    : [
        {
          label: 'Stock Alerts',
          href: '/admin/inventory/alerts',
          icon: Bell,
          permission: 'inventory.view',
          badge: activeAlerts.length > 0 ? activeAlerts.length : undefined,
        },
        {
          label: 'Suppliers',
          href: '/admin/inventory/suppliers',
          icon: Truck,
          permission: 'inventory.suppliers.view',
        },
        {
          label: 'Reports & Exports',
          href: '/admin/inventory/reports',
          icon: BarChart3,
          permission: 'inventory.reports.view',
        },
        {
          label: 'Workshops',
          href: '/admin/workshops',
          icon: Calendar,
          permission: 'workshops.view',
        },
        {
          label: 'Registrations',
          href: '/admin/workshops/registrations',
          icon: TicketCheck,
          permission: 'workshops.registrations.review',
        },
        {
          label: 'Gallery Manager',
          href: '/admin/gallery',
          icon: Images,
          permission: 'cafe.gallery.manage',
        },
        {
          label: 'Café & Reservations',
          href: '/admin',
          icon: Coffee,
          anyPermissions: [
            'cafe.menu.manage',
            'cafe.reservations.manage',
            'cafe.reviews.moderate',
            'cafe.gallery.manage',
            'audit.view',
          ],
        },
      ];

  const teamItems: SidebarItem[] = [
    {
      label: 'Branches',
      href: '/admin/branches',
      icon: Building2,
      superAdminOnly: true,
      anyPermissions: ['branches.view', 'branches.manage'],
    },
    {
      label: 'Employees',
      href: '/admin/employees',
      matchPaths: ['/admin/employees', '/admin/staff'],
      icon: Users,
      anyPermissions: ['staff.view', 'staff.invite'],
    },
    {
      label: 'Roles & Access',
      href: '/admin/roles',
      icon: Shield,
      anyPermissions: ['roles.view', 'roles.manage'],
    },
    {
      label: 'Policies & Reasons',
      href: '/admin/settings',
      icon: Settings,
      anyPermissions: ['settings.view', 'settings.manage'],
    },
  ];

  const canSeeItem = (item: SidebarItem) => {
    if (item.superAdminOnly && !user?.staff?.isSuperAdmin) return false;
    if (item.permission && !canUser(user, item.permission)) return false;
    if (item.anyPermissions && !canUserAny(user, item.anyPermissions)) return false;
    return true;
  };

  const isItemActive = (item: SidebarItem) => {
    const cleanPath = (pathname || '').replace(/\/+$/, '') || '/';
    const targets = item.matchPaths ? [item.href, ...item.matchPaths] : [item.href];
    return targets.some((t) => cleanPath === t || (t === '/admin/products' && cleanPath === '/admin/inventory/products/new'));
  };

  const renderGroup = (heading: string, items: SidebarItem[]) => {
    const visible = items.filter(canSeeItem);
    if (visible.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <p className="px-3 text-xs font-medium text-coffee-soft">
          {heading}
        </p>
        <div className="space-y-1">
          {visible.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-[13px] font-medium transition-all ${
                  active
                    ? 'bg-dark-brown text-cream shadow-[0_8px_20px_-8px_rgba(36,22,14,0.45)]'
                    : 'text-coffee hover:bg-white/75 hover:text-dark-brown hover:shadow-xs'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active ? 'text-cognac-light' : 'text-coffee-muted group-hover:text-cognac'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                      active ? 'bg-cognac text-white' : 'bg-[#FDE2DF] text-[#A82419]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSidebarInner = (inDrawer = false) => (
    <div className="flex h-full flex-col justify-between p-4 bg-[#FEFBF3]/95 backdrop-blur-2xl border-r border-[#DECDB6]/80">
      <div className="space-y-6 overflow-y-auto pr-1">
        <div className={`flex items-center justify-between px-1.5 pt-1 ${inDrawer ? 'pr-9' : ''}`}>
          <BrandLogo variant="light" layout="lockup" size="sm" href={isWaiterExperience ? '/admin/products' : '/admin/dashboard'} showSubtext={false} />
          <span className="rounded-full border border-cognac/30 bg-cognac/10 px-2.5 py-0.5 font-sans text-[11px] font-medium text-cognac">
            Staff
          </span>
        </div>

        {/* Frosted employee badge */}
        <div className="rounded-2xl border border-[#DECDB6]/80 bg-white/75 p-3.5 shadow-[0_4px_18px_-8px_rgba(36,22,14,0.08)]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-sans text-xs font-semibold text-dark-brown truncate">
              {user?.name || 'Ruchiloka Team'}
            </span>
            <span className="inline-flex shrink-0 items-center rounded-full bg-[#E8F2EA] px-2.5 py-0.5 font-sans text-[11px] font-medium text-[#2B5838]">
              {user?.staff?.roleName || 'Staff'}
            </span>
          </div>
          <p className="mt-0.5 font-sans text-[11px] text-coffee-muted truncate">{user?.email}</p>
        </div>

        <nav aria-label="Operations Navigation" className="space-y-6">
          {renderGroup(isWaiterExperience ? 'Service floor' : 'Daily operations', coreWorkspaceItems)}
          {renderGroup('Reports & vendors', operationsItems)}
          {renderGroup('Team & rules', teamItems)}
        </nav>
      </div>

      <div className="border-t border-[#DECDB6]/70 pt-3.5 space-y-1.5">
        <button
          type="button"
          onClick={handleSignOut}
          className="flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-[#84180E] hover:bg-[#FDE2DF]/70 transition-colors"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen ruchiloka-glass-canvas flex flex-col text-dark-brown">
        <ToranBorderStrip className="opacity-85 shrink-0" />

        {/* Frosted Top Navigation Header */}
        <header className="sticky top-0 z-30 border-b border-[#DECDB6]/75 bg-[#FEFBF3]/82 backdrop-blur-2xl">
          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open staff workspace navigation"
                className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-[#DECDB6] bg-white/80 text-coffee hover:border-cognac transition-colors"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="min-w-0">
                {breadcrumbs && breadcrumbs.length > 0 && (
                  <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-coffee-muted">
                    <Link
                      href={isWaiterExperience ? '/admin/products' : '/admin/dashboard'}
                      className="hover:text-cognac transition-colors"
                    >
                      Ruchiloka Workspace
                    </Link>
                    {breadcrumbs.map((b, i) => (
                      <React.Fragment key={`${b.label}-${i}`}>
                        <ChevronRight className="h-3 w-3 opacity-60" />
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
                    {isWaiterExperience ? 'Ruchiloka Floor Availability' : 'Ruchiloka Kitchen & Inventory'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Branch Switcher (Super Admin ONLY) or Locked Branch Indicator */}
              {user?.staff?.isSuperAdmin ? (
                <div className="inline-flex items-center gap-1.5 rounded-2xl border border-[#DECDB6] bg-white/85 px-2.5 py-1.5 shadow-xs">
                  <MapPin className="h-3.5 w-3.5 text-cognac shrink-0" />
                  <select
                    aria-label="Active Branch Scope"
                    value={activeBranchScope}
                    onChange={(e) => setActiveBranchScope(e.target.value)}
                    className="bg-transparent font-sans text-xs font-semibold text-dark-brown focus:outline-none cursor-pointer pr-1"
                  >
                    <option value="ALL">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shortName || b.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div
                  title={`Locked to branch: ${activeBranchLabel}`}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-[#DECDB6]/90 bg-[#FBF5E6] px-3 py-1.5 text-xs font-semibold text-dark-brown"
                >
                  <MapPin className="h-3.5 w-3.5 text-cognac shrink-0" />
                  <span className="truncate max-w-[140px]">{activeBranchLabel}</span>
                </div>
              )}

              {!isWaiterExperience && canUser(user, 'inventory.view') && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setNotifOpen((prev) => !prev)}
                    aria-label="Stock alert notifications"
                    className="relative inline-flex h-9 items-center gap-2 rounded-full border border-[#DECDB6] bg-white/80 px-3.5 text-xs font-medium text-dark-brown hover:border-cognac shadow-xs transition-colors"
                  >
                    <Bell className="h-4 w-4 text-cognac" />
                    <span className="hidden sm:inline">Alerts</span>
                    {activeAlerts.length > 0 && (
                      <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#C93B2B] px-1.5 font-mono text-[10px] font-bold text-white tabular-nums">
                        {activeAlerts.length}
                      </span>
                    )}
                  </button>

                  <AnimatePresence>
                    {notifOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.98 }}
                        transition={{ duration: 0.16 }}
                        className="absolute right-0 mt-2 w-80 sm:w-96 rounded-3xl glass-modal p-4 z-50"
                      >
                        <div className="flex items-center justify-between pb-2.5 border-b border-[#DECDB6]/70">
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
                            All tracked items are at healthy stock levels.
                          </p>
                        ) : (
                          <ul className="mt-2 divide-y divide-[#DECDB6]/60 max-h-72 overflow-y-auto">
                            {activeAlerts.slice(0, 6).map((a) => (
                              <li key={a.id} className="py-2.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-dark-brown truncate">
                                    #{a.productNumber} {a.productName}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full px-2.5 py-0.5 font-sans text-[11px] font-medium ${
                                      a.alertType === 'OUT_OF_STOCK' || a.alertType === 'CRITICAL_STOCK'
                                        ? 'bg-[#FDE2DF] text-[#A82419]'
                                        : 'bg-[#FDF1DE] text-[#8E5316]'
                                    }`}
                                  >
                                    {formatAlertBadge(a.alertType)}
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

              {!isWaiterExperience && canUser(user, 'inventory.adjust') && (
                <Link
                  href="/admin/products"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee shadow-xs transition-colors"
                >
                  <Sliders className="h-3.5 w-3.5 text-cognac-light" />
                  <span>Quick stock</span>
                </Link>
              )}
            </div>
          </div>
        </header>

        {/* Workspace Layout */}
        <div className="flex flex-1 min-w-0">
          <aside className="hidden lg:block w-72 shrink-0 sticky top-[65px] self-start h-[calc(100vh-65px)]">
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
                  className="fixed inset-0 bg-dark-brown/35 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ x: '-100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '-100%' }}
                  transition={{ duration: 0.22 }}
                  className="relative z-10 w-72 max-w-[85vw] h-full shadow-modal"
                >
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Close staff menu"
                    className="absolute right-3 top-3 z-20 rounded-full p-1.5 text-coffee hover:bg-beige"
                  >
                    <X className="h-4 w-4" />
                  </button>
                  {renderSidebarInner(true)}
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          <main className="relative flex-1 min-w-0 overflow-x-hidden">
            <LotusMandalaWatermark className="pointer-events-none absolute right-6 top-6 h-56 w-56 text-coffee/[0.04]" />

            <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-10 py-6 sm:py-8 space-y-6">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between border-b border-[#DECDB6]/80 pb-5">
                <div className="min-w-0 flex-1">
                  <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-dark-brown">
                    {title}
                  </h1>
                  {subtitle && (
                    <p className="mt-1.5 max-w-2xl text-sm text-coffee-muted leading-relaxed">
                      {subtitle}
                    </p>
                  )}
                </div>
                {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
              </div>

              {authorized ? (
                children
              ) : (
                <div className="rounded-3xl glass-panel p-10 text-center max-w-xl mx-auto">
                  <Shield className="mx-auto h-10 w-10 text-cognac" />
                  <h2 className="mt-4 font-serif text-2xl font-semibold text-dark-brown">
                    Section Access Restricted
                  </h2>
                  <p className="mt-2 text-sm text-coffee-muted">
                    Your assigned role (<strong>{user?.staff?.roleName}</strong>) does not include
                    permission for this screen. Reach out to the Ruchiloka Owner if needed.
                  </p>
                  <div className="mt-6">
                    <Link
                      href={isWaiterExperience ? '/admin/products' : '/admin/dashboard'}
                      className="inline-flex rounded-full bg-coffee px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-dark-brown transition-colors"
                    >
                      Go to Authorized Screen
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
