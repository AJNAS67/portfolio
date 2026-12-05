export type ApiRouteKey =
  | '/api/health'
  | '/api/chat'
  | '/api/admin/auth/verify'
  | '/api/admin/documents'
  | '/api/admin/documents/[id]'
  | '/api/admin/ingest'
  | '/api/admin/seed-portfolio'
  | '/api/admin/retrieve-debug';

export interface ResolvedApiRoute {
  key: ApiRouteKey;
  filePath: string;
  params: Record<string, string>;
}

const STATIC_ROUTES: Record<
  Exclude<ApiRouteKey, '/api/admin/documents/[id]'>,
  string
> = {
  '/api/health': 'api/health.ts',
  '/api/chat': 'api/chat.ts',
  '/api/admin/auth/verify': 'api/admin/auth/verify.ts',
  '/api/admin/documents': 'api/admin/documents.ts',
  '/api/admin/ingest': 'api/admin/ingest.ts',
  '/api/admin/seed-portfolio': 'api/admin/seed-portfolio.ts',
  '/api/admin/retrieve-debug': 'api/admin/retrieve-debug.ts',
};

export function resolveApiRoute(pathname: string): ResolvedApiRoute | null {
  const normalized = pathname.replace(/\/+$/, '');

  if (normalized in STATIC_ROUTES) {
    const key = normalized as Exclude<
      ApiRouteKey,
      '/api/admin/documents/[id]'
    >;
    return {
      key,
      filePath: STATIC_ROUTES[key],
      params: {},
    };
  }

  if (normalized.startsWith('/api/admin/documents/')) {
    const rawId = normalized.slice('/api/admin/documents/'.length);
    if (rawId && !rawId.includes('/')) {
      return {
        key: '/api/admin/documents/[id]',
        filePath: 'api/admin/documents/[id].ts',
        params: { id: decodeURIComponent(rawId) },
      };
    }
  }

  return null;
}
