import { describe, expect, it } from 'vitest';
import {
  buildCitations,
  computeRrfScore,
  fuseHybridCandidates,
  selectTopGroundedChunks,
} from '@/lib/rag/rrf';
import type { RetrievedChunk } from '@/lib/rag/types';

function makeChunk(
  overrides: Partial<RetrievedChunk> & { id: string },
): RetrievedChunk {
  return {
    documentId: 'doc-1',
    content: 'Default content',
    section: 'Experience',
    metadata: {
      source_type: 'resume',
      title: 'Resume 2026',
      token_estimate: 80,
    },
    similarity: 0.75,
    ftsRank: 0.1,
    rrfScore: 0.015,
    ...overrides,
  };
}

describe('RAG hybrid RRF fusion and citations', () => {
  it('boosts candidates appearing in both dense semantic and sparse keyword rankings', () => {
    const fused = fuseHybridCandidates([
      {
        id: 'dense-only',
        documentId: 'doc-1',
        content: 'General software engineering overview',
        section: 'Overview',
        metadata: { source_type: 'bio', title: 'Bio', token_estimate: 50 },
        similarity: 0.85,
        ftsRank: 0,
        denseRank: 1,
        sparseRank: null,
      },
      {
        id: 'hybrid-hit',
        documentId: 'doc-1',
        content: 'Engineered KINFRA AMS using NestJS and SuperTokens',
        section: 'Projects',
        metadata: {
          source_type: 'resume',
          title: 'Resume',
          company_or_project: 'KINFRA AMS',
          token_estimate: 70,
        },
        similarity: 0.79,
        ftsRank: 0.42,
        denseRank: 2,
        sparseRank: 1,
      },
    ]);

    expect(fused[0].id).toBe('hybrid-hit');
    expect(fused[0].rrfScore).toBeGreaterThan(fused[1].rrfScore);
    expect(computeRrfScore(1, null)).toBeCloseTo(0.65 / 61, 6);
  });

  it('filters low-confidence noise and collapses near-duplicate chunks', () => {
    const chunks: RetrievedChunk[] = [
      makeChunk({
        id: 'c1',
        content: 'KINFRA AMS uses NestJS API Gateway and SuperTokens.',
        similarity: 0.82,
      }),
      makeChunk({
        id: 'c2',
        content: 'KINFRA AMS uses NestJS API Gateway and SuperTokens.',
        similarity: 0.8,
      }),
      makeChunk({
        id: 'c3-noise',
        content: 'Unrelated low similarity chunk',
        similarity: 0.12,
        ftsRank: 0,
      }),
      makeChunk({
        id: 'c4-keyword-rescue',
        content: 'Pyogrio and Apache Arrow delivered 28x speedup.',
        similarity: 0.2,
        ftsRank: 0.35,
      }),
    ];

    const selected = selectTopGroundedChunks(chunks, {
      maxChunks: 4,
      minSimilarity: 0.24,
    });

    expect(selected.map((c) => c.id)).toEqual(['c1', 'c4-keyword-rescue']);
  });

  it('deduplicates citations per document + section + entity keeping highest score', () => {
    const citations = buildCitations([
      makeChunk({
        id: 'a',
        documentId: 'doc-1',
        section: 'Projects',
        metadata: {
          source_type: 'portfolio_sync',
          title: 'Portfolio Projects',
          company_or_project: 'IPMS Drishti',
          token_estimate: 90,
        },
        similarity: 0.71,
      }),
      makeChunk({
        id: 'b',
        documentId: 'doc-1',
        section: 'Projects',
        metadata: {
          source_type: 'portfolio_sync',
          title: 'Portfolio Projects',
          company_or_project: 'IPMS Drishti',
          token_estimate: 90,
        },
        similarity: 0.88,
      }),
      makeChunk({
        id: 'c',
        documentId: 'doc-2',
        section: 'Experience',
        metadata: {
          source_type: 'resume',
          title: 'Ajnas CV',
          company_or_project: 'ULTS',
          token_estimate: 100,
        },
        similarity: 0.81,
      }),
    ]);

    expect(citations).toHaveLength(2);
    expect(citations[0].companyOrProject).toBe('IPMS Drishti');
    expect(citations[0].score).toBe(0.88);
    expect(citations[1].companyOrProject).toBe('ULTS');
  });
});
