import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  ApproveWorkshopRegistrationSchema,
  CreateWorkshopSchema,
  GoogleFormsWebhookSchema,
  ManualWorkshopRegistrationSchema,
  RejectWorkshopRegistrationSchema,
  UpdateWorkshopSchema,
} from '@ruchiloka/shared';
import { asyncHandler, HttpError } from '../../lib/errors';
import { storeMediaObject } from '../../lib/storage/storageProvider';
import { requirePermission, requireStaffAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditLog } from '../audit/audit.service';
import {
  approveWorkshopRegistration,
  cancelAdminWorkshop,
  createAdminWorkshop,
  createManualWorkshopRegistration,
  downloadAdminWorkshopPassPdf,
  generatePublicPassPdfByToken,
  getPrivateRegistrationProofFile,
  getPublicWorkshopBySlug,
  getWorkshopIntegrationStatus,
  importWorkshopRegistrationsCsv,
  ingestGoogleFormRegistration,
  listAdminWorkshops,
  listPublicWorkshops,
  listWorkshopRegistrations,
  rejectWorkshopRegistration,
  resendWorkshopPassNotification,
  revokeWorkshopPass,
  updateAdminWorkshop,
  uploadRegistrationPaymentProof,
  verifyWorkshopPassToken,
} from './workshops.service';

const bannerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const sheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ---------------------------------------------------------------------------
// Public Workshops & QR Pass Verification (/api/v1/workshops/*)
// ---------------------------------------------------------------------------
export const publicWorkshopsRouter = Router();

publicWorkshopsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const featuredOnly = req.query.featured === 'true';
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await listPublicWorkshops({ featuredOnly, branchId });
    res.json({ success: true, data });
  })
);

publicWorkshopsRouter.get(
  '/passes/verify/:token',
  asyncHandler(async (req, res) => {
    const token = String(req.params.token ?? '');
    const data = await verifyWorkshopPassToken(token);
    res.json({ success: true, data });
  })
);

publicWorkshopsRouter.get(
  '/passes/verify/:token/pdf',
  asyncHandler(async (req, res) => {
    const token = String(req.params.token ?? '');
    const pdf = await generatePublicPassPdfByToken(token);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  })
);

publicWorkshopsRouter.get(
  '/:slug',
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug ?? '').trim();
    const data = await getPublicWorkshopBySlug(slug);
    res.json({ success: true, data });
  })
);

// ---------------------------------------------------------------------------
// Google Forms Apps Script Webhook (/api/v1/integrations/*)
// ---------------------------------------------------------------------------
export const integrationsRouter = Router();

integrationsRouter.post(
  '/google-forms/webhook',
  validateBody(GoogleFormsWebhookSchema),
  asyncHandler(async (req, res) => {
    const headerSecret =
      req.get('x-ruchiloka-webhook-secret') ??
      req.get('x-webhook-secret') ??
      undefined;
    const result = await ingestGoogleFormRegistration({
      secretHeader: headerSecret,
      input: req.body,
    });
    res.status(result.deduplicated ? 200 : 201).json({ success: true, data: result });
  })
);

// ---------------------------------------------------------------------------
// Admin Workshop Management (/api/v1/admin/workshops/*)
// ---------------------------------------------------------------------------
export const adminWorkshopsRouter = Router();
adminWorkshopsRouter.use(requireStaffAuth);

adminWorkshopsRouter.get(
  '/integration-status',
  requirePermission('workshops.view'),
  asyncHandler(async (_req, res) => {
    const data = getWorkshopIntegrationStatus();
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.get(
  '/registrations',
  requirePermission('workshops.registrations.review'),
  asyncHandler(async (req, res) => {
    const data = await listWorkshopRegistrations({
      actor: req.currentUser!,
      workshopId: typeof req.query.workshopId === 'string' ? req.query.workshopId : undefined,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/registrations',
  requirePermission('workshops.registrations.review'),
  validateBody(ManualWorkshopRegistrationSchema),
  asyncHandler(async (req, res) => {
    const data = await createManualWorkshopRegistration({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/registrations/:regId/upload-proof',
  requirePermission('workshops.registrations.review'),
  proofUpload.single('file'),
  asyncHandler(async (req, res) => {
    const regId = String(req.params.regId);
    if (!z.string().uuid().safeParse(regId).success) {
      throw new HttpError(400, 'Invalid registration ID.', 'INVALID_ID');
    }
    if (!req.file) {
      throw new HttpError(400, 'Payment proof file is required.', 'MISSING_FILE');
    }
    const data = await uploadRegistrationPaymentProof({
      actor: req.currentUser!,
      registrationId: regId,
      file: req.file,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.get(
  '/registrations/:regId/proof',
  requirePermission('workshops.registrations.review'),
  asyncHandler(async (req, res) => {
    const regId = String(req.params.regId);
    if (!z.string().uuid().safeParse(regId).success) {
      throw new HttpError(400, 'Invalid registration ID.', 'INVALID_ID');
    }
    const file = await getPrivateRegistrationProofFile({
      actor: req.currentUser!,
      registrationId: regId,
    });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.buffer);
  })
);

adminWorkshopsRouter.post(
  '/registrations/:regId/approve',
  requirePermission('workshops.passes.issue'),
  validateBody(ApproveWorkshopRegistrationSchema),
  asyncHandler(async (req, res) => {
    const regId = String(req.params.regId);
    if (!z.string().uuid().safeParse(regId).success) {
      throw new HttpError(400, 'Invalid registration ID.', 'INVALID_ID');
    }
    const data = await approveWorkshopRegistration({
      actor: req.currentUser!,
      registrationId: regId,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/registrations/:regId/reject',
  requirePermission('workshops.registrations.review'),
  validateBody(RejectWorkshopRegistrationSchema),
  asyncHandler(async (req, res) => {
    const regId = String(req.params.regId);
    if (!z.string().uuid().safeParse(regId).success) {
      throw new HttpError(400, 'Invalid registration ID.', 'INVALID_ID');
    }
    const data = await rejectWorkshopRegistration({
      actor: req.currentUser!,
      registrationId: regId,
      rejectionReason: req.body.rejectionReason,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/passes/:passId/revoke',
  requirePermission('workshops.passes.issue'),
  asyncHandler(async (req, res) => {
    const passId = String(req.params.passId);
    if (!z.string().uuid().safeParse(passId).success) {
      throw new HttpError(400, 'Invalid pass ID.', 'INVALID_ID');
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const data = await revokeWorkshopPass({
      actor: req.currentUser!,
      passId,
      reason,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/passes/:passId/resend-notification',
  requirePermission('workshops.passes.issue'),
  asyncHandler(async (req, res) => {
    const passId = String(req.params.passId);
    if (!z.string().uuid().safeParse(passId).success) {
      throw new HttpError(400, 'Invalid pass ID.', 'INVALID_ID');
    }
    const channel = req.body?.channel === 'WHATSAPP' ? 'WHATSAPP' : 'EMAIL';
    const whatsappConsent = Boolean(req.body?.whatsappConsent);
    const data = await resendWorkshopPassNotification({
      actor: req.currentUser!,
      passId,
      channel,
      whatsappConsent,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.get(
  '/passes/:passId/pdf',
  requirePermission('workshops.registrations.review'),
  asyncHandler(async (req, res) => {
    const passId = String(req.params.passId);
    if (!z.string().uuid().safeParse(passId).success) {
      throw new HttpError(400, 'Invalid pass ID.', 'INVALID_ID');
    }
    const pdf = await downloadAdminWorkshopPassPdf({
      actor: req.currentUser!,
      passId,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  })
);

adminWorkshopsRouter.post(
  '/upload-banner',
  requirePermission('workshops.manage'),
  bannerUpload.single('image'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, 'Banner image file is required.', 'MISSING_FILE');
    }
    const stored = await storeMediaObject({
      buffer: req.file.buffer,
      mimetype: req.file.mimetype,
      folder: 'ruchiloka/workshops',
      prefix: 'workshop-banner',
      isPublic: true,
    });
    await recordAuditLog({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'WORKSHOP_BANNER_UPLOADED',
      entityType: 'Media',
      metadata: { storage: stored.provider, key: stored.key },
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: { imageUrl: stored.url ?? '' } });
  })
);

adminWorkshopsRouter.get(
  '/',
  requirePermission('workshops.view'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await listAdminWorkshops(req.currentUser!, branchId);
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/',
  requirePermission('workshops.manage'),
  validateBody(CreateWorkshopSchema),
  asyncHandler(async (req, res) => {
    const data = await createAdminWorkshop({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data });
  })
);

adminWorkshopsRouter.patch(
  '/:id',
  requirePermission('workshops.manage'),
  validateBody(UpdateWorkshopSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid workshop ID.', 'INVALID_ID');
    }
    const data = await updateAdminWorkshop({
      actor: req.currentUser!,
      workshopId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/:id/cancel',
  requirePermission('workshops.manage'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid workshop ID.', 'INVALID_ID');
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const data = await cancelAdminWorkshop({
      actor: req.currentUser!,
      workshopId: id,
      reason,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);

adminWorkshopsRouter.post(
  '/:id/import-csv',
  requirePermission('workshops.registrations.review'),
  sheetUpload.single('file'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid workshop ID.', 'INVALID_ID');
    }
    if (!req.file) {
      throw new HttpError(400, 'CSV or Excel file is required.', 'MISSING_FILE');
    }
    const data = await importWorkshopRegistrationsCsv({
      actor: req.currentUser!,
      workshopId: id,
      file: req.file,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);
