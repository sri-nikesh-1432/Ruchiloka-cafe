import type { InventoryStockHealth } from '@ruchiloka/shared';

const HEALTH_STYLES: Record<
  InventoryStockHealth,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
    rowClass: string;
    qtyTextClass: string;
    mobileCardClass: string;
  }
> = {
  HEALTHY: {
    label: 'Healthy Stock',
    shortLabel: 'Healthy',
    badgeClass: 'bg-[#E8F2EA] text-[#2B5838] border-[#B6D0BD]',
    dotClass: 'bg-[#3F6A4A]',
    rowClass: 'bg-[#F5FAF6]/75 hover:bg-[#EDF5EE]',
    qtyTextClass: 'text-[#2B5838]',
    mobileCardClass: 'border-[#B6D0BD]/80 bg-[#F5FAF6]/85',
  },
  LOW: {
    label: 'Low Stock',
    shortLabel: 'Low',
    badgeClass: 'bg-[#FDF1DE] text-[#8E5316] border-[#E4C28E]',
    dotClass: 'bg-[#C9822B]',
    rowClass: 'bg-[#FFF9ED]/90 hover:bg-[#FEF2DA]',
    qtyTextClass: 'text-[#8E5316]',
    mobileCardClass: 'border-[#E4C28E] bg-[#FFF9ED]/95',
  },
  CRITICAL: {
    label: 'Critical Stock',
    shortLabel: 'Critical',
    badgeClass: 'bg-[#FDE2DF] text-[#A82419] border-[#EEACA5]',
    dotClass: 'bg-[#C93B2B]',
    rowClass: 'bg-[#FFF0EE] hover:bg-[#FFE5E2] border-l-4 border-l-[#C93B2B]',
    qtyTextClass: 'text-[#B42318] font-bold',
    mobileCardClass: 'border-[#EEACA5] border-l-4 border-l-[#C93B2B] bg-[#FFF0EE]',
  },
  OUT_OF_STOCK: {
    label: 'Out of Stock',
    shortLabel: 'Out',
    badgeClass: 'bg-[#FAD7D3] text-[#84180E] border-[#DF9890]',
    dotClass: 'bg-[#992116]',
    rowClass: 'bg-[#FDE5E2] hover:bg-[#FAD7D3] border-l-4 border-l-[#911D12]',
    qtyTextClass: 'text-[#911D12] font-bold',
    mobileCardClass: 'border-[#DF9890] border-l-4 border-l-[#911D12] bg-[#FDE5E2]',
  },
};

export function getStockHealthStyle(health: InventoryStockHealth) {
  return HEALTH_STYLES[health] || HEALTH_STYLES.HEALTHY;
}

export function StockHealthBadge({
  health,
  compact = false,
}: {
  health: InventoryStockHealth;
  compact?: boolean;
}) {
  const cfg = getStockHealthStyle(health);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${cfg.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${cfg.dotClass}`} aria-hidden="true" />
      {compact ? cfg.shortLabel : cfg.label}
    </span>
  );
}
