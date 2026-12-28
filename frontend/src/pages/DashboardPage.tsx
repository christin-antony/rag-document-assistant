import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Loader2,
  MessageSquare,
  Plus,
  Upload,
} from 'lucide-react';
import { DocumentStatusBadge } from '../components/DocumentStatusBadge';
import { useAuth } from '../context/AuthContext';
import { useConversations } from '../context/ConversationsContext';
import { useSocket } from '../context/SocketContext';
import { documentsService } from '../services/documents.service';
import type { DocumentItem, DocumentStats } from '../types/api';
import { formatFileSize, formatRelativeTime } from '../utils/format';

export function DashboardPage() {
  const { user } = useAuth();
  const { conversations } = useConversations();
  const { subscribeDocumentEvents } = useSocket();
  const [stats, setStats] = useState<DocumentStats>({
    total: 0,
    uploaded: 0,
    processing: 0,
    completed: 0,
    failed: 0,
  });
  const [recentDocs, setRecentDocs] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [statsRes, docsRes] = await Promise.all([
        documentsService.stats(),
        documentsService.list({ limit: 5 }),
      ]);
      setStats(statsRes);
      setRecentDocs(docsRes.items);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeDocumentEvents(() => {
      void loadData();
    });
  }, [subscribeDocumentEvents, loadData]);

  const kpis = [
    { label: 'Total Documents', value: stats.total, icon: FileText, color: 'text-indigo-400 bg-indigo-500/10' },
    { label: 'Completed', value: stats.completed, icon: CheckCircle2, color: 'text-emerald-400 bg-emerald-500/10' },
    { label: 'Processing', value: stats.processing + stats.uploaded, icon: Loader2, color: 'text-amber-400 bg-amber-500/10' },
    { label: 'Failed', value: stats.failed, icon: AlertCircle, color: 'text-rose-400 bg-rose-500/10' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Welcome back, {user?.name?.split(' ')[0] ?? 'there'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage your indexed knowledge base and chat with cited AI answers.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/documents"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Document
          </Link>
          <Link
            to="/chat"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">{kpi.label}</p>
                <div className={`rounded-lg p-2 ${kpi.color}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-3xl font-semibold text-white">
                {loading ? '—' : kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Documents */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Documents</h2>
            <Link
              to="/documents"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentDocs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center">
              <FileText className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-2 text-sm text-slate-400">No documents uploaded yet</p>
              <Link
                to="/documents"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                Upload your first PDF, DOCX, or TXT
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/80">
              {recentDocs.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-200">
                      {doc.originalFilename}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {doc.fileType.toUpperCase()} · {formatFileSize(doc.fileSize)} ·{' '}
                      {doc.totalChunks} chunks · {formatRelativeTime(doc.createdAt)}
                    </p>
                  </div>
                  <DocumentStatusBadge status={doc.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Conversations */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Conversations</h2>
            <Link
              to="/chat"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              Start chat <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {conversations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center">
              <MessageSquare className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-2 text-sm text-slate-400">No conversations yet</p>
              <Link
                to="/chat"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                Ask your first question
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/80">
              {conversations.slice(0, 5).map((conv) => (
                <li key={conv.id}>
                  <Link
                    to={`/chat/${conv.id}`}
                    className="flex items-center justify-between gap-3 py-3 transition hover:text-indigo-300"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MessageSquare className="h-4 w-4 shrink-0 text-indigo-400" />
                      <span className="truncate text-sm text-slate-200">{conv.title}</span>
                    </div>
                    <span className="shrink-0 text-xs text-slate-500">
                      {formatRelativeTime(conv.updatedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
