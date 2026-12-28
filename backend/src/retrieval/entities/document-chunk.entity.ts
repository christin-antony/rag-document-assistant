import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DocumentEntity } from '../../documents/entities/document.entity';

/**
 * Maps the document_chunks table created by InitialSchema migration.
 * Vector reads/writes use parameterized SQL ($n::vector) in RetrievalService
 * to preserve native pgvector HNSW operator behavior.
 */
@Entity('document_chunks')
@Index('UQ_document_chunks_doc_idx', ['documentId', 'chunkIndex'], { unique: true })
export class DocumentChunkEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_document_chunks_document_id')
  @Column({ name: 'document_id', type: 'uuid' })
  documentId: string;

  @ManyToOne(() => DocumentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'document_id' })
  document: DocumentEntity;

  @Column({ type: 'text' })
  content: string;

  @Column({ name: 'embedding', type: 'text', select: false })
  embedding: string;

  @Column({ name: 'chunk_index', type: 'integer' })
  chunkIndex: number;

  @Column({ name: 'page_number', type: 'integer', nullable: true })
  pageNumber: number | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
