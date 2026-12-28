import { DocumentStatus } from '../../common/enums/document-status.enum';

export interface ProcessDocumentJobData {
  documentId: string;
  userId: string;
}

export interface ExtractedPage {
  pageNumber: number | null;
  text: string;
}

export interface TextChunk {
  chunkIndex: number;
  content: string;
  pageNumber: number | null;
  tokenCount: number;
  metadata: Record<string, unknown>;
}

export type DocumentEventName =
  | 'document:processing'
  | 'document:progress'
  | 'document:completed'
  | 'document:failed';

export interface DocumentProcessingEvent {
  event: DocumentEventName;
  userId: string;
  documentId: string;
  status: DocumentStatus;
  progress: number;
  totalChunks?: number;
  message?: string;
  error?: string;
  timestamp: string;
}
