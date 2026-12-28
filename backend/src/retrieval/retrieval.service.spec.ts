import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { RetrievalService } from './retrieval.service';

describe('RetrievalService', () => {
  let service: RetrievalService;
  let dataSource: { query: jest.Mock; transaction: jest.Mock };
  let embeddingsService: { getMetadata: jest.Mock; embedQuery: jest.Mock };

  beforeEach(() => {
    dataSource = {
      query: jest.fn(),
      transaction: jest.fn(),
    };
    embeddingsService = {
      getMetadata: jest.fn(() => ({
        provider: 'gemini',
        model: 'gemini-embedding-001',
        dimensions: 2,
      })),
      embedQuery: jest.fn(async () => [1, 0]),
    };
    const configService = {
      get: (key: string, fallback: number) =>
        key === 'ai.ragTopK' ? 5 : key === 'ai.ragSimilarityThreshold' ? 0.65 : fallback,
    } as unknown as ConfigService;

    service = new RetrievalService(
      dataSource as unknown as DataSource,
      embeddingsService as unknown as EmbeddingsService,
      configService,
    );
  });

  it('throws on chunk/embedding count mismatch before starting a transaction', async () => {
    await expect(
      service.replaceDocumentChunks(
        'doc-1',
        'user-1',
        [{ chunkIndex: 0, content: 'hello', pageNumber: 1, tokenCount: 2, metadata: {} }],
        [],
      ),
    ).rejects.toThrow(/mismatch/i);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('enforces mandatory user_id scoping and deduplicates identical chunk contents', async () => {
    dataSource.query.mockResolvedValue([
      {
        chunk_id: 'c1',
        document_id: 'd1',
        original_filename: 'doc.pdf',
        file_type: 'pdf',
        content: 'Duplicate content here',
        chunk_index: 0,
        page_number: 1,
        similarity: 0.95,
        metadata: {},
      },
      {
        chunk_id: 'c2',
        document_id: 'd1',
        original_filename: 'doc.pdf',
        file_type: 'pdf',
        content: 'duplicate   content here',
        chunk_index: 1,
        page_number: 2,
        similarity: 0.91,
        metadata: {},
      },
      {
        chunk_id: 'c3',
        document_id: 'd1',
        original_filename: 'doc.pdf',
        file_type: 'pdf',
        content: 'Unique answer content',
        chunk_index: 2,
        page_number: 3,
        similarity: 0.88,
        metadata: {},
      },
    ]);

    const results = await service.searchByVector('user-123', [1, 0], {
      topK: 5,
      minSimilarity: 0.7,
      documentIds: ['d1'],
      metadataFilter: { topic: 'rag' },
    });

    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('d."user_id" = $1');
    expect(sql).toContain('dc."document_id" = ANY(');
    expect(sql).toContain('dc."metadata" @>');
    expect(params[0]).toBe('user-123');
    expect(results).toHaveLength(2);
    expect(results[0].chunkId).toBe('c1');
    expect(results[1].chunkId).toBe('c3');
  });
});
