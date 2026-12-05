-- Enable pgvector extension for dense vector similarity search
CREATE EXTENSION IF NOT EXISTS vector;

-- Ensure pgcrypto is available for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Documents Registry Table
CREATE TABLE IF NOT EXISTS public.rag_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('resume', 'bio', 'project_note', 'faq', 'portfolio_sync')),
  file_name text,
  mime_type text,
  content_hash text NOT NULL UNIQUE,
  chunk_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rag_documents_source_type ON public.rag_documents (source_type);
CREATE INDEX IF NOT EXISTS idx_rag_documents_status ON public.rag_documents (status);
CREATE INDEX IF NOT EXISTS idx_rag_documents_updated_at ON public.rag_documents (updated_at DESC);

-- Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION public.set_rag_documents_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rag_documents_updated_at ON public.rag_documents;
CREATE TRIGGER trg_rag_documents_updated_at
  BEFORE UPDATE ON public.rag_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_rag_documents_updated_at();

-- 2. Chunks & Embeddings Table (1536 dimensions for OpenAI text-embedding-3-small & Gemini MRL 1536d)
CREATE TABLE IF NOT EXISTS public.rag_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.rag_documents(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  contextual_content text NOT NULL,
  section text NOT NULL DEFAULT 'General',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(1536) NOT NULL,
  fts tsvector GENERATED ALWAYS AS (to_tsvector('english', contextual_content)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_rag_chunks_doc_idx UNIQUE (document_id, chunk_index)
);

-- Indexes for fast HNSW semantic retrieval, GIN full-text search, and relational lookups
CREATE INDEX IF NOT EXISTS idx_rag_chunks_embedding_hnsw
  ON public.rag_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_fts_gin
  ON public.rag_chunks
  USING gin (fts);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_document_id
  ON public.rag_chunks (document_id);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_section
  ON public.rag_chunks (section);

-- Lock down direct public/anon browser access; backend uses service_role key
ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rag_chunks ENABLE ROW LEVEL SECURITY;

-- 3. Hybrid Search RPC combining Dense Cosine Vector Search + Sparse FTS via Reciprocal Rank Fusion (RRF)
CREATE OR REPLACE FUNCTION public.match_portfolio_chunks(
  query_text text,
  query_embedding vector(1536),
  match_count integer DEFAULT 6,
  filter_source_type text DEFAULT NULL,
  semantic_weight double precision DEFAULT 0.65,
  keyword_weight double precision DEFAULT 0.35,
  min_similarity double precision DEFAULT 0.25
)
RETURNS TABLE (
  id uuid,
  document_id uuid,
  content text,
  section text,
  metadata jsonb,
  similarity double precision,
  fts_rank double precision,
  rrf_score double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH parsed_query AS (
    SELECT websearch_to_tsquery('english', coalesce(nullif(btrim(query_text), ''), '')) AS tsq
  ),
  ready_chunks AS (
    SELECT
      c.id,
      c.document_id,
      c.content,
      c.section,
      c.metadata,
      c.embedding,
      c.fts
    FROM public.rag_chunks c
    INNER JOIN public.rag_documents d ON d.id = c.document_id
    WHERE d.status = 'ready'
      AND (filter_source_type IS NULL OR d.source_type = filter_source_type)
  ),
  dense_candidates AS (
    SELECT
      rc.id,
      (1.0 - (rc.embedding <=> query_embedding))::double precision AS dense_similarity,
      row_number() OVER (ORDER BY rc.embedding <=> query_embedding ASC) AS dense_rank
    FROM ready_chunks rc
    WHERE (1.0 - (rc.embedding <=> query_embedding)) >= min_similarity
    ORDER BY rc.embedding <=> query_embedding ASC
    LIMIT greatest(match_count * 4, 24)
  ),
  sparse_candidates AS (
    SELECT
      rc.id,
      ts_rank_cd(rc.fts, pq.tsq)::double precision AS lexical_score,
      row_number() OVER (ORDER BY ts_rank_cd(rc.fts, pq.tsq) DESC) AS sparse_rank
    FROM ready_chunks rc
    CROSS JOIN parsed_query pq
    WHERE pq.tsq <> ''::tsquery
      AND rc.fts @@ pq.tsq
    ORDER BY lexical_score DESC
    LIMIT greatest(match_count * 4, 24)
  ),
  fused AS (
    SELECT
      coalesce(d.id, s.id) AS chunk_id,
      d.dense_rank,
      s.sparse_rank,
      coalesce(s.lexical_score, 0.0)::double precision AS fts_rank_val,
      (
        CASE
          WHEN d.dense_rank IS NOT NULL THEN semantic_weight / (60.0 + d.dense_rank::double precision)
          ELSE 0.0
        END
        +
        CASE
          WHEN s.sparse_rank IS NOT NULL THEN keyword_weight / (60.0 + s.sparse_rank::double precision)
          ELSE 0.0
        END
      )::double precision AS rrf_score
    FROM dense_candidates d
    FULL OUTER JOIN sparse_candidates s ON d.id = s.id
  )
  SELECT
    rc.id,
    rc.document_id,
    rc.content,
    rc.section,
    rc.metadata,
    (1.0 - (rc.embedding <=> query_embedding))::double precision AS similarity,
    f.fts_rank_val AS fts_rank,
    f.rrf_score
  FROM fused f
  INNER JOIN ready_chunks rc ON rc.id = f.chunk_id
  WHERE (1.0 - (rc.embedding <=> query_embedding)) >= min_similarity
     OR f.fts_rank_val > 0.0
  ORDER BY f.rrf_score DESC, similarity DESC
  LIMIT match_count;
$$;

-- 4. Explicit Data API Privileges (required on Supabase projects where public tables do not auto-grant to service_role)
GRANT USAGE ON SCHEMA public TO service_role;

REVOKE ALL ON TABLE public.rag_documents FROM anon, authenticated;
REVOKE ALL ON TABLE public.rag_chunks FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rag_documents TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rag_chunks TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

REVOKE ALL ON FUNCTION public.match_portfolio_chunks(text, vector, integer, text, double precision, double precision, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_portfolio_chunks(text, vector, integer, text, double precision, double precision, double precision) TO service_role;

