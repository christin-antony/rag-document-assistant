import type { Conversation, Message, PaginatedResponse } from '../types/api';
import { apiClient } from './api';

export const conversationsService = {
  async create(title?: string): Promise<Conversation> {
    const { data } = await apiClient.post<Conversation>('/conversations', title ? { title } : {});
    return data;
  },

  async list(params?: { page?: number; limit?: number }): Promise<PaginatedResponse<Conversation>> {
    const { data } = await apiClient.get<PaginatedResponse<Conversation>>('/conversations', {
      params,
    });
    return data;
  },

  async getMessages(conversationId: string): Promise<Message[]> {
    const { data } = await apiClient.get<{ conversationId: string; items: Message[] }>(
      `/conversations/${conversationId}/messages`,
    );
    return data.items;
  },

  async remove(conversationId: string): Promise<void> {
    await apiClient.delete(`/conversations/${conversationId}`);
  },
};
