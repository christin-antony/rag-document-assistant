import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExtractedPage, TextChunk } from '../interfaces/processing-job.interface';

/**
 * Semantic-boundary recursive text chunker with configurable token size and overlap.
 * Uses a fast ~4 chars/token heuristic (safe across OpenAI & Anthropic tokenizers)
 * while splitting along paragraphs -> lines -> sentences -> words.
 */
@Injectable()
export class TextChunkingService {
  private readonly chunkSizeTokens: number;
  private readonly chunkOverlapTokens: number;

  constructor(private readonly configService: ConfigService) {
    this.chunkSizeTokens = this.configService.get<number>('ai.chunkSizeTokens', 650);
    const configuredOverlap = this.configService.get<number>('ai.chunkOverlapTokens', 80);
    this.chunkOverlapTokens = Math.min(configuredOverlap, Math.floor(this.chunkSizeTokens / 2));
  }

  estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / 4);
  }

  chunkPages(
    pages: ExtractedPage[],
    options?: {
      chunkSizeTokens?: number;
      chunkOverlapTokens?: number;
      documentMetadata?: Record<string, unknown>;
    },
  ): TextChunk[] {
    const maxTokens = options?.chunkSizeTokens ?? this.chunkSizeTokens;
    const overlapTokens = Math.min(
      options?.chunkOverlapTokens ?? this.chunkOverlapTokens,
      Math.floor(maxTokens / 2),
    );
    const maxChars = Math.max(200, maxTokens * 4);
    const overlapChars = Math.max(0, overlapTokens * 4);

    const chunks: TextChunk[] = [];
    let chunkIndex = 0;

    for (const page of pages) {
      const pageChunks = this.splitTextWithOverlap(page.text, maxChars, overlapChars);

      for (const content of pageChunks) {
        const trimmed = content.trim();
        if (!trimmed) continue;

        chunks.push({
          chunkIndex,
          content: trimmed,
          pageNumber: page.pageNumber,
          tokenCount: this.estimateTokens(trimmed),
          metadata: {
            ...(options?.documentMetadata ?? {}),
            charCount: trimmed.length,
            estimatedTokens: this.estimateTokens(trimmed),
            ...(page.pageNumber !== null ? { pageNumber: page.pageNumber } : {}),
          },
        });
        chunkIndex += 1;
      }
    }

    return chunks;
  }

  private splitTextWithOverlap(text: string, maxChars: number, overlapChars: number): string[] {
    const cleaned = text.trim();
    if (!cleaned) return [];
    if (cleaned.length <= maxChars) return [cleaned];

    const units = this.recursiveSplit(cleaned, maxChars, ['\n\n', '\n', '. ', '? ', '! ', ' ']);
    const merged: string[] = [];
    let current = '';

    for (const unit of units) {
      const candidate = current ? `${current}\n${unit}` : unit;

      if (candidate.length <= maxChars) {
        current = candidate;
        continue;
      }

      if (current) {
        merged.push(current.trim());
        const overlap = this.extractTailOverlap(current, overlapChars);
        current = overlap ? `${overlap}\n${unit}` : unit;

        if (current.length > maxChars) {
          merged.push(unit.slice(0, maxChars).trim());
          current = unit.length > maxChars ? unit.slice(maxChars).trim() : '';
        }
      } else {
        merged.push(unit.slice(0, maxChars).trim());
        current = unit.length > maxChars ? unit.slice(maxChars).trim() : '';
      }
    }

    if (current.trim()) {
      merged.push(current.trim());
    }

    return merged;
  }

  private recursiveSplit(text: string, maxChars: number, separators: string[]): string[] {
    if (text.length <= maxChars || separators.length === 0) {
      return this.hardSplit(text, maxChars);
    }

    const [sep, ...rest] = separators;
    const rawParts = text.split(sep);

    if (rawParts.length === 1) {
      return this.recursiveSplit(text, maxChars, rest);
    }

    const result: string[] = [];
    for (let i = 0; i < rawParts.length; i += 1) {
      const suffix = sep.trim().length > 0 && i < rawParts.length - 1 ? sep.trim() : '';
      const part = `${rawParts[i]}${suffix}`.trim();
      if (!part) continue;

      if (part.length <= maxChars) {
        result.push(part);
      } else {
        result.push(...this.recursiveSplit(part, maxChars, rest));
      }
    }

    return result;
  }

  private hardSplit(text: string, maxChars: number): string[] {
    const out: string[] = [];
    for (let i = 0; i < text.length; i += maxChars) {
      const slice = text.slice(i, i + maxChars).trim();
      if (slice) out.push(slice);
    }
    return out;
  }

  private extractTailOverlap(text: string, overlapChars: number): string {
    if (overlapChars <= 0 || text.length <= overlapChars) {
      return overlapChars <= 0 ? '' : text;
    }

    const rawTail = text.slice(-overlapChars);
    const firstSpace = rawTail.indexOf(' ');
    if (firstSpace > 0 && firstSpace < rawTail.length - 1) {
      return rawTail.slice(firstSpace + 1).trim();
    }
    return rawTail.trim();
  }
}
