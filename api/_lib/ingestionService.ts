import { createHash } from 'node:crypto';
import { chunkDocument, cleanExtractedText } from '../../src/lib/rag/chunker';
import { PORTFOLIO_SEED_DOCUMENTS } from '../../src/lib/rag/portfolioData';
import type { RagDocumentRecord, SourceType } from '../../src/lib/rag/types';
import { getServerConfig } from './env';
import { embedTexts } from './providers';
import { saveDocumentWithChunks } from './supabase';

export interface IngestInput {
  title: string;
  sourceType: SourceType;
  rawText: string;
  fileName?: string | null;
  mimeType?: string | null;
  tags?: string[];
  replaceSameTitle?: boolean;
}

export interface IngestResult {
  document: RagDocumentRecord;
  chunksCreated: number;
  deduplicated: boolean;
  estimatedTokens: number;
  latencyMs: number;
}

export async function ingestDocumentText(
  input: IngestInput,
): Promise<IngestResult> {
  const startedAt = Date.now();
  const config = getServerConfig();

  const cleaned = cleanExtractedText(input.rawText);
  if (!cleaned || cleaned.length < 15) {
    throw new Error(
      'No readable text could be extracted from this document. If uploading a scanned PDF, please upload a searchable PDF or paste the text directly.',
    );
  }

  const chunks = chunkDocument(cleaned, {
    title: input.title,
    sourceType: input.sourceType,
    tags: input.tags,
  });

  if (chunks.length === 0) {
    throw new Error('Chunking produced zero valid chunks for this document.');
  }

  const contentHash = createHash('sha256')
    .update(
      `${input.sourceType}::${input.title}::${config.aiProvider}:${config.embeddingModel}::${cleaned}`,
      'utf8',
    )
    .digest('hex');

  const estimatedTokens = chunks.reduce(
    (sum, c) => sum + c.metadata.token_estimate,
    0,
  );

  const embeddings = await embedTexts(
    chunks.map((c) => c.contextualContent),
    'document',
  );

  const { document, deduplicated } = await saveDocumentWithChunks({
    title: input.title,
    sourceType: input.sourceType,
    fileName: input.fileName ?? null,
    mimeType: input.mimeType ?? null,
    contentHash,
    metadata: {
      tags: input.tags ?? [],
      ai_provider: config.aiProvider,
      embedding_model: config.embeddingModel,
      estimated_tokens: estimatedTokens,
    },
    chunks,
    embeddings,
    replaceSameTitle: input.replaceSameTitle ?? true,
  });

  return {
    document,
    chunksCreated: chunks.length,
    deduplicated,
    estimatedTokens,
    latencyMs: Date.now() - startedAt,
  };
}

export async function seedPortfolioDocuments(): Promise<{
  results: IngestResult[];
  totalChunks: number;
  totalLatencyMs: number;
}> {
  const startedAt = Date.now();
  const results: IngestResult[] = [];

  for (const seed of PORTFOLIO_SEED_DOCUMENTS) {
    const res = await ingestDocumentText({
      title: seed.title,
      sourceType: seed.sourceType,
      rawText: seed.content,
      tags: seed.tags,
      replaceSameTitle: true,
    });
    results.push(res);
  }

  const totalChunks = results.reduce((sum, r) => sum + r.chunksCreated, 0);
  return {
    results,
    totalChunks,
    totalLatencyMs: Date.now() - startedAt,
  };
}
