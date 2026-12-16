'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';
import { speakHindiAlert } from '@/lib/hindi-voice';
import { useToast } from '@/components/ui/toast';

/* ---------- minimal soft-tinted status pills ---------- */
export const TASK_STATUS_STYLE: Record<string, { pill: string; dot: string; label: string }> = {
  todo: { pill: 'bg-slate-100 text-slate-700 border-slate-200/90 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700', dot: 'bg-slate-400', label: 'Not Started' },
  in_progress: { pill: 'bg-blue-50 text-blue-700 border-blue-200/90 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/70', dot: 'bg-blue-500', label: 'In Progress' },
  in_review: { pill: 'bg-amber-50 text-amber-700 border-amber-200/90 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70', dot: 'bg-amber-500', label: 'Internal Review' },
  changes_requested: { pill: 'bg-orange-50 text-orange-700 border-orange-200/90 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/70', dot: 'bg-orange-500', label: 'Revisions Required' },
  client_review: { pill: 'bg-teal-50 text-teal-700 border-teal-200/90 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/70', dot: 'bg-teal-500', label: 'Awaiting Client Approval' },
  on_hold: { pill: 'bg-slate-100 text-slate-600 border-slate-200/90 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700', dot: 'bg-slate-400', label: 'On Hold' },
  completed: { pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/90 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70', dot: 'bg-emerald-500', label: 'Completed' },
  approved: { pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/90 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70', dot: 'bg-emerald-500', label: 'Completed' },
  cancelled: { pill: 'bg-rose-50 text-rose-600 border-rose-200/90 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70', dot: 'bg-rose-400', label: 'Cancelled' },
};

export function taskStatusStyle(s: string) {
  return TASK_STATUS_STYLE[s] ?? { pill: 'bg-slate-100 text-slate-700 border-slate-200/90 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700', dot: 'bg-slate-400', label: s };
}

const QUICK_STATUSES: { key: string; label: string; dot: string }[] = [
  { key: 'todo', label: 'Not Started', dot: 'bg-slate-500' },
  { key: 'in_progress', label: 'In Progress', dot: 'bg-blue-600' },
  { key: 'in_review', label: 'Internal Review', dot: 'bg-amber-500' },
  { key: 'changes_requested', label: 'Revisions Required', dot: 'bg-orange-500' },
  { key: 'completed', label: 'Completed', dot: 'bg-emerald-600' },
];

/** Clickable colored status pill → Approve/Reject + quick status switcher popover. */
export function StatusBadgePopover({
  task: t, isManagerViewer, viewerRole, viewerId, onStatus, onReview,
}: {
  task: any;
  isManagerViewer: boolean;
  viewerRole?: string;
  viewerId?: string;
  onStatus?: (id: string, status: string) => void;
  onReview?: (id: string, action: 'approve' | 'changes', feedback?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const { user } = useAuth();
  const toast = useToast();
  const st = taskStatusStyle(t.status);
  const isStrategistViewer = viewerRole === 'strategist';
  const canReview = !!onReview && t.status === 'in_review' && (isManagerViewer || t.approverId === viewerId);
  const canApprove = isManagerViewer || isStrategistViewer || t.approverId === viewerId || viewerRole === 'admin';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Node;
      if (btnRef.current?.contains(el)) return;
      if ((el as HTMLElement).closest?.('[data-status-popover]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: Math.min(Math.max(8, r.left + r.width / 2 - 105), Math.max(8, window.innerWidth - 224)) });
    }
    setOpen((o) => !o);
  };
  const close = () => { setOpen(false); setRejecting(false); setNote(''); };

  const approve = () => {
    if (canReview) onReview!(t.id, 'approve');
    else onStatus?.(t.id, 'completed');
    speakHindiAlert('task_completed', { id: `task_completed:${t.id}`, gender: user?.gender });
    toast.success('Task approved');
    close();
  };
  const reject = () => {
    if (canReview) onReview!(t.id, 'changes', note.trim() || undefined);
    else onStatus?.(t.id, 'changes_requested');
    toast.success('Sent back for revisions');
    close();
  };
  const pick = (s: string) => { onStatus?.(t.id, s); close(); };

  return (
    <div className="relative w-full">
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => { e.stopPropagation(); toggle(); }}
        className={cn('inline-flex w-auto cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide transition-all hover:opacity-85', st.pill)}
      >
        <span className={cn('h-1.5 w-1.5 rounded-full', st.dot)} />
        {st.label}
      </button>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          data-status-popover
          className="fixed z-[9999] w-[210px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
          style={{ top: pos.top, left: pos.left }}
          onClick={(e) => e.stopPropagation()}
        >
          {canApprove && (
            <>
              <button
                type="button"
                onClick={approve}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-emerald-600 transition hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
              >
                <CheckCircle2 className="h-4 w-4" /> Approve Task
              </button>
              {rejecting ? (
                <div className="px-1 pb-1">
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Reason (optional)…"
                    rows={2}
                    className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:ring-2 focus:ring-rose-400/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  />
                  <div className="flex gap-1.5">
                    <button type="button" onClick={reject} className="flex-1 rounded-lg bg-rose-600 px-2 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700">Send</button>
                    <button type="button" onClick={() => setRejecting(false)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-500 dark:border-zinc-700 dark:text-zinc-400">Back</button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRejecting(true)}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <XCircle className="h-4 w-4" /> Reject / Request Revisions
                </button>
              )}
            </>
          )}
          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <p className="px-3 pb-1 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Change Status:</p>
          {QUICK_STATUSES.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => pick(s.key)}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-medium transition',
                t.status === s.key ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800',
              )}
            >
              <span className={cn('h-2 w-2 rounded-full', s.dot)} /> {s.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
