import type { ChunkDraft, SourceType } from './types';

export interface ChunkerOptions {
  title: string;
  sourceType: SourceType;
  tags?: string[];
  targetTokens?: number;
  maxTokens?: number;
  minMergeTokens?: number;
  overlapRatio?: number;
}

interface StructuralBlock {
  section: string;
  companyOrProject?: string;
  dateRange?: string;
  text: string;
}

const KNOWN_SECTION_HEADERS = new Set([
  'SUMMARY',
  'PROFESSIONAL SUMMARY',
  'EXECUTIVE SUMMARY',
  'OBJECTIVE',
  'PROFILE',
  'ABOUT',
  'ABOUT ME',
  'EXPERIENCE',
  'WORK EXPERIENCE',
  'PROFESSIONAL EXPERIENCE',
  'EMPLOYMENT',
  'CAREER HISTORY',
  'PROJECTS',
  'KEY PROJECTS',
  'FEATURED PROJECTS',
  'SKILLS',
  'TECHNICAL SKILLS',
  'CORE COMPETENCIES',
  'TECHNOLOGIES',
  'EDUCATION',
  'ACADEMIC BACKGROUND',
  'CERTIFICATIONS',
  'LICENSES & CERTIFICATIONS',
  'ACHIEVEMENTS',
  'AWARDS',
  'PUBLICATIONS',
  'LANGUAGES',
  'CONTACT',
  'FAQ',
]);

const DATE_RANGE_REGEX =
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?\s*(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:Present|Current|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?\s*(?:19|20)\d{2})\b/i;

function stripControlCharacters(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isAllowedWhitespace = code === 9 || code === 10 || code === 13;
    const isControl = (code < 32 && !isAllowedWhitespace) || code === 127;
    if (!isControl) {
      out += text[i];
    }
  }
  return out;
}

/**
 * Normalizes raw extracted text (PDF, DOCX, Markdown, TXT) while preserving
 * structural headings and bullet indentation.
 */
export function cleanExtractedText(raw: string): string {
  if (!raw) return '';

  return stripControlCharacters(raw)
    .replace(/\r\n?/g, '\n')
    // Heal PDF word-wrap hyphenation across line breaks (e.g. "micro-\nservices" -> "microservices")
    .replace(/([A-Za-z])-\n([A-Za-z])/g, '$1$2')
    // Normalize common unicode bullet characters to markdown dashes
    .replace(/^[\t ]*[•▪◦●‣∙❖➤➢]\s*/gm, '- ')
    // Strip standalone page number footers like "Page 1 of 2" or "1 / 2"
    .replace(/^[\t ]*(?:Page\s+\d+(?:\s+of\s+\d+)?|\d+\s*\/\s*\d+)[\t ]*$/gim, '')
    // Collapse horizontal whitespace runs within each line
    .split('\n')
    .map((line) => line.replace(/[\t ]+/g, ' ').trimEnd())
    .join('\n')
    // Collapse excessive blank lines
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Estimates LLM tokens conservatively for mixed prose + technical terms.
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const charBased = Math.ceil(trimmed.length / 4);
  const wordCount = trimmed.split(/\s+/).length;
  const wordBased = Math.ceil(wordCount * 1.25);
  return Math.max(charBased, wordBased);
}

function normalizeSectionTitle(rawHeader: string): string {
  return rawHeader
    .replace(/^#{1,6}\s*/, '')
    .replace(/:+$/, '')
    .trim();
}

function isResumeSectionHeading(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 70) return false;
  if (/^#{1,2}\s+\S+/.test(trimmed)) return true;
  if (/^#{3,6}\s+/.test(trimmed)) return false;

  const cleaned = trimmed.replace(/:$/, '').trim();
  if (KNOWN_SECTION_HEADERS.has(cleaned.toUpperCase())) return true;

  // All-caps short standalone heading (e.g. "CORE ENGINEERING SKILLS")
  if (
    /^[A-Z][A-Z0-9\s&/,-]{2,45}$/.test(cleaned) &&
    !/\d{4}/.test(cleaned) &&
    cleaned.split(/\s+/).length <= 6
  ) {
    return true;
  }

  return false;
}

function detectEntityHeader(
  line: string,
  currentSection: string,
): { entity?: string; dateRange?: string } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('- ') || trimmed.startsWith('* ')) return null;

  // Sub-headings like "### KINFRA AMS" or "#### Experience"
  const subHeadingMatch = trimmed.match(/^#{3,4}\s+(.+)$/);
  if (subHeadingMatch) {
    const title = subHeadingMatch[1].trim();
    const dateMatch = title.match(DATE_RANGE_REGEX);
    const entityClean = title
      .replace(DATE_RANGE_REGEX, '')
      .replace(/\(\s*\)/g, '')
      .replace(/[|•·—–-]+\s*$/, '')
      .trim();
    return {
      entity: entityClean || title,
      dateRange: dateMatch?.[0]?.trim(),
    };
  }

  const sectionUpper = currentSection.toUpperCase();
  const isEntitySection =
    sectionUpper.includes('EXPERIENCE') ||
    sectionUpper.includes('PROJECT') ||
    sectionUpper.includes('EMPLOYMENT') ||
    sectionUpper.includes('EDUCATION');

  if (!isEntitySection) return null;

  const dateMatch = trimmed.match(DATE_RANGE_REGEX);
  if (dateMatch && trimmed.length <= 120) {
    const cleanedEntity = trimmed
      .replace(dateMatch[0], '')
      .replace(/[|•·()[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      entity: cleanedEntity || trimmed,
      dateRange: dateMatch[0].trim(),
    };
  }

  // Role @ Company or Company — Role style line
  if (
    trimmed.length <= 100 &&
    !trimmed.endsWith('.') &&
    (/\s+(?:at|@)\s+/i.test(trimmed) || /\s+[—–|]\s+/.test(trimmed))
  ) {
    return { entity: trimmed };
  }

  return null;
}

/**
 * Splits cleaned text into structural blocks preserving section and entity headers.
 */
function parseStructuralBlocks(text: string): StructuralBlock[] {
  const lines = text.split('\n');
  const blocks: StructuralBlock[] = [];

  let currentSection = 'Overview';
  let currentEntity: string | undefined;
  let currentDateRange: string | undefined;
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (joined) {
      blocks.push({
        section: currentSection,
        companyOrProject: currentEntity,
        dateRange: currentDateRange,
        text: joined,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (/^#{1,2}\s+\S+/.test(trimmed) || isResumeSectionHeading(trimmed)) {
      flush();
      currentSection = normalizeSectionTitle(trimmed) || 'Overview';
      currentEntity = undefined;
      currentDateRange = undefined;
      continue;
    }

    const entityHeader = detectEntityHeader(trimmed, currentSection);
    if (entityHeader) {
      flush();
      currentEntity = entityHeader.entity;
      currentDateRange = entityHeader.dateRange;
      buffer.push(trimmed);
      continue;
    }

    buffer.push(line);
  }

  flush();
  return blocks;
}

function splitBySeparators(text: string, maxTokens: number): string[] {
  if (estimateTokens(text) <= maxTokens) return [text.trim()];

  // 1. Paragraphs
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length > 1) {
    return paragraphs.flatMap((p) =>
      estimateTokens(p) <= maxTokens ? [p] : splitBySeparatorsKeepLines(p, maxTokens),
    );
  }

  return splitBySeparatorsKeepLines(text, maxTokens);
}

function splitBySeparatorsKeepLines(text: string, maxTokens: number): string[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1) {
    return lines.flatMap((line) =>
      estimateTokens(line) <= maxTokens ? [line] : splitBySentences(line, maxTokens),
    );
  }
  return splitBySentences(text, maxTokens);
}

function splitBySentences(text: string, maxTokens: number): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length > 1) {
    return sentences.flatMap((s) =>
      estimateTokens(s) <= maxTokens ? [s] : splitByWords(s, maxTokens),
    );
  }

  return splitByWords(text, maxTokens);
}

function splitByWords(text: string, maxTokens: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const pieces: string[] = [];
  let current: string[] = [];

  for (const word of words) {
    const candidate = [...current, word].join(' ');
    if (current.length > 0 && estimateTokens(candidate) > maxTokens) {
      pieces.push(current.join(' '));
      current = [word];
    } else {
      current.push(word);
    }
  }
  if (current.length > 0) {
    pieces.push(current.join(' '));
  }
  return pieces;
}

function buildContextualHeader(
  options: ChunkerOptions,
  block: StructuralBlock,
): string {
  const parts = [
    `Source: ${options.title}`,
    `Category: ${options.sourceType}`,
    `Section: ${block.section}`,
  ];
  if (block.companyOrProject) {
    parts.push(`Entity: ${block.companyOrProject}`);
  }
  if (block.dateRange) {
    parts.push(`Period: ${block.dateRange}`);
  }
  if (options.tags && options.tags.length > 0) {
    parts.push(`Tags: ${options.tags.join(', ')}`);
  }
  return `[${parts.join(' | ')}]`;
}

/**
 * Structure-aware recursive chunker with contextual header enrichment and
 * bounded overlap (~15%) for oversized blocks.
 */
export function chunkDocument(
  rawText: string,
  options: ChunkerOptions,
): ChunkDraft[] {
  const cleaned = cleanExtractedText(rawText);
  if (!cleaned) return [];

  const targetTokens = options.targetTokens ?? 420;
  const maxTokens = options.maxTokens ?? 500;
  const minMergeTokens = options.minMergeTokens ?? 120;
  const overlapRatio = options.overlapRatio ?? 0.15;
  const overlapTokens = Math.max(20, Math.round(maxTokens * overlapRatio));

  const rawBlocks = parseStructuralBlocks(cleaned);
  if (rawBlocks.length === 0) return [];

  // Merge tiny sibling blocks that share the exact same section and entity (or lack entity)
  const blocks: StructuralBlock[] = [];
  for (const block of rawBlocks) {
    const prev = blocks[blocks.length - 1];
    if (
      prev &&
      prev.section === block.section &&
      prev.companyOrProject === block.companyOrProject &&
      estimateTokens(prev.text) < minMergeTokens &&
      estimateTokens(`${prev.text}\n\n${block.text}`) <= targetTokens
    ) {
      prev.text = `${prev.text}\n\n${block.text}`;
      if (!prev.dateRange && block.dateRange) prev.dateRange = block.dateRange;
    } else {
      blocks.push({ ...block });
    }
  }

  const drafts: ChunkDraft[] = [];

  for (const block of blocks) {
    const blockTokens = estimateTokens(block.text);

    if (blockTokens <= maxTokens) {
      const header = buildContextualHeader(options, block);
      drafts.push({
        chunkIndex: drafts.length,
        content: block.text,
        contextualContent: `${header}\n${block.text}`,
        section: block.section,
        metadata: {
          source_type: options.sourceType,
          title: options.title,
          ...(block.companyOrProject ? { company_or_project: block.companyOrProject } : {}),
          ...(block.dateRange ? { date_range: block.dateRange } : {}),
          ...(options.tags?.length ? { tags: options.tags } : {}),
          token_estimate: blockTokens,
        },
      });
      continue;
    }

    // Split oversized structural block cleanly and apply bounded overlap
    const units = splitBySeparators(block.text, targetTokens);
    let currentUnits: string[] = [];

    const emitChunk = (chunkUnits: string[]) => {
      const content = chunkUnits.join('\n').trim();
      if (!content) return;
      const header = buildContextualHeader(options, block);
      drafts.push({
        chunkIndex: drafts.length,
        content,
        contextualContent: `${header}\n${content}`,
        section: block.section,
        metadata: {
          source_type: options.sourceType,
          title: options.title,
          ...(block.companyOrProject ? { company_or_project: block.companyOrProject } : {}),
          ...(block.dateRange ? { date_range: block.dateRange } : {}),
          ...(options.tags?.length ? { tags: options.tags } : {}),
          token_estimate: estimateTokens(content),
        },
      });
    };

    for (const unit of units) {
      const candidate = [...currentUnits, unit].join('\n');
      if (currentUnits.length > 0 && estimateTokens(candidate) > maxTokens) {
        emitChunk(currentUnits);

        // Retain trailing units up to overlapTokens (~15%) for continuity
        const overlapUnits: string[] = [];
        let overlapCount = 0;
        for (let i = currentUnits.length - 1; i >= 0; i--) {
          const unitToks = estimateTokens(currentUnits[i]);
          if (overlapCount + unitToks > overlapTokens && overlapUnits.length > 0) {
            break;
          }
          if (overlapCount + unitToks <= overlapTokens) {
            overlapUnits.unshift(currentUnits[i]);
            overlapCount += unitToks;
          } else {
            break;
          }
        }
        currentUnits = [...overlapUnits, unit];
      } else {
        currentUnits.push(unit);
      }
    }

    if (currentUnits.length > 0) {
      emitChunk(currentUnits);
    }
  }

  return drafts;
}
