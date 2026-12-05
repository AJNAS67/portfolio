import { requireAdminAuth } from '../_lib/auth';
import { handlePreflight, sendJson, type ApiRequest, type ApiResponse } from '../_lib/http';
import { listDocuments } from '../_lib/supabase';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (!requireAdminAuth(req, res)) return;

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const documents = await listDocuments();
    sendJson(res, 200, { documents });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Failed to list documents.',
    });
  }
}
