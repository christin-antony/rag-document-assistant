import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { DocumentStatus } from '../common/enums/document-status.enum';
import { TextChunk } from '../document-processing/interfaces/processing-job.interface';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { formatPgVector } from '../embeddings/utils/vector.util';
import { SearchChunksDto } from './dto/search-chunks.dto';

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  originalFilename: string;
  fileType: string;
  content: string;
  chunkIndex: number;
  pageNumber: number | null;
  similarity: number;
  metadata: Record<string, unknown>;
}

interface RawSearchRow {
  chunk_id: string;
  document_id: string;
  original_filename: string;
  file_type: string;
  content: string;
  chunk_index: number;
  page_number: number | null;
  similarity: number | string;
  metadata: Record<string, unknown>;
}

/**
 * Dedicated vector storage & semantic retrieval service backed by pgvector HNSW.
 * Designed so hybrid search (BM25/full-text) and reranking can be layered in later.
 */
@Injectable()
export class RetrievalService {
  private readonly logger = new Logger(RetrievalService.name);
  private readonly defaultTopK: number;
  private readonly defaultThreshold: number;
  private readonly insertBatchSize = 50;

  constructor(
    private readonly dataSource: DataSource,
    private readonly embeddingsService: EmbeddingsService,
    private readonly configService: ConfigService,
  ) {
    this.defaultTopK = this.configService.get<number>('ai.ragTopK', 5);
    this.defaultThreshold = this.configService.get<number>('ai.ragSimilarityThreshold', 0.65);
  }

  /**
   * Atomically replaces all vector chunks for a document and updates status/count.
   */
  async replaceDocumentChunks(
    documentId: string,
    userId: string,
    chunks: TextChunk[],
    embeddings: number[][],
  ): Promise<void> {
    if (chunks.length !== embeddings.length) {
      throw new Error(
        `Chunk/embedding count mismatch: ${chunks.length} chunks vs ${embeddings.length} embeddings.`,
      );
    }

    const embedMeta = this.embeddingsService.getMetadata();

    await this.dataSource.transaction(async (manager) => {
      await manager.query(`DELETE FROM "document_chunks" WHERE "document_id" = $1`, [
        documentId,
      ]);

      for (let i = 0; i < chunks.length; i += this.insertBatchSize) {
        const chunkBatch = chunks.slice(i, i + this.insertBatchSize);
        const vectorBatch = embeddings.slice(i, i + this.insertBatchSize);

        const valuesSql: string[] = [];
        const params: unknown[] = [];
        let p = 1;

        for (let j = 0; j < chunkBatch.length; j += 1) {
          const chunk = chunkBatch[j];
          const vectorLiteral = formatPgVector(vectorBatch[j]);
          const metadata = {
            ...chunk.metadata,
            embeddingProvider: embedMeta.provider,
            embeddingModel: embedMeta.model,
          };

          valuesSql.push(
            `($${p}, $${p + 1}, $${p + 2}::vector, $${p + 3}, $${p + 4}, $${p + 5}::jsonb)`,
          );
          params.push(
            documentId,
            chunk.content,
            vectorLiteral,
            chunk.chunkIndex,
            chunk.pageNumber,
            JSON.stringify(metadata),
          );
          p += 6;
        }

        await manager.query(
          `INSERT INTO "document_chunks"
            ("document_id", "content", "embedding", "chunk_index", "page_number", "metadata")
           VALUES ${valuesSql.join(', ')}`,
          params,
        );
      }

      await manager.query(
        `UPDATE "documents"
         SET "status" = $1, "total_chunks" = $2, "error_message" = NULL, "updated_at" = now()
         WHERE "id" = $3 AND "user_id" = $4`,
        [DocumentStatus.COMPLETED, chunks.length, documentId, userId],
      );
    });

    this.logger.log(
      `Persisted ${chunks.length} pgvector chunks for document=${documentId} (${embedMeta.provider}/${embedMeta.model})`,
    );
  }

  /**
   * Generates a query embedding and runs an HNSW cosine similarity search
   * strictly isolated to the authenticated user's completed documents.
   */
  async searchSimilarChunks(
    userId: string,
    dto: SearchChunksDto,
  ): Promise<{
    query: string;
    total: number;
    embedding: { provider: string; model: string; dimensions: number };
    results: RetrievedChunk[];
  }> {
    const queryVector = await this.embeddingsService.embedQuery(dto.query);
    const results = await this.searchByVector(userId, queryVector, {
      topK: dto.topK,
      minSimilarity: dto.minSimilarity,
      documentIds: dto.documentIds,
      metadataFilter: dto.metadataFilter,
    });

    return {
      query: dto.query,
      total: results.length,
      embedding: this.embeddingsService.getMetadata(),
      results,
    };
  }

  /**
   * Direct vector similarity query (also usable by tests and future hybrid retrieval).
   * ALWAYS enforces d.user_id = $userId so chunks can never leak across tenants.
   */
  async searchByVector(
    userId: string,
    queryVector: number[],
    options?: {
      topK?: number;
      minSimilarity?: number;
      documentIds?: string[];
      metadataFilter?: Record<string, unknown>;
    },
  ): Promise<RetrievedChunk[]> {
    const topK = Math.min(30, Math.max(1, options?.topK ?? this.defaultTopK));
    const minSimilarity = options?.minSimilarity ?? this.defaultThreshold;
    const vectorLiteral = formatPgVector(queryVector);
    const candidateLimit = Math.min(60, topK * 2);

    const conditions: string[] = [
      `d."user_id" = $1`,
      `d."status" = $2`,
      `(1 - (dc."embedding" <=> $3::vector)) >= $4`,
    ];
    const params: unknown[] = [userId, DocumentStatus.COMPLETED, vectorLiteral, minSimilarity];
    let p = 5;

    if (options?.documentIds && options.documentIds.length > 0) {
      conditions.push(`dc."document_id" = ANY($${p}::uuid[])`);
      params.push(options.documentIds);
      p += 1;
    }

    if (options?.metadataFilter && Object.keys(options.metadataFilter).length > 0) {
      conditions.push(`dc."metadata" @> $${p}::jsonb`);
      params.push(JSON.stringify(options.metadataFilter));
      p += 1;
    }

    params.push(candidateLimit);

    const sql = `
      SELECT
        dc."id" AS chunk_id,
        dc."document_id",
        d."original_filename",
        d."file_type",
        dc."content",
        dc."chunk_index",
        dc."page_number",
        dc."metadata",
        (1 - (dc."embedding" <=> $3::vector)) AS similarity
      FROM "document_chunks" dc
      INNER JOIN "documents" d ON d."id" = dc."document_id"
      WHERE ${conditions.join(' AND ')}
      ORDER BY dc."embedding" <=> $3::vector ASC
      LIMIT $${p}
    `;

    const rows = (await this.dataSource.query(sql, params)) as RawSearchRow[];

    // Deduplicate identical chunk contents while preserving highest-similarity rank
    const seen = new Set<string>();
    const deduplicated: RetrievedChunk[] = [];

    for (const row of rows) {
      const fingerprint = row.content.trim().toLowerCase().replace(/\s+/g, ' ');
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);

      deduplicated.push({
        chunkId: row.chunk_id,
        documentId: row.document_id,
        originalFilename: row.original_filename,
        fileType: row.file_type,
        content: row.content,
        chunkIndex: row.chunk_index,
        pageNumber: row.page_number,
        similarity: Number(Number(row.similarity).toFixed(4)),
        metadata: row.metadata ?? {},
      });

      if (deduplicated.length >= topK) break;
    }

    return deduplicated;
  }
}
