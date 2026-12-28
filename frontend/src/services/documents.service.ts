import type {
  DocumentItem,
  DocumentStats,
  DocumentStatus,
  PaginatedResponse,
} from '../types/api';
import { apiClient } from './api';

export const documentsService = {
  async upload(file: File, onProgress?: (percent: number) => void): Promise<DocumentItem> {
    const formData = new FormData();
    formData.append('file', file);

    const { data } = await apiClient.post<DocumentItem>('/documents/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (evt.total && onProgress) {
          onProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
    return data;
  },

  async list(params?: {
    page?: number;
    limit?: number;
    status?: DocumentStatus;
    search?: string;
  }): Promise<PaginatedResponse<DocumentItem>> {
    const { data } = await apiClient.get<PaginatedResponse<DocumentItem>>('/documents', {
      params,
    });
    return data;
  },

  async stats(): Promise<DocumentStats> {
    const { data } = await apiClient.get<DocumentStats>('/documents/stats');
    return data;
  },

  async retry(id: string): Promise<DocumentItem> {
    const { data } = await apiClient.post<DocumentItem>(`/documents/${id}/retry`);
    return data;
  },

  async remove(id: string): Promise<void> {
    await apiClient.delete(`/documents/${id}`);
  },
};
