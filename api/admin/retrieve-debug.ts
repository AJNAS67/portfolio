import { z } from 'zod';
import type { SourceType } from '../../src/lib/rag/types';
import { requireAdminAuth } from '../_lib/auth';
import { retrieveForQuery } from '../_lib/chatService';
import {
  handlePreflight,
  readJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/http';

const debugSchema = z.object({
  query: z.string().trim().min(2).max(500),
  filterSourceType: z
    .enum(['resume', 'bio', 'project_note', 'faq', 'portfolio_sync'])
    .nullable()
    .optional(),
});

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (!requireAdminAuth(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const raw = await readJsonBody(req, 32 * 1024);
    const parsed = debugSchema.safeParse(raw);
    if (!parsed.success) {
      sendJson(res, 400, {
        error: 'Valid query string (min 2 chars) is required.',
      });
      return;
    }

    const result = await retrieveForQuery(
      [{ role: 'user', content: String(parsed.data.query) }],
      {
        filterSourceType:
          (parsed.data.filterSourceType as SourceType | null) ?? null,
      },
    );

    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, 500, {
      error:
        err instanceof Error
          ? err.message
          : 'Retrieval debug inspection failed.',
    });
  }
}
