import { ConfigService } from '@nestjs/config';
import { TextChunkingService } from './text-chunking.service';

describe('TextChunkingService', () => {
  let service: TextChunkingService;

  beforeEach(() => {
    const configService = {
      get: (key: string, defaultValue: unknown) => {
        if (key === 'ai.chunkSizeTokens') return 100;
        if (key === 'ai.chunkOverlapTokens') return 20;
        return defaultValue;
      },
    } as unknown as ConfigService;

    service = new TextChunkingService(configService);
  });

  it('estimates tokens deterministically', () => {
    expect(service.estimateTokens('')).toBe(0);
    expect(service.estimateTokens('abcd')).toBe(1);
    expect(service.estimateTokens('a'.repeat(400))).toBe(100);
  });

  it('splits large multi-paragraph text into overlapping chunks and preserves page numbers', () => {
    const sentence = 'RAG grounds large language models in retrieved vector context. ';
    const page1 = Array(10).fill(sentence).join('\n');
    const page2 = 'Short second page summary about PostgreSQL pgvector HNSW indexes.';

    const chunks = service.chunkPages([
      { pageNumber: 1, text: page1 },
      { pageNumber: 2, text: page2 },
    ]);

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks[0].chunkIndex).toBe(0);
    expect(chunks[0].pageNumber).toBe(1);

    const last = chunks[chunks.length - 1];
    expect(last.pageNumber).toBe(2);
    expect(last.content).toContain('pgvector');
    expect(last.metadata.pageNumber).toBe(2);
  });

  it('returns an empty array for whitespace-only pages', () => {
    expect(service.chunkPages([{ pageNumber: 1, text: '   \n\t  ' }])).toEqual([]);
  });
});
