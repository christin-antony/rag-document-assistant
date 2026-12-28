import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { DocumentStatus } from '../types/api';

const STYLES: Record<
  DocumentStatus,
  { className: string; label: string; icon: typeof CheckCircle2; spin?: boolean }
> = {
  UPLOADED: {
    className: 'bg-sky-500/10 text-sky-300 ring-sky-500/20',
    label: 'Uploaded',
    icon: Clock,
  },
  PROCESSING: {
    className: 'bg-amber-500/10 text-amber-300 ring-amber-500/20',
    label: 'Processing',
    icon: Loader2,
    spin: true,
  },
  COMPLETED: {
    className: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20',
    label: 'Completed',
    icon: CheckCircle2,
  },
  FAILED: {
    className: 'bg-rose-500/10 text-rose-300 ring-rose-500/20',
    label: 'Failed',
    icon: AlertCircle,
  },
};

export function DocumentStatusBadge({ status }: { status: DocumentStatus }) {
  const cfg = STYLES[status] ?? STYLES.UPLOADED;
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${cfg.className}`}
    >
      <Icon className={`h-3.5 w-3.5 ${cfg.spin ? 'animate-spin' : ''}`} />
      {cfg.label}
    </span>
  );
}
