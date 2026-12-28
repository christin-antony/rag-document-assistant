import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  DOCUMENT_PROCESSING_QUEUE,
  PROCESS_DOCUMENT_JOB,
} from '../constants/queue.constants';
import { ProcessDocumentJobData } from '../interfaces/processing-job.interface';

@Injectable()
export class DocumentQueueService {
  private readonly logger = new Logger(DocumentQueueService.name);

  constructor(
    @InjectQueue(DOCUMENT_PROCESSING_QUEUE)
    private readonly processingQueue: Queue<ProcessDocumentJobData>,
  ) {}

  private buildJobId(documentId: string): string {
    return `doc-${documentId}`;
  }

  async enqueueDocumentProcessing(
    documentId: string,
    userId: string,
    options?: { isRetry?: boolean },
  ): Promise<string> {
    const jobId = this.buildJobId(documentId);

    // Clear finished/failed job with same ID so manual retries can re-enqueue cleanly
    if (options?.isRetry) {
      const existing = await this.processingQueue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (state === 'failed' || state === 'completed') {
          await existing.remove();
        }
      }
    }

    const job = await this.processingQueue.add(
      PROCESS_DOCUMENT_JOB,
      { documentId, userId },
      {
        jobId, // Duplicate job prevention for the same document
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: { age: 3600, count: 500 },
        removeOnFail: { age: 86400, count: 1000 },
      },
    );

    this.logger.log(`Enqueued document job id=${job.id} document=${documentId} user=${userId}`);
    return String(job.id);
  }

  async removePendingJob(documentId: string): Promise<void> {
    try {
      const job = await this.processingQueue.getJob(this.buildJobId(documentId));
      if (!job) return;

      const state = await job.getState();
      if (state === 'waiting' || state === 'delayed' || state === 'failed' || state === 'completed') {
        await job.remove();
      }
    } catch (err) {
      this.logger.warn(`Could not remove queued job for doc=${documentId}: ${(err as Error).message}`);
    }
  }
}
