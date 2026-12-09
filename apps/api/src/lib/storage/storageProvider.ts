import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getConfig } from '../../config/env';
import { HttpError } from '../errors';
import { detectImageExtensionByMagicBytes } from '../uploads';

export interface StoredObjectResult {
  key: string;
  url: string | null;
  provider: 'r2' | 'cloudinary' | 'local' | 'inline-data-uri';
  mimeType: string;
  sizeBytes: number;
  isPublic: boolean;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986Path(key: string): string {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Minimal AWS Signature V4 request signer for Cloudflare R2 S3-compatible API.
 */
async function executeR2Request(params: {
  method: 'PUT' | 'GET' | 'DELETE';
  objectKey: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const cfg = getConfig().r2;
  if (!cfg.enabled || !cfg.accountId || !cfg.accessKeyId || !cfg.secretAccessKey || !cfg.bucket) {
    throw new HttpError(503, 'Cloudflare R2 storage is not configured.', 'STORAGE_NOT_CONFIGURED');
  }

  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${encodeURIComponent(cfg.bucket)}/${encodeRfc3986Path(params.objectKey)}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const payloadHash = sha256Hex(params.body ?? Buffer.alloc(0));

  const headersToSign: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headersToSign['content-type'] = params.contentType;
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(`https://${host}${canonicalUri}`, {
    method: params.method,
    headers: {
      ...headersToSign,
      Authorization: authorization,
    },
    body: params.body ? new Uint8Array(params.body) : undefined,
  });
}

function validateAndResolveAssetExt(buffer: Buffer, mimetype: string, allowPdf: boolean): { ext: string; mime: string } {
  if (allowPdf && mimetype === 'application/pdf') {
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new HttpError(400, 'Uploaded PDF signature is invalid.', 'INVALID_PDF_FILE');
    }
    return { ext: 'pdf', mime: 'application/pdf' };
  }

  const ext = detectImageExtensionByMagicBytes(buffer, false, mimetype);
  if (!ext) {
    throw new HttpError(
      400,
      'Unsupported or corrupted file. Allowed formats: JPG, PNG, WebP, AVIF' + (allowPdf ? ', PDF.' : '.'),
      'INVALID_IMAGE_FILE'
    );
  }
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  return { ext, mime };
}

/**
 * Stores either a public website asset (gallery, workshop banner) or a private file
 * (payment proof screenshot) through Cloudflare R2, Cloudinary, or safe fallback storage.
 * Private objects NEVER receive an unauthenticated public URL.
 */
export async function storeMediaObject(params: {
  buffer: Buffer;
  mimetype: string;
  folder: string;
  prefix: string;
  isPublic: boolean;
  allowPdf?: boolean;
}): Promise<StoredObjectResult> {
  const { ext, mime } = validateAndResolveAssetExt(
    params.buffer,
    params.mimetype,
    Boolean(params.allowPdf)
  );
  const config = getConfig();
  const safeFolder = params.folder.replace(/^\/+|\/+$/g, '').replace(/\.\./g, '');
  const filename = `${params.prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const objectKey = `${params.isPublic ? 'public' : 'private'}/${safeFolder}/${filename}`;

  // 1. Prefer Cloudflare R2 when configured (best cost/performance across all environments)
  if (config.r2.enabled) {
    const res = await executeR2Request({
      method: 'PUT',
      objectKey,
      body: params.buffer,
      contentType: mime,
    });
    if (!res.ok) {
      throw new HttpError(502, `Cloudflare R2 upload failed (HTTP ${res.status}).`, 'STORAGE_UPLOAD_FAILED');
    }

    const publicUrl =
      params.isPublic && config.r2.publicUrl
        ? `${config.r2.publicUrl.replace(/\/+$/, '')}/${objectKey}`
        : null;

    return {
      key: objectKey,
      url: publicUrl,
      provider: 'r2',
      mimeType: mime,
      sizeBytes: params.buffer.length,
      isPublic: params.isPublic,
    };
  }

  // 2. Public image fallback via Cloudinary if configured
  if (params.isPublic && mime.startsWith('image/') && config.cloudinary.enabled) {
    const timestamp = Math.floor(Date.now() / 1000);
    const stringToSign = `folder=${safeFolder}&timestamp=${timestamp}${config.cloudinary.apiSecret}`;
    const signature = crypto.createHash('sha1').update(stringToSign).digest('hex');

    const form = new FormData();
    const blob = new Blob([new Uint8Array(params.buffer)], { type: mime });
    form.append('file', blob, filename);
    form.append('api_key', config.cloudinary.apiKey!);
    form.append('timestamp', String(timestamp));
    form.append('folder', safeFolder);
    form.append('signature', signature);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudinary.cloudName!)}/image/upload`,
      { method: 'POST', body: form }
    );
    const payload = (await response.json()) as { secure_url?: string; public_id?: string; error?: { message?: string } };
    if (!response.ok || !payload.secure_url) {
      throw new HttpError(
        502,
        payload.error?.message || 'Cloudinary upload failed.',
        'STORAGE_UPLOAD_FAILED'
      );
    }

    return {
      key: payload.public_id || objectKey,
      url: payload.secure_url,
      provider: 'cloudinary',
      mimeType: mime,
      sizeBytes: params.buffer.length,
      isPublic: true,
    };
  }

  // 3. Serverless safeguard: public images may use bounded inline URI fallback, while private proofs use controlled store
  const isServerless =
    process.env.NETLIFY === 'true' || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

  if (isServerless) {
    if (params.buffer.length > 2 * 1024 * 1024) {
      throw new HttpError(
        503,
        'Object storage (R2 / Cloudinary) must be configured for uploads larger than 2 MB in serverless production.',
        'STORAGE_NOT_CONFIGURED'
      );
    }
    const base64 = params.buffer.toString('base64');
    return {
      key: `inline:${objectKey}`,
      url: params.isPublic ? `data:${mime};base64,${base64}` : `data:${mime};base64,${base64}`,
      provider: 'inline-data-uri',
      mimeType: mime,
      sizeBytes: params.buffer.length,
      isPublic: params.isPublic,
    };
  }

  // 4. Local disk dev / test storage (segregated public vs private folders)
  const baseDir = params.isPublic
    ? path.resolve(process.cwd(), 'uploads')
    : path.resolve(process.cwd(), 'uploads_private');
  await fs.mkdir(baseDir, { recursive: true });
  const diskFilename = filename;
  await fs.writeFile(path.join(baseDir, diskFilename), params.buffer);

  return {
    key: `${params.isPublic ? 'local-public' : 'local-private'}:${diskFilename}`,
    url: params.isPublic ? `${config.backendUrl}/uploads/${diskFilename}` : null,
    provider: 'local',
    mimeType: mime,
    sizeBytes: params.buffer.length,
    isPublic: params.isPublic,
  };
}

/**
 * Fetches private object bytes cleanly for authenticated backend proxy download.
 */
export async function readPrivateStorageObject(storageKey: string): Promise<{
  buffer: Buffer;
  mimeType: string;
}> {
  if (storageKey.startsWith('data:')) {
    const match = /^data:([^;]+);base64,(.+)$/.exec(storageKey);
    if (!match) throw new HttpError(404, 'Proof file not found.', 'NOT_FOUND');
    return {
      mimeType: match[1],
      buffer: Buffer.from(match[2], 'base64'),
    };
  }

  if (storageKey.startsWith('local-private:') || storageKey.startsWith('local-public:')) {
    const isPrivate = storageKey.startsWith('local-private:');
    const file = path.basename(storageKey.split(':')[1] || '');
    const dir = path.resolve(process.cwd(), isPrivate ? 'uploads_private' : 'uploads');
    const data = await fs.readFile(path.join(dir, file)).catch(() => null);
    if (!data) throw new HttpError(404, 'Stored file not found.', 'NOT_FOUND');
    const ext = path.extname(file).toLowerCase();
    const mimeType =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/jpeg';
    return { buffer: data, mimeType };
  }

  // R2 private object
  const res = await executeR2Request({ method: 'GET', objectKey: storageKey });
  if (!res.ok) {
    throw new HttpError(404, 'Stored object not found.', 'NOT_FOUND');
  }
  const ab = await res.arrayBuffer();
  return {
    buffer: Buffer.from(ab),
    mimeType: res.headers.get('content-type') || 'application/octet-stream',
  };
}
