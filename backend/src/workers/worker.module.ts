import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppModule } from '../app.module';
import { DocumentProcessingModule } from '../document-processing/document-processing.module';
import { DocumentEntity } from '../documents/entities/document.entity';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { DocumentProcessingProcessor } from './document-processing.processor';

/**
 * Worker-only root module. Imports AppModule for config, DB, Redis, and BullMQ root,
 * and registers queue processors so the HTTP API container never processes jobs.
 */
@Module({
  imports: [
    AppModule,
    DocumentProcessingModule,
    EmbeddingsModule,
    RetrievalModule,
    TypeOrmModule.forFeature([DocumentEntity]),
  ],
  providers: [DocumentProcessingProcessor],
})
export class WorkerModule {}
