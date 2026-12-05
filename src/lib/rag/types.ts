export type SourceType =
  | 'resume'
  | 'bio'
  | 'project_note'
  | 'faq'
  | 'portfolio_sync';

export type DocumentStatus = 'processing' | 'ready' | 'failed';

export interface ChunkMetadata {
  source_type: SourceType;
  title: string;
  company_or_project?: string;
  tags?: string[];
  date_range?: string;
  token_estimate: number;
}

export interface ChunkDraft {
  chunkIndex: number;
  content: string;
  contextualContent: string;
  section: string;
  metadata: ChunkMetadata;
}

export interface RetrievedChunk {
  id: string;
  documentId: string;
  content: string;
  section: string;
  metadata: ChunkMetadata;
  similarity: number;
  ftsRank: number;
  rrfScore: number;
  rerankScore?: number;
}

export interface Citation {
  documentId: string;
  title: string;
  sourceType: SourceType;
  section: string;
  companyOrProject?: string;
  score: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface RagDocumentRecord {
  id: string;
  title: string;
  source_type: SourceType;
  file_name: string | null;
  mime_type: string | null;
  content_hash: string;
  chunk_count: number;
  status: DocumentStatus;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export type SseEvent =
  | { type: 'sources'; sources: Citation[]; standaloneQuery?: string }
  | { type: 'token'; token: string }
  | { type: 'done'; fallback?: boolean }
  | { type: 'error'; message: string };
