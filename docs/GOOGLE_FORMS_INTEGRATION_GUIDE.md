# Google Forms → Ruchiloka Workshop Integration Guide

Ruchiloka Café collects public workshop signups through external **Google Forms** linked from `/workshops`, while keeping payment verification, seat locking, and QR Entry Pass issuance strictly inside Ruchiloka's Admin Portal (`/admin/workshops/registrations`).

## Option A: Real-Time Google Apps Script Webhook (Recommended)
1. Open the Google Form attached to your workshop → click **⋮ → Script editor** (Apps Script).
2. Add your server's `GOOGLE_FORMS_WEBHOOK_SECRET` in Apps Script **Project Settings → Script Properties** as `RUCHILOKA_WEBHOOK_SECRET`.
3. Set `RUCHILOKA_WORKSHOP_SLUG` in Script Properties to match the workshop's slug (shown in `/admin/workshops`).
4. Paste the handler below and create an **On form submit** installable trigger:

```javascript
function onFormSubmit(e) {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('RUCHILOKA_WEBHOOK_SECRET');
  var workshopSlug = props.getProperty('RUCHILOKA_WORKSHOP_SLUG');
  var endpoint = 'https://ruchiloka.netlify.app/api/v1/integrations/google-forms/webhook';

  var resp = e.response;
  var items = resp.getItemResponses();
  var answers = {};
  for (var i = 0; i < items.length; i++) {
    answers[items[i].getItem().getTitle().trim().toLowerCase()] = items[i].getResponse();
  }

  var fileIds = answers['payment screenshot'] || answers['payment proof'];
  var driveFileId = Array.isArray(fileIds) && fileIds.length ? fileIds[0] : (typeof fileIds === 'string' ? fileIds : null);

  var payload = {
    workshopSlug: workshopSlug,
    googleFormResponseId: resp.getId(),
    submittedAt: resp.getTimestamp().toISOString(),
    customerName: String(answers['full name'] || answers['name'] || 'Guest'),
    customerEmail: String(resp.getRespondentEmail() || answers['email'] || ''),
    customerPhone: String(answers['phone'] || answers['phone number'] || answers['whatsapp number'] || ''),
    paymentMethod: String(answers['payment method'] || 'UPI'),
    paymentReference: String(answers['upi reference / utr'] || answers['transaction id'] || ''),
    paymentProofDriveFileId: driveFileId,
    rawPayload: answers
  };

  UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-ruchiloka-webhook-secret': secret },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}
```

### Security & Deduplication Guarantees
- Requests without a timing-safe matching `x-ruchiloka-webhook-secret` header fail with HTTP `401`.
- Retrying the same `googleFormResponseId` returns HTTP `200` (`deduplicated: true`) without inserting duplicate records.
- Incoming registrations ALWAYS enter as `PENDING`. Passes are **never** issued automatically on form submission.

## Option B: Google Sheets CSV / Excel Import Fallback
1. In Google Forms **Responses → View in Sheets**, download as `.csv` or `.xlsx`.
2. Open `/admin/workshops/registrations`, choose the Workshop, and click **Import Google Sheets CSV/XLSX**.
3. Columns (`Name`, `Email`, `Phone`, `UTR / Reference`, `Payment Method`, `Payment Proof`, `Response ID`) are mapped and deduplicated automatically.

## Approval, QR Pass & Verification Workflow
1. Admin opens **Inspect Proof** (`GET /api/v1/admin/workshops/registrations/:regId/proof` — protected private route).
2. Admin ticks explicit **Payment Proof Verified** confirmation and clicks **Approve & Issue Pass**.
3. Backend acquires a row-level Postgres lock on the workshop, verifies `approvedCount < capacity` and zero prior pass, issues a unique `RL-WS-...` pass + opaque cryptographic `verificationToken`.
4. Pass PDF is emailed (when Postmark/Resend is configured) and QR code resolves to `/workshop-pass/verify/<token>` (masked attendee name only; zero phone/email leak).
5. Rejecting a registration or cancelling a workshop revokes passes cleanly so verification returns `PASS NOT VALID`.
