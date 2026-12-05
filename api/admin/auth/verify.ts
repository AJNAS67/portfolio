import { z } from 'zod';
import { verifyAdminToken } from '../../_lib/auth';
import {
  getClientIp,
  handlePreflight,
  readJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../_lib/http';
import { checkRateLimit } from '../../_lib/rateLimit';

const verifySchema = z.object({
  token: z.string().min(1).max(256),
});

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const clientIp = getClientIp(req);
  const limit = checkRateLimit(`admin-auth:${clientIp}`, 12, 5 * 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSeconds));
    sendJson(res, 429, {
      error: `Too many authentication attempts. Retry in ${limit.retryAfterSeconds}s.`,
    });
    return;
  }

  if (!process.env.ADMIN_API_SECRET?.trim()) {
    sendJson(res, 503, {
      error: 'ADMIN_API_SECRET is not configured on the server.',
    });
    return;
  }

  try {
    const raw = await readJsonBody(req, 16 * 1024);
    const parsed = verifySchema.safeParse(raw);
    if (!parsed.success) {
      sendJson(res, 400, { error: 'Passphrase/token is required.' });
      return;
    }

    if (!verifyAdminToken(String(parsed.data.token))) {
      sendJson(res, 401, { error: 'Invalid admin credentials.' });
      return;
    }

    sendJson(res, 200, { authenticated: true });
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'Invalid request.',
    });
  }
}
