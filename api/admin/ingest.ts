import { z } from 'zod';
import type { SourceType } from '../../src/lib/rag/types';
import { requireAdminAuth } from '../_lib/auth';
import {
  handlePreflight,
  readJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/http';
import { ingestDocumentText } from '../_lib/ingestionService';
import { extractDocumentText, parseMultipartRequest } from '../_lib/parser';

export const config = {
  api: {
    bodyParser: false,
  },
};

const sourceTypeSchema = z.enum([
  'resume',
  'bio',
  'project_note',
  'faq',
  'portfolio_sync',
]);

const jsonIngestSchema = z.object({
  title: z.string().trim().min(2).max(160),
  sourceType: sourceTypeSchema.default('bio'),
  content: z.string().trim().min(15).max(120_000),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  replaceSameTitle: z.boolean().optional(),
});

function parseTags(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (!requireAdminAuth(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();

  try {
    if (contentType.includes('multipart/form-data')) {
      const { fields, file } = await parseMultipartRequest(req);
      if (!file || file.buffer.length === 0) {
        sendJson(res, 400, { error: 'No file attached in multipart upload.' });
        return;
      }

      const sourceTypeResult = sourceTypeSchema.safeParse(
        fields.sourceType || 'resume',
      );
      if (!sourceTypeResult.success) {
        sendJson(res, 400, { error: 'Invalid sourceType value.' });
        return;
      }

      const title =
        (fields.title || '').trim() ||
        file.filename.replace(/\.[^.]+$/, '') ||
        'Uploaded Document';

      const extractedText = await extractDocumentText(
        file.buffer,
        file.filename,
        file.mimeType,
      );

      const summary = await ingestDocumentText({
        title,
        sourceType: sourceTypeResult.data,
        rawText: extractedText,
        fileName: file.filename,
        mimeType: file.mimeType,
        tags: parseTags(fields.tags),
        replaceSameTitle: fields.replaceSameTitle !== 'false',
      });

      sendJson(res, 200, summary);
      return;
    }

    const rawBody = await readJsonBody(req, 512 * 1024);
    const parsed = jsonIngestSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendJson(res, 400, {
        error: 'Invalid ingestion payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const summary = await ingestDocumentText({
      title: String(parsed.data.title),
      sourceType: parsed.data.sourceType as SourceType,
      rawText: String(parsed.data.content),
      tags: parsed.data.tags?.filter((t): t is string => typeof t === 'string'),
      replaceSameTitle: parsed.data.replaceSameTitle ?? true,
    });

    sendJson(res, 200, summary);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Document ingestion failed.';
    const status = message.includes('size limit') ? 413 : 400;
    sendJson(res, status, { error: message });
  }
}
