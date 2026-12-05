import { requireAdminAuth } from '../_lib/auth';
import { handlePreflight, sendJson, type ApiRequest, type ApiResponse } from '../_lib/http';
import { seedPortfolioDocuments } from '../_lib/ingestionService';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (!requireAdminAuth(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const summary = await seedPortfolioDocuments();
    sendJson(res, 200, summary);
  } catch (err) {
    sendJson(res, 500, {
      error:
        err instanceof Error
          ? err.message
          : 'Failed to seed portfolio knowledge base.',
    });
  }
}
