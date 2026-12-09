import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { getConfig } from '../../config/env';

export interface WorkshopPassPdfInput {
  passCode: string;
  verificationToken: string;
  workshopTitle: string;
  workshopDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  branchName: string;
  participantName: string;
  issuedAt: Date;
  status: string;
}

function formatReadableDate(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return yyyyMmDd;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/**
 * Generates a branded A5/A4 Ruchiloka Café Workshop Entry Pass PDF embedding a QR code
 * that resolves ONLY to the verification URL with an opaque token (no personal phone/email in QR).
 */
export async function generateWorkshopPassPdf(input: WorkshopPassPdfInput): Promise<Buffer> {
  const config = getConfig();
  const verifyUrl = `${config.frontendUrl.replace(/\/+$/, '')}/workshop-pass/verify/${encodeURIComponent(
    input.verificationToken
  )}`;

  const qrPngBuffer = await QRCode.toBuffer(verifyUrl, {
    type: 'png',
    width: 240,
    margin: 1,
    color: {
      dark: '#24160E',
      light: '#FEFBF3',
    },
  });

  const doc = new PDFDocument({
    size: 'A5',
    layout: 'landscape',
    margin: 28,
    info: {
      Title: `Ruchiloka Workshop Pass — ${input.passCode}`,
      Author: 'Ruchiloka Café',
      Subject: input.workshopTitle,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const w = doc.page.width;
  const h = doc.page.height;

  // Warm parchment background + espresso border card
  doc.rect(0, 0, w, h).fill('#FBF5E6');
  doc.rect(18, 18, w - 36, h - 36).fill('#FEFBF3');
  doc.rect(18, 18, w - 36, h - 36).strokeColor('#B46233').lineWidth(1.5).stroke();

  // Left accent bar
  doc.rect(18, 18, w - 36, 54).fill('#24160E');

  doc.fillColor('#FBF5E6').font('Helvetica-Bold').fontSize(16);
  doc.text('RUCHILOKA CAFÉ', 34, 30);
  doc.fillColor('#E3A872').font('Helvetica-Bold').fontSize(8.5);
  doc.text('CONFIRMED WORKSHOP ENTRY PASS', 34, 50);

  // Pass Code pill top-right
  doc.fillColor('#FBF5E6').font('Helvetica-Bold').fontSize(12);
  doc.text(input.passCode, w - 210, 32, { width: 176, align: 'right' });
  doc.fillColor('#D8C5AE').font('Helvetica').fontSize(8);
  doc.text(`Status: ${input.status}`, w - 210, 49, { width: 176, align: 'right' });

  // Main left details column
  const leftW = w - 210;
  doc.fillColor('#24160E').font('Helvetica-Bold').fontSize(17);
  doc.text(input.workshopTitle, 34, 90, { width: leftW });

  let metaY = doc.y + 12;
  const drawField = (label: string, value: string) => {
    doc.fillColor('#8B5E3C').font('Helvetica-Bold').fontSize(8);
    doc.text(label.toUpperCase(), 34, metaY);
    doc.fillColor('#24160E').font('Helvetica-Bold').fontSize(11);
    doc.text(value, 34, metaY + 11, { width: leftW });
    metaY = doc.y + 10;
  };

  drawField('Attendee', input.participantName);
  drawField(
    'Date & Timing',
    `${formatReadableDate(input.workshopDate)}  •  ${input.startTime} – ${input.endTime} IST`
  );
  drawField('Branch & Venue', `${input.branchName} — ${input.venue}`);

  // QR Box right column
  const qrSize = 128;
  const qrX = w - qrSize - 38;
  const qrY = 92;
  doc.rect(qrX - 8, qrY - 8, qrSize + 16, qrSize + 44).fill('#FBF5E6').strokeColor('#DFD1B8').lineWidth(1).stroke();
  doc.image(qrPngBuffer, qrX, qrY, { width: qrSize, height: qrSize });
  doc.fillColor('#5C4333').font('Helvetica-Bold').fontSize(7.5);
  doc.text('SCAN AT ENTRY DESK', qrX - 4, qrY + qrSize + 6, { width: qrSize + 8, align: 'center' });
  doc.fillColor('#7B5E48').font('Helvetica').fontSize(7);
  doc.text(input.passCode, qrX - 4, qrY + qrSize + 17, { width: qrSize + 8, align: 'center' });

  // Footer note
  doc.fillColor('#7B5E48').font('Helvetica').fontSize(7.5);
  doc.text(
    'Valid for one registered attendee only. Present this digital pass (PDF or verification link) upon arrival at Ruchiloka Café.',
    34,
    h - 46,
    { width: w - 68 }
  );

  doc.end();
  return finished;
}
