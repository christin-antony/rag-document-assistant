export type UserRole = 'user' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export type DocumentStatus = 'UPLOADED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface DocumentItem {
  id: string;
  userId: string;
  originalFilename: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  status: DocumentStatus;
  errorMessage: string | null;
  totalChunks: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentStats {
  total: number;
  uploaded: number;
  processing: number;
  completed: number;
  failed: number;
}

export interface DocumentProcessingEvent {
  event: 'document:processing' | 'document:progress' | 'document:completed' | 'document:failed';
  userId: string;
  documentId: string;
  status: DocumentStatus;
  progress: number;
  totalChunks?: number;
  message?: string;
  error?: string;
  timestamp: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SourceCitation {
  index: number;
  chunkId: string;
  documentId: string;
  originalFilename: string;
  fileType: string;
  pageNumber: number | null;
  chunkIndex: number;
  similarity: number;
  snippet: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources: SourceCitation[];
  metadata?: Record<string, unknown>;
  createdAt: string;
}
