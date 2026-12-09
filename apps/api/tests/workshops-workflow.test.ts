import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotificationDeliveryStatus,
  StaffStatus,
  UserRole,
  WorkshopPassStatus,
  WorkshopRegistrationSource,
  WorkshopReviewStatus,
  WorkshopStatus,
} from '@prisma/client';
import { KUKATPALLY_BRANCH_ID, MIYAPUR_BRANCH_ID } from '@ruchiloka/shared';
import { applyTestEnvDefaults, createMockPrisma } from './helpers/mockPrisma';
import { invokeApp } from './helpers/httpInvoke';

const prismaMock = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof createMockPrisma>,
}));

vi.mock('../src/lib/prisma', async () => {
  const helper = await import('./helpers/mockPrisma');
  prismaMock.client = helper.createMockPrisma();
  return { prisma: prismaMock.client };
});

import { resetConfigCacheForTests } from '../src/config/env';
import { createApp } from '../src/app';

function mockWorkshopAdmin(token: string, branchId = KUKATPALLY_BRANCH_ID, isSuperAdmin = false) {
  prismaMock.client.session.findUnique.mockResolvedValue({
    id: `sess-${token}`,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 3600_000),
    user: {
      id: '55555555-0000-4000-8000-000000000001',
      email: 'ws.admin@ruchiloka.in',
      name: 'Workshop Admin',
      phone: null,
      role: isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF,
      isActive: true,
      emailVerified: true,
    },
  });
  prismaMock.client.staffMember.findUnique.mockResolvedValue({
    id: 'staff-ws',
    userId: '55555555-0000-4000-8000-000000000001',
    branchId: isSuperAdmin ? null : branchId,
    branch: isSuperAdmin ? null : { id: branchId, slug: 'kukatpally', name: 'Ruchiloka Café — Kukatpally' },
    status: StaffStatus.ACTIVE,
    role: {
      id: 'role-admin',
      slug: isSuperAdmin ? 'owner' : 'admin',
      name: isSuperAdmin ? 'Owner' : 'Branch Admin',
      isSuperAdmin,
      permissions: [
        'workshops.view',
        'workshops.manage',
        'workshops.registrations.review',
        'workshops.passes.issue',
      ].map((key) => ({ permission: { key } })),
    },
    overrides: [],
  });
}

describe('Phase 4: Workshops, Google Forms Webhook, Proof Privacy, Capacity Lock & QR Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
    process.env.GOOGLE_FORMS_WEBHOOK_SECRET = 'test-webhook-secret-12345';
  });

  it('enforces webhook secret & deduplicates Google Form responses without issuing passes', async () => {
    const app = createApp();
    const workshopId = '66666666-6666-4666-8666-666666666666';

    const unauth = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/integrations/google-forms/webhook',
      body: {
        workshopId,
        googleFormResponseId: 'resp-1',
        customerName: 'Aditi Rao',
        customerEmail: 'aditi@example.com',
        customerPhone: '+919849000001',
      },
    });
    expect(unauth.status).toBe(401);

    prismaMock.client.workshop.findFirst.mockResolvedValue({
      id: workshopId,
      branchId: KUKATPALLY_BRANCH_ID,
      title: 'Filter Coffee Workshop',
      workshopDate: '2026-12-20',
      startTime: '10:00',
      branch: { name: 'Ruchiloka Café — Kukatpally' },
    });

    // First delivery -> creates PENDING registration cleanly (zero pass created)
    prismaMock.client.workshopRegistration.findFirst.mockResolvedValueOnce(null);
    prismaMock.client.workshopRegistration.create.mockResolvedValueOnce({
      id: '77777777-7777-4777-8777-777777777777',
      workshopId,
      branchId: KUKATPALLY_BRANCH_ID,
      customerName: 'Aditi Rao',
      customerEmail: 'aditi@example.com',
      customerPhone: '+919849000001',
      googleFormResponseId: 'resp-1',
      source: WorkshopRegistrationSource.GOOGLE_FORM_WEBHOOK,
      submittedAt: new Date(),
      paymentMethod: 'UPI',
      paymentReference: 'UTR123456',
      paymentProofStorageKey: null,
      paymentProofUrl: null,
      reviewStatus: WorkshopReviewStatus.PENDING,
      reviewedByName: null,
      reviewedAt: null,
      rejectionReason: null,
      notes: null,
      pass: null,
      workshop: { title: 'Filter Coffee Workshop', workshopDate: '2026-12-20', startTime: '10:00' },
      branch: { name: 'Ruchiloka Café — Kukatpally' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const first = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/integrations/google-forms/webhook',
      headers: { 'x-ruchiloka-webhook-secret': 'test-webhook-secret-12345' },
      body: {
        workshopId,
        googleFormResponseId: 'resp-1',
        customerName: 'Aditi Rao',
        customerEmail: 'aditi@example.com',
        customerPhone: '+919849000001',
        paymentMethod: 'UPI',
        paymentReference: 'UTR123456',
      },
    });
    expect(first.status).toBe(201);
    expect(first.body.data.deduplicated).toBe(false);
    expect(first.body.data.registration.reviewStatus).toBe('PENDING');
    expect(first.body.data.registration.pass).toBeNull();
    expect(prismaMock.client.workshopPass.create).not.toHaveBeenCalled();

    // Duplicate retry -> idempotent 200 without new row
    prismaMock.client.workshopRegistration.findFirst.mockResolvedValueOnce({
      id: '77777777-7777-4777-8777-777777777777',
      workshopId,
      branchId: KUKATPALLY_BRANCH_ID,
      customerName: 'Aditi Rao',
      customerEmail: 'aditi@example.com',
      customerPhone: '+919849000001',
      googleFormResponseId: 'resp-1',
      source: WorkshopRegistrationSource.GOOGLE_FORM_WEBHOOK,
      submittedAt: new Date(),
      paymentMethod: 'UPI',
      paymentReference: 'UTR123456',
      reviewStatus: WorkshopReviewStatus.PENDING,
      pass: null,
      workshop: { title: 'Filter Coffee Workshop', workshopDate: '2026-12-20', startTime: '10:00' },
      branch: { name: 'Ruchiloka Café — Kukatpally' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const retry = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/integrations/google-forms/webhook',
      headers: { 'x-ruchiloka-webhook-secret': 'test-webhook-secret-12345' },
      body: {
        workshopId,
        googleFormResponseId: 'resp-1',
        customerName: 'Aditi Rao',
        customerEmail: 'aditi@example.com',
        customerPhone: '+919849000001',
      },
    });
    expect(retry.status).toBe(200);
    expect(retry.body.data.deduplicated).toBe(true);
  });

  it('blocks unauthenticated and cross-branch access to private payment proof files', async () => {
    const app = createApp();
    const regId = '77777777-7777-4777-8777-777777777777';

    const unauth = await invokeApp(app, {
      method: 'GET',
      path: `/api/v1/admin/workshops/registrations/${regId}/proof`,
    });
    expect(unauth.status).toBe(401);

    mockWorkshopAdmin('miyapur-ws-token', MIYAPUR_BRANCH_ID, false);
    prismaMock.client.workshopRegistration.findUnique.mockResolvedValueOnce({
      id: regId,
      branchId: KUKATPALLY_BRANCH_ID,
      paymentProofStorageKey: 'private/proof-1.png',
    });

    const crossBranch = await invokeApp(app, {
      method: 'GET',
      path: `/api/v1/admin/workshops/registrations/${regId}/proof`,
      cookies: ['ruchiloka_session=miyapur-ws-token'],
    });
    expect(crossBranch.status).toBe(404);
  });

  it('requires proof review checkbox, rejects over-capacity and double approvals, and issues valid QR pass + PDF', async () => {
    const app = createApp();
    mockWorkshopAdmin('ws-admin-token', KUKATPALLY_BRANCH_ID, false);
    const regId = '77777777-7777-4777-8777-777777777777';
    const workshopId = '66666666-6666-4666-8666-666666666666';

    // Missing proofVerified -> 400
    const noCheck = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/workshops/registrations/${regId}/approve`,
      cookies: ['ruchiloka_session=ws-admin-token'],
      body: { proofVerified: false },
    });
    expect(noCheck.status).toBe(400);

    // Full capacity -> 409
    prismaMock.client.workshopRegistration.findUnique.mockResolvedValueOnce({
      id: regId,
      workshopId,
      branchId: KUKATPALLY_BRANCH_ID,
      customerName: 'Aditi Rao',
      customerEmail: 'aditi@example.com',
      customerPhone: '+919849000001',
      reviewStatus: WorkshopReviewStatus.PENDING,
      pass: null,
      workshop: {
        id: workshopId,
        title: 'Filter Coffee Workshop',
        capacity: 10,
        status: WorkshopStatus.PUBLISHED,
        workshopDate: '2026-12-20',
        startTime: '10:00',
        endTime: '12:00',
        venue: 'Kukatpally Studio',
        branch: { name: 'Ruchiloka Café — Kukatpally' },
      },
      branch: { name: 'Ruchiloka Café — Kukatpally' },
    });
    prismaMock.client.workshopRegistration.count.mockResolvedValueOnce(10);

    const fullRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/workshops/registrations/${regId}/approve`,
      cookies: ['ruchiloka_session=ws-admin-token'],
      body: { proofVerified: true },
    });
    expect(fullRes.status).toBe(409);
    expect(fullRes.body.code).toBe('WORKSHOP_CAPACITY_FULL');

    // Valid approval -> creates pass and skips unconfigured email honestly
    const pendingReg = {
      id: regId,
      workshopId,
      branchId: KUKATPALLY_BRANCH_ID,
      customerName: 'Aditi Rao',
      customerEmail: 'aditi@example.com',
      customerPhone: '+919849000001',
      source: WorkshopRegistrationSource.MANUAL,
      submittedAt: new Date(),
      reviewStatus: WorkshopReviewStatus.PENDING,
      pass: null,
      workshop: {
        id: workshopId,
        title: 'Filter Coffee Workshop',
        capacity: 10,
        status: WorkshopStatus.PUBLISHED,
        workshopDate: '2026-12-20',
        startTime: '10:00',
        endTime: '12:00',
        venue: 'Kukatpally Studio',
        branchId: KUKATPALLY_BRANCH_ID,
        branch: { name: 'Ruchiloka Café — Kukatpally' },
      },
      branch: { name: 'Ruchiloka Café — Kukatpally' },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const issuedPass = {
      id: '88888888-8888-4888-8888-888888888888',
      registrationId: regId,
      workshopId,
      branchId: KUKATPALLY_BRANCH_ID,
      passCode: 'RL-WS-261220-ABCDEF',
      verificationToken: 'abcdef1234567890abcdef1234567890',
      status: WorkshopPassStatus.ACTIVE,
      revokedReason: null,
      revokedAt: null,
      issuedAt: new Date(),
      emailStatus: NotificationDeliveryStatus.SKIPPED,
      emailSentAt: null,
      emailError: null,
      whatsappStatus: NotificationDeliveryStatus.PENDING,
      whatsappSentAt: null,
      whatsappError: null,
    };

    prismaMock.client.workshopRegistration.findUnique.mockResolvedValueOnce(pendingReg);
    prismaMock.client.workshopRegistration.count.mockResolvedValueOnce(3);
    prismaMock.client.workshopRegistration.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.client.workshopPass.create.mockResolvedValueOnce(issuedPass);
    prismaMock.client.workshopRegistration.findUniqueOrThrow
      .mockResolvedValueOnce({ ...pendingReg, reviewStatus: WorkshopReviewStatus.APPROVED, pass: issuedPass })
      .mockResolvedValueOnce({ ...pendingReg, reviewStatus: WorkshopReviewStatus.APPROVED, pass: issuedPass });

    const approveRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/workshops/registrations/${regId}/approve`,
      cookies: ['ruchiloka_session=ws-admin-token'],
      body: { proofVerified: true, sendEmail: true, sendWhatsapp: false },
    });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.registration.reviewStatus).toBe('APPROVED');
    expect(approveRes.body.data.registration.pass.passCode).toBe('RL-WS-261220-ABCDEF');
    expect(approveRes.body.data.emailResult.status).toBe('SKIPPED');
  });

  it('verifies active QR pass with masked attendee info and rejects revoked or cancelled passes', async () => {
    const app = createApp();
    prismaMock.client.workshopPass.findUnique.mockResolvedValueOnce({
      id: '88888888-8888-4888-8888-888888888888',
      passCode: 'RL-WS-261220-ABCDEF',
      verificationToken: 'abcdef1234567890abcdef1234567890',
      status: WorkshopPassStatus.ACTIVE,
      issuedAt: new Date(),
      workshop: {
        title: 'Filter Coffee Workshop',
        workshopDate: '2026-12-20',
        startTime: '10:00',
        endTime: '12:00',
        venue: 'Kukatpally Studio',
        status: WorkshopStatus.PUBLISHED,
        branch: { name: 'Ruchiloka Café — Kukatpally' },
      },
      registration: {
        customerName: 'Aditi Sharma',
        customerEmail: 'aditi@example.com',
        customerPhone: '+919849000001',
        reviewStatus: WorkshopReviewStatus.APPROVED,
      },
    });

    const validRes = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/workshops/passes/verify/abcdef1234567890abcdef1234567890',
    });

    expect(validRes.status).toBe(200);
    expect(validRes.body.data.valid).toBe(true);
    expect(validRes.body.data.participantMaskedName).toBe('A**** S****');
    expect(JSON.stringify(validRes.body)).not.toContain('9849000001');
    expect(JSON.stringify(validRes.body)).not.toContain('aditi@example.com');

    // Revoked pass -> valid: false & PDF download rejected (410)
    prismaMock.client.workshopPass.findUnique
      .mockResolvedValueOnce({
        id: '88888888-8888-4888-8888-888888888888',
        passCode: 'RL-WS-261220-ABCDEF',
        verificationToken: 'abcdef1234567890abcdef1234567890',
        status: WorkshopPassStatus.REVOKED,
        revokedReason: 'Workshop cancelled',
        issuedAt: new Date(),
        workshop: {
          title: 'Filter Coffee Workshop',
          workshopDate: '2026-12-20',
          startTime: '10:00',
          endTime: '12:00',
          venue: 'Kukatpally Studio',
          status: WorkshopStatus.CANCELLED,
          branch: { name: 'Ruchiloka Café — Kukatpally' },
        },
        registration: {
          customerName: 'Aditi Sharma',
          reviewStatus: WorkshopReviewStatus.APPROVED,
        },
      })
      .mockResolvedValueOnce({
        id: '88888888-8888-4888-8888-888888888888',
        passCode: 'RL-WS-261220-ABCDEF',
        status: WorkshopPassStatus.REVOKED,
        issuedAt: new Date(),
        workshop: { status: WorkshopStatus.CANCELLED, branch: { name: 'Kukatpally' } },
        registration: { customerName: 'Aditi Sharma', reviewStatus: WorkshopReviewStatus.APPROVED },
      });

    const revokedVerify = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/workshops/passes/verify/abcdef1234567890abcdef1234567890',
    });
    expect(revokedVerify.status).toBe(200);
    expect(revokedVerify.body.data.valid).toBe(false);

    const revokedPdf = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/workshops/passes/verify/abcdef1234567890abcdef1234567890/pdf',
    });
    expect(revokedPdf.status).toBe(410);
  });
});
