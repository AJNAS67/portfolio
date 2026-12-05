import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { loadEnv } from 'vite';
import type { ApiRequest, ApiResponse } from './http';

const STATIC_ROUTE_MAP: Record<string, string> = {
  '/api/health': 'api/health.ts',
  '/api/chat': 'api/chat.ts',
  '/api/admin/auth/verify': 'api/admin/auth/verify.ts',
  '/api/admin/documents': 'api/admin/documents.ts',
  '/api/admin/ingest': 'api/admin/ingest.ts',
  '/api/admin/seed-portfolio': 'api/admin/seed-portfolio.ts',
  '/api/admin/retrieve-debug': 'api/admin/retrieve-debug.ts',
};

function hydrateServerEnv(mode: string) {
  const loaded = loadEnv(mode, process.cwd(), '');
  for (const [key, value] of Object.entries(loaded)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function localApiDevPlugin(mode: string): Plugin {
  return {
    name: 'portfolio-local-api-middleware',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      hydrateServerEnv(mode);

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/')) {
          return next();
        }

        const parsedUrl = new URL(rawUrl, 'http://localhost');
        const pathname = parsedUrl.pathname.replace(/\/+$/, '');

        let targetRelPath = STATIC_ROUTE_MAP[pathname];
        const query: Record<string, string> = {};
        parsedUrl.searchParams.forEach((v, k) => {
          query[k] = v;
        });

        // Match dynamic /api/admin/documents/:id
        if (!targetRelPath && pathname.startsWith('/api/admin/documents/')) {
          const id = pathname.slice('/api/admin/documents/'.length);
          if (id && !id.includes('/')) {
            targetRelPath = 'api/admin/documents/[id].ts';
            query.id = decodeURIComponent(id);
          }
        }

        if (!targetRelPath) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `API route not found: ${pathname}` }));
          return;
        }

        try {
          const absPath = path.resolve(process.cwd(), targetRelPath);
          const mod = await server.ssrLoadModule(absPath);
          const handler = mod.default as (
            req: ApiRequest,
            res: ApiResponse,
          ) => Promise<void>;

          const apiReq = req as ApiRequest;
          apiReq.query = query;
          await handler(apiReq, res as ApiResponse);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Internal dev API error';
          if (!res.writableEnded) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: message }));
          }
        }
      });
    },
  };
}
