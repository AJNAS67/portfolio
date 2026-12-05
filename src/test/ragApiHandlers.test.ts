import { EventEmitter } from 'node:events';
import type { ApiRequest, ApiResponse } from '../../api/_lib/http';
import { resolveApiRoute } from '../../api/_lib/router';
import healthHandler from '../../api/health';
import chatHandler from '../../api/chat';
import documentsHandler from '../../api/admin/documents';
import verifyHandler from '../../api/admin/auth/verify';
import { afterEach, describe, expect, it } from 'vitest';

function createMockReq(options: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}): ApiRequest {
  const emitter = new EventEmitter() as ApiRequest;
  emitter.method = options.method;
  emitter.url = options.url;
  emitter.headers = options.headers ?? {};
  emitter.body = options.body;
  (emitter as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: '127.0.0.1',
  };
  return emitter;
}

function createMockRes() {
  const headers = new Map<string, string>();
  let bodyText = '';
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    writableEnded: false,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    write(chunk: string) {
      bodyText += chunk;
      return true;
    },
    end(chunk?: string) {
      if (chunk) bodyText += chunk;
      this.writableEnded = true;
      return this;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    getBody() {
      return bodyText;
    },
  });
  return res as unknown as ApiResponse & {
    getHeader: (name: string) => string | undefined;
    getBody: () => string;
  };
}

describe('API handlers smoke tests', () => {
  const prevSecret = process.env.ADMIN_API_SECRET;

  afterEach(() => {
    if (prevSecret === undefined) {
      delete process.env.ADMIN_API_SECRET;
    } else {
      process.env.ADMIN_API_SECRET = prevSecret;
    }
  });

  it('returns health status snapshot from GET /api/health', async () => {
    const prevProvider = process.env.AI_PROVIDER;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    const prevOpenaiKey = process.env.OPENAI_API_KEY;
    const prevChatModel = process.env.CHAT_MODEL;

    delete process.env.OPENAI_API_KEY;
    delete process.env.CHAT_MODEL;
    process.env.AI_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'test-gemini-key';

    try {
      const req = createMockReq({ method: 'GET', url: '/api/health' });
      const res = createMockRes();
      await healthHandler(req, res);

      expect(res.statusCode).toBe(200);
      const json = JSON.parse(res.getBody()) as {
        ok: boolean;
        aiProvider: string | null;
        chatModel: string | null;
      };
      expect(json.ok).toBe(true);
      expect(json.aiProvider).toBe('gemini');
      expect(json.chatModel).toBe('gemini-3.5-flash-lite');
    } finally {
      if (prevProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevProvider;
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      if (prevOpenaiKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenaiKey;
      if (prevChatModel === undefined) delete process.env.CHAT_MODEL;
      else process.env.CHAT_MODEL = prevChatModel;
    }
  });

  it('rejects invalid payload on POST /api/chat with 400', async () => {
    const req = createMockReq({
      method: 'POST',
      url: '/api/chat',
      body: { messages: [] },
    });
    const res = createMockRes();
    await chatHandler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.getBody()).toContain('Invalid chat payload');
  });

  it('enforces admin bearer auth on GET /api/admin/documents', async () => {
    process.env.ADMIN_API_SECRET = 'super-secret-test-token';
    const req = createMockReq({
      method: 'GET',
      url: '/api/admin/documents',
    });
    const res = createMockRes();
    await documentsHandler(req, res);

    expect(res.statusCode).toBe(401);
  });

  it('verifies constant-time admin passphrase on POST /api/admin/auth/verify', async () => {
    process.env.ADMIN_API_SECRET = 'super-secret-test-token';

    const okReq = createMockReq({
      method: 'POST',
      url: '/api/admin/auth/verify',
      body: { token: 'super-secret-test-token' },
    });
    const okRes = createMockRes();
    await verifyHandler(okReq, okRes);
    expect(okRes.statusCode).toBe(200);
    expect(JSON.parse(okRes.getBody())).toEqual({ authenticated: true });

    const badReq = createMockReq({
      method: 'POST',
      url: '/api/admin/auth/verify',
      body: { token: 'wrong-token' },
    });
    const badRes = createMockRes();
    await verifyHandler(badReq, badRes);
    expect(badRes.statusCode).toBe(401);
  });

  it('resolves static and dynamic API routes cleanly', () => {
    expect(resolveApiRoute('/api/chat')).toEqual({
      key: '/api/chat',
      filePath: 'api/chat.ts',
      params: {},
    });
    expect(resolveApiRoute('/api/admin/documents/abc-123/')).toEqual({
      key: '/api/admin/documents/[id]',
      filePath: 'api/admin/documents/[id].ts',
      params: { id: 'abc-123' },
    });
    expect(resolveApiRoute('/api/unknown')).toBeNull();
  });
});
