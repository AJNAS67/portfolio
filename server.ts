import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { ApiRequest, ApiResponse } from './api/_lib/http';
import { resolveApiRoute, type ApiRouteKey } from './api/_lib/router';
import verifyHandler from './api/admin/auth/verify';
import documentsHandler from './api/admin/documents';
import documentByIdHandler from './api/admin/documents/[id]';
import ingestHandler from './api/admin/ingest';
import retrieveDebugHandler from './api/admin/retrieve-debug';
import seedPortfolioHandler from './api/admin/seed-portfolio';
import chatHandler from './api/chat';
import healthHandler from './api/health';

type RouteHandler = (req: ApiRequest, res: ApiResponse) => Promise<void>;

const ROUTE_HANDLERS: Record<ApiRouteKey, RouteHandler> = {
  '/api/health': healthHandler,
  '/api/chat': chatHandler,
  '/api/admin/auth/verify': verifyHandler,
  '/api/admin/documents': documentsHandler,
  '/api/admin/documents/[id]': documentByIdHandler,
  '/api/admin/ingest': ingestHandler,
  '/api/admin/seed-portfolio': seedPortfolioHandler,
  '/api/admin/retrieve-debug': retrieveDebugHandler,
};

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function loadLocalEnvFiles(): void {
  for (const fileName of ['.env', '.env.local']) {
    const filePath = path.resolve(process.cwd(), fileName);
    if (!fs.existsSync(filePath)) continue;

    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = trimmed.slice(0, eqIdx).trim();
      let value = trimmed.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

function serveFile(
  reqMethod: string,
  res: http.ServerResponse,
  filePath: string,
  cacheControl: string,
): void {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', cacheControl);

  if (reqMethod === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end('Internal server error');
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  stream.pipe(res);
}

export function createProductionServer(
  distDir = path.resolve(process.cwd(), 'dist'),
): http.Server {
  const indexHtmlPath = path.join(distDir, 'index.html');

  return http.createServer(async (req, res) => {
    const rawUrl = req.url || '/';
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, 'http://localhost');
    } catch {
      res.statusCode = 400;
      res.end('Bad Request');
      return;
    }

    const pathname = parsedUrl.pathname;

    // 1. API Routes
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const resolved = resolveApiRoute(pathname);
      if (!resolved) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: `API route not found: ${pathname}` }));
        return;
      }

      const query: Record<string, string> = { ...resolved.params };
      parsedUrl.searchParams.forEach((v, k) => {
        query[k] = v;
      });

      const apiReq = req as ApiRequest;
      apiReq.query = query;

      try {
        await ROUTE_HANDLERS[resolved.key](apiReq, res);
      } catch (err) {
        if (!res.writableEnded) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error:
                err instanceof Error ? err.message : 'Internal server error',
            }),
          );
        }
      }
      return;
    }

    // 2. Static Assets & SPA Fallback
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.statusCode = 405;
      res.end('Method Not Allowed');
      return;
    }

    let decodedPath = pathname;
    try {
      decodedPath = decodeURIComponent(pathname);
    } catch {
      res.statusCode = 400;
      res.end('Bad Request');
      return;
    }

    const relativePath = decodedPath.replace(/^\/+/, '');
    const candidatePath = path.resolve(distDir, relativePath);
    const isInsideDist =
      candidatePath === distDir ||
      candidatePath.startsWith(`${distDir}${path.sep}`);

    if (
      isInsideDist &&
      relativePath !== '' &&
      fs.existsSync(candidatePath) &&
      fs.statSync(candidatePath).isFile()
    ) {
      const isImmutableAsset =
        decodedPath.startsWith('/assets/') &&
        !decodedPath.endsWith('.html');
      serveFile(
        method,
        res,
        candidatePath,
        isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
      return;
    }

    if (fs.existsSync(indexHtmlPath)) {
      serveFile(method, res, indexHtmlPath, 'no-cache');
      return;
    }

    res.statusCode = 404;
    res.end('Build output not found. Run npm run build first.');
  });
}

const entryBase = process.argv[1] ? path.basename(process.argv[1]) : '';
const isEntrypoint = entryBase === 'server.mjs' || entryBase === 'server.ts';

if (isEntrypoint) {
  loadLocalEnvFiles();
  const port = Number(process.env.PORT) || 8080;
  const host = '0.0.0.0';
  const server = createProductionServer();

  server.listen(port, host, () => {
    console.log(
      `Portfolio + RAG server listening on http://${host}:${port}`,
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
