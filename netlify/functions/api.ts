import serverless from 'serverless-http';
import type { Context, HandlerContext, HandlerEvent, HandlerResponse } from '@netlify/functions';
import { getConnectionString } from '@netlify/database';
import {
  createApp,
  normalizeNetlifyEvent,
  normalizeServerlessPath,
} from '../../apps/api/dist/serverless-bundle.cjs';

let cachedExpressHandler: ReturnType<typeof serverless> | null = null;
let cachedNormalizePath: ((rawPath: string) => string) | null = null;
let cachedNormalizeEvent:
  | ((event: HandlerEvent, context?: Partial<HandlerContext>) => HandlerEvent)
  | null = null;

const RUNTIME_ENV_KEYS = [
  'DATABASE_URL',
  'NETLIFY_DB_URL',
  'SESSION_SECRET',
  'OWNER_BOOTSTRAP_TOKEN',
  'FRONTEND_URL',
  'BACKEND_URL',
  'CORS_ALLOWED_ORIGINS',
  'ADMIN_NOTIFICATION_EMAIL',
  'POSTMARK_SERVER_TOKEN',
  'POSTMARK_FROM_EMAIL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_URL',
  'GOOGLE_FORMS_WEBHOOK_SECRET',
  'WHATSAPP_CLOUD_API_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_PASS_TEMPLATE_NAME',
];

function hydrateRuntimeEnv(): void {
  const netlifyEnv = (
    globalThis as {
      Netlify?: { env?: { get?: (key: string) => string | undefined } };
    }
  ).Netlify?.env;

  for (const key of RUNTIME_ENV_KEYS) {
    if (!process.env[key]?.trim()) {
      const val = netlifyEnv?.get?.(key)?.trim();
      if (val) {
        process.env[key] = val;
      }
    }
  }

  if (!process.env.DATABASE_URL?.trim() && !process.env.NETLIFY_DB_URL?.trim()) {
    try {
      const dbUrl = getConnectionString();
      if (dbUrl) {
        process.env.NETLIFY_DB_URL = dbUrl;
        process.env.DATABASE_URL = dbUrl;
      }
    } catch {
      // Allow env validator to raise clear configuration error if database is unlinked
    }
  } else {
    const resolved = process.env.DATABASE_URL?.trim() || process.env.NETLIFY_DB_URL?.trim();
    if (resolved) {
      if (!process.env.DATABASE_URL) process.env.DATABASE_URL = resolved;
      if (!process.env.NETLIFY_DB_URL) process.env.NETLIFY_DB_URL = resolved;
    }
  }
}

async function getExpressRuntime() {
  hydrateRuntimeEnv();
  if (!cachedExpressHandler || !cachedNormalizePath || !cachedNormalizeEvent) {
    cachedNormalizePath = normalizeServerlessPath;
    cachedNormalizeEvent = normalizeNetlifyEvent;
    const app = createApp();
    cachedExpressHandler = serverless(app, {
      binary: [
        'image/*',
        'multipart/form-data',
        'application/octet-stream',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
    });
  }
  return {
    expressHandler: cachedExpressHandler,
    normalizePath: cachedNormalizePath,
    normalizeEvent: cachedNormalizeEvent,
  };
}

export default async function apiV2Handler(request: Request, context: Context): Promise<Response> {
  const { expressHandler, normalizePath, normalizeEvent } = await getExpressRuntime();

  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  const multiValueHeaders: Record<string, string[]> = {};
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    headers[lower] = value;
    multiValueHeaders[lower] = [...(multiValueHeaders[lower] ?? []), value];
  });

  if (context.ip && !headers['x-nf-client-connection-ip']) {
    headers['x-nf-client-connection-ip'] = context.ip;
    multiValueHeaders['x-nf-client-connection-ip'] = [context.ip];
  }

  const queryStringParameters: Record<string, string> = {};
  const multiValueQueryStringParameters: Record<string, string[]> = {};
  url.searchParams.forEach((value, key) => {
    queryStringParameters[key] = value;
    multiValueQueryStringParameters[key] = [
      ...(multiValueQueryStringParameters[key] ?? []),
      value,
    ];
  });

  const method = request.method.toUpperCase();
  let body = '';
  let isBase64Encoded = false;
  if (method !== 'GET' && method !== 'HEAD') {
    const rawBuffer = Buffer.from(await request.arrayBuffer());
    if (rawBuffer.length > 0) {
      body = rawBuffer.toString('base64');
      isBase64Encoded = true;
    }
  }

  const rawEvent: HandlerEvent = {
    rawUrl: request.url,
    rawQuery: url.search.replace(/^\?/, ''),
    path: normalizePath(url.pathname),
    httpMethod: method,
    headers,
    multiValueHeaders,
    queryStringParameters,
    multiValueQueryStringParameters,
    body,
    isBase64Encoded,
  };

  const normalizedEvent = normalizeEvent(rawEvent, {
    awsRequestId: context.requestId,
  } as Partial<HandlerContext>);

  const response = (await expressHandler(normalizedEvent, {} as HandlerContext)) as
    | HandlerResponse
    | undefined;

  if (!response) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Empty response returned by API handler.',
      }),
      { status: 500, headers: { 'content-type': 'application/json' } }
    );
  }

  const outHeaders = new Headers();
  if (response.headers) {
    for (const [k, v] of Object.entries(response.headers)) {
      if (v !== undefined && v !== null) {
        outHeaders.set(k, String(v));
      }
    }
  }
  if (response.multiValueHeaders) {
    for (const [k, vals] of Object.entries(response.multiValueHeaders)) {
      if (Array.isArray(vals) && vals.length > 0) {
        outHeaders.delete(k);
        for (const v of vals) {
          outHeaders.append(k, String(v));
        }
      }
    }
  }

  const status = response.statusCode ?? 200;
  const outBody =
    status === 204 || status === 304
      ? null
      : response.isBase64Encoded && response.body
        ? Buffer.from(response.body, 'base64')
        : (response.body ?? '');

  return new Response(outBody, { status, headers: outHeaders });
}
