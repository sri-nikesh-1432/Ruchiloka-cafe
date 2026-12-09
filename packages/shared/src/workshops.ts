import { z } from 'zod';
import { sanitizeSafeHref } from './cmsSchemas';

export const WorkshopStatusSchema = z.enum([
  'DRAFT',
  'PUBLISHED',
  'REGISTRATION_CLOSED',
  'COMPLETED',
  'CANCELLED',
]);
export type WorkshopStatus = z.infer<typeof WorkshopStatusSchema>;

export const WorkshopRegistrationSourceSchema = z.enum([
  'GOOGLE_FORM_WEBHOOK',
  'CSV_IMPORT',
  'MANUAL',
]);
export type WorkshopRegistrationSource = z.infer<typeof WorkshopRegistrationSourceSchema>;

export const WorkshopReviewStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type WorkshopReviewStatus = z.infer<typeof WorkshopReviewStatusSchema>;

export const WorkshopPassStatusSchema = z.enum(['ACTIVE', 'REVOKED', 'USED']);
export type WorkshopPassStatus = z.infer<typeof WorkshopPassStatusSchema>;

export const NotificationDeliveryStatusSchema = z.enum([
  'PENDING',
  'SENT',
  'FAILED',
  'SKIPPED',
]);
export type NotificationDeliveryStatus = z.infer<typeof NotificationDeliveryStatusSchema>;

export interface WorkshopDto {
  id: string;
  slug: string;
  title: string;
  branchId: string | null;
  branchName: string | null;
  shortDescription: string;
  fullDescription: string;
  bannerImageUrl: string | null;
  workshopDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  venue: string;
  feeInr: number;
  capacity: number;
  reservePendingSeats: boolean;
  approvedCount: number;
  pendingCount: number;
  remainingSeats: number;
  isFull: boolean;
  isExpired: boolean;
  registrationDeadline: string | null;
  termsAndConditions: string | null;
  googleFormUrl: string | null;
  googleSheetId: string | null;
  isFeatured: boolean;
  status: WorkshopStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WorkshopPassDto {
  id: string;
  registrationId: string;
  workshopId: string;
  passCode: string;
  verificationToken: string;
  status: WorkshopPassStatus;
  revokedReason: string | null;
  revokedAt: string | null;
  issuedAt: string;
  emailStatus: NotificationDeliveryStatus;
  emailSentAt: string | null;
  emailError: string | null;
  whatsappStatus: NotificationDeliveryStatus;
  whatsappSentAt: string | null;
  whatsappError: string | null;
}

export interface WorkshopRegistrationDto {
  id: string;
  workshopId: string;
  workshopTitle: string;
  workshopDate: string;
  workshopStartTime: string;
  branchId: string | null;
  branchName: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  googleFormResponseId: string | null;
  source: WorkshopRegistrationSource;
  submittedAt: string;
  paymentMethod: string | null;
  paymentReference: string | null;
  hasPaymentProof: boolean;
  paymentProofUrl: string | null;
  reviewStatus: WorkshopReviewStatus;
  reviewedByName: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  notes: string | null;
  pass: WorkshopPassDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkshopIntegrationStatusDto {
  googleFormsWebhookUrl: string;
  googleFormsWebhookSecretConfigured: boolean;
  emailProviderConfigured: boolean;
  emailProviderName: string | null;
  whatsappCloudApiConfigured: boolean;
}

export interface WorkshopPassVerificationDto {
  valid: boolean;
  reason: string;
  passCode: string | null;
  passStatus: WorkshopPassStatus | null;
  workshopStatus: WorkshopStatus | null;
  workshopTitle: string | null;
  workshopDate: string | null;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  branchName: string | null;
  participantMaskedName: string | null;
  issuedAt: string | null;
}

export function maskParticipantName(fullName: string | null | undefined): string {
  const parts = String(fullName ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Participant';
  return parts
    .map((p) => {
      if (p.length <= 1) return p;
      if (p.length === 2) return `${p[0]}*`;
      return `${p[0]}${'*'.repeat(Math.min(4, p.length - 1))}`;
    })
    .join(' ');
}

const SafeOptionalHttpUrl = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((val) => {
    if (!val) return null;
    const clean = sanitizeSafeHref(val, { allowRelative: false, allowDataImage: false });
    return clean || null;
  });

const SafeOptionalAssetUrl = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((val) => {
    if (!val) return null;
    const clean = sanitizeSafeHref(val, { allowRelative: true, allowDataImage: true });
    return clean || null;
  });

export const CreateWorkshopSchema = z.object({
  title: z.string().trim().min(3, 'Workshop title is required').max(140),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Slug must use lowercase letters, numbers, and hyphens')
    .min(2)
    .max(120)
    .optional(),
  branchId: z.string().uuid().optional().nullable().or(z.literal('')),
  shortDescription: z.string().trim().min(10, 'Short description is required').max(350),
  fullDescription: z.string().trim().min(20, 'Full description is required').max(5000),
  bannerImageUrl: SafeOptionalAssetUrl,
  workshopDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:mm'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'End time must be HH:mm'),
  venue: z.string().trim().min(3, 'Venue is required').max(240),
  feeInr: z.coerce.number().min(0).max(500000).default(0),
  capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1').max(5000),
  reservePendingSeats: z.boolean().default(false),
  registrationDeadline: z.string().datetime().optional().nullable().or(z.literal('')),
  termsAndConditions: z.string().trim().max(4000).optional().nullable().or(z.literal('')),
  googleFormUrl: SafeOptionalHttpUrl,
  googleSheetId: z.string().trim().max(200).optional().nullable().or(z.literal('')),
  isFeatured: z.boolean().default(false),
  status: WorkshopStatusSchema.default('DRAFT'),
});

export const UpdateWorkshopSchema = CreateWorkshopSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  'Provide at least one workshop field to update'
);

export const ManualWorkshopRegistrationSchema = z.object({
  workshopId: z.string().uuid('Valid workshop is required'),
  customerName: z.string().trim().min(2, 'Participant name is required').max(120),
  customerEmail: z.string().trim().email('Valid participant email is required').toLowerCase(),
  customerPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{8,18}$/, 'Enter a valid phone number'),
  paymentMethod: z.string().trim().max(60).optional().nullable(),
  paymentReference: z.string().trim().max(160).optional().nullable(),
  paymentProofUrl: SafeOptionalAssetUrl,
  notes: z.string().trim().max(500).optional().nullable(),
  googleFormResponseId: z.string().trim().max(180).optional().nullable(),
});

export const GoogleFormsWebhookSchema = z.object({
  workshopId: z.string().uuid().optional(),
  workshopSlug: z.string().trim().min(1).max(120).optional(),
  googleFormResponseId: z.string().trim().min(2, 'googleFormResponseId is required').max(200),
  submittedAt: z.string().optional(),
  customerName: z.string().trim().min(2).max(120),
  customerEmail: z.string().trim().email().toLowerCase(),
  customerPhone: z.string().trim().min(6).max(30),
  paymentMethod: z.string().trim().max(80).optional().nullable(),
  paymentReference: z.string().trim().max(180).optional().nullable(),
  paymentProofDriveFileId: z.string().trim().max(200).optional().nullable(),
  paymentProofUrl: SafeOptionalHttpUrl,
  rawPayload: z.record(z.unknown()).optional(),
});

export const ApproveWorkshopRegistrationSchema = z.object({
  proofVerified: z.boolean().refine((v) => v === true, {
    message: 'Confirm payment proof review before approving registration',
  }),
  notes: z.string().trim().max(500).optional(),
  sendEmail: z.boolean().default(true),
  sendWhatsapp: z.boolean().default(false),
  whatsappConsent: z.boolean().default(false),
});

export const RejectWorkshopRegistrationSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(3, 'Enter a brief rejection reason')
    .max(500),
});
