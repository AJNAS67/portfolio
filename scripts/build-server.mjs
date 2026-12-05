import path from 'node:path';
import { build } from 'esbuild';

async function buildServer() {
  const outfile = path.resolve(process.cwd(), 'dist-server/server.mjs');
  await build({
    entryPoints: [path.resolve(process.cwd(), 'server.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    packages: 'external',
    outfile,
    logLevel: 'info',
  });
}

buildServer().catch((err) => {
  console.error('Failed to bundle production server:', err);
  process.exit(1);
});
