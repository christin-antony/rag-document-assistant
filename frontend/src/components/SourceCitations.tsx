import { useState } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import type { SourceCitation } from '../types/api';

export function SourceCitations({ sources }: { sources: SourceCitation[] }) {
  const [expanded, setExpanded] = useState(false);

  if (!sources || sources.length === 0) return null;

  return (
    <div className="mt-3 border-t border-slate-800/80 pt-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1.5 rounded-md bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-indigo-300 transition hover:bg-slate-800"
      >
        <FileText className="h-3.5 w-3.5" />
        {sources.length} source reference{sources.length === 1 ? '' : 's'}
        {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>

      {expanded && (
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {sources.map((src) => (
            <div
              key={`${src.chunkId}-${src.index}`}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="truncate font-medium text-slate-200">
                  <span className="mr-1.5 text-indigo-400">[Source {src.index}]</span>
                  {src.originalFilename}
                </p>
                <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  {Math.round(src.similarity * 100)}%
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {src.pageNumber !== null ? `Page ${src.pageNumber} · ` : ''}
                Chunk #{src.chunkIndex + 1}
              </p>
              <p className="mt-1.5 line-clamp-3 leading-relaxed text-slate-300">
                {src.snippet}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
