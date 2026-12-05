import type {
  ChatMessage,
  Citation,
  RagDocumentRecord,
  RetrievedChunk,
  SourceType,
  SseEvent,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export interface HealthStatus {
  ok: boolean;
  supabaseConfigured: boolean;
  aiProvider: 'openai' | 'gemini' | null;
  embeddingModel: string | null;
  chatModel: string | null;
  rerankerConfigured: boolean;
  adminConfigured: boolean;
}

export interface IngestSummaryResponse {
  document: RagDocumentRecord;
  chunksCreated: number;
  deduplicated: boolean;
  estimatedTokens: number;
  latencyMs: number;
}

export interface SeedPortfolioResponse {
  results: IngestSummaryResponse[];
  totalChunks: number;
  totalLatencyMs: number;
}

export interface RetrieveDebugResponse {
  standaloneQuery: string;
  candidates: RetrievedChunk[];
  selectedChunks: RetrievedChunk[];
  citations: Citation[];
  reranked: boolean;
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Ignore non-JSON body
  }
  return `Request failed with HTTP ${res.status}`;
}

export async function fetchHealthStatus(): Promise<HealthStatus> {
  const res = await fetch(apiUrl('/api/health'));
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json() as Promise<HealthStatus>;
}

export async function streamPortfolioChat(
  messages: ChatMessage[],
  callbacks: {
    onSources: (sources: Citation[], standaloneQuery?: string) => void;
    onToken: (token: string) => void;
    onDone: (fallback?: boolean) => void;
    onError: (message: string) => void;
    signal?: AbortSignal;
  },
): Promise<void> {
  const res = await fetch(apiUrl('/api/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
    signal: callbacks.signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(await parseErrorMessage(res));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const rawData = line.slice(5).trim();
      if (!rawData) continue;

      const event = JSON.parse(rawData) as SseEvent;
      if (event.type === 'sources') {
        callbacks.onSources(event.sources, event.standaloneQuery);
      } else if (event.type === 'token') {
        callbacks.onToken(event.token);
      } else if (event.type === 'done') {
        callbacks.onDone(event.fallback);
      } else if (event.type === 'error') {
        callbacks.onError(event.message);
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      if (frame.trim()) processFrame(frame);
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }
}

export async function verifyAdminPassphrase(token: string): Promise<boolean> {
  const res = await fetch(apiUrl('/api/admin/auth/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  const json = (await res.json()) as { authenticated?: boolean };
  return Boolean(json.authenticated);
}

export async function listKnowledgeDocuments(
  token: string,
): Promise<RagDocumentRecord[]> {
  const res = await fetch(apiUrl('/api/admin/documents'), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const json = (await res.json()) as { documents: RagDocumentRecord[] };
  return json.documents ?? [];
}

export async function uploadKnowledgeFile(
  token: string,
  payload: {
    file: File;
    title: string;
    sourceType: SourceType;
    tags: string[];
    replaceSameTitle: boolean;
  },
): Promise<IngestSummaryResponse> {
  const form = new FormData();
  form.append('file', payload.file);
  form.append('title', payload.title);
  form.append('sourceType', payload.sourceType);
  form.append('tags', payload.tags.join(','));
  form.append('replaceSameTitle', String(payload.replaceSameTitle));

  const res = await fetch(apiUrl('/api/admin/ingest'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json() as Promise<IngestSummaryResponse>;
}

export async function ingestKnowledgeNote(
  token: string,
  payload: {
    title: string;
    sourceType: SourceType;
    content: string;
    tags: string[];
    replaceSameTitle: boolean;
  },
): Promise<IngestSummaryResponse> {
  const res = await fetch(apiUrl('/api/admin/ingest'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json() as Promise<IngestSummaryResponse>;
}

export async function seedPortfolioKnowledge(
  token: string,
): Promise<SeedPortfolioResponse> {
  const res = await fetch(apiUrl('/api/admin/seed-portfolio'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json() as Promise<SeedPortfolioResponse>;
}

export async function deleteKnowledgeDocument(
  token: string,
  id: string,
): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/admin/documents/${encodeURIComponent(id)}`),
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) throw new Error(await parseErrorMessage(res));
}

export async function debugHybridRetrieval(
  token: string,
  query: string,
  filterSourceType?: SourceType | null,
): Promise<RetrieveDebugResponse> {
  const res = await fetch(apiUrl('/api/admin/retrieve-debug'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      query,
      filterSourceType: filterSourceType || null,
    }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json() as Promise<RetrieveDebugResponse>;
}
