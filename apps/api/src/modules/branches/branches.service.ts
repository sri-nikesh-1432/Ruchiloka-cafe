import { CANONICAL_BRANCHES, type BranchDto } from '@ruchiloka/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext, runWithSystemRls } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';

type DbLike = PrismaClient | Prisma.TransactionClient;

function mapBranchDto(row: {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  locationLabel: string;
  address: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: { staffMembers?: number; inventoryProducts?: number };
}): BranchDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortName: row.shortName,
    locationLabel: row.locationLabel,
    address: row.address,
    phone: row.phone,
    email: row.email,
    isActive: row.isActive,
    isDefault: row.isDefault,
    staffCount: row._count?.staffMembers,
    productCount: row._count?.inventoryProducts,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function ensureCanonicalBranchesSeeded(db?: DbLike): Promise<void> {
  const exec = async (client: DbLike) => {
    const branchApi = (client as unknown as { branch?: { upsert?: unknown } }).branch;
    if (!branchApi || typeof branchApi.upsert !== 'function') return;

    for (const b of CANONICAL_BRANCHES) {
      await client.branch.upsert({
        where: { slug: b.slug },
        update: {},
        create: {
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
        },
      });
    }
  };

  if (db) {
    await exec(db);
    return;
  }

  await runWithSystemRls(exec);
}

export async function listPublicBranches(): Promise<BranchDto[]> {
  await ensureCanonicalBranchesSeeded();
  const rows = await runWithSystemRls((tx) =>
    tx.branch.findMany({
      where: { isActive: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    })
  );
  return rows.map(mapBranchDto);
}

/**
 * Returns branches authorized for the authenticated staff member.
 * Super Admin receives all branches (with headcount & product summary).
 * Branch staff receive ONLY their own assigned branch — never revealing other branches.
 */
export async function listAuthorizedBranchesForActor(
  actor: AuthenticatedRequestUser
): Promise<BranchDto[]> {
  await ensureCanonicalBranchesSeeded();

  return runWithRbacContext(actor, async (tx) => {
    const isSuper = Boolean(actor.staff?.isSuperAdmin);
    const rows = await tx.branch.findMany({
      where: isSuper
        ? {}
        : { id: actor.staff?.branchId || CANONICAL_BRANCHES[0].id },
      include: {
        _count: { select: { staffMembers: true, inventoryProducts: true } },
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });

    return rows.map(mapBranchDto);
  });
}

export async function createBranch(params: {
  actor: AuthenticatedRequestUser;
  input: {
    slug: string;
    name: string;
    shortName: string;
    locationLabel: string;
    address: string;
    phone?: string | null;
    email?: string | null;
    isActive?: boolean;
  };
  ipAddress?: string;
}): Promise<BranchDto> {
  if (!params.actor.staff?.isSuperAdmin) {
    throw new HttpError(403, 'Only Super Admin can create branches.', 'FORBIDDEN');
  }

  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.branch.findUnique({ where: { slug: params.input.slug } });
    if (existing) {
      throw new HttpError(409, 'A branch with this slug already exists.', 'DUPLICATE_BRANCH');
    }

    const created = await tx.branch.create({
      data: {
        slug: params.input.slug,
        name: params.input.name.trim(),
        shortName: params.input.shortName.trim(),
        locationLabel: params.input.locationLabel.trim(),
        address: params.input.address.trim(),
        phone: params.input.phone?.trim() || null,
        email: params.input.email?.trim() || null,
        isActive: params.input.isActive ?? true,
        isDefault: false,
      },
      include: {
        _count: { select: { staffMembers: true, inventoryProducts: true } },
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: created.id,
      branchName: created.shortName,
      action: 'BRANCH_CREATED',
      entityType: 'Branch',
      entityId: created.id,
      afterJson: { slug: created.slug, name: created.name },
      ipAddress: params.ipAddress,
    });

    return mapBranchDto(created);
  });
}

export async function updateBranch(params: {
  actor: AuthenticatedRequestUser;
  branchId: string;
  input: {
    name?: string;
    shortName?: string;
    locationLabel?: string;
    address?: string;
    phone?: string | null;
    email?: string | null;
    isActive?: boolean;
  };
  ipAddress?: string;
}): Promise<BranchDto> {
  if (!params.actor.staff?.isSuperAdmin) {
    throw new HttpError(403, 'Only Super Admin can modify branch definitions.', 'FORBIDDEN');
  }

  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.branch.findUnique({ where: { id: params.branchId } });
    if (!existing) {
      throw new HttpError(404, 'Branch not found.', 'BRANCH_NOT_FOUND');
    }
    if (existing.isDefault && params.input.isActive === false) {
      throw new HttpError(400, 'The default branch cannot be deactivated.', 'INVALID_OPERATION');
    }

    const updated = await tx.branch.update({
      where: { id: params.branchId },
      data: {
        ...(params.input.name !== undefined ? { name: params.input.name.trim() } : {}),
        ...(params.input.shortName !== undefined ? { shortName: params.input.shortName.trim() } : {}),
        ...(params.input.locationLabel !== undefined ? { locationLabel: params.input.locationLabel.trim() } : {}),
        ...(params.input.address !== undefined ? { address: params.input.address.trim() } : {}),
        ...(params.input.phone !== undefined ? { phone: params.input.phone?.trim() || null } : {}),
        ...(params.input.email !== undefined ? { email: params.input.email?.trim() || null } : {}),
        ...(params.input.isActive !== undefined ? { isActive: params.input.isActive } : {}),
      },
      include: {
        _count: { select: { staffMembers: true, inventoryProducts: true } },
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.id,
      branchName: updated.shortName,
      action: 'BRANCH_UPDATED',
      entityType: 'Branch',
      entityId: updated.id,
      beforeJson: { name: existing.name, isActive: existing.isActive },
      afterJson: { name: updated.name, isActive: updated.isActive },
      ipAddress: params.ipAddress,
    });

    return mapBranchDto(updated);
  });
}
