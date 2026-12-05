import type { Citation, RetrievedChunk } from './types';

export interface HybridCandidateInput {
  id: string;
  documentId: string;
  content: string;
  section: string;
  metadata: RetrievedChunk['metadata'];
  similarity: number;
  ftsRank: number;
  denseRank: number | null;
  sparseRank: number | null;
}

/**
 * Computes Reciprocal Rank Fusion (RRF) score combining dense semantic rank
 * and sparse full-text rank.
 */
export function computeRrfScore(
  denseRank: number | null,
  sparseRank: number | null,
  semanticWeight = 0.65,
  keywordWeight = 0.35,
  k = 60,
): number {
  const denseTerm =
    denseRank !== null && denseRank > 0
      ? semanticWeight / (k + denseRank)
      : 0;
  const sparseTerm =
    sparseRank !== null && sparseRank > 0
      ? keywordWeight / (k + sparseRank)
      : 0;
  return Number((denseTerm + sparseTerm).toFixed(8));
}

/**
 * Fuses dense semantic and sparse keyword ranked lists via Reciprocal Rank Fusion.
 */
export function fuseHybridCandidates(
  candidates: HybridCandidateInput[],
  semanticWeight = 0.65,
  keywordWeight = 0.35,
  k = 60,
): RetrievedChunk[] {
  return candidates
    .map((item) => ({
      id: item.id,
      documentId: item.documentId,
      content: item.content,
      section: item.section,
      metadata: item.metadata,
      similarity: item.similarity,
      ftsRank: item.ftsRank,
      rrfScore: computeRrfScore(
        item.denseRank,
        item.sparseRank,
        semanticWeight,
        keywordWeight,
        k,
      ),
    }))
    .sort((a, b) => b.rrfScore - a.rrfScore || b.similarity - a.similarity);
}

/**
 * Filters low-confidence hits and deduplicates near-identical chunks while
 * preserving top-ranked ordering.
 */
export function selectTopGroundedChunks(
  chunks: RetrievedChunk[],
  options?: {
    maxChunks?: number;
    minSimilarity?: number;
    minRerankScore?: number;
  },
): RetrievedChunk[] {
  const maxChunks = options?.maxChunks ?? 5;
  const minSimilarity = options?.minSimilarity ?? 0.24;
  const minRerankScore = options?.minRerankScore ?? 0.15;

  const seenFingerprints = new Set<string>();
  const selected: RetrievedChunk[] = [];

  for (const chunk of chunks) {
    const passesThreshold =
      chunk.rerankScore !== undefined
        ? chunk.rerankScore >= minRerankScore || chunk.ftsRank > 0
        : chunk.similarity >= minSimilarity || chunk.ftsRank > 0;

    if (!passesThreshold) continue;

    const fingerprint = chunk.content
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 140);
    if (seenFingerprints.has(fingerprint)) continue;

    seenFingerprints.add(fingerprint);
    selected.push(chunk);

    if (selected.length >= maxChunks) break;
  }

  return selected;
}

/**
 * Collapses chunk hits into clean source citations for the UI.
 */
export function buildCitations(chunks: RetrievedChunk[]): Citation[] {
  const map = new Map<string, Citation>();

  for (const chunk of chunks) {
    const title = chunk.metadata?.title || 'Portfolio Knowledge Base';
    const sourceType = chunk.metadata?.source_type || 'portfolio_sync';
    const section = chunk.section || 'General';
    const companyOrProject = chunk.metadata?.company_or_project;
    const score = chunk.rerankScore ?? chunk.similarity ?? chunk.rrfScore;

    const key = `${chunk.documentId}::${section}::${companyOrProject ?? ''}`;
    const existing = map.get(key);

    if (!existing || score > existing.score) {
      map.set(key, {
        documentId: chunk.documentId,
        title,
        sourceType,
        section,
        ...(companyOrProject ? { companyOrProject } : {}),
        score: Number(score.toFixed(4)),
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.score - a.score);
}
