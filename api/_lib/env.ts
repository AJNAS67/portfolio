export type AiProviderName = 'openai' | 'gemini';

export interface ServerConfig {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  aiProvider: AiProviderName;
  openaiApiKey?: string;
  geminiApiKey?: string;
  embeddingModel: string;
  chatModel: string;
  embeddingDimensions: number;
  cohereApiKey?: string;
  adminApiSecret: string;
  allowedOrigin?: string;
}

const DEFAULT_OPENAI_EMBEDDING_MODEL = 'text-embedding-3-small';
const DEFAULT_OPENAI_CHAT_MODEL = 'gpt-4o-mini';
const DEFAULT_GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
const DEFAULT_GEMINI_CHAT_MODEL = 'gemini-3.5-flash-lite';

export function resolveAiProvider(): {
  provider: AiProviderName | null;
  openaiApiKey?: string;
  geminiApiKey?: string;
} {
  const explicit = (process.env.AI_PROVIDER || 'auto').trim().toLowerCase();
  const openaiApiKey = process.env.OPENAI_API_KEY?.trim() || undefined;
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || undefined;

  if (explicit === 'openai') {
    return { provider: openaiApiKey ? 'openai' : null, openaiApiKey, geminiApiKey };
  }
  if (explicit === 'gemini') {
    return { provider: geminiApiKey ? 'gemini' : null, openaiApiKey, geminiApiKey };
  }

  // Auto-detect based on configured keys
  if (openaiApiKey) {
    return { provider: 'openai', openaiApiKey, geminiApiKey };
  }
  if (geminiApiKey) {
    return { provider: 'gemini', openaiApiKey, geminiApiKey };
  }
  return { provider: null, openaiApiKey, geminiApiKey };
}

export function getServerConfig(): ServerConfig {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const adminApiSecret = process.env.ADMIN_API_SECRET?.trim() || '';

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.',
    );
  }

  const { provider, openaiApiKey, geminiApiKey } = resolveAiProvider();
  if (!provider) {
    throw new Error(
      'No AI provider key configured. Set OPENAI_API_KEY or GEMINI_API_KEY (and optional AI_PROVIDER=openai|gemini).',
    );
  }

  const embeddingModel =
    process.env.EMBEDDING_MODEL?.trim() ||
    (provider === 'openai'
      ? DEFAULT_OPENAI_EMBEDDING_MODEL
      : DEFAULT_GEMINI_EMBEDDING_MODEL);

  const chatModel =
    process.env.CHAT_MODEL?.trim() ||
    (provider === 'openai' ? DEFAULT_OPENAI_CHAT_MODEL : DEFAULT_GEMINI_CHAT_MODEL);

  const rawDims = Number(process.env.EMBEDDING_DIMENSIONS || '1536');
  const embeddingDimensions =
    Number.isFinite(rawDims) && rawDims > 0 ? rawDims : 1536;

  return {
    supabaseUrl,
    supabaseServiceRoleKey,
    aiProvider: provider,
    openaiApiKey,
    geminiApiKey,
    embeddingModel,
    chatModel,
    embeddingDimensions,
    cohereApiKey: process.env.COHERE_API_KEY?.trim() || undefined,
    adminApiSecret,
    allowedOrigin: process.env.ALLOWED_ORIGIN?.trim() || undefined,
  };
}

export function getHealthSnapshot() {
  const { provider } = resolveAiProvider();
  return {
    ok: true,
    supabaseConfigured: Boolean(
      process.env.SUPABASE_URL?.trim() &&
        process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    ),
    aiProvider: provider,
    embeddingModel:
      process.env.EMBEDDING_MODEL?.trim() ||
      (provider === 'openai'
        ? DEFAULT_OPENAI_EMBEDDING_MODEL
        : provider === 'gemini'
          ? DEFAULT_GEMINI_EMBEDDING_MODEL
          : null),
    chatModel:
      process.env.CHAT_MODEL?.trim() ||
      (provider === 'openai'
        ? DEFAULT_OPENAI_CHAT_MODEL
        : provider === 'gemini'
          ? DEFAULT_GEMINI_CHAT_MODEL
          : null),
    rerankerConfigured: Boolean(process.env.COHERE_API_KEY?.trim()),
    adminConfigured: Boolean(process.env.ADMIN_API_SECRET?.trim()),
  };
}
