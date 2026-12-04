import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSION_KEYS,
  computeEffectivePermissions,
  computeStockHealth,
  computeSuggestedPurchaseQty,
  computeValuationInr,
  formatMoneyInr,
  fromPaise,
  hasPermission,
  normalizeMatchKey,
  resolveCriticalThreshold,
  sumMoneyInr,
  toPaise,
} from '../src';

describe('Shared RBAC & Inventory Fixed-Point Math', () => {
  it('always resolves all permissions for super admin roles regardless of deny overrides', () => {
    const perms = computeEffectivePermissions({
      isSuperAdmin: true,
      rolePermissions: [],
      overrides: [{ permissionKey: 'staff.invite', effect: 'DENY' }],
    });

    expect(perms).toHaveLength(ALL_PERMISSION_KEYS.length);
    expect(hasPermission(perms, 'staff.invite')).toBe(true);
    expect(hasPermission(perms, 'roles.manage')).toBe(true);
  });

  it('computes effective permissions from role baseline + ALLOW overrides - DENY overrides', () => {
    const perms = computeEffectivePermissions({
      isSuperAdmin: false,
      rolePermissions: ['inventory.view', 'inventory.adjust', 'inventory.upload'],
      overrides: [
        { permissionKey: 'inventory.edit', effect: 'ALLOW' },
        { permissionKey: 'inventory.upload', effect: 'DENY' },
      ],
    });

    expect(hasPermission(perms, 'inventory.view')).toBe(true);
    expect(hasPermission(perms, 'inventory.adjust')).toBe(true);
    expect(hasPermission(perms, 'inventory.edit')).toBe(true);
    expect(hasPermission(perms, 'inventory.upload')).toBe(false);
    expect(hasPermission(perms, 'staff.invite')).toBe(false);
  });

  it('performs exact integer-paise monetary calculations without IEEE-754 drift', () => {
    // Classic 0.1 + 0.2 floating point trap
    expect(sumMoneyInr([0.1, 0.2])).toBe(0.3);
    expect(toPaise(149.99)).toBe(14999);
    expect(fromPaise(14999)).toBe(149.99);

    // Valuation = unitCost * fractional quantity (2.5 kg at ₹48.35/kg = ₹120.88)
    expect(computeValuationInr(48.35, 2.5)).toBe(120.88);
    expect(computeValuationInr(45.5, 10)).toBe(455);
    expect(formatMoneyInr(1250.5)).toContain('1,250.50');
  });

  it('evaluates stock health thresholds deterministically', () => {
    expect(computeStockHealth(0, 5, 2)).toBe('OUT_OF_STOCK');
    expect(computeStockHealth(2, 5, 2)).toBe('CRITICAL');
    expect(computeStockHealth(1, 5, 2)).toBe('CRITICAL');
    expect(computeStockHealth(5, 5, 2)).toBe('LOW');
    expect(computeStockHealth(3, 5, 2)).toBe('LOW');
    expect(computeStockHealth(10, 5, 2)).toBe('HEALTHY');
    // Automatic critical threshold default derived cleanly when not configured
    expect(resolveCriticalThreshold(10, null)).toBe(4);
    expect(computeStockHealth(4, 10, null)).toBe('CRITICAL');
    expect(computeStockHealth(5, 10, null)).toBe('LOW');
  });

  it('computes purchase suggestions using restock target minus current stock and pending deliveries', () => {
    expect(
      computeSuggestedPurchaseQty({ currentQty: 3, minStock: 10, restockTarget: 15, pendingOrderedQty: 5 })
    ).toBe(7);
    expect(
      computeSuggestedPurchaseQty({ currentQty: 12, minStock: 10, restockTarget: null, pendingOrderedQty: 0 })
    ).toBe(0);
    expect(normalizeMatchKey('Amul  Full-Cream! ')).toBe('amul full cream');
  });
});
