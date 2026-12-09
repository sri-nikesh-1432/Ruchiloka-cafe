import { Resend } from 'resend';
import { EmailDeliveryStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { getConfig } from '../../config/env';
import { getEffectiveNotificationRecipients } from '../settings/settings.service';
import {
  buildAdminPasswordResetEmail,
  buildAdminReservationNotificationEmail,
  buildContactEnquiryEmail,
  buildReservationLifecycleEmail,
  buildStaffInvitationEmail,
  buildVerificationEmail,
  type ReservationEmailDetails,
} from './email.templates';

const MAX_SEND_ATTEMPTS = 3;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SendEmailResult {
  recipient: string;
  status: EmailDeliveryStatus;
  messageId: string | null;
  error?: string;
}

export interface EmailAttachmentPayload {
  name: string;
  content: Buffer;
  contentType: string;
}

async function dispatchViaPostmark(params: {
  serverToken: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  messageStream: string;
  attachments?: EmailAttachmentPayload[];
}): Promise<string | null> {
  const res = await fetch('https://api.postmarkapp.com/email', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Postmark-Server-Token': params.serverToken,
    },
    body: JSON.stringify({
      From: params.from,
      To: params.to,
      Subject: params.subject,
      HtmlBody: params.html,
      ...(params.replyTo ? { ReplyTo: params.replyTo } : {}),
      MessageStream: params.messageStream,
      ...(params.attachments && params.attachments.length > 0
        ? {
            Attachments: params.attachments.map((att) => ({
              Name: att.name,
              Content: att.content.toString('base64'),
              ContentType: att.contentType,
            })),
          }
        : {}),
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    MessageID?: string;
    Message?: string;
    ErrorCode?: number;
  };

  if (!res.ok || (typeof payload.ErrorCode === 'number' && payload.ErrorCode !== 0)) {
    throw new Error(payload.Message || `Postmark API failed with HTTP ${res.status}.`);
  }

  return payload.MessageID ?? null;
}

export async function sendTransactionalEmail(params: {
  eventType: string;
  to: string;
  subject: string;
  html: string;
  metadata?: unknown;
  replyTo?: string;
  attachments?: EmailAttachmentPayload[];
}): Promise<SendEmailResult> {
  const config = getConfig();
  const usePostmark = Boolean(
    config.postmark.enabled && config.postmark.serverToken && config.postmark.fromEmail
  );
  const useResend = Boolean(
    !usePostmark && config.resend.enabled && config.resend.apiKey && config.resend.fromEmail
  );

  if (!usePostmark && !useResend) {
    await prisma.emailLog.create({
      data: {
        eventType: params.eventType,
        recipientEmail: params.to,
        subject: params.subject,
        status: EmailDeliveryStatus.SKIPPED,
        errorMessage: 'Neither Postmark nor Resend email credentials are configured.',
        attempts: 0,
        metadataJson: params.metadata ? (params.metadata as object) : undefined,
      },
    });
    return { recipient: params.to, status: EmailDeliveryStatus.SKIPPED, messageId: null };
  }

  const resend = useResend ? new Resend(config.resend.apiKey) : null;
  let lastError: string | undefined;

  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
    try {
      let messageId: string | null = null;

      if (usePostmark && config.postmark.serverToken && config.postmark.fromEmail) {
        messageId = await dispatchViaPostmark({
          serverToken: config.postmark.serverToken,
          from: config.postmark.fromEmail,
          to: params.to,
          subject: params.subject,
          html: params.html,
          replyTo: params.replyTo,
          messageStream: config.postmark.messageStream,
          attachments: params.attachments,
        });
      } else if (resend && config.resend.fromEmail) {
        const result = await resend.emails.send({
          from: config.resend.fromEmail,
          to: params.to,
          subject: params.subject,
          html: params.html,
          ...(params.replyTo ? { replyTo: params.replyTo } : {}),
          ...(params.attachments && params.attachments.length > 0
            ? {
                attachments: params.attachments.map((att) => ({
                  filename: att.name,
                  content: att.content,
                })),
              }
            : {}),
        });

        if (result.error) {
          throw new Error(result.error.message || 'Resend API returned an error.');
        }

        messageId = result.data?.id ?? null;
      }

      await prisma.emailLog.create({
        data: {
          eventType: params.eventType,
          recipientEmail: params.to,
          subject: params.subject,
          status: EmailDeliveryStatus.SENT,
          providerMessageId: messageId,
          attempts: attempt,
          metadataJson: params.metadata ? (params.metadata as object) : undefined,
        },
      });

      return { recipient: params.to, status: EmailDeliveryStatus.SENT, messageId };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Unknown email dispatch error';
      if (attempt < MAX_SEND_ATTEMPTS) {
        await sleep(250 * attempt);
      }
    }
  }

  await prisma.emailLog.create({
    data: {
      eventType: params.eventType,
      recipientEmail: params.to,
      subject: params.subject,
      status: EmailDeliveryStatus.FAILED,
      errorMessage: lastError ?? 'Failed after retries',
      attempts: MAX_SEND_ATTEMPTS,
      metadataJson: params.metadata ? (params.metadata as object) : undefined,
    },
  });

  return {
    recipient: params.to,
    status: EmailDeliveryStatus.FAILED,
    messageId: null,
    error: lastError,
  };
}

export async function dispatchVerificationEmail(params: {
  name: string;
  email: string;
  rawToken: string;
}) {
  const config = getConfig();
  const verifyUrl = `${config.backendUrl}/api/v1/auth/verify-email?token=${encodeURIComponent(params.rawToken)}`;
  const tpl = buildVerificationEmail({ name: params.name, verifyUrl });

  return sendTransactionalEmail({
    eventType: 'ACCOUNT_VERIFICATION',
    to: params.email,
    subject: tpl.subject,
    html: tpl.html,
  });
}

export async function dispatchReservationNotifications(
  event: 'RECEIVED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'REMINDER',
  details: ReservationEmailDetails
): Promise<{ customerResult: SendEmailResult; adminResults: SendEmailResult[] }> {
  const customerTpl = buildReservationLifecycleEmail(event, details);
  const customerResult = await sendTransactionalEmail({
    eventType: `RESERVATION_${event}_CUSTOMER`,
    to: details.customerEmail,
    subject: customerTpl.subject,
    html: customerTpl.html,
    metadata: { bookingCode: details.bookingCode, status: details.status },
  });

  let adminResults: SendEmailResult[] = [];
  if (event === 'RECEIVED' || event === 'CANCELLED') {
    const recipients = await getEffectiveNotificationRecipients();
    const adminTpl =
      event === 'RECEIVED'
        ? buildAdminReservationNotificationEmail(details)
        : {
            subject: `[Booking Cancelled] ${details.bookingCode} — ${details.customerName}`,
            html: buildReservationLifecycleEmail('CANCELLED', details).html,
          };

    adminResults = await Promise.all(
      recipients.map((recipient) =>
        sendTransactionalEmail({
          eventType: `RESERVATION_${event}_ADMIN`,
          to: recipient,
          subject: adminTpl.subject,
          html: adminTpl.html,
          replyTo: details.customerEmail,
          metadata: { bookingCode: details.bookingCode },
        })
      )
    );
  }

  return { customerResult, adminResults };
}

export async function dispatchContactEnquiryNotifications(params: {
  enquiryId: string;
  name: string;
  email: string;
  phone?: string | null;
  subject: string;
  message: string;
}): Promise<SendEmailResult[]> {
  const recipients = await getEffectiveNotificationRecipients();
  if (recipients.length === 0) return [];

  const tpl = buildContactEnquiryEmail(params);
  return Promise.all(
    recipients.map((recipient) =>
      sendTransactionalEmail({
        eventType: 'CONTACT_ENQUIRY_ADMIN',
        to: recipient,
        subject: tpl.subject,
        html: tpl.html,
        replyTo: params.email,
        metadata: { enquiryId: params.enquiryId },
      })
    )
  );
}

export async function dispatchStaffInvitationEmail(params: {
  fullName: string;
  email: string;
  roleName: string;
  department?: string | null;
  invitedByName: string;
  rawToken: string;
  expiresInHours: number;
}): Promise<SendEmailResult> {
  const config = getConfig();
  const acceptUrl = `${config.frontendUrl}/admin/accept-invite?token=${encodeURIComponent(params.rawToken)}`;
  const tpl = buildStaffInvitationEmail({
    fullName: params.fullName,
    roleName: params.roleName,
    department: params.department,
    invitedByName: params.invitedByName,
    acceptUrl,
    expiresInHours: params.expiresInHours,
  });

  return sendTransactionalEmail({
    eventType: 'STAFF_INVITATION',
    to: params.email,
    subject: tpl.subject,
    html: tpl.html,
    metadata: { roleName: params.roleName },
  });
}

export async function dispatchAdminPasswordResetEmail(params: {
  name: string;
  email: string;
  rawToken: string;
  expiresMinutes: number;
}): Promise<SendEmailResult> {
  const config = getConfig();
  const resetUrl = `${config.frontendUrl}/admin/reset-password?token=${encodeURIComponent(params.rawToken)}`;
  const tpl = buildAdminPasswordResetEmail({
    name: params.name,
    resetUrl,
    expiresMinutes: params.expiresMinutes,
  });

  return sendTransactionalEmail({
    eventType: 'ADMIN_PASSWORD_RESET',
    to: params.email,
    subject: tpl.subject,
    html: tpl.html,
  });
}
