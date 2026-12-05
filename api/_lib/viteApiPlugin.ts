import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { loadEnv } from 'vite';
import type { ApiRequest, ApiResponse } from './http';
import { resolveApiRoute } from './router';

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
        const resolved = resolveApiRoute(parsedUrl.pathname);

        if (!resolved) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: `API route not found: ${parsedUrl.pathname}`,
            }),
          );
          return;
        }

        const query: Record<string, string> = { ...resolved.params };
        parsedUrl.searchParams.forEach((v, k) => {
          query[k] = v;
        });

        try {
          const absPath = path.resolve(process.cwd(), resolved.filePath);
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
