import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { DocumentStatus } from '../common/enums/document-status.enum';
import { DOCUMENT_PROCESSING_QUEUE } from '../document-processing/constants/queue.constants';
import { ProcessDocumentJobData } from '../document-processing/interfaces/processing-job.interface';
import { DocumentEventsService } from '../document-processing/services/document-events.service';
import { TextChunkingService } from '../document-processing/services/text-chunking.service';
import { TextExtractionService } from '../document-processing/services/text-extraction.service';
import { DocumentEntity } from '../documents/entities/document.entity';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { RetrievalService } from '../retrieval/retrieval.service';

/**
 * Dedicated BullMQ processor executed ONLY by the standalone worker process
 * (src/workers/main.ts). Runs the complete ingestion pipeline:
 * extract -> chunk -> embed (OpenAI/Gemini) -> transactional pgvector store.
 */
@Processor(DOCUMENT_PROCESSING_QUEUE, {
  concurrency: Math.max(1, parseInt(process.env.WORKER_CONCURRENCY ?? '3', 10) || 3),
})
export class DocumentProcessingProcessor extends WorkerHost {
  private readonly logger = new Logger(DocumentProcessingProcessor.name);

  constructor(
    @InjectRepository(DocumentEntity)
    private readonly documentsRepository: Repository<DocumentEntity>,
    private readonly textExtractionService: TextExtractionService,
    private readonly textChunkingService: TextChunkingService,
    private readonly embeddingsService: EmbeddingsService,
    private readonly retrievalService: RetrievalService,
    private readonly documentEventsService: DocumentEventsService,
  ) {
    super();
  }

  async process(job: Job<ProcessDocumentJobData>): Promise<{ totalChunks: number; pages: number }> {
    const { documentId, userId } = job.data;
    const maxAttempts = job.opts.attempts ?? 1;
    const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

    this.logger.log(
      `Processing job id=${job.id} document=${documentId} attempt=${job.attemptsMade + 1}/${maxAttempts}`,
    );

    const document = await this.documentsRepository.findOne({
      where: { id: documentId, userId },
    });

    if (!document) {
      this.logger.warn(`Document ${documentId} was deleted before processing; skipping job.`);
      return { totalChunks: 0, pages: 0 };
    }

    try {
      // 1) Mark PROCESSING
      await this.documentsRepository.update(
        { id: documentId, userId },
        { status: DocumentStatus.PROCESSING, errorMessage: null },
      );
      await job.updateProgress(10);
      await this.documentEventsService.publish({
        event: 'document:processing',
        userId,
        documentId,
        status: DocumentStatus.PROCESSING,
        progress: 10,
        message: 'Extracting text from document...',
      });

      // 2) Extract text (preserving page numbers for PDFs)
      const pages = await this.textExtractionService.extract(
        document.filePath,
        document.fileType,
      );
      await job.updateProgress(45);
      await this.documentEventsService.publish({
        event: 'document:progress',
        userId,
        documentId,
        status: DocumentStatus.PROCESSING,
        progress: 45,
        message: `Extracted ${pages.length} section(s). Splitting into semantic chunks...`,
      });

      // 3) Chunk text with configurable token size & overlap
      const chunks = this.textChunkingService.chunkPages(pages, {
        documentMetadata: {
          documentId,
          filename: document.originalFilename,
          fileType: document.fileType,
        },
      });

      if (chunks.length === 0) {
        throw new Error('Chunking produced zero chunks from the extracted document text.');
      }

      await job.updateProgress(60);
      await this.documentEventsService.publish({
        event: 'document:progress',
        userId,
        documentId,
        status: DocumentStatus.PROCESSING,
        progress: 60,
        totalChunks: chunks.length,
        message: `Created ${chunks.length} chunk(s). Generating embeddings...`,
      });

      // 4) Generate embeddings (batched, retried, dimension-validated, L2-normalized)
      const embeddings = await this.embeddingsService.embedDocuments(
        chunks.map((chunk) => chunk.content),
      );

      await job.updateProgress(85);
      await this.documentEventsService.publish({
        event: 'document:progress',
        userId,
        documentId,
        status: DocumentStatus.PROCESSING,
        progress: 85,
        totalChunks: chunks.length,
        message: 'Storing chunk embeddings in PostgreSQL pgvector...',
      });

      // 5) Atomically persist chunks + vectors and mark document COMPLETED
      await this.retrievalService.replaceDocumentChunks(
        documentId,
        userId,
        chunks,
        embeddings,
      );

      await job.updateProgress(100);
      await this.documentEventsService.publish({
        event: 'document:completed',
        userId,
        documentId,
        status: DocumentStatus.COMPLETED,
        progress: 100,
        totalChunks: chunks.length,
        message: `Completed processing (${chunks.length} embedded chunks across ${pages.length} section(s)).`,
      });

      this.logger.log(
        `Completed document=${documentId}: pages=${pages.length} chunks=${chunks.length}`,
      );
      return { totalChunks: chunks.length, pages: pages.length };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Document processing failed';
      this.logger.error(
        `Failed document=${documentId} attempt=${job.attemptsMade + 1}/${maxAttempts}: ${errorMessage}`,
      );

      if (isFinalAttempt) {
        await this.documentsRepository.update(
          { id: documentId, userId },
          {
            status: DocumentStatus.FAILED,
            errorMessage: errorMessage.slice(0, 1000),
          },
        );
        await this.documentEventsService.publish({
          event: 'document:failed',
          userId,
          documentId,
          status: DocumentStatus.FAILED,
          progress: 0,
          error: errorMessage,
        });
      }

      throw err;
    }
  }
}
