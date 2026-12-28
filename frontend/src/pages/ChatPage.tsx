import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bot,
  FileText,
  Filter,
  Loader2,
  Send,
  Sparkles,
  Square,
  User as UserIcon,
} from 'lucide-react';
import { MarkdownMessage } from '../components/MarkdownMessage';
import { SourceCitations } from '../components/SourceCitations';
import { useConversations } from '../context/ConversationsContext';
import { useSocket } from '../context/SocketContext';
import { conversationsService } from '../services/conversations.service';
import { documentsService } from '../services/documents.service';
import type { Conversation, DocumentItem, Message, SourceCitation } from '../types/api';
import { extractApiError } from '../utils/format';

const SUGGESTED_PROMPTS = [
  'Summarize the key points from my uploaded documents.',
  'What action items or recommendations are mentioned?',
  'List all important dates, numbers, and metrics found.',
  'Explain the architecture described in my documentation.',
];

export function ChatPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const { socket, isConnected } = useSocket();
  const { upsertConversation, updateConversationTitle } = useConversations();

  const [messages, setMessages] = useState<Message[]>([]);
  const [streamingContent, setStreamingContent] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [completedDocs, setCompletedDocs] = useState<DocumentItem[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [showDocFilter, setShowDocFilter] = useState(false);

  const activeConvIdRef = useRef<string | undefined>(conversationId);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeConvIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent, isGenerating]);

  // Load completed docs for optional scope filtering
  useEffect(() => {
    documentsService
      .list({ status: 'COMPLETED', limit: 100 })
      .then((res) => setCompletedDocs(res.items))
      .catch(() => undefined);
  }, []);

  // Load conversation history & join Socket.IO room
  useEffect(() => {
    setError(null);
    setStreamingContent('');
    setIsGenerating(false);

    if (!conversationId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    setLoadingHistory(true);
    conversationsService
      .getMessages(conversationId)
      .then((items) => {
        if (!cancelled) setMessages(items);
      })
      .catch((err) => {
        if (!cancelled) setError(extractApiError(err, 'Failed to load conversation.'));
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });

    if (socket && isConnected) {
      socket.emit('conversation:join', { conversationId });
    }

    return () => {
      cancelled = true;
      if (socket && isConnected) {
        socket.emit('conversation:leave', { conversationId });
      }
    };
  }, [conversationId, socket, isConnected]);

  // Listen to real-time Socket.IO chat streaming events
  useEffect(() => {
    if (!socket) return;

    const onCreated = (conv: Conversation) => {
      upsertConversation(conv);
      activeConvIdRef.current = conv.id;
      navigate(`/chat/${conv.id}`, { replace: true });
    };

    const onUpdated = (payload: { id: string; title: string }) => {
      updateConversationTitle(payload.id, payload.title);
    };

    const onTyping = (payload: { conversationId: string; isTyping: boolean }) => {
      if (payload.conversationId === activeConvIdRef.current) {
        setIsGenerating(payload.isTyping);
      }
    };

    const onToken = (payload: { conversationId: string; token: string }) => {
      if (payload.conversationId !== activeConvIdRef.current) return;
      setStreamingContent((prev) => prev + payload.token);
    };

    const onComplete = (payload: {
      conversationId: string;
      message: Message;
      sources: SourceCitation[];
    }) => {
      if (payload.conversationId !== activeConvIdRef.current) return;
      setStreamingContent('');
      setIsGenerating(false);
      setMessages((prev) => [
        ...prev,
        { ...payload.message, sources: payload.sources ?? payload.message.sources ?? [] },
      ]);
    };

    const onError = (payload: { conversationId: string | null; message: string }) => {
      if (payload.conversationId && payload.conversationId !== activeConvIdRef.current) return;
      setIsGenerating(false);
      setStreamingContent('');
      setError(payload.message);
    };

    socket.on('conversation:created', onCreated);
    socket.on('conversation:updated', onUpdated);
    socket.on('chat:typing', onTyping);
    socket.on('chat:token', onToken);
    socket.on('chat:complete', onComplete);
    socket.on('chat:error', onError);

    return () => {
      socket.off('conversation:created', onCreated);
      socket.off('conversation:updated', onUpdated);
      socket.off('chat:typing', onTyping);
      socket.off('chat:token', onToken);
      socket.off('chat:complete', onComplete);
      socket.off('chat:error', onError);
    };
  }, [socket, navigate, upsertConversation, updateConversationTitle]);

  const sendMessage = (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || isGenerating) return;
    if (!socket || !isConnected) {
      setError('WebSocket is not connected. Please wait a moment and retry.');
      return;
    }

    setError(null);
    setInput('');
    setStreamingContent('');
    setIsGenerating(true);

    // Optimistic user bubble
    const tempUserMessage: Message = {
      id: `local-${Date.now()}`,
      conversationId: activeConvIdRef.current ?? 'pending',
      role: 'user',
      content: text,
      sources: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMessage]);

    socket.emit('chat:send', {
      conversationId: activeConvIdRef.current,
      message: text,
      ...(selectedDocIds.length > 0 ? { documentIds: selectedDocIds } : {}),
    });
  };

  const handleStop = () => {
    if (!socket || !activeConvIdRef.current) return;
    socket.emit('chat:cancel', { conversationId: activeConvIdRef.current });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950/80 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
          <Sparkles className="h-4 w-4 text-indigo-400" />
          <span>{conversationId ? 'Document Chat' : 'New Conversation'}</span>
        </div>

        <button
          type="button"
          onClick={() => setShowDocFilter((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            selectedDocIds.length > 0
              ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Filter className="h-3.5 w-3.5" />
          {selectedDocIds.length > 0
            ? `${selectedDocIds.length} doc${selectedDocIds.length === 1 ? '' : 's'} selected`
            : 'All documents'}
        </button>
      </div>

      {/* Document Scope Picker */}
      {showDocFilter && (
        <div className="border-b border-slate-800 bg-slate-900/70 px-5 py-3">
          <div className="mx-auto max-w-4xl">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-medium text-slate-300">
                Restrict answers to specific completed documents (leave empty to search all):
              </p>
              {selectedDocIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDocIds([])}
                  className="text-xs text-indigo-400 hover:text-indigo-300"
                >
                  Clear filter
                </button>
              )}
            </div>
            {completedDocs.length === 0 ? (
              <p className="text-xs text-slate-500">No completed documents available yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {completedDocs.map((doc) => {
                  const active = selectedDocIds.includes(doc.id);
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => toggleDocSelection(doc.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      <FileText className="h-3 w-3" />
                      <span className="max-w-[180px] truncate">{doc.originalFilename}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-4xl space-y-5">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              {error}
            </div>
          )}

          {loadingHistory ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              Loading conversation...
            </div>
          ) : messages.length === 0 && !isGenerating ? (
            <div className="py-12 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-400 ring-1 ring-indigo-500/20">
                <Sparkles className="h-7 w-7" />
              </div>
              <h2 className="text-xl font-semibold text-white">Ask your documents anything</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                Every answer is grounded in semantic vector search over your uploaded files with live token streaming and inline citations.
              </p>

              <div className="mx-auto mt-7 grid max-w-2xl gap-2.5 sm:grid-cols-2">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-left text-xs text-slate-300 transition hover:border-indigo-500/40 hover:bg-slate-900 hover:text-white"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-300 ring-1 ring-indigo-500/30">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                        isUser
                          ? 'bg-indigo-600 text-sm text-white shadow'
                          : 'w-full border border-slate-800 bg-slate-900/80 text-slate-100'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      ) : (
                        <>
                          <MarkdownMessage content={msg.content} />
                          <SourceCitations sources={msg.sources} />
                        </>
                      )}
                    </div>

                    {isUser && (
                      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300">
                        <UserIcon className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Streaming Assistant Message / Typing Indicator */}
              {isGenerating && (
                <div className="flex gap-3">
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-300 ring-1 ring-indigo-500/30">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div className="w-full max-w-[85%] rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-3">
                    {streamingContent ? (
                      <MarkdownMessage content={streamingContent} streaming />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                        Searching documents and generating response...
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-800/80 bg-slate-950 px-4 py-4">
        <form onSubmit={handleSubmit} className="mx-auto max-w-4xl">
          <div className="flex items-end gap-2 rounded-2xl border border-slate-700/80 bg-slate-900 p-2 shadow-lg focus-within:border-indigo-500">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question about your uploaded documents... (Shift+Enter for new line)"
              className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none"
            />
            {isGenerating ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-medium text-white transition hover:bg-rose-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || !isConnected}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-500 disabled:opacity-40"
                title="Send message"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-2 text-center text-[11px] text-slate-500">
            Answers are grounded strictly in your uploaded documents and include source references.
          </p>
        </form>
      </div>
    </div>
  );
}
