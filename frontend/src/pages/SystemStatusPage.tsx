import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Layers,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import { fetchHealthStatus } from '../services/health.service';
import type { HealthResponse, ServiceCheck } from '../types/health';

interface ServiceCardProps {
  title: string;
  subtitle: string;
  check?: ServiceCheck;
  icon: typeof Database;
}

function ServiceCard({ title, subtitle, check, icon: Icon }: ServiceCardProps) {
  const isUp = check?.status === 'up';
  const statusLabel = !check ? 'UNREACHABLE' : isUp ? 'ONLINE' : 'OFFLINE';

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-indigo-500/10 p-2.5 text-indigo-400">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
            <p className="text-xs text-slate-400">{subtitle}</p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
            isUp
              ? 'bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/20'
              : 'bg-rose-500/10 text-rose-400 ring-1 ring-rose-500/20'
          }`}
        >
          {isUp ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
          {statusLabel}
        </span>
      </div>

      <div className="mt-4 space-y-1 text-xs text-slate-400">
        {check?.version && <p>Version: {check.version}</p>}
        {typeof check?.latencyMs === 'number' && <p>Latency: {check.latencyMs} ms</p>}
        {check?.error && <p className="text-rose-400">{check.error}</p>}
      </div>
    </div>
  );
}

const ROADMAP = [
  { phase: 1, label: 'Architecture, Docker, PostgreSQL + pgvector, Redis & Health API', active: true },
  { phase: 2, label: 'Authentication & RBAC (JWT access + refresh rotation, bcrypt)', active: false },
  { phase: 3, label: 'Document upload, validation & management APIs', active: false },
  { phase: 4, label: 'BullMQ worker, PDF/DOCX/TXT extraction & chunking', active: false },
  { phase: 5, label: 'Embeddings generation, pgvector storage & semantic retrieval', active: false },
  { phase: 6, label: 'RAG pipeline, LLM streaming & Socket.IO gateway', active: false },
  { phase: 7, label: 'Full React UI (Auth, Dashboard, Documents, Chat & citations)', active: false },
  { phase: 8, label: 'Automated tests & production deployment hardening', active: false },
];

export function SystemStatusPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchHealthStatus();
      setHealth(data);
    } catch (err) {
      setHealth(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach NestJS API at /api/health',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 font-semibold text-white">
              R
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight">RAG Document Assistant</h1>
              <p className="text-xs text-slate-400">Phase 1 · Infrastructure &amp; Architecture</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Activity className="h-5 w-5 text-indigo-400" />
              <div>
                <h2 className="text-lg font-semibold">System Health Check</h2>
                <p className="text-sm text-slate-400">
                  Live connectivity check against <code className="text-indigo-300">GET /api/health</code>
                </p>
              </div>
            </div>

            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
                health?.status === 'ok'
                  ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
              }`}
            >
              {loading ? 'Checking...' : health ? `API: ${health.status}` : 'API Unreachable'}
            </span>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              {error} — Start PostgreSQL, Redis, and the NestJS backend to view live service health.
            </div>
          )}

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <ServiceCard
              title="PostgreSQL 16"
              subtitle="Primary relational store"
              check={health?.services.database}
              icon={Database}
            />
            <ServiceCard
              title="pgvector Extension"
              subtitle="HNSW cosine vector index"
              check={health?.services.pgvector}
              icon={Layers}
            />
            <ServiceCard
              title="Redis 7"
              subtitle="BullMQ queues & cache"
              check={health?.services.redis}
              icon={Server}
            />
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-5 w-5 text-indigo-400" />
              <h2 className="text-base font-semibold">Configured RAG Pipeline</h2>
            </div>

            {health?.ragConfig ? (
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {[
                  ['LLM Provider', health.ragConfig.llmProvider],
                  ['LLM Model', health.ragConfig.llmModel],
                  ['Embedding Provider', health.ragConfig.embeddingProvider],
                  ['Embedding Model', health.ragConfig.embeddingModel],
                  ['Vector Dimensions', String(health.ragConfig.embeddingDimensions)],
                  ['Top-K Retrieval', String(health.ragConfig.ragTopK)],
                  ['Chunk Size (tokens)', String(health.ragConfig.chunkSizeTokens)],
                  ['Chunk Overlap (tokens)', String(health.ragConfig.chunkOverlapTokens)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-3">
                    <dt className="text-xs text-slate-400">{label}</dt>
                    <dd className="mt-1 font-mono text-xs font-medium text-slate-100">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-4 text-sm text-slate-400">
                Connect to the backend API to inspect active LLM, embedding, and chunking settings.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-base font-semibold">Implementation Roadmap</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              {ROADMAP.map((item) => (
                <li
                  key={item.phase}
                  className={`flex items-start gap-3 rounded-lg border px-3 py-2 ${
                    item.active
                      ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-100'
                      : 'border-slate-800/60 bg-slate-950/40 text-slate-400'
                  }`}
                >
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      item.active ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {item.phase}
                  </span>
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
