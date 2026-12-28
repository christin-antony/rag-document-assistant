import { DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { DocumentStatusBadge } from '../components/DocumentStatusBadge';
import { useSocket } from '../context/SocketContext';
import { documentsService } from '../services/documents.service';
import type { DocumentItem, DocumentStatus } from '../types/api';
import { extractApiError, formatFileSize, formatRelativeTime } from '../utils/format';

interface LiveProgress {
  progress: number;
  message?: string;
}

const STATUS_FILTERS: Array<{ value: '' | DocumentStatus; label: string }> = [
  { value: '', label: 'All' },
  { value: 'UPLOADED', label: 'Uploaded' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'FAILED', label: 'Failed' },
];

export function DocumentsPage() {
  const { subscribeDocumentEvents } = useSocket();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'' | DocumentStatus>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<Record<string, LiveProgress>>({});

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await documentsService.list({
        limit: 50,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
      });
      setDocuments(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load documents.'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDocuments();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadDocuments]);

  // Real-time document processing progress via Socket.IO
  useEffect(() => {
    return subscribeDocumentEvents((evt) => {
      setLiveProgress((prev) => ({
        ...prev,
        [evt.documentId]: {
          progress: evt.progress,
          message: evt.error ?? evt.message,
        },
      }));

      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === evt.documentId
            ? {
                ...doc,
                status: evt.status,
                totalChunks: evt.totalChunks ?? doc.totalChunks,
                errorMessage: evt.status === 'FAILED' ? evt.error ?? doc.errorMessage : null,
              }
            : doc,
        ),
      );

      if (evt.status === 'COMPLETED' || evt.status === 'FAILED') {
        void loadDocuments();
      }
    });
  }, [subscribeDocumentEvents, loadDocuments]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setUploading(true);
    setUploadPercent(0);

    try {
      for (const file of Array.from(fileList)) {
        const uploaded = await documentsService.upload(file, (pct) => setUploadPercent(pct));
        setDocuments((prev) => [uploaded, ...prev.filter((d) => d.id !== uploaded.id)]);
        setTotal((prev) => prev + 1);
      }
    } catch (err) {
      setError(extractApiError(err, 'Failed to upload document.'));
    } finally {
      setUploading(false);
      setUploadPercent(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const handleDelete = async (doc: DocumentItem) => {
    if (!window.confirm(`Delete "${doc.originalFilename}" and all its indexed vectors?`)) return;
    setError(null);
    try {
      await documentsService.remove(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setError(extractApiError(err, 'Failed to delete document.'));
    }
  };

  const handleRetry = async (doc: DocumentItem) => {
    setError(null);
    try {
      const updated = await documentsService.retry(doc.id);
      setDocuments((prev) => prev.map((d) => (d.id === doc.id ? updated : d)));
    } catch (err) {
      setError(extractApiError(err, 'Failed to retry processing.'));
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Documents</h1>
        <p className="mt-1 text-sm text-slate-400">
          Upload PDF, DOCX, or TXT files. Processing progress updates live over WebSocket.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition ${
          isDragging
            ? 'border-indigo-400 bg-indigo-500/10'
            : 'border-slate-700 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-900/80'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        {uploading ? (
          <div className="mx-auto max-w-xs space-y-3">
            <Loader2 className="mx-auto h-9 w-9 animate-spin text-indigo-400" />
            <p className="text-sm font-medium text-slate-200">Uploading... {uploadPercent}%</p>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all"
                style={{ width: `${uploadPercent}%` }}
              />
            </div>
          </div>
        ) : (
          <>
            <UploadCloud className="mx-auto h-10 w-10 text-indigo-400" />
            <p className="mt-3 text-sm font-medium text-slate-200">
              Drag &amp; drop documents here, or <span className="text-indigo-400">browse files</span>
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Supported: PDF, DOCX, TXT · Up to 20 MB per file
            </p>
          </>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                statusFilter === f.value
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-300 ring-1 ring-slate-800 hover:bg-slate-800'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search filename..."
            className="w-full rounded-lg border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Document List */}
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3 text-xs text-slate-400">
          <span>
            Showing {documents.length} of {total} document{total === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => void loadDocuments()}
            className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loading && documents.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Loading documents...
          </div>
        ) : documents.length === 0 ? (
          <div className="py-14 text-center">
            <FileText className="mx-auto h-9 w-9 text-slate-600" />
            <p className="mt-2 text-sm text-slate-400">No documents match your filter.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-800/80">
            {documents.map((doc) => {
              const live = liveProgress[doc.id];
              const showBar = doc.status === 'PROCESSING' || doc.status === 'UPLOADED';
              return (
                <li key={doc.id} className="px-5 py-4 transition hover:bg-slate-800/30">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-indigo-400">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {doc.originalFilename}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {doc.fileType.toUpperCase()} · {formatFileSize(doc.fileSize)} ·{' '}
                          {doc.totalChunks} chunks · {formatRelativeTime(doc.createdAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <DocumentStatusBadge status={doc.status} />
                      {doc.status === 'FAILED' && (
                        <button
                          type="button"
                          onClick={() => void handleRetry(doc)}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete(doc)}
                        className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                        title="Delete document"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {showBar && live && (
                    <div className="mt-3 space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>{live.message ?? 'Processing...'}</span>
                        <span>{live.progress}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                          style={{ width: `${live.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {doc.status === 'FAILED' && doc.errorMessage && (
                    <p className="mt-2.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                      {doc.errorMessage}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
