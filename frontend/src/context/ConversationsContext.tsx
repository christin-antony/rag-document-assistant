import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { conversationsService } from '../services/conversations.service';
import type { Conversation } from '../types/api';
import { useAuth } from './AuthContext';

interface ConversationsContextValue {
  conversations: Conversation[];
  loading: boolean;
  refreshConversations: () => Promise<void>;
  upsertConversation: (conv: Conversation) => void;
  updateConversationTitle: (id: string, title: string) => void;
  deleteConversation: (id: string) => Promise<void>;
}

const ConversationsContext = createContext<ConversationsContextValue | null>(null);

export function ConversationsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(false);

  const refreshConversations = useCallback(async () => {
    if (!isAuthenticated) {
      setConversations([]);
      return;
    }
    setLoading(true);
    try {
      const res = await conversationsService.list({ limit: 50 });
      setConversations(res.items);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  const upsertConversation = useCallback((conv: Conversation) => {
    setConversations((prev) => {
      const filtered = prev.filter((item) => item.id !== conv.id);
      return [conv, ...filtered];
    });
  }, []);

  const updateConversationTitle = useCallback((id: string, title: string) => {
    setConversations((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title, updatedAt: new Date().toISOString() } : item)),
    );
  }, []);

  const deleteConversation = useCallback(async (id: string) => {
    await conversationsService.remove(id);
    setConversations((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return (
    <ConversationsContext.Provider
      value={{
        conversations,
        loading,
        refreshConversations,
        upsertConversation,
        updateConversationTitle,
        deleteConversation,
      }}
    >
      {children}
    </ConversationsContext.Provider>
  );
}

export function useConversations(): ConversationsContextValue {
  const ctx = useContext(ConversationsContext);
  if (!ctx) {
    throw new Error('useConversations must be used within ConversationsProvider');
  }
  return ctx;
}
