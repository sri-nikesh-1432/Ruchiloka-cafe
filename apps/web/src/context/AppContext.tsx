'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BUSINESS_INFO,
  CANONICAL_BRANCHES,
  DEFAULT_OPERATING_WINDOWS,
  type AuthUser,
  type BranchDto,
  type PublicSiteSettingsDto,
} from '@ruchiloka/shared';
import { api } from '@/lib/api/endpoints';

export interface ToastNotice {
  id: string;
  title: string;
  description?: string;
  tone?: 'default' | 'accent' | 'info' | 'error';
}

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  refreshAuth: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;

  publicSettings: PublicSiteSettingsDto;
  refreshSettings: () => Promise<void>;

  branches: BranchDto[];
  refreshBranches: () => Promise<void>;
  activeBranchScope: string;
  setActiveBranchScope: (scope: string) => void;
  /** Non-null only when Super Admin scopes to a specific branch; undefined for All Branches or fixed branch staff. */
  effectiveBranchId: string | undefined;
  activeBranchLabel: string;

  pushToast: (toast: Omit<ToastNotice, 'id'>) => void;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
}

const DEFAULT_PUBLIC_SETTINGS: PublicSiteSettingsDto = {
  cafeName: BUSINESS_INFO.name,
  cafeAddress: BUSINESS_INFO.address.full,
  cafePhone: BUSINESS_INFO.phone,
  operatingHours: DEFAULT_OPERATING_WINDOWS,
  instagramUrl: null,
  facebookUrl: null,
  swiggyListingUrl: null,
  zomatoListingUrl: null,
};

const AppContext = createContext<AppContextValue | undefined>(undefined);

const DEFAULT_BRANCHES_FALLBACK: BranchDto[] = CANONICAL_BRANCHES.map((b) => ({
  id: b.id,
  slug: b.slug,
  name: b.name,
  shortName: b.shortName,
  locationLabel: b.locationLabel,
  address: b.address,
  phone: b.phone,
  email: b.email,
  isActive: b.isActive,
  isDefault: b.isDefault,
  createdAt: '2026-11-11T00:00:00.000Z',
  updatedAt: '2026-11-11T00:00:00.000Z',
}));

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [publicSettings, setPublicSettings] = useState<PublicSiteSettingsDto>(DEFAULT_PUBLIC_SETTINGS);
  const [branches, setBranches] = useState<BranchDto[]>(DEFAULT_BRANCHES_FALLBACK);
  const [superBranchScope, setSuperBranchScopeState] = useState<string>('ALL');
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const toastTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    if (toastTimersRef.current[id]) {
      clearTimeout(toastTimersRef.current[id]);
      delete toastTimersRef.current[id];
    }
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastNotice, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      toastTimersRef.current[id] = setTimeout(() => {
        dismissToast(id);
      }, 4200);
    },
    [dismissToast]
  );

  const refreshSettings = useCallback(async () => {
    try {
      const data = await api.settings.getPublic();
      if (data && typeof data === 'object') {
        setPublicSettings((prev) => ({
          ...prev,
          ...data,
          operatingHours: Array.isArray(data.operatingHours) ? data.operatingHours : prev.operatingHours,
        }));
      }
    } catch {
      // Retain default business hours & verified Kukatpally info when API is initializing
    }
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthUser | null> => {
    setAuthLoading(true);
    try {
      const res = await api.auth.me();
      setUser(res.user);
      return res.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    void refreshSettings();
  }, [refreshAuth, refreshSettings]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      Object.values(timers).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Continue client logout cleanup
    }
    setUser(null);
    pushToast({ title: 'Signed out', description: 'See you again soon at Ruchiloka Café.' });
  }, [pushToast]);

  const refreshBranches = useCallback(async () => {
    try {
      const list = await api.branches.listAdmin();
      if (list && list.length > 0) {
        setBranches(list);
      }
    } catch {
      // Fallback safely when non-staff or offline
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('ruchiloka_super_branch_scope');
      if (saved && saved.trim()) {
        setSuperBranchScopeState(saved);
      }
    }
  }, []);

  useEffect(() => {
    if (user?.staff) {
      void refreshBranches();
    }
  }, [user?.id, user?.staff?.branchId, user?.staff?.isSuperAdmin, refreshBranches]);

  const isSuperAdmin = Boolean(user?.staff?.isSuperAdmin);
  const activeBranchScope = isSuperAdmin
    ? superBranchScope
    : user?.staff?.branchId || CANONICAL_BRANCHES[0].id;

  const setActiveBranchScope = useCallback(
    (scope: string) => {
      if (!isSuperAdmin) return;
      const clean = scope || 'ALL';
      setSuperBranchScopeState(clean);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ruchiloka_super_branch_scope', clean);
      }
    },
    [isSuperAdmin]
  );

  const effectiveBranchId =
    isSuperAdmin && activeBranchScope !== 'ALL' ? activeBranchScope : undefined;

  const activeBranchLabel = useMemo(() => {
    if (isSuperAdmin && activeBranchScope === 'ALL') return 'All Branches';
    const match = branches.find((b) => b.id === activeBranchScope);
    return match?.shortName || match?.name || user?.staff?.branchName || 'Kukatpally';
  }, [isSuperAdmin, activeBranchScope, branches, user?.staff?.branchName]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      refreshAuth,
      logout,
      publicSettings,
      refreshSettings,
      branches,
      refreshBranches,
      activeBranchScope,
      setActiveBranchScope,
      effectiveBranchId,
      activeBranchLabel,
      pushToast,
      toasts,
      dismissToast,
    }),
    [
      user,
      authLoading,
      refreshAuth,
      logout,
      publicSettings,
      refreshSettings,
      branches,
      refreshBranches,
      activeBranchScope,
      setActiveBranchScope,
      effectiveBranchId,
      activeBranchLabel,
      pushToast,
      toasts,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>');
  }
  return ctx;
}
