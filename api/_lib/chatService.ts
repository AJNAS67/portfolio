import {
  buildFallbackAnswer,
  buildGroundedSystemPrompt,
  buildQueryRewritePrompt,
  hasPromptInjectionSignals,
} from '../../src/lib/rag/prompt';
import { buildCitations, selectTopGroundedChunks } from '../../src/lib/rag/rrf';
import type {
  ChatMessage,
  Citation,
  RetrievedChunk,
  SourceType,
} from '../../src/lib/rag/types';
import { completeText, embedTexts, streamChatCompletion } from './providers';
import { rerankChunks } from './reranker';
import { hasAnyReadyDocuments, matchPortfolioChunks } from './supabase';

export interface RetrievalPipelineResult {
  standaloneQuery: string;
  candidates: RetrievedChunk[];
  selectedChunks: RetrievedChunk[];
  citations: Citation[];
  reranked: boolean;
}

export async function retrieveForQuery(
  messages: ChatMessage[],
  options?: { filterSourceType?: SourceType | null },
): Promise<RetrievalPipelineResult> {
  const latestUserMessage = [...messages]
    .reverse()
    .find((m) => m.role === 'user')?.content;

  if (!latestUserMessage) {
    throw new Error('No user message provided.');
  }

  let standaloneQuery = latestUserMessage.trim();

  // Rewrite follow-ups into self-contained retrieval queries when history exists
  if (messages.length > 1) {
    try {
      const rewritePrompt = buildQueryRewritePrompt(
        messages.slice(0, -1),
        standaloneQuery,
      );
      const rewritten = await completeText(
        rewritePrompt.system,
        rewritePrompt.user,
        { temperature: 0.0, maxTokens: 90 },
      );
      if (rewritten && rewritten.length >= 3 && rewritten.length <= 240) {
        standaloneQuery = rewritten.replace(/^["']|["']$/g, '').trim();
      }
    } catch {
      // Fallback cleanly to original user message if rewrite fails
    }
  }

  const [queryEmbedding] = await embedTexts([standaloneQuery], 'query');

  const candidates = await matchPortfolioChunks({
    queryText: standaloneQuery,
    queryEmbedding,
    matchCount: 15,
    filterSourceType: options?.filterSourceType ?? null,
    semanticWeight: 0.65,
    keywordWeight: 0.35,
    minSimilarity: 0.22,
  });

  const { chunks: rerankedCandidates, reranked } = await rerankChunks(
    standaloneQuery,
    candidates,
    6,
  );

  const selectedChunks = selectTopGroundedChunks(rerankedCandidates, {
    maxChunks: 5,
    minSimilarity: 0.24,
    minRerankScore: 0.15,
  });

  const citations = buildCitations(selectedChunks);

  return {
    standaloneQuery,
    candidates: rerankedCandidates,
    selectedChunks,
    citations,
    reranked,
  };
}

export async function runChatRagStream(params: {
  messages: ChatMessage[];
  onSources: (sources: Citation[], standaloneQuery: string) => void;
  onToken: (token: string) => void;
  onDone: (fallback: boolean) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const latestUserMessage = [...params.messages]
    .reverse()
    .find((m) => m.role === 'user')?.content || '';

  // Immediate safe refusal on overt prompt-injection / secret-extraction probes
  if (hasPromptInjectionSignals(latestUserMessage)) {
    params.onSources([], latestUserMessage);
    params.onToken(
      "I'm **Ask AJ**, Muhammed Ajnas KP's portfolio assistant. I can only answer questions about his software engineering experience, projects, skills, and education.",
    );
    params.onDone(true);
    return;
  }

  const retrieval = await retrieveForQuery(params.messages);
  params.onSources(retrieval.citations, retrieval.standaloneQuery);

  if (retrieval.selectedChunks.length === 0) {
    const hasDocs = await hasAnyReadyDocuments();
    const fallbackText = buildFallbackAnswer(hasDocs ? 'no_results' : 'empty_kb');
    params.onToken(fallbackText);
    params.onDone(true);
    return;
  }

  const systemPrompt = buildGroundedSystemPrompt(retrieval.selectedChunks);
  const recentWindow = params.messages.slice(-8);

  await streamChatCompletion(
    systemPrompt,
    recentWindow,
    params.onToken,
    params.signal,
  );

  params.onDone(false);
}
