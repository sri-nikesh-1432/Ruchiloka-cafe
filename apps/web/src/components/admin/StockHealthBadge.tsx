import type { InventoryStockHealth } from '@ruchiloka/shared';

const HEALTH_STYLES: Record<
  InventoryStockHealth,
  { label: string; badgeClass: string; dotClass: string }
> = {
  HEALTHY: {
    label: 'Healthy Stock',
    badgeClass: 'bg-[#E7EFE9] text-[#2F5839] border-[#B7CEBD]',
    dotClass: 'bg-[#3F6A4A]',
  },
  LOW: {
    label: 'Low Stock',
    badgeClass: 'bg-[#FAF0DF] text-[#8E5316] border-[#DFBE8C]',
    dotClass: 'bg-[#C47C2C]',
  },
  CRITICAL: {
    label: 'Critical Stock',
    badgeClass: 'bg-[#F8E7DF] text-[#963C1A] border-[#E0A992]',
    dotClass: 'bg-[#C25429]',
  },
  OUT_OF_STOCK: {
    label: 'Out of Stock',
    badgeClass: 'bg-[#F4DFDC] text-[#7D2218] border-[#D99D94]',
    dotClass: 'bg-[#992F22]',
  },
};

export function StockHealthBadge({ health }: { health: InventoryStockHealth }) {
  const cfg = HEALTH_STYLES[health] || HEALTH_STYLES.HEALTHY;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${cfg.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClass}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}
