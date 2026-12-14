'use client';

import { memo, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { fullName, initials } from '@/lib/format';

const DONE = ['completed', 'approved'];

function pctOf(t: any): number {
  if (typeof t.progress === 'number') return Math.max(0, Math.min(100, Math.round(t.progress)));
  return DONE.includes(t.status) ? 100 : ['in_review', 'client_review'].includes(t.status) ? 80 : t.status === 'in_progress' ? 50 : 0;
}

const fmtMDY = (d?: string) => {
  if (!d) return '—';
  const x = new Date(d);
  return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`;
};

function scheduleInfo(t: any, pct: number) {
  if (DONE.includes(t.status) || pct >= 100) return { text: 'Completed', cls: 'text-emerald-600 dark:text-emerald-400' };
  if (!t.deadline) return { text: 'No deadline set', cls: 'text-slate-400' };
  const days = Math.ceil((new Date(t.deadline).getTime() - Date.now()) / 86400000);
  if (days < 0) return { text: `${Math.abs(days)} day(s) behind schedule`, cls: 'text-rose-600 dark:text-rose-400' };
  return { text: `On track • ${String(days).padStart(2, '0')} day(s) left`, cls: 'text-emerald-600 dark:text-emerald-400' };
}

/**
 * Textured employee task-progress bar with floating avatar tip
 * + hover/tap "Task progress" popover card.
 */
function EmployeeTaskProgressWidgetImpl({
  task, label, compact = false, className,
}: {
  task: any;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const pct = useMemo(() => pctOf(task), [task]);
  const owner = task?.assignees?.[0]?.user ?? task?.assignees?.[0];
  const ownerName = owner ? fullName(owner) : 'Unassigned';
  const sched = useMemo(() => scheduleInfo(task, pct), [task, pct]);
  const delayed = sched.cls === 'text-rose-600 dark:text-rose-400';
  const trackCls = delayed ? 'bg-[#fbd5c8] dark:bg-rose-500/15' : pct >= 100 || sched.cls === 'text-emerald-600 dark:text-emerald-400' ? 'bg-[#ECFDF5] dark:bg-emerald-500/15' : 'bg-[#ECFDF5] dark:bg-emerald-500/15';
  const fillCls = delayed ? 'from-[#fb923c] to-[#f43f5e]' : 'from-emerald-400 to-emerald-500';

  const startD = task?.startDate ?? task?.createdAt;
  const endD = task?.deadline ?? task?.completedAt;

  const show = open || hovered;

  const updatePos = () => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return;
    const w = 240;
    setPos({
      top: r.bottom + 6,
      left: Math.min(Math.max(8, r.left), window.innerWidth - w - 8),
    });
  };

  return (
    <div
      ref={wrapRef}
      className={cn('relative select-none', className)}
      onMouseEnter={() => { setHovered(true); updatePos(); }}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); updatePos(); }}
        className="block w-full text-left"
        aria-label="Task progress details"
      >
        {/* textured track + fill */}
        <div className={cn('relative h-8 w-full overflow-visible rounded-lg', trackCls, compact && 'h-6')}>
          <div
            className={cn('absolute inset-y-0 left-0 overflow-hidden rounded-lg bg-gradient-to-r transition-all duration-700', fillCls)}
            style={{ width: `${Math.max(pct > 0 ? 6 : 0, pct)}%` }}
          >
            {/* diagonal crosshatch pattern */}
            <div
              className="absolute inset-0 opacity-30"
              style={{
                backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.55) 0 3px, transparent 3px 7px)',
              }}
            />
          </div>
          {/* floating avatar at progress tip */}
          <span
            className="absolute top-1/2 z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-emerald-500 to-teal-600 text-[8px] font-extrabold text-white shadow-md transition-all duration-500"
            style={{ left: `clamp(14px, ${pct}%, calc(100% - 14px))` }}
          >
            {owner ? initials(owner.firstName, owner.lastName) : '?'}
          </span>
        </div>
        {!compact && (
          <p className="mt-1 truncate text-[10px] font-semibold text-slate-500">{label ?? task?.title ?? 'Task'}</p>
        )}
      </button>

      {/* floating Task progress popover — portaled so table overflow never clips it */}
      {show && pos && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed z-[9999] w-60 rounded-2xl border border-slate-100 bg-white dark:bg-[#111113] p-4 shadow-xl"
          style={{ top: pos.top, left: pos.left }}
        >
          <p className="mb-3 text-[12px] font-extrabold text-slate-800 dark:text-zinc-100">Task progress</p>
          <div className="flex items-center gap-3">
            {/* donut ring */}
            <div className="relative h-14 w-14 shrink-0">
              <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
                <circle cx="18" cy="18" r="15.5" fill="none" stroke="#e2e8f0" strokeWidth="4" />
                <circle
                  cx="18" cy="18" r="15.5" fill="none" stroke="#3b82f6" strokeWidth="4" strokeLinecap="round"
                  strokeDasharray={`${pct} ${100 - pct}`} className="transition-all duration-700"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold text-blue-600 dark:text-blue-400">{pct}%</span>
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate text-[11px] font-bold text-slate-700">{ownerName}</p>
              <p className="text-[9.5px] tabular-nums text-slate-400">{fmtMDY(startD)} to {fmtMDY(endD)}</p>
              <p className={cn('text-[9.5px] font-bold', sched.cls)}>{sched.text}</p>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

export const EmployeeTaskProgressWidget = memo(EmployeeTaskProgressWidgetImpl);
