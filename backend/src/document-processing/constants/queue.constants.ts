export const DOCUMENT_PROCESSING_QUEUE = 'document-processing';
export const PROCESS_DOCUMENT_JOB = 'process-document';

/**
 * Redis Pub/Sub channel carrying live processing events from the standalone
 * worker process to the NestJS WebSocket Gateway (wired in Phase 6).
 */
export const DOCUMENT_EVENTS_CHANNEL = 'rag:document-events';
