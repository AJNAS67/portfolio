import { z } from 'zod';
import type { ChatMessage } from '../src/lib/rag/types';
import { runChatRagStream } from './_lib/chatService';
import {
  endSse,
  getClientIp,
  handlePreflight,
  initSse,
  readJsonBody,
  sendJson,
  writeSseEvent,
  type ApiRequest,
  type ApiResponse,
} from './_lib/http';
import { checkRateLimit } from './_lib/rateLimit';

const chatRequestSchema = z.object({
  sessionId: z.string().max(120).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(20),
});

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const clientIp = getClientIp(req);
  const limit = checkRateLimit(`chat:${clientIp}`, 20, 60_000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSeconds));
    sendJson(res, 429, {
      error: `Too many requests. Please wait ${limit.retryAfterSeconds}s before trying again.`,
    });
    return;
  }

  let parsedBody: z.infer<typeof chatRequestSchema>;
  try {
    const raw = await readJsonBody(req, 128 * 1024);
    const result = chatRequestSchema.safeParse(raw);
    if (!result.success) {
      sendJson(res, 400, {
        error: 'Invalid chat payload.',
        details: result.error.flatten().fieldErrors,
      });
      return;
    }
    parsedBody = result.data;
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'Invalid JSON request body.',
    });
    return;
  }

  const validatedMessages: ChatMessage[] = parsedBody.messages.map((m) => ({
    role: m.role as ChatMessage['role'],
    content: String(m.content),
  }));

  const lastMessage = validatedMessages[validatedMessages.length - 1];
  if (lastMessage.role !== 'user') {
    sendJson(res, 400, { error: 'Latest message must be from the user.' });
    return;
  }

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  initSse(res);

  try {
    await runChatRagStream({
      messages: validatedMessages,
      signal: abortController.signal,
      onSources: (sources, standaloneQuery) => {
        writeSseEvent(res, { type: 'sources', sources, standaloneQuery });
      },
      onToken: (token) => {
        writeSseEvent(res, { type: 'token', token });
      },
      onDone: (fallback) => {
        writeSseEvent(res, { type: 'done', fallback });
      },
    });
  } catch (err) {
    if (!abortController.signal.aborted) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to generate a response. Please verify backend configuration.';
      writeSseEvent(res, { type: 'error', message });
    }
  } finally {
    endSse(res);
  }
}
