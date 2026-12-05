import { createHash, timingSafeEqual } from 'node:crypto';
import type { ApiRequest, ApiResponse } from './http';
import { sendJson } from './http';

function sha256Buffer(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyAdminToken(candidateToken: string): boolean {
  const secret = process.env.ADMIN_API_SECRET?.trim();
  if (!secret || !candidateToken) return false;
  const a = sha256Buffer(candidateToken.trim());
  const b = sha256Buffer(secret);
  return timingSafeEqual(a, b);
}

export function extractBearerToken(req: ApiRequest): string {
  const header = req.headers.authorization;
  if (!header) return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function requireAdminAuth(req: ApiRequest, res: ApiResponse): boolean {
  if (!process.env.ADMIN_API_SECRET?.trim()) {
    sendJson(res, 503, {
      error: 'Admin access is not configured on the server (missing ADMIN_API_SECRET).',
    });
    return false;
  }

  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    sendJson(res, 401, {
      error: 'Unauthorized: valid admin bearer token required.',
    });
    return false;
  }

  return true;
}
