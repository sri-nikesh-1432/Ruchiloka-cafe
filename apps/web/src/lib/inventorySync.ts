'use client';

const CHANNEL_NAME = 'ruchiloka-inventory-sync';
const STORAGE_KEY = 'ruchiloka:inventory-sync-ts';

export type InventorySyncEvent = {
  reason: string;
  ts: number;
};

/**
 * Broadcasts an inventory mutation across same-origin components and open browser tabs
 * so Overview analytics, Stock Badges, and Purchase Alerts refresh immediately without manual reload.
 */
export function emitInventoryChanged(reason: string): void {
  if (typeof window === 'undefined') return;
  const payload: InventorySyncEvent = { reason, ts: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent<InventorySyncEvent>(CHANNEL_NAME, { detail: payload }));
  } catch {
    // Ignore CustomEvent failure on restricted environments
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      bc.postMessage(payload);
      bc.close();
    }
  } catch {
    // Fallback below handles cross-tab signaling
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage might be disabled in private windows
  }
}

export function subscribeInventoryChanges(onChange: (event: InventorySyncEvent) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const onCustomEvent = (e: Event) => {
    const custom = e as CustomEvent<InventorySyncEvent>;
    if (custom?.detail) onChange(custom.detail);
  };
  window.addEventListener(CHANNEL_NAME, onCustomEvent);

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (msg: MessageEvent<InventorySyncEvent>) => {
        if (msg?.data?.ts) onChange(msg.data);
      };
    }
  } catch {
    bc = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as InventorySyncEvent;
        if (parsed?.ts) onChange(parsed);
      } catch {
        onChange({ reason: 'storage', ts: Date.now() });
      }
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener(CHANNEL_NAME, onCustomEvent);
    window.removeEventListener('storage', onStorage);
    if (bc) {
      try {
        bc.close();
      } catch {
        // ignore close error
      }
    }
  };
}
