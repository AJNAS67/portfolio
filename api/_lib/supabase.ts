import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ChunkDraft,
  ChunkMetadata,
  RagDocumentRecord,
  RetrievedChunk,
  SourceType,
} from '../../src/lib/rag/types';
import { getServerConfig } from './env';

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

function assertServiceRoleKey(key: string): void {
  if (key.startsWith('sb_publishable_')) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY is set to a publishable key (sb_publishable_...). Replace it with your Supabase secret/service_role key.',
    );
  }

  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as { role?: string };
      if (payload.role && payload.role !== 'service_role') {
        throw new Error(
          `SUPABASE_SERVICE_ROLE_KEY has JWT role "${payload.role}" instead of "service_role". Use the service_role key from Supabase Project Settings -> API.`,
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('SUPABASE_SERVICE_ROLE_KEY')) {
        throw err;
      }
    }
  }
}

export function getSupabaseAdmin(): SupabaseClient {
  const { supabaseUrl, supabaseServiceRoleKey } = getServerConfig();
  assertServiceRoleKey(supabaseServiceRoleKey);
  const signature = `${supabaseUrl}::${supabaseServiceRoleKey.slice(-8)}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedSignature = signature;
  }
  return cachedClient;
}

export async function listDocuments(): Promise<RagDocumentRecord[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('rag_documents')
    .select('*')
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to fetch documents: ${error.message}`);
  }
  return (data ?? []) as RagDocumentRecord[];
}

export async function deleteDocumentById(id: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from('rag_documents').delete().eq('id', id);
  if (error) {
    throw new Error(`Failed to delete document: ${error.message}`);
  }
}

export async function hasAnyReadyDocuments(): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { count, error } = await supabase
    .from('rag_documents')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'ready');

  if (error) {
    throw new Error(`Failed to verify knowledge base status: ${error.message}`);
  }
  return (count ?? 0) > 0;
}

export interface SaveDocumentInput {
  title: string;
  sourceType: SourceType;
  fileName?: string | null;
  mimeType?: string | null;
  contentHash: string;
  metadata: Record<string, unknown>;
  chunks: ChunkDraft[];
  embeddings: number[][];
  replaceSameTitle?: boolean;
}

export async function saveDocumentWithChunks(
  input: SaveDocumentInput,
): Promise<{ document: RagDocumentRecord; deduplicated: boolean }> {
  const supabase = getSupabaseAdmin();

  // Idempotency check: skip re-indexing if identical content hash is already ready
  const { data: existingByHash, error: hashErr } = await supabase
    .from('rag_documents')
    .select('*')
    .eq('content_hash', input.contentHash)
    .maybeSingle();

  if (hashErr) {
    throw new Error(`Failed to check document hash: ${hashErr.message}`);
  }

  if (existingByHash && existingByHash.status === 'ready') {
    return {
      document: existingByHash as RagDocumentRecord,
      deduplicated: true,
    };
  }

  // Remove stale failed/processing doc with same hash if present
  if (existingByHash) {
    await supabase.from('rag_documents').delete().eq('id', existingByHash.id);
  }

  // Insert new document as 'processing' first (zero-downtime atomic swap)
  const { data: insertedDoc, error: docInsertErr } = await supabase
    .from('rag_documents')
    .insert({
      title: input.title,
      source_type: input.sourceType,
      file_name: input.fileName ?? null,
      mime_type: input.mimeType ?? null,
      content_hash: input.contentHash,
      chunk_count: input.chunks.length,
      status: 'processing',
      metadata: input.metadata,
    })
    .select('*')
    .single();

  if (docInsertErr || !insertedDoc) {
    throw new Error(
      `Failed to create rag_documents record: ${docInsertErr?.message || 'unknown error'}`,
    );
  }

  const docId = insertedDoc.id as string;

  try {
    const chunkRows = input.chunks.map((chunk, idx) => ({
      document_id: docId,
      chunk_index: chunk.chunkIndex,
      content: chunk.content,
      contextual_content: chunk.contextualContent,
      section: chunk.section,
      metadata: chunk.metadata,
      embedding: `[${input.embeddings[idx].join(',')}]`,
    }));

    // Insert chunks in batches to stay well within payload limits
    const batchSize = 50;
    for (let i = 0; i < chunkRows.length; i += batchSize) {
      const batch = chunkRows.slice(i, i + batchSize);
      const { error: chunkErr } = await supabase.from('rag_chunks').insert(batch);
      if (chunkErr) {
        throw new Error(`Failed to insert rag_chunks: ${chunkErr.message}`);
      }
    }

    const { data: readyDoc, error: readyErr } = await supabase
      .from('rag_documents')
      .update({ status: 'ready', chunk_count: input.chunks.length })
      .eq('id', docId)
      .select('*')
      .single();

    if (readyErr || !readyDoc) {
      throw new Error(
        `Failed to mark document ready: ${readyErr?.message || 'unknown error'}`,
      );
    }

    // Remove older versions with the same title + source_type after new doc is ready
    if (input.replaceSameTitle !== false) {
      await supabase
        .from('rag_documents')
        .delete()
        .eq('title', input.title)
        .eq('source_type', input.sourceType)
        .neq('id', docId);
    }

    return {
      document: readyDoc as RagDocumentRecord,
      deduplicated: false,
    };
  } catch (err) {
    await supabase.from('rag_documents').delete().eq('id', docId);
    throw err;
  }
}

interface RawMatchRow {
  id: string;
  document_id: string;
  content: string;
  section: string;
  metadata: ChunkMetadata;
  similarity: number;
  fts_rank: number;
  rrf_score: number;
}

export async function matchPortfolioChunks(params: {
  queryText: string;
  queryEmbedding: number[];
  matchCount?: number;
  filterSourceType?: SourceType | null;
  semanticWeight?: number;
  keywordWeight?: number;
  minSimilarity?: number;
}): Promise<RetrievedChunk[]> {
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase.rpc('match_portfolio_chunks', {
    query_text: params.queryText,
    query_embedding: `[${params.queryEmbedding.join(',')}]`,
    match_count: params.matchCount ?? 15,
    filter_source_type: params.filterSourceType ?? null,
    semantic_weight: params.semanticWeight ?? 0.65,
    keyword_weight: params.keywordWeight ?? 0.35,
    min_similarity: params.minSimilarity ?? 0.22,
  });

  if (error) {
    throw new Error(`Hybrid vector search failed: ${error.message}`);
  }

  return ((data ?? []) as RawMatchRow[]).map((row) => ({
    id: row.id,
    documentId: row.document_id,
    content: row.content,
    section: row.section,
    metadata: row.metadata,
    similarity: Number(row.similarity ?? 0),
    ftsRank: Number(row.fts_rank ?? 0),
    rrfScore: Number(row.rrf_score ?? 0),
  }));
}
