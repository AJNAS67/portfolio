import type { RetrievedChunk } from '../../src/lib/rag/types';

/**
 * Optionally reranks hybrid retrieval candidates using Cohere Rerank v2
 * when COHERE_API_KEY is set, gracefully falling back to RRF ordering.
 */
export async function rerankChunks(
  query: string,
  candidates: RetrievedChunk[],
  topN = 6,
): Promise<{ chunks: RetrievedChunk[]; reranked: boolean }> {
  const apiKey = process.env.COHERE_API_KEY?.trim();
  if (!apiKey || candidates.length <= 1) {
    return { chunks: candidates.slice(0, topN), reranked: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch('https://api.cohere.com/v2/rerank', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.COHERE_RERANK_MODEL?.trim() || 'rerank-v3.5',
        query,
        documents: candidates.map(
          (c) =>
            `[${c.metadata?.title || 'Doc'} | ${c.section}] ${c.content}`,
        ),
        top_n: Math.min(topN, candidates.length),
      }),
    });

    if (!res.ok) {
      return { chunks: candidates.slice(0, topN), reranked: false };
    }

    const json = (await res.json()) as {
      results?: Array<{ index: number; relevance_score: number }>;
    };

    if (!json.results || json.results.length === 0) {
      return { chunks: candidates.slice(0, topN), reranked: false };
    }

    const rerankedList = json.results
      .filter((r) => r.index >= 0 && r.index < candidates.length)
      .map((r) => ({
        ...candidates[r.index],
        rerankScore: Number(r.relevance_score.toFixed(4)),
      }));

    return { chunks: rerankedList, reranked: true };
  } catch {
    return { chunks: candidates.slice(0, topN), reranked: false };
  } finally {
    clearTimeout(timer);
  }
}
