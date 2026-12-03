import {
  ALL_PERMISSION_KEYS,
  hasAnyPermission,
  hasPermission,
  type AuthUser,
  type PermissionKey,
} from '@ruchiloka/shared';

export function getUserPermissions(user: AuthUser | null | undefined): PermissionKey[] {
  if (!user) return [];
  if (user.staff && user.staff.status === 'ACTIVE') {
    return user.staff.isSuperAdmin ? ALL_PERMISSION_KEYS : user.staff.permissions;
  }
  if (user.role === 'ADMIN' && !user.staff) {
    return ALL_PERMISSION_KEYS;
  }
  return [];
}

export function isActiveStaff(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  if (user.staff) return user.staff.status === 'ACTIVE';
  return user.role === 'ADMIN';
}

export function canUser(user: AuthUser | null | undefined, perm: PermissionKey): boolean {
  if (!user || !isActiveStaff(user)) return false;
  if (user.staff?.isSuperAdmin || (user.role === 'ADMIN' && !user.staff)) return true;
  return hasPermission(getUserPermissions(user), perm);
}

export function canUserAny(user: AuthUser | null | undefined, perms: PermissionKey[]): boolean {
  if (!user || !isActiveStaff(user)) return false;
  if (user.staff?.isSuperAdmin || (user.role === 'ADMIN' && !user.staff)) return true;
  return hasAnyPermission(getUserPermissions(user), perms);
}
