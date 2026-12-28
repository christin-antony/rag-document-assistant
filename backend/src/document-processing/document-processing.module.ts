import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DOCUMENT_PROCESSING_QUEUE } from './constants/queue.constants';
import { DocumentEventsService } from './services/document-events.service';
import { DocumentQueueService } from './services/document-queue.service';
import { TextChunkingService } from './services/text-chunking.service';
import { TextExtractionService } from './services/text-extraction.service';

@Module({
  imports: [
    BullModule.registerQueue({
      name: DOCUMENT_PROCESSING_QUEUE,
    }),
  ],
  providers: [
    DocumentQueueService,
    TextExtractionService,
    TextChunkingService,
    DocumentEventsService,
  ],
  exports: [
    BullModule,
    DocumentQueueService,
    TextExtractionService,
    TextChunkingService,
    DocumentEventsService,
  ],
})
export class DocumentProcessingModule {}
