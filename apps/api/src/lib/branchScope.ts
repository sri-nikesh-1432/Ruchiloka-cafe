import { KUKATPALLY_BRANCH_ID } from '@ruchiloka/shared';
import { HttpError } from './errors';
import type { AuthenticatedRequestUser } from '../middleware/auth';

export interface AuthorizedBranchScope {
  isSuperAdmin: boolean;
  /** Resolved branch UUID for DB queries (`null` only when Super Admin inspects ALL branches). */
  branchId: string | null;
  /** Concrete branch UUID required for mutations (creates default to Kukatpally for Super Admin if omitted). */
  writeBranchId: string;
  mode: 'ALL' | 'SINGLE';
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Derives trusted branch scope from the authenticated staff session on the server.
 * Non-Super-Admin staff can NEVER access another branch or ALL branches — explicit
 * mismatched branch IDs are rejected with 403 without revealing target metadata.
 */
export function resolveAuthorizedBranchScope(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string | null
): AuthorizedBranchScope {
  const cleanRequested =
    typeof requestedBranchId === 'string' && requestedBranchId.trim()
      ? requestedBranchId.trim()
      : undefined;

  const isSuper = Boolean(actor.staff?.isSuperAdmin);
  const trustedStaffBranch = actor.staff?.branchId || KUKATPALLY_BRANCH_ID;

  if (isSuper) {
    if (!cleanRequested || cleanRequested.toUpperCase() === 'ALL') {
      return {
        isSuperAdmin: true,
        branchId: null,
        writeBranchId: trustedStaffBranch,
        mode: 'ALL',
      };
    }

    if (!UUID_REGEX.test(cleanRequested)) {
      throw new HttpError(400, 'Invalid branch identifier.', 'INVALID_BRANCH_ID');
    }

    return {
      isSuperAdmin: true,
      branchId: cleanRequested,
      writeBranchId: cleanRequested,
      mode: 'SINGLE',
    };
  }

  // Non-Super-Admin: reject explicit cross-branch or ALL attempts (anti-IDOR)
  if (cleanRequested) {
    if (cleanRequested.toUpperCase() === 'ALL') {
      throw new HttpError(
        403,
        'Cross-branch workspace view is restricted to Super Admin.',
        'BRANCH_ACCESS_DENIED'
      );
    }
    if (!UUID_REGEX.test(cleanRequested)) {
      throw new HttpError(400, 'Invalid branch identifier.', 'INVALID_BRANCH_ID');
    }
    if (cleanRequested.toLowerCase() !== trustedStaffBranch.toLowerCase()) {
      throw new HttpError(
        403,
        'You do not have access to this café branch.',
        'BRANCH_ACCESS_DENIED'
      );
    }
  }

  return {
    isSuperAdmin: false,
    branchId: trustedStaffBranch,
    writeBranchId: trustedStaffBranch,
    mode: 'SINGLE',
  };
}

/**
 * Resolves the concrete branch ID for write operations (creating products, suppliers,
 * purchases, uploads, staff invitations). For branch staff this is ALWAYS their assigned branch.
 */
export function resolveWriteBranchId(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string | null
): string {
  const scope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  if (scope.branchId) return scope.branchId;
  return scope.writeBranchId;
}

/**
 * Verifies a single record belongs to the actor's authorized branch. Returns a generic 404
 * on mismatch so branch staff cannot infer record existence in another branch.
 */
export function assertRecordBranchAccess(
  actor: AuthenticatedRequestUser,
  recordBranchId: string | null | undefined,
  resourceLabel = 'Record'
): void {
  if (actor.staff?.isSuperAdmin) return;
  const trustedBranchId = actor.staff?.branchId || KUKATPALLY_BRANCH_ID;
  if (!recordBranchId || recordBranchId.toLowerCase() !== trustedBranchId.toLowerCase()) {
    throw new HttpError(404, `${resourceLabel} not found.`, 'NOT_FOUND');
  }
}
