import { NotificationDeliveryStatus } from '@prisma/client';
import { getConfig } from '../../config/env';
import { runWithSystemRls } from '../../lib/rlsContext';
import { sendTransactionalEmail } from '../email/email.service';
import { generateWorkshopPassPdf } from './workshops.pdf';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeWhatsappE164(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export async function dispatchWorkshopPassEmailNotification(params: {
  passId: string;
  recipientEmail: string;
  participantName: string;
  passCode: string;
  verificationToken: string;
  workshopTitle: string;
  workshopDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  branchName: string;
  issuedAt: Date;
  status: string;
}): Promise<{ status: NotificationDeliveryStatus; error: string | null }> {
  const config = getConfig();
  const verifyUrl = `${config.frontendUrl.replace(/\/+$/, '')}/workshop-pass/verify/${encodeURIComponent(
    params.verificationToken
  )}`;

  let pdfBuffer: Buffer | null = null;
  try {
    pdfBuffer = await generateWorkshopPassPdf({
      passCode: params.passCode,
      verificationToken: params.verificationToken,
      workshopTitle: params.workshopTitle,
      workshopDate: params.workshopDate,
      startTime: params.startTime,
      endTime: params.endTime,
      venue: params.venue,
      branchName: params.branchName,
      participantName: params.participantName,
      issuedAt: params.issuedAt,
      status: params.status,
    });
  } catch (err) {
    console.error('[WorkshopEmail] PDF attachment generation failed:', err);
  }

  const html = `
  <div style="font-family:Georgia,serif;background:#FBF5E6;color:#24160E;padding:28px;border-radius:14px;max-width:620px;margin:auto;border:1px solid #E2D2BC;">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#B46233;font-family:Arial,sans-serif;font-weight:bold;">
      Ruchiloka Café Workshop Pass
    </p>
    <h1 style="margin:0 0 14px;font-size:24px;color:#24160E;">You're confirmed for ${escapeHtml(params.workshopTitle)}!</h1>
    <p style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#4A3325;">
      Hi ${escapeHtml(params.participantName)},<br/>
      Your payment has been verified and your workshop entry pass is ready.
    </p>
    <div style="background:#FEFBF3;border:1px solid #E2D2BC;border-radius:10px;padding:16px;margin:18px 0;font-family:Arial,sans-serif;font-size:14px;">
      <p style="margin:0 0 6px;"><strong>Pass Code:</strong> ${escapeHtml(params.passCode)}</p>
      <p style="margin:0 0 6px;"><strong>Date & Time:</strong> ${escapeHtml(params.workshopDate)} • ${escapeHtml(params.startTime)} – ${escapeHtml(params.endTime)} IST</p>
      <p style="margin:0 0 6px;"><strong>Branch & Venue:</strong> ${escapeHtml(params.branchName)} — ${escapeHtml(params.venue)}</p>
    </div>
    <p style="margin:20px 0;">
      <a href="${verifyUrl}" style="display:inline-block;background:#24160E;color:#FEFBF3;text-decoration:none;padding:12px 22px;border-radius:999px;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;">
        Open Digital Entry Pass
      </a>
    </p>
    <p style="font-family:Arial,sans-serif;font-size:12px;color:#7B5E48;">
      Please keep the attached PDF pass handy at the café check-in counter.
    </p>
  </div>`;

  const emailRes = await sendTransactionalEmail({
    eventType: 'WORKSHOP_PASS_ISSUED',
    to: params.recipientEmail,
    subject: `Your Ruchiloka Workshop Pass (${params.passCode}) — ${params.workshopTitle}`,
    html,
    metadata: {
      passId: params.passId,
      passCode: params.passCode,
      workshopTitle: params.workshopTitle,
    },
    attachments: pdfBuffer
      ? [
          {
            name: `${params.passCode}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ]
      : undefined,
  });

  const mappedStatus =
    emailRes.status === 'SENT'
      ? NotificationDeliveryStatus.SENT
      : emailRes.status === 'FAILED'
        ? NotificationDeliveryStatus.FAILED
        : NotificationDeliveryStatus.SKIPPED;

  await runWithSystemRls(async (tx) => {
    await tx.workshopPass.update({
      where: { id: params.passId },
      data: {
        emailStatus: mappedStatus,
        emailSentAt: mappedStatus === NotificationDeliveryStatus.SENT ? new Date() : null,
        emailError: emailRes.error ?? null,
      },
    });

    await tx.workshopNotificationLog.create({
      data: {
        passId: params.passId,
        channel: 'EMAIL',
        recipient: params.recipientEmail,
        status: mappedStatus,
        provider: config.postmark.enabled ? 'postmark' : config.resend.enabled ? 'resend' : 'none',
        providerMessageId: emailRes.messageId,
        errorMessage:
          emailRes.error ??
          (mappedStatus === NotificationDeliveryStatus.SKIPPED
            ? 'Email provider credentials are not configured.'
            : null),
      },
    });
  });

  return {
    status: mappedStatus,
    error: emailRes.error ?? null,
  };
}

/**
 * Dispatches pass notice over Official WhatsApp Business Cloud API when configured & opted in.
 * Never simulates or marks delivery as SENT unless Meta Graph API responds with success.
 */
export async function dispatchWorkshopPassWhatsappNotification(params: {
  passId: string;
  recipientPhone: string;
  participantName: string;
  passCode: string;
  verificationToken: string;
  workshopTitle: string;
  workshopDate: string;
  consentGranted: boolean;
}): Promise<{ status: NotificationDeliveryStatus; error: string | null }> {
  const config = getConfig();
  const verifyUrl = `${config.frontendUrl.replace(/\/+$/, '')}/workshop-pass/verify/${encodeURIComponent(
    params.verificationToken
  )}`;

  if (!params.consentGranted) {
    const errMsg = 'Participant WhatsApp notification consent not confirmed.';
    await recordWhatsappOutcome(params.passId, params.recipientPhone, NotificationDeliveryStatus.SKIPPED, 'whatsapp_cloud_api', null, errMsg);
    return { status: NotificationDeliveryStatus.SKIPPED, error: errMsg };
  }

  if (!config.whatsapp.enabled || !config.whatsapp.token || !config.whatsapp.phoneNumberId) {
    const errMsg = 'Official WhatsApp Cloud API credentials are not configured. Use manual WhatsApp share link instead.';
    await recordWhatsappOutcome(params.passId, params.recipientPhone, NotificationDeliveryStatus.SKIPPED, 'whatsapp_cloud_api', null, errMsg);
    return { status: NotificationDeliveryStatus.SKIPPED, error: errMsg };
  }

  const toDigits = normalizeWhatsappE164(params.recipientPhone);
  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(config.whatsapp.phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsapp.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toDigits,
          type: 'template',
          template: {
            name: config.whatsapp.passTemplateName,
            language: { code: 'en' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: params.participantName },
                  { type: 'text', text: params.workshopTitle },
                  { type: 'text', text: params.workshopDate },
                  { type: 'text', text: params.passCode },
                  { type: 'text', text: verifyUrl },
                ],
              },
            ],
          },
        }),
      }
    );

    const payload = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok || !payload.messages?.[0]?.id) {
      const errMsg = payload.error?.message || `WhatsApp Cloud API error (HTTP ${res.status}).`;
      await recordWhatsappOutcome(params.passId, toDigits, NotificationDeliveryStatus.FAILED, 'whatsapp_cloud_api', null, errMsg);
      return { status: NotificationDeliveryStatus.FAILED, error: errMsg };
    }

    const msgId = payload.messages[0].id!;
    await recordWhatsappOutcome(params.passId, toDigits, NotificationDeliveryStatus.SENT, 'whatsapp_cloud_api', msgId, null);
    return { status: NotificationDeliveryStatus.SENT, error: null };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'WhatsApp dispatch failed.';
    await recordWhatsappOutcome(params.passId, toDigits, NotificationDeliveryStatus.FAILED, 'whatsapp_cloud_api', null, errMsg);
    return { status: NotificationDeliveryStatus.FAILED, error: errMsg };
  }
}

async function recordWhatsappOutcome(
  passId: string,
  recipient: string,
  status: NotificationDeliveryStatus,
  provider: string,
  providerMessageId: string | null,
  errorMessage: string | null
) {
  await runWithSystemRls(async (tx) => {
    await tx.workshopPass.update({
      where: { id: passId },
      data: {
        whatsappStatus: status,
        whatsappSentAt: status === NotificationDeliveryStatus.SENT ? new Date() : null,
        whatsappError: errorMessage,
      },
    });
    await tx.workshopNotificationLog.create({
      data: {
        passId,
        channel: 'WHATSAPP',
        recipient,
        status,
        provider,
        providerMessageId,
        errorMessage,
      },
    });
  });
}
