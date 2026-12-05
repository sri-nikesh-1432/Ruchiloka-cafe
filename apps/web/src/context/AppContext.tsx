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
  DEFAULT_OPERATING_WINDOWS,
  type AuthUser,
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

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [publicSettings, setPublicSettings] = useState<PublicSiteSettingsDto>(DEFAULT_PUBLIC_SETTINGS);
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
      setPublicSettings(data);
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

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      refreshAuth,
      logout,
      publicSettings,
      refreshSettings,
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
