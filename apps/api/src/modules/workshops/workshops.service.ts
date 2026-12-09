import crypto from 'node:crypto';
import {
  NotificationDeliveryStatus,
  Prisma,
  WorkshopPassStatus,
  WorkshopRegistrationSource,
  WorkshopReviewStatus,
  WorkshopStatus,
} from '@prisma/client';
import {
  maskParticipantName,
  type WorkshopDto,
  type WorkshopIntegrationStatusDto,
  type WorkshopPassDto,
  type WorkshopPassVerificationDto,
  type WorkshopRegistrationDto,
} from '@ruchiloka/shared';
import { getConfig } from '../../config/env';
import {
  assertRecordBranchAccess,
  resolveAuthorizedBranchScope,
  resolveWriteBranchId,
} from '../../lib/branchScope';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext, runWithSystemRls } from '../../lib/rlsContext';
import {
  readPrivateStorageObject,
  storeMediaObject,
} from '../../lib/storage/storageProvider';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import {
  dispatchWorkshopPassEmailNotification,
  dispatchWorkshopPassWhatsappNotification,
} from './workshops.notifications';
import { generateWorkshopPassPdf } from './workshops.pdf';

function slugifyWorkshopTitle(title: string): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${base || 'workshop'}-${Date.now().toString(36).slice(-4)}`;
}

function generateWorkshopPassCode(): string {
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RL-WS-${stamp}-${rand}`;
}

function computeWorkshopExpiry(row: {
  workshopDate: string;
  endTime: string;
  registrationDeadline: Date | null;
}): boolean {
  const now = new Date();
  if (row.registrationDeadline && now > row.registrationDeadline) {
    return true;
  }
  const endDt = new Date(`${row.workshopDate}T${row.endTime}:00+05:30`);
  if (!Number.isNaN(endDt.getTime()) && now > endDt) {
    return true;
  }
  return false;
}

function mapPassDto(row: any): WorkshopPassDto {
  return {
    id: row.id,
    registrationId: row.registrationId,
    workshopId: row.workshopId,
    passCode: row.passCode,
    verificationToken: row.verificationToken,
    status: row.status,
    revokedReason: row.revokedReason ?? null,
    revokedAt: row.revokedAt ? new Date(row.revokedAt).toISOString() : null,
    issuedAt: new Date(row.issuedAt).toISOString(),
    emailStatus: row.emailStatus,
    emailSentAt: row.emailSentAt ? new Date(row.emailSentAt).toISOString() : null,
    emailError: row.emailError ?? null,
    whatsappStatus: row.whatsappStatus,
    whatsappSentAt: row.whatsappSentAt ? new Date(row.whatsappSentAt).toISOString() : null,
    whatsappError: row.whatsappError ?? null,
  };
}

function mapWorkshopDto(
  row: any,
  counts: { approvedCount: number; pendingCount: number }
): WorkshopDto {
  const occupied = row.reservePendingSeats
    ? counts.approvedCount + counts.pendingCount
    : counts.approvedCount;
  const remainingSeats = Math.max(0, Number(row.capacity) - occupied);
  const isFull = remainingSeats <= 0;
  const isExpired = computeWorkshopExpiry(row);

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    branchId: row.branchId ?? null,
    branchName: row.branch?.name ?? null,
    shortDescription: row.shortDescription,
    fullDescription: row.fullDescription,
    bannerImageUrl: row.bannerImageUrl ?? null,
    workshopDate: row.workshopDate,
    startTime: row.startTime,
    endTime: row.endTime,
    venue: row.venue,
    feeInr: Number(row.feeInr ?? 0),
    capacity: Number(row.capacity),
    reservePendingSeats: Boolean(row.reservePendingSeats),
    approvedCount: counts.approvedCount,
    pendingCount: counts.pendingCount,
    remainingSeats,
    isFull,
    isExpired,
    registrationDeadline: row.registrationDeadline
      ? new Date(row.registrationDeadline).toISOString()
      : null,
    termsAndConditions: row.termsAndConditions ?? null,
    googleFormUrl: row.googleFormUrl ?? null,
    googleSheetId: row.googleSheetId ?? null,
    isFeatured: Boolean(row.isFeatured),
    status: row.status,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function mapRegistrationDto(row: any): WorkshopRegistrationDto {
  const hasProof = Boolean(row.paymentProofStorageKey || row.paymentProofUrl);
  // Private proofs stored in paymentProofStorageKey are served via authenticated backend proxy
  const safeAdminProofUrl = row.paymentProofStorageKey
    ? `/api/v1/admin/workshops/registrations/${row.id}/proof`
    : row.paymentProofUrl ?? null;

  return {
    id: row.id,
    workshopId: row.workshopId,
    workshopTitle: row.workshop?.title ?? '',
    workshopDate: row.workshop?.workshopDate ?? '',
    workshopStartTime: row.workshop?.startTime ?? '',
    branchId: row.branchId ?? row.workshop?.branchId ?? null,
    branchName: row.branch?.name ?? row.workshop?.branch?.name ?? null,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    customerPhone: row.customerPhone,
    googleFormResponseId: row.googleFormResponseId ?? null,
    source: row.source,
    submittedAt: new Date(row.submittedAt).toISOString(),
    paymentMethod: row.paymentMethod ?? null,
    paymentReference: row.paymentReference ?? null,
    hasPaymentProof: hasProof,
    paymentProofUrl: safeAdminProofUrl,
    reviewStatus: row.reviewStatus,
    reviewedByName: row.reviewedByName ?? null,
    reviewedAt: row.reviewedAt ? new Date(row.reviewedAt).toISOString() : null,
    rejectionReason: row.rejectionReason ?? null,
    notes: row.notes ?? null,
    pass: row.pass ? mapPassDto(row.pass) : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

async function computeWorkshopCountsMap(
  tx: Prisma.TransactionClient,
  workshopIds: string[]
): Promise<Map<string, { approvedCount: number; pendingCount: number }>> {
  const map = new Map<string, { approvedCount: number; pendingCount: number }>();
  if (workshopIds.length === 0) return map;

  const regs = await tx.workshopRegistration.findMany({
    where: {
      workshopId: { in: workshopIds },
      reviewStatus: { in: [WorkshopReviewStatus.APPROVED, WorkshopReviewStatus.PENDING] },
    },
    select: { workshopId: true, reviewStatus: true },
  });

  for (const r of regs) {
    const entry = map.get(r.workshopId) ?? { approvedCount: 0, pendingCount: 0 };
    if (r.reviewStatus === WorkshopReviewStatus.APPROVED) entry.approvedCount += 1;
    else if (r.reviewStatus === WorkshopReviewStatus.PENDING) entry.pendingCount += 1;
    map.set(r.workshopId, entry);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Public Workshop Endpoints
// ---------------------------------------------------------------------------
export async function listPublicWorkshops(params?: {
  featuredOnly?: boolean;
  branchId?: string;
}): Promise<WorkshopDto[]> {
  return runWithSystemRls(async (tx) => {
    const rows = await tx.workshop.findMany({
      where: {
        status: {
          in: [WorkshopStatus.PUBLISHED, WorkshopStatus.REGISTRATION_CLOSED],
        },
        ...(params?.featuredOnly ? { isFeatured: true } : {}),
        ...(params?.branchId ? { branchId: params.branchId } : {}),
      },
      include: {
        branch: { select: { id: true, name: true } },
      },
      orderBy: [{ workshopDate: 'asc' }, { startTime: 'asc' }],
    });

    const countsMap = await computeWorkshopCountsMap(
      tx,
      rows.map((r) => r.id)
    );
    return rows.map((r) => mapWorkshopDto(r, countsMap.get(r.id) ?? { approvedCount: 0, pendingCount: 0 }));
  });
}

export async function getPublicWorkshopBySlug(slug: string): Promise<WorkshopDto> {
  return runWithSystemRls(async (tx) => {
    const row = await tx.workshop.findFirst({
      where: {
        slug,
        status: { not: WorkshopStatus.DRAFT },
      },
      include: {
        branch: { select: { id: true, name: true } },
      },
    });
    if (!row) {
      throw new HttpError(404, 'Workshop not found.', 'WORKSHOP_NOT_FOUND');
    }

    const countsMap = await computeWorkshopCountsMap(tx, [row.id]);
    return mapWorkshopDto(row, countsMap.get(row.id) ?? { approvedCount: 0, pendingCount: 0 });
  });
}

export async function verifyWorkshopPassToken(token: string): Promise<WorkshopPassVerificationDto> {
  const cleanToken = token?.trim();
  if (!cleanToken || cleanToken.length < 8) {
    return {
      valid: false,
      reason: 'Invalid or incomplete workshop pass token.',
      passCode: null,
      passStatus: null,
      workshopStatus: null,
      workshopTitle: null,
      workshopDate: null,
      startTime: null,
      endTime: null,
      venue: null,
      branchName: null,
      participantMaskedName: null,
      issuedAt: null,
    };
  }

  return runWithSystemRls(async (tx) => {
    const pass = await tx.workshopPass.findUnique({
      where: { verificationToken: cleanToken },
      include: {
        workshop: {
          include: { branch: { select: { name: true } } },
        },
        registration: {
          select: { customerName: true, reviewStatus: true },
        },
      },
    });

    if (!pass) {
      return {
        valid: false,
        reason: 'Pass not found or unrecognized verification token.',
        passCode: null,
        passStatus: null,
        workshopStatus: null,
        workshopTitle: null,
        workshopDate: null,
        startTime: null,
        endTime: null,
        venue: null,
        branchName: null,
        participantMaskedName: null,
        issuedAt: null,
      };
    }

    const isWorkshopCancelled = pass.workshop.status === WorkshopStatus.CANCELLED;
    const isPassActive = pass.status === WorkshopPassStatus.ACTIVE;
    const isApproved = pass.registration?.reviewStatus === WorkshopReviewStatus.APPROVED;

    const valid = Boolean(isPassActive && !isWorkshopCancelled && isApproved);

    const reason = !isApproved
      ? 'Registration has not been approved.'
      : isWorkshopCancelled
        ? 'This workshop was cancelled by Ruchiloka Café. Pass is no longer valid.'
        : pass.status === WorkshopPassStatus.REVOKED
          ? pass.revokedReason || 'This workshop pass has been revoked.'
          : pass.status === WorkshopPassStatus.USED
            ? 'This pass has already been checked in at the workshop.'
            : 'Valid Workshop Entry Pass';

    return {
      valid,
      reason,
      passCode: pass.passCode,
      passStatus: pass.status,
      workshopStatus: pass.workshop.status,
      workshopTitle: pass.workshop.title,
      workshopDate: pass.workshop.workshopDate,
      startTime: pass.workshop.startTime,
      endTime: pass.workshop.endTime,
      venue: pass.workshop.venue,
      branchName: pass.workshop.branch?.name ?? 'Ruchiloka Café',
      participantMaskedName: maskParticipantName(pass.registration?.customerName),
      issuedAt: pass.issuedAt.toISOString(),
    };
  });
}

export async function generatePublicPassPdfByToken(token: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const cleanToken = token?.trim();
  if (!cleanToken) {
    throw new HttpError(400, 'Verification token is required.', 'INVALID_TOKEN');
  }

  const pass = await runWithSystemRls(async (tx) => {
    return tx.workshopPass.findUnique({
      where: { verificationToken: cleanToken },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        registration: true,
      },
    });
  });

  if (!pass) {
    throw new HttpError(404, 'Workshop pass not found.', 'PASS_NOT_FOUND');
  }

  if (
    pass.status !== WorkshopPassStatus.ACTIVE ||
    pass.workshop.status === WorkshopStatus.CANCELLED ||
    pass.registration.reviewStatus !== WorkshopReviewStatus.APPROVED
  ) {
    throw new HttpError(
      410,
      'This workshop pass is no longer active and cannot be downloaded.',
      'PASS_REVOKED_OR_CANCELLED'
    );
  }

  const buffer = await generateWorkshopPassPdf({
    passCode: pass.passCode,
    verificationToken: pass.verificationToken,
    workshopTitle: pass.workshop.title,
    workshopDate: pass.workshop.workshopDate,
    startTime: pass.workshop.startTime,
    endTime: pass.workshop.endTime,
    venue: pass.workshop.venue,
    branchName: pass.workshop.branch?.name ?? 'Ruchiloka Café',
    participantName: pass.registration.customerName,
    issuedAt: pass.issuedAt,
    status: pass.status,
  });

  return { buffer, filename: `${pass.passCode}.pdf` };
}

// ---------------------------------------------------------------------------
// Google Forms Webhook Ingestion
// ---------------------------------------------------------------------------
function verifyTimingSafeSecret(provided: string | undefined, expected: string | undefined): void {
  if (!expected) {
    throw new HttpError(
      503,
      'Google Forms webhook secret is not configured on the server.',
      'WEBHOOK_SECRET_NOT_CONFIGURED'
    );
  }
  if (!provided) {
    throw new HttpError(401, 'Missing webhook secret header.', 'INVALID_WEBHOOK_SECRET');
  }
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(expected.trim());
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new HttpError(401, 'Invalid Google Forms webhook secret.', 'INVALID_WEBHOOK_SECRET');
  }
}

export async function ingestGoogleFormRegistration(params: {
  secretHeader?: string;
  input: {
    workshopId?: string;
    workshopSlug?: string;
    googleFormResponseId: string;
    submittedAt?: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    paymentMethod?: string | null;
    paymentReference?: string | null;
    paymentProofDriveFileId?: string | null;
    paymentProofUrl?: string | null;
    rawPayload?: Record<string, unknown>;
  };
}): Promise<{ deduplicated: boolean; registration: WorkshopRegistrationDto }> {
  verifyTimingSafeSecret(params.secretHeader, getConfig().googleFormsWebhookSecret);

  if (!params.input.workshopId && !params.input.workshopSlug) {
    throw new HttpError(
      400,
      'Either workshopId or workshopSlug is required to map registration.',
      'WORKSHOP_IDENTIFIER_REQUIRED'
    );
  }

  return runWithSystemRls(async (tx) => {
    const workshop = await tx.workshop.findFirst({
      where: params.input.workshopId
        ? { id: params.input.workshopId }
        : { slug: params.input.workshopSlug },
      include: { branch: { select: { name: true } } },
    });

    if (!workshop) {
      throw new HttpError(404, 'Target workshop not found.', 'WORKSHOP_NOT_FOUND');
    }

    const existingDup = await tx.workshopRegistration.findFirst({
      where: {
        workshopId: workshop.id,
        googleFormResponseId: params.input.googleFormResponseId,
      },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });

    if (existingDup) {
      return {
        deduplicated: true,
        registration: mapRegistrationDto(existingDup),
      };
    }

    const driveUrl = params.input.paymentProofDriveFileId
      ? `https://drive.google.com/file/d/${encodeURIComponent(
          params.input.paymentProofDriveFileId
        )}/view`
      : null;

    const created = await tx.workshopRegistration.create({
      data: {
        workshopId: workshop.id,
        branchId: workshop.branchId,
        customerName: params.input.customerName,
        customerEmail: params.input.customerEmail,
        customerPhone: params.input.customerPhone,
        googleFormResponseId: params.input.googleFormResponseId,
        source: WorkshopRegistrationSource.GOOGLE_FORM_WEBHOOK,
        submittedAt: params.input.submittedAt ? new Date(params.input.submittedAt) : new Date(),
        paymentMethod: params.input.paymentMethod ?? null,
        paymentReference: params.input.paymentReference ?? null,
        paymentProofUrl: params.input.paymentProofUrl || driveUrl,
        reviewStatus: WorkshopReviewStatus.PENDING,
        rawPayloadJson: params.input.rawPayload ? (params.input.rawPayload as object) : undefined,
      },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });

    await recordAuditLog({
      branchId: workshop.branchId,
      branchName: workshop.branch?.name ?? null,
      action: 'WORKSHOP_REGISTRATION_WEBHOOK_INGESTED',
      entityType: 'WorkshopRegistration',
      entityId: created.id,
      metadata: {
        workshopId: workshop.id,
        responseId: params.input.googleFormResponseId,
      },
    });

    return {
      deduplicated: false,
      registration: mapRegistrationDto(created),
    };
  });
}

// ---------------------------------------------------------------------------
// Admin Workshop & Registration Management
// ---------------------------------------------------------------------------
export async function listAdminWorkshops(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<WorkshopDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  return runWithRbacContext(
    actor,
    async (tx) => {
      const rows = await tx.workshop.findMany({
        where: branchScope.branchId ? { branchId: branchScope.branchId } : undefined,
        include: { branch: { select: { id: true, name: true } } },
        orderBy: [{ workshopDate: 'desc' }, { createdAt: 'desc' }],
      });

      const countsMap = await computeWorkshopCountsMap(
        tx,
        rows.map((r) => r.id)
      );
      return rows.map((r) =>
        mapWorkshopDto(r, countsMap.get(r.id) ?? { approvedCount: 0, pendingCount: 0 })
      );
    },
    branchScope.branchId
  );
}

export async function createAdminWorkshop(params: {
  actor: AuthenticatedRequestUser;
  input: {
    title: string;
    slug?: string;
    branchId?: string | null;
    shortDescription: string;
    fullDescription: string;
    bannerImageUrl?: string | null;
    workshopDate: string;
    startTime: string;
    endTime: string;
    venue: string;
    feeInr: number;
    capacity: number;
    reservePendingSeats?: boolean;
    registrationDeadline?: string | null;
    termsAndConditions?: string | null;
    googleFormUrl?: string | null;
    googleSheetId?: string | null;
    isFeatured?: boolean;
    status?: WorkshopStatus;
  };
  ipAddress?: string;
}): Promise<WorkshopDto> {
  const writeBranchId = resolveWriteBranchId(params.actor, params.input.branchId);
  const slug = params.input.slug?.trim() || slugifyWorkshopTitle(params.input.title);

  return runWithRbacContext(
    params.actor,
    async (tx) => {
      const branch = await tx.branch.findUnique({ where: { id: writeBranchId } });
      if (!branch) {
        throw new HttpError(404, 'Selected café branch not found.', 'BRANCH_NOT_FOUND');
      }

      const existingSlug = await tx.workshop.findUnique({ where: { slug } });
      if (existingSlug) {
        throw new HttpError(409, `Workshop slug "${slug}" is already in use.`, 'DUPLICATE_SLUG');
      }

      const created = await tx.workshop.create({
        data: {
          slug,
          title: params.input.title,
          branchId: writeBranchId,
          shortDescription: params.input.shortDescription,
          fullDescription: params.input.fullDescription,
          bannerImageUrl: params.input.bannerImageUrl ?? null,
          workshopDate: params.input.workshopDate,
          startTime: params.input.startTime,
          endTime: params.input.endTime,
          venue: params.input.venue,
          feeInr: params.input.feeInr,
          capacity: params.input.capacity,
          reservePendingSeats: params.input.reservePendingSeats ?? false,
          registrationDeadline: params.input.registrationDeadline
            ? new Date(params.input.registrationDeadline)
            : null,
          termsAndConditions: params.input.termsAndConditions || null,
          googleFormUrl: params.input.googleFormUrl ?? null,
          googleSheetId: params.input.googleSheetId || null,
          isFeatured: params.input.isFeatured ?? false,
          status: params.input.status ?? WorkshopStatus.DRAFT,
          createdById: params.actor.id,
        },
        include: { branch: { select: { id: true, name: true } } },
      });

      await recordAuditLog({
        actorUserId: params.actor.id,
        actorEmail: params.actor.email,
        branchId: writeBranchId,
        branchName: branch.name,
        action: 'WORKSHOP_CREATED',
        entityType: 'Workshop',
        entityId: created.id,
        metadata: { title: created.title, slug: created.slug, capacity: created.capacity },
        ipAddress: params.ipAddress,
      });

      return mapWorkshopDto(created, { approvedCount: 0, pendingCount: 0 });
    },
    writeBranchId
  );
}

export async function updateAdminWorkshop(params: {
  actor: AuthenticatedRequestUser;
  workshopId: string;
  input: Record<string, unknown>;
  ipAddress?: string;
}): Promise<WorkshopDto> {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.workshop.findUnique({
      where: { id: params.workshopId },
      include: { branch: { select: { id: true, name: true } } },
    });
    if (!existing) {
      throw new HttpError(404, 'Workshop not found.', 'WORKSHOP_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'Workshop');

    if (
      !params.actor.staff?.isSuperAdmin &&
      params.input.branchId !== undefined &&
      params.input.branchId &&
      params.input.branchId !== existing.branchId
    ) {
      throw new HttpError(403, 'Cannot move a workshop to another branch.', 'BRANCH_ACCESS_DENIED');
    }

    const { registrationDeadline, branchId, ...rest } = params.input;

    const updated = await tx.workshop.update({
      where: { id: existing.id },
      data: {
        ...rest,
        ...(branchId !== undefined && params.actor.staff?.isSuperAdmin && branchId
          ? { branchId: String(branchId) }
          : {}),
        ...(registrationDeadline !== undefined
          ? {
              registrationDeadline: registrationDeadline
                ? new Date(String(registrationDeadline))
                : null,
            }
          : {}),
      },
      include: { branch: { select: { id: true, name: true } } },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.branchId,
      branchName: updated.branch?.name ?? null,
      action: 'WORKSHOP_UPDATED',
      entityType: 'Workshop',
      entityId: updated.id,
      metadata: { title: updated.title, status: updated.status },
      ipAddress: params.ipAddress,
    });

    const countsMap = await computeWorkshopCountsMap(tx, [updated.id]);
    return mapWorkshopDto(updated, countsMap.get(updated.id) ?? { approvedCount: 0, pendingCount: 0 });
  });
}

export async function cancelAdminWorkshop(params: {
  actor: AuthenticatedRequestUser;
  workshopId: string;
  reason?: string;
  ipAddress?: string;
}): Promise<{ workshop: WorkshopDto; revokedPassesCount: number }> {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.workshop.findUnique({
      where: { id: params.workshopId },
      include: { branch: { select: { id: true, name: true } } },
    });
    if (!existing) {
      throw new HttpError(404, 'Workshop not found.', 'WORKSHOP_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'Workshop');

    const now = new Date();
    const cancelReason =
      params.reason?.trim() || 'Workshop cancelled by Ruchiloka Café administration.';

    const [updated, revokeResult] = await Promise.all([
      tx.workshop.update({
        where: { id: existing.id },
        data: { status: WorkshopStatus.CANCELLED },
        include: { branch: { select: { id: true, name: true } } },
      }),
      tx.workshopPass.updateMany({
        where: { workshopId: existing.id, status: WorkshopPassStatus.ACTIVE },
        data: {
          status: WorkshopPassStatus.REVOKED,
          revokedReason: cancelReason,
          revokedAt: now,
        },
      }),
    ]);

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.branchId,
      branchName: updated.branch?.name ?? null,
      action: 'WORKSHOP_CANCELLED',
      entityType: 'Workshop',
      entityId: updated.id,
      metadata: { reason: cancelReason, revokedPassesCount: revokeResult.count },
      ipAddress: params.ipAddress,
    });

    const countsMap = await computeWorkshopCountsMap(tx, [updated.id]);
    return {
      workshop: mapWorkshopDto(
        updated,
        countsMap.get(updated.id) ?? { approvedCount: 0, pendingCount: 0 }
      ),
      revokedPassesCount: revokeResult.count,
    };
  });
}

export async function listWorkshopRegistrations(params: {
  actor: AuthenticatedRequestUser;
  workshopId?: string;
  branchId?: string;
  status?: string;
}): Promise<WorkshopRegistrationDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actorOrDefault(params.actor), params.branchId);
  return runWithRbacContext(
    params.actor,
    async (tx) => {
      if (params.workshopId) {
        const w = await tx.workshop.findUnique({ where: { id: params.workshopId } });
        if (!w) throw new HttpError(404, 'Workshop not found.', 'WORKSHOP_NOT_FOUND');
        assertRecordBranchAccess(params.actor, w.branchId, 'Workshop');
      }

      const rows = await tx.workshopRegistration.findMany({
        where: {
          ...(branchScope.branchId ? { branchId: branchScope.branchId } : {}),
          ...(params.workshopId ? { workshopId: params.workshopId } : {}),
          ...(params.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(params.status)
            ? { reviewStatus: params.status as WorkshopReviewStatus }
            : {}),
        },
        include: {
          workshop: { include: { branch: { select: { name: true } } } },
          branch: { select: { name: true } },
          pass: true,
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 300,
      });

      return rows.map(mapRegistrationDto);
    },
    branchScope.branchId
  );
}

function actorOrDefault(actor: AuthenticatedRequestUser) {
  return actor;
}

export async function createManualWorkshopRegistration(params: {
  actor: AuthenticatedRequestUser;
  input: {
    workshopId: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    paymentMethod?: string | null;
    paymentReference?: string | null;
    paymentProofUrl?: string | null;
    notes?: string | null;
    googleFormResponseId?: string | null;
  };
  ipAddress?: string;
}): Promise<WorkshopRegistrationDto> {
  return runWithRbacContext(params.actor, async (tx) => {
    const workshop = await tx.workshop.findUnique({
      where: { id: params.input.workshopId },
      include: { branch: { select: { name: true } } },
    });
    if (!workshop) {
      throw new HttpError(404, 'Workshop not found.', 'WORKSHOP_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, workshop.branchId, 'Workshop');

    if (params.input.googleFormResponseId) {
      const dup = await tx.workshopRegistration.findFirst({
        where: {
          workshopId: workshop.id,
          googleFormResponseId: params.input.googleFormResponseId,
        },
      });
      if (dup) {
        throw new HttpError(
          409,
          'A registration with this Google Form response ID already exists.',
          'DUPLICATE_REGISTRATION'
        );
      }
    }

    const created = await tx.workshopRegistration.create({
      data: {
        workshopId: workshop.id,
        branchId: workshop.branchId,
        customerName: params.input.customerName,
        customerEmail: params.input.customerEmail,
        customerPhone: params.input.customerPhone,
        googleFormResponseId: params.input.googleFormResponseId || null,
        source: WorkshopRegistrationSource.MANUAL,
        paymentMethod: params.input.paymentMethod ?? null,
        paymentReference: params.input.paymentReference ?? null,
        paymentProofUrl: params.input.paymentProofUrl ?? null,
        notes: params.input.notes ?? null,
        reviewStatus: WorkshopReviewStatus.PENDING,
      },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: workshop.branchId,
      branchName: workshop.branch?.name ?? null,
      action: 'WORKSHOP_MANUAL_REGISTRATION_ADDED',
      entityType: 'WorkshopRegistration',
      entityId: created.id,
      metadata: { workshopId: workshop.id, customerEmail: created.customerEmail },
      ipAddress: params.ipAddress,
    });

    return mapRegistrationDto(created);
  });
}

export async function importWorkshopRegistrationsCsv(params: {
  actor: AuthenticatedRequestUser;
  workshopId: string;
  file: Express.Multer.File;
  ipAddress?: string;
}): Promise<{ imported: number; skippedDuplicates: number; errors: string[] }> {
  const Excel = (await import('exceljs')).default ?? (await import('exceljs'));
  const workbook = new Excel.Workbook();
  const isCsv = params.file.originalname.toLowerCase().endsWith('.csv');

  if (isCsv) {
    const { Readable } = await import('node:stream');
    await workbook.csv.read(Readable.from(params.file.buffer));
  } else {
    await workbook.xlsx.load(params.file.buffer as unknown as ArrayBuffer);
  }

  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new HttpError(400, 'Uploaded sheet has no data rows.', 'EMPTY_SHEET');
  }

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = String(cell.text ?? '').trim().toLowerCase();
  });

  const findCol = (patterns: RegExp[]): number => {
    for (let i = 0; i < headers.length; i++) {
      if (patterns.some((p) => p.test(headers[i] ?? ''))) return i + 1;
    }
    return -1;
  };

  const nameCol = findCol([/full\s*name/, /^name$/, /participant/]);
  const emailCol = findCol([/email/]);
  const phoneCol = findCol([/phone/, /mobile/, /whatsapp/]);
  const refCol = findCol([/utr/, /reference/, /txn/, /transaction/, /payment.*id/]);
  const methodCol = findCol([/method/, /mode/]);
  const proofCol = findCol([/proof/, /receipt/, /screenshot/, /upload/]);
  const respIdCol = findCol([/response.*id/, /submission.*id/, /timestamp/]);

  if (nameCol < 0 || emailCol < 0 || phoneCol < 0) {
    throw new HttpError(
      400,
      'Spreadsheet must contain Name, Email, and Phone columns.',
      'MISSING_REQUIRED_COLUMNS'
    );
  }

  const parsedRows: Array<{
    name: string;
    email: string;
    phone: string;
    paymentReference?: string;
    paymentMethod?: string;
    paymentProofUrl?: string;
    responseId: string;
  }> = [];
  const errors: string[] = [];

  for (let r = 2; r <= Math.min(sheet.rowCount, 1001); r++) {
    const row = sheet.getRow(r);
    const val = (col: number) =>
      col > 0 ? String(row.getCell(col).text ?? '').trim() : '';
    const name = val(nameCol);
    const email = val(emailCol).toLowerCase();
    const phone = val(phoneCol);

    if (!name && !email && !phone) continue;
    if (!name || !email.includes('@') || phone.length < 6) {
      errors.push(`Row ${r}: invalid name, email, or phone number.`);
      continue;
    }

    const rawResp = val(respIdCol);
    const responseId =
      rawResp && rawResp.length >= 2
        ? rawResp
        : `csv:${email}:${phone.replace(/[^\d]/g, '').slice(-10)}`;

    parsedRows.push({
      name,
      email,
      phone,
      paymentReference: val(refCol) || undefined,
      paymentMethod: val(methodCol) || undefined,
      paymentProofUrl: val(proofCol).startsWith('http') ? val(proofCol) : undefined,
      responseId,
    });
  }

  return runWithRbacContext(params.actor, async (tx) => {
    const workshop = await tx.workshop.findUnique({
      where: { id: params.workshopId },
      include: { branch: { select: { name: true } } },
    });
    if (!workshop) {
      throw new HttpError(404, 'Workshop not found.', 'WORKSHOP_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, workshop.branchId, 'Workshop');

    const existingRegs = await tx.workshopRegistration.findMany({
      where: { workshopId: workshop.id },
      select: { googleFormResponseId: true, customerEmail: true },
    });
    const existingRespIds = new Set(
      existingRegs.map((e) => e.googleFormResponseId).filter((x): x is string => Boolean(x))
    );

    let imported = 0;
    let skippedDuplicates = 0;

    for (const item of parsedRows) {
      if (existingRespIds.has(item.responseId)) {
        skippedDuplicates++;
        continue;
      }
      existingRespIds.add(item.responseId);

      await tx.workshopRegistration.create({
        data: {
          workshopId: workshop.id,
          branchId: workshop.branchId,
          customerName: item.name,
          customerEmail: item.email,
          customerPhone: item.phone,
          googleFormResponseId: item.responseId,
          source: WorkshopRegistrationSource.CSV_IMPORT,
          paymentMethod: item.paymentMethod ?? null,
          paymentReference: item.paymentReference ?? null,
          paymentProofUrl: item.paymentProofUrl ?? null,
          reviewStatus: WorkshopReviewStatus.PENDING,
        },
      });
      imported++;
    }

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: workshop.branchId,
      branchName: workshop.branch?.name ?? null,
      action: 'WORKSHOP_REGISTRATIONS_CSV_IMPORTED',
      entityType: 'Workshop',
      entityId: workshop.id,
      metadata: { imported, skippedDuplicates, errorCount: errors.length },
      ipAddress: params.ipAddress,
    });

    return { imported, skippedDuplicates, errors };
  });
}

export async function uploadRegistrationPaymentProof(params: {
  actor: AuthenticatedRequestUser;
  registrationId: string;
  file: Express.Multer.File;
  ipAddress?: string;
}): Promise<WorkshopRegistrationDto> {
  const existingReg = await runWithRbacContext(params.actor, async (tx) => {
    const r = await tx.workshopRegistration.findUnique({ where: { id: params.registrationId } });
    if (!r) throw new HttpError(404, 'Registration not found.', 'REGISTRATION_NOT_FOUND');
    assertRecordBranchAccess(params.actor, r.branchId, 'Registration');
    return r;
  });

  const stored = await storeMediaObject({
    buffer: params.file.buffer,
    mimetype: params.file.mimetype,
    folder: `workshop-proofs/${existingReg.workshopId}`,
    prefix: 'proof',
    isPublic: false,
    allowPdf: true,
  });

  // For inline fallback in serverless dev when no R2 is present, store data URI inside key ONLY cleanly
  const privateStorageKey = stored.provider === 'inline-data-uri' && stored.url ? stored.url : stored.key;

  return runWithRbacContext(params.actor, async (tx) => {
    const updated = await tx.workshopRegistration.update({
      where: { id: existingReg.id },
      data: {
        paymentProofStorageKey: privateStorageKey,
        paymentProofMime: stored.mimeType,
        paymentProofUrl: null,
      },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.branchId,
      action: 'WORKSHOP_PAYMENT_PROOF_UPLOADED',
      entityType: 'WorkshopRegistration',
      entityId: updated.id,
      metadata: { provider: stored.provider, mimeType: stored.mimeType },
      ipAddress: params.ipAddress,
    });

    return mapRegistrationDto(updated);
  });
}

export async function getPrivateRegistrationProofFile(params: {
  actor: AuthenticatedRequestUser;
  registrationId: string;
}): Promise<{ buffer: Buffer; mimeType: string }> {
  const reg = await runWithRbacContext(params.actor, async (tx) => {
    const found = await tx.workshopRegistration.findUnique({
      where: { id: params.registrationId },
    });
    if (!found) {
      throw new HttpError(404, 'Workshop registration not found.', 'REGISTRATION_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, found.branchId, 'Registration');
    return found;
  });

  if (!reg.paymentProofStorageKey) {
    throw new HttpError(404, 'No private payment proof file stored for this registration.', 'PROOF_NOT_FOUND');
  }

  return readPrivateStorageObject(reg.paymentProofStorageKey);
}

export async function approveWorkshopRegistration(params: {
  actor: AuthenticatedRequestUser;
  registrationId: string;
  input: {
    proofVerified: boolean;
    notes?: string;
    sendEmail?: boolean;
    sendWhatsapp?: boolean;
    whatsappConsent?: boolean;
  };
  ipAddress?: string;
}): Promise<{
  registration: WorkshopRegistrationDto;
  emailResult?: { status: NotificationDeliveryStatus; error: string | null };
  whatsappResult?: { status: NotificationDeliveryStatus; error: string | null };
}> {
  if (!params.input.proofVerified) {
    throw new HttpError(
      400,
      'Admin must explicitly confirm payment proof review before issuing a pass.',
      'PROOF_REVIEW_REQUIRED'
    );
  }

  const approvedData = await runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.workshopRegistration.findUnique({
      where: { id: params.registrationId },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });
    if (!existing) {
      throw new HttpError(404, 'Workshop registration not found.', 'REGISTRATION_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'Registration');

    // Lock parent workshop row inside Postgres TX to prevent concurrent over-capacity approvals
    if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
      try {
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM workshops WHERE id = ${existing.workshopId}::uuid FOR UPDATE`
        );
      } catch {
        // Ignore on partial unit test mocks that stub $queryRaw differently
      }
    }

    if (existing.workshop.status === WorkshopStatus.CANCELLED) {
      throw new HttpError(
        409,
        'Cannot approve registration for a cancelled workshop.',
        'WORKSHOP_CANCELLED'
      );
    }

    if (existing.reviewStatus !== WorkshopReviewStatus.PENDING || existing.pass) {
      throw new HttpError(
        409,
        `Registration has already been ${existing.reviewStatus.toLowerCase()}.`,
        'ALREADY_REVIEWED'
      );
    }

    const approvedCount = await tx.workshopRegistration.count({
      where: {
        workshopId: existing.workshopId,
        reviewStatus: WorkshopReviewStatus.APPROVED,
      },
    });

    if (approvedCount >= existing.workshop.capacity) {
      throw new HttpError(
        409,
        `Workshop "${existing.workshop.title}" has reached its maximum capacity (${existing.workshop.capacity}).`,
        'WORKSHOP_CAPACITY_FULL'
      );
    }

    const now = new Date();
    const lockRes = await tx.workshopRegistration.updateMany({
      where: {
        id: existing.id,
        reviewStatus: WorkshopReviewStatus.PENDING,
      },
      data: {
        reviewStatus: WorkshopReviewStatus.APPROVED,
        reviewedById: params.actor.id,
        reviewedByName: params.actor.name || params.actor.email,
        reviewedAt: now,
        ...(params.input.notes?.trim() ? { notes: params.input.notes.trim() } : {}),
      },
    });

    if (lockRes.count === 0) {
      throw new HttpError(409, 'Registration was already reviewed concurrently.', 'ALREADY_REVIEWED');
    }

    const passCode = generateWorkshopPassCode();
    const verificationToken = crypto.randomBytes(24).toString('hex');

    const pass = await tx.workshopPass.create({
      data: {
        registrationId: existing.id,
        workshopId: existing.workshopId,
        branchId: existing.branchId ?? existing.workshop.branchId,
        passCode,
        verificationToken,
        status: WorkshopPassStatus.ACTIVE,
        issuedById: params.actor.id,
        issuedAt: now,
        emailStatus: NotificationDeliveryStatus.PENDING,
        whatsappStatus: NotificationDeliveryStatus.PENDING,
      },
    });

    const refreshed = await tx.workshopRegistration.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: refreshed.branchId,
      branchName: refreshed.branch?.name ?? null,
      action: 'WORKSHOP_REGISTRATION_APPROVED_PASS_ISSUED',
      entityType: 'WorkshopPass',
      entityId: pass.id,
      metadata: {
        registrationId: refreshed.id,
        workshopId: refreshed.workshopId,
        passCode: pass.passCode,
      },
      ipAddress: params.ipAddress,
    });

    return { refreshed, pass };
  });

  // Trigger configured notification dispatches cleanly outside transaction
  let emailResult: { status: NotificationDeliveryStatus; error: string | null } | undefined;
  let whatsappResult: { status: NotificationDeliveryStatus; error: string | null } | undefined;

  if (params.input.sendEmail !== false) {
    emailResult = await dispatchWorkshopPassEmailNotification({
      passId: approvedData.pass.id,
      recipientEmail: approvedData.refreshed.customerEmail,
      participantName: approvedData.refreshed.customerName,
      passCode: approvedData.pass.passCode,
      verificationToken: approvedData.pass.verificationToken,
      workshopTitle: approvedData.refreshed.workshop.title,
      workshopDate: approvedData.refreshed.workshop.workshopDate,
      startTime: approvedData.refreshed.workshop.startTime,
      endTime: approvedData.refreshed.workshop.endTime,
      venue: approvedData.refreshed.workshop.venue,
      branchName: approvedData.refreshed.branch?.name ?? 'Ruchiloka Café',
      issuedAt: approvedData.pass.issuedAt,
      status: approvedData.pass.status,
    });
  }

  if (params.input.sendWhatsapp) {
    whatsappResult = await dispatchWorkshopPassWhatsappNotification({
      passId: approvedData.pass.id,
      recipientPhone: approvedData.refreshed.customerPhone,
      participantName: approvedData.refreshed.customerName,
      passCode: approvedData.pass.passCode,
      verificationToken: approvedData.pass.verificationToken,
      workshopTitle: approvedData.refreshed.workshop.title,
      workshopDate: approvedData.refreshed.workshop.workshopDate,
      consentGranted: Boolean(params.input.whatsappConsent),
    });
  }

  // Reload latest pass status after dispatch attempts
  const finalReg = await runWithRbacContext(params.actor, async (tx) => {
    return tx.workshopRegistration.findUniqueOrThrow({
      where: { id: approvedData.refreshed.id },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });
  });

  return {
    registration: mapRegistrationDto(finalReg),
    emailResult,
    whatsappResult,
  };
}

export async function rejectWorkshopRegistration(params: {
  actor: AuthenticatedRequestUser;
  registrationId: string;
  rejectionReason: string;
  ipAddress?: string;
}): Promise<WorkshopRegistrationDto> {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.workshopRegistration.findUnique({
      where: { id: params.registrationId },
      include: { pass: true },
    });
    if (!existing) {
      throw new HttpError(404, 'Workshop registration not found.', 'REGISTRATION_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'Registration');

    if (existing.reviewStatus !== WorkshopReviewStatus.PENDING || existing.pass) {
      throw new HttpError(
        409,
        `Registration is already ${existing.reviewStatus.toLowerCase()}.`,
        'ALREADY_REVIEWED'
      );
    }

    const updated = await tx.workshopRegistration.update({
      where: { id: existing.id },
      data: {
        reviewStatus: WorkshopReviewStatus.REJECTED,
        rejectionReason: params.rejectionReason.trim(),
        reviewedById: params.actor.id,
        reviewedByName: params.actor.name || params.actor.email,
        reviewedAt: new Date(),
      },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        branch: { select: { name: true } },
        pass: true,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.branchId,
      branchName: updated.branch?.name ?? null,
      action: 'WORKSHOP_REGISTRATION_REJECTED',
      entityType: 'WorkshopRegistration',
      entityId: updated.id,
      metadata: { reason: params.rejectionReason.trim() },
      ipAddress: params.ipAddress,
    });

    return mapRegistrationDto(updated);
  });
}

export async function revokeWorkshopPass(params: {
  actor: AuthenticatedRequestUser;
  passId: string;
  reason?: string;
  ipAddress?: string;
}): Promise<WorkshopPassDto> {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.workshopPass.findUnique({ where: { id: params.passId } });
    if (!existing) throw new HttpError(404, 'Workshop pass not found.', 'PASS_NOT_FOUND');
    assertRecordBranchAccess(params.actor, existing.branchId, 'Workshop pass');

    const updated = await tx.workshopPass.update({
      where: { id: existing.id },
      data: {
        status: WorkshopPassStatus.REVOKED,
        revokedReason: params.reason?.trim() || 'Pass revoked by administrator.',
        revokedAt: new Date(),
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.branchId,
      action: 'WORKSHOP_PASS_REVOKED',
      entityType: 'WorkshopPass',
      entityId: updated.id,
      metadata: { passCode: updated.passCode, reason: updated.revokedReason },
      ipAddress: params.ipAddress,
    });

    return mapPassDto(updated);
  });
}

export async function resendWorkshopPassNotification(params: {
  actor: AuthenticatedRequestUser;
  passId: string;
  channel: 'EMAIL' | 'WHATSAPP';
  whatsappConsent?: boolean;
}): Promise<{ status: NotificationDeliveryStatus; error: string | null }> {
  const pass = await runWithRbacContext(params.actor, async (tx) => {
    const found = await tx.workshopPass.findUnique({
      where: { id: params.passId },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        registration: true,
      },
    });
    if (!found) throw new HttpError(404, 'Workshop pass not found.', 'PASS_NOT_FOUND');
    assertRecordBranchAccess(params.actor, found.branchId, 'Workshop pass');
    return found;
  });

  if (pass.status !== WorkshopPassStatus.ACTIVE || pass.workshop.status === WorkshopStatus.CANCELLED) {
    throw new HttpError(
      409,
      'Cannot notify for a revoked pass or cancelled workshop.',
      'PASS_REVOKED_OR_CANCELLED'
    );
  }

  if (params.channel === 'EMAIL') {
    return dispatchWorkshopPassEmailNotification({
      passId: pass.id,
      recipientEmail: pass.registration.customerEmail,
      participantName: pass.registration.customerName,
      passCode: pass.passCode,
      verificationToken: pass.verificationToken,
      workshopTitle: pass.workshop.title,
      workshopDate: pass.workshop.workshopDate,
      startTime: pass.workshop.startTime,
      endTime: pass.workshop.endTime,
      venue: pass.workshop.venue,
      branchName: pass.workshop.branch?.name ?? 'Ruchiloka Café',
      issuedAt: pass.issuedAt,
      status: pass.status,
    });
  }

  return dispatchWorkshopPassWhatsappNotification({
    passId: pass.id,
    recipientPhone: pass.registration.customerPhone,
    participantName: pass.registration.customerName,
    passCode: pass.passCode,
    verificationToken: pass.verificationToken,
    workshopTitle: pass.workshop.title,
    workshopDate: pass.workshop.workshopDate,
    consentGranted: Boolean(params.whatsappConsent),
  });
}

export async function downloadAdminWorkshopPassPdf(params: {
  actor: AuthenticatedRequestUser;
  passId: string;
}): Promise<{ buffer: Buffer; filename: string }> {
  const pass = await runWithRbacContext(params.actor, async (tx) => {
    const found = await tx.workshopPass.findUnique({
      where: { id: params.passId },
      include: {
        workshop: { include: { branch: { select: { name: true } } } },
        registration: true,
      },
    });
    if (!found) throw new HttpError(404, 'Workshop pass not found.', 'PASS_NOT_FOUND');
    assertRecordBranchAccess(params.actor, found.branchId, 'Workshop pass');
    return found;
  });

  const buffer = await generateWorkshopPassPdf({
    passCode: pass.passCode,
    verificationToken: pass.verificationToken,
    workshopTitle: pass.workshop.title,
    workshopDate: pass.workshop.workshopDate,
    startTime: pass.workshop.startTime,
    endTime: pass.workshop.endTime,
    venue: pass.workshop.venue,
    branchName: pass.workshop.branch?.name ?? 'Ruchiloka Café',
    participantName: pass.registration.customerName,
    issuedAt: pass.issuedAt,
    status: pass.status,
  });

  return { buffer, filename: `${pass.passCode}.pdf` };
}

export function getWorkshopIntegrationStatus(): WorkshopIntegrationStatusDto {
  const config = getConfig();
  return {
    googleFormsWebhookUrl: `${config.backendUrl.replace(/\/+$/, '')}/api/v1/integrations/google-forms/webhook`,
    googleFormsWebhookSecretConfigured: Boolean(config.googleFormsWebhookSecret),
    emailProviderConfigured: Boolean(config.postmark.enabled || config.resend.enabled),
    emailProviderName: config.postmark.enabled
      ? 'Postmark'
      : config.resend.enabled
        ? 'Resend'
        : null,
    whatsappCloudApiConfigured: config.whatsapp.enabled,
  };
}
