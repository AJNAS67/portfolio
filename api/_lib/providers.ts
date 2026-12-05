import type { ChatMessage } from '../../src/lib/rag/types';
import { getServerConfig, type ServerConfig } from './env';

export function l2Normalize(vector: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vector.length; i++) {
    normSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vector;
  return vector.map((v) => v / norm);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 30_000,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const externalSignal = init.signal;
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', () => controller.abort(), {
        once: true,
      });
    }
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function parseErrorBody(res: Response): Promise<string> {
  try {
    const text = await res.text();
    return text.slice(0, 400);
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function embedBatchOpenAI(
  config: ServerConfig,
  texts: string[],
): Promise<number[][]> {
  const res = await fetchWithTimeout(
    'https://api.openai.com/v1/embeddings',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: config.embeddingModel,
        input: texts,
        dimensions: config.embeddingDimensions,
      }),
    },
    30_000,
  );

  if (!res.ok) {
    const err = await parseErrorBody(res);
    throw new Error(`OpenAI Embeddings error (${res.status}): ${err}`);
  }

  const json = (await res.json()) as {
    data: Array<{ index: number; embedding: number[] }>;
  };

  return json.data
    .sort((a, b) => a.index - b.index)
    .map((item) => l2Normalize(item.embedding));
}

function normalizeGeminiModelPath(model: string): string {
  return model.startsWith('models/') ? model : `models/${model}`;
}

function buildGeminiGenerationConfig(
  model: string,
  temperature: number,
  maxOutputTokens: number,
) {
  const isGemini3 = model.includes('gemini-3');
  return {
    ...(isGemini3 ? {} : { temperature }),
    maxOutputTokens,
  };
}

async function embedBatchGemini(
  config: ServerConfig,
  texts: string[],
  purpose: 'document' | 'query',
): Promise<number[][]> {
  const modelPath = normalizeGeminiModelPath(config.embeddingModel);

  const taskType =
    purpose === 'document' ? 'RETRIEVAL_DOCUMENT' : 'RETRIEVAL_QUERY';

  const res = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/${modelPath}:batchEmbedContents`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey!,
      },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: modelPath,
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality: config.embeddingDimensions,
        })),
      }),
    },
    30_000,
  );

  if (!res.ok) {
    const err = await parseErrorBody(res);
    throw new Error(`Gemini Embeddings error (${res.status}): ${err}`);
  }

  const json = (await res.json()) as {
    embeddings: Array<{ values: number[] }>;
  };

  return json.embeddings.map((item) => l2Normalize(item.values));
}

export async function embedTexts(
  texts: string[],
  purpose: 'document' | 'query',
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const config = getServerConfig();
  const batchSize = 40;
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors =
      config.aiProvider === 'openai'
        ? await embedBatchOpenAI(config, batch)
        : await embedBatchGemini(config, batch, purpose);

    for (const vec of vectors) {
      if (vec.length !== config.embeddingDimensions) {
        throw new Error(
          `Embedding dimension mismatch: expected ${config.embeddingDimensions}, got ${vec.length} from ${config.embeddingModel}.`,
        );
      }
      results.push(vec);
    }
  }

  return results;
}

export async function completeText(
  systemPrompt: string,
  userPrompt: string,
  options?: { temperature?: number; maxTokens?: number },
): Promise<string> {
  const config = getServerConfig();
  const temperature = options?.temperature ?? 0.1;
  const maxTokens = options?.maxTokens ?? 120;

  if (config.aiProvider === 'openai') {
    const res = await fetchWithTimeout(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: config.chatModel,
          temperature,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      },
      15_000,
    );

    if (!res.ok) {
      const err = await parseErrorBody(res);
      throw new Error(`OpenAI completion error (${res.status}): ${err}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content?.trim() || '';
  }

  const geminiChatModelPath = normalizeGeminiModelPath(config.chatModel);

  const res = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/${geminiChatModelPath}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey!,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: buildGeminiGenerationConfig(
          config.chatModel,
          temperature,
          Math.max(maxTokens, 512),
        ),
      }),
    },
    15_000,
  );

  if (!res.ok) {
    const err = await parseErrorBody(res);
    throw new Error(`Gemini completion error (${res.status}): ${err}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  };
  return (
    json.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text || '')
      .join('')
      .trim() || ''
  );
}

async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onDataLine: (dataPayload: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      onDataLine(payload);
    }
  }

  if (buffer.trim().startsWith('data:')) {
    const payload = buffer.trim().slice(5).trim();
    if (payload && payload !== '[DONE]') {
      onDataLine(payload);
    }
  }
}

export async function streamChatCompletion(
  systemPrompt: string,
  messages: ChatMessage[],
  onToken: (delta: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const config = getServerConfig();

  if (config.aiProvider === 'openai') {
    const res = await fetchWithTimeout(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: config.chatModel,
          temperature: 0.2,
          max_tokens: 900,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            ...messages.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      },
      60_000,
    );

    if (!res.ok || !res.body) {
      const err = await parseErrorBody(res);
      throw new Error(`OpenAI stream error (${res.status}): ${err}`);
    }

    await consumeSseStream(res.body, (payload) => {
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) onToken(delta);
      } catch {
        // Ignore partial non-JSON lines
      }
    });
    return;
  }

  const geminiContents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const geminiChatModelPath = normalizeGeminiModelPath(config.chatModel);

  const res = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/${geminiChatModelPath}:streamGenerateContent?alt=sse`,
    {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey!,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: geminiContents,
        generationConfig: buildGeminiGenerationConfig(
          config.chatModel,
          0.2,
          2048,
        ),
      }),
    },
    60_000,
  );

  if (!res.ok || !res.body) {
    const err = await parseErrorBody(res);
    throw new Error(`Gemini stream error (${res.status}): ${err}`);
  }

  await consumeSseStream(res.body, (payload) => {
    try {
      const parsed = JSON.parse(payload) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const parts = parsed.candidates?.[0]?.content?.parts;
      if (parts) {
        for (const part of parts) {
          if (part.text && !part.thought) onToken(part.text);
        }
      }
    } catch {
      // Ignore partial non-JSON lines
    }
  });
}
