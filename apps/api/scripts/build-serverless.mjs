import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(apiDir, '../..');
const sharedEntry = path.join(repoRoot, 'packages/shared/src/index.ts');
const distDir = path.join(apiDir, 'dist');
const outCjs = path.join(distDir, 'serverless-bundle.cjs');
const outDts = path.join(distDir, 'serverless-bundle.d.ts');

const require = createRequire(import.meta.url);
// Locate esbuild reliably whether hoisted at repo root or nested under tsx
let esbuild;
try {
  esbuild = require('esbuild');
} catch {
  const tsxPkg = require.resolve('tsx/package.json');
  const nestedEsbuild = createRequire(tsxPkg)('esbuild');
  esbuild = nestedEsbuild;
}

fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(apiDir, 'src/serverless-bundle-entry.ts')],
  outfile: outCjs,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  plugins: [
    {
      name: 'inline-workspace-shared-externalize-npm',
      setup(build) {
        build.onResolve({ filter: /^@ruchiloka\/shared(?:\/.*)?$/ }, (args) => {
          if (args.path === '@ruchiloka/shared') {
            return { path: sharedEntry };
          }
          const subpath = args.path.slice('@ruchiloka/shared/'.length);
          return { path: path.join(repoRoot, 'packages/shared/src', subpath) };
        });

        build.onResolve({ filter: /^[^.]/ }, (args) => {
          if (args.kind === 'entry-point' || path.isAbsolute(args.path)) {
            return null;
          }
          if (args.path === '@ruchiloka/shared' || args.path.startsWith('@ruchiloka/shared/')) {
            return null;
          }
          return { path: args.path, external: true };
        });
      },
    },
  ],
});

fs.writeFileSync(
  outDts,
  [
    "import type { Express } from 'express';",
    "import type { HandlerContext, HandlerEvent } from '@netlify/functions';",
    '',
    'export declare function createApp(): Express;',
    'export declare function normalizeServerlessPath(rawPath?: string): string;',
    'export declare function normalizeNetlifyEvent(',
    '  event: HandlerEvent,',
    '  context?: Partial<HandlerContext>',
    '): HandlerEvent & {',
    '  requestContext: {',
    '    requestId?: string;',
    '    identity: { sourceIp?: string };',
    '  };',
    '};',
    '',
  ].join('\n'),
  'utf8'
);

console.log(`[build-serverless] Wrote ${path.relative(repoRoot, outCjs)}`);
