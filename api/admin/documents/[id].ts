import { z } from 'zod';
import { requireAdminAuth } from '../../_lib/auth';
import {
  extractQueryParam,
  handlePreflight,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../_lib/http';
import { deleteDocumentById } from '../../_lib/supabase';

const uuidSchema = z.string().uuid();

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (!requireAdminAuth(req, res)) return;

  if (req.method !== 'DELETE') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const rawId = extractQueryParam(req, 'id');
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    sendJson(res, 400, { error: 'Valid document UUID is required.' });
    return;
  }

  try {
    const docId = String(parsed.data);
    await deleteDocumentById(docId);
    sendJson(res, 200, { deleted: true, id: docId });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Failed to delete document.',
    });
  }
}
