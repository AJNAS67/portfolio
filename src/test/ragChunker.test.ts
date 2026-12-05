import { describe, expect, it } from 'vitest';
import {
  chunkDocument,
  cleanExtractedText,
  estimateTokens,
} from '@/lib/rag/chunker';

describe('RAG text cleaner & structure-aware chunker', () => {
  it('cleans PDF hyphenation, unicode bullets, and page numbers', () => {
    const raw = [
      'EXPERIENCE\r\n',
      '• Engineered micro-\nservices with NestJS.',
      '▪ Reduced spatial inges-\ntion latency by 28x.',
      'Page 1 of 2',
      '1 / 2',
    ].join('\n');

    const cleaned = cleanExtractedText(raw);
    expect(cleaned).toContain('- Engineered microservices with NestJS.');
    expect(cleaned).toContain('- Reduced spatial ingestion latency by 28x.');
    expect(cleaned).not.toContain('Page 1 of 2');
    expect(cleaned).not.toContain('1 / 2');
  });

  it('returns empty array for blank or whitespace-only documents', () => {
    expect(chunkDocument('', { title: 'Empty', sourceType: 'resume' })).toEqual(
      [],
    );
    expect(
      chunkDocument('   \n\n\t  ', { title: 'Blank', sourceType: 'bio' }),
    ).toEqual([]);
  });

  it('preserves sections, job entities, date ranges, and contextual headers', () => {
    const sampleResume = `# EXPERIENCE

### UL Technology Solutions Pvt Ltd (ULTS) — Software Engineer (Mar 2025 – Present)
- Built the KINFRA Asset Management System with React, TypeScript, and NestJS.
- Integrated K-SWIFT SSO and SuperTokens 5-tier RBAC across 6 microservices.

# PROJECTS

### IPMS Drishti — GIS Quality Control
- Reduced spatial ingestion from 7+ minutes to 16 seconds (~28x speedup) for 18,000+ cadastral records using Pyogrio and Apache Arrow.`;

    const chunks = chunkDocument(sampleResume, {
      title: 'Ajnas Resume 2026',
      sourceType: 'resume',
      tags: ['fullstack', 'gis'],
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);

    const expChunk = chunks.find((c) => c.section === 'EXPERIENCE');
    expect(expChunk).toBeDefined();
    expect(expChunk?.metadata.company_or_project).toContain('ULTS');
    expect(expChunk?.metadata.date_range).toContain('Mar 2025');
    expect(expChunk?.contextualContent).toContain(
      '[Source: Ajnas Resume 2026 | Category: resume | Section: EXPERIENCE',
    );
    expect(expChunk?.contextualContent).toContain('Tags: fullstack, gis');

    const projectChunk = chunks.find((c) => c.section === 'PROJECTS');
    expect(projectChunk).toBeDefined();
    expect(projectChunk?.metadata.company_or_project).toContain('IPMS Drishti');
  });

  it('splits oversized sections within maxTokens while keeping overlap continuity', () => {
    const bullets = Array.from({ length: 40 }, (_, i) => {
      return `- Accomplishment ${i + 1}: Architected distributed enterprise microservice workflows using TypeScript, NestJS, FastAPI, PostgreSQL, Redis, and Docker with strict schema validation.`;
    }).join('\n');

    const doc = `# EXPERIENCE\n\n### Enterprise Systems (2022 – 2026)\n${bullets}`;

    const chunks = chunkDocument(doc, {
      title: 'Long Resume',
      sourceType: 'resume',
      targetTokens: 250,
      maxTokens: 320,
      overlapRatio: 0.15,
    });

    expect(chunks.length).toBeGreaterThan(2);

    for (const chunk of chunks) {
      expect(estimateTokens(chunk.content)).toBeLessThanOrEqual(340);
      expect(chunk.contextualContent).toContain('Section: EXPERIENCE');
    }

    // Verify overlap: the start of chunk[1] shares at least one line from end of chunk[0]
    const firstLines = chunks[0].content.split('\n');
    const lastLineOfFirst = firstLines[firstLines.length - 1];
    expect(chunks[1].content).toContain(lastLineOfFirst);
  });
});
