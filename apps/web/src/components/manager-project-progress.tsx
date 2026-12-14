'use client';

import { memo, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { fullName, initials } from '@/lib/format';

const DONE = ['completed', 'approved'];

/* 5-state legend mapping (Zoho/manager report) */
const STATES = [
  { key: 'open', label: 'Open', color: '#10b981' },
  { key: 'inprogress', label: 'In Progress', color: '#0ea5e9' },
  { key: 'active', label: 'Active', color: '#eab308' },
  { key: 'onhold', label: 'On Hold', color: '#ef4444' },
  { key: 'completed', label: 'Completed', color: '#2563eb' },
] as const;

function stateOf(t: any): string {
  if (DONE.includes(t.status)) return 'completed';
  if (t.status === 'on_hold' || t.status === 'cancelled') return 'onhold';
  if (['in_review', 'client_review', 'changes_requested'].includes(t.status)) return 'active';
  if (t.status === 'in_progress') return 'inprogress';
  return 'open';
}

function Crown({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 14" className={className} fill="none">
      <path d="M2 12 L2 6 L6 9 L9 3 L12 8 L15 3 L18 9 L22 6 L22 12 Z" fill="#fbbf24" stroke="#d97706" strokeWidth="1" strokeLinejoin="round" />
      <circle cx="2" cy="5" r="1.4" fill="#fbbf24" stroke="#d97706" strokeWidth="0.8" />
      <circle cx="12" cy="2.4" r="1.4" fill="#fbbf24" stroke="#d97706" strokeWidth="0.8" />
      <circle cx="22" cy="5" r="1.4" fill="#fbbf24" stroke="#d97706" strokeWidth="0.8" />
      <rect x="2" y="12" width="20" height="2" rx="1" fill="#f59e0b" />
    </svg>
  );
}

/**
 * Manager / team-lead purple progress bar with crown-topped avatar
 * + "Team project status report" donut popover.
 */
function ManagerProjectProgressWidgetImpl({
  tasks, manager, label, compact = false, className,
}: {
  tasks: any[];
  manager?: any;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [hoverSeg, setHoverSeg] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const stats = useMemo(() => {
    const counts: Record<string, number> = { open: 0, inprogress: 0, active: 0, onhold: 0, completed: 0 };
    let weighted = 0;
    for (const t of tasks ?? []) {
      counts[stateOf(t)]++;
      const p = typeof t.progress === 'number' ? t.progress : DONE.includes(t.status) ? 100 : ['in_review', 'client_review'].includes(t.status) ? 80 : t.status === 'in_progress' ? 50 : 0;
      weighted += p;
    }
    const total = (tasks ?? []).length;
    return { counts, total, pct: total ? Math.round(weighted / total) : 0 };
  }, [tasks]);

  const name = manager ? fullName(manager) : label ?? 'Project Manager';
  const ini = manager ? initials(manager.firstName, manager.lastName) : (label ?? 'PM').slice(0, 2).toUpperCase();
  const show = open || hovered;

  const updatePos = () => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return;
    const w = 260;
    setPos({ top: r.bottom + 6, left: Math.min(Math.max(8, r.left), window.innerWidth - w - 8) });
  };

  // donut geometry
  const R = 15.5, C = 2 * Math.PI * R;
  let acc = 0;
  const segs = STATES.map((s) => {
    const frac = stats.total ? stats.counts[s.key] / stats.total : 0;
    const dash = frac * C;
    const offset = -acc * C;
    acc += frac;
    return { ...s, dash, offset, n: stats.counts[s.key] };
  });

  return (
    <div
      ref={wrapRef}
      className={cn('relative select-none', className)}
      onMouseEnter={() => { setHovered(true); updatePos(); }}
      onMouseLeave={() => setHovered(false)}
    >
      <button type="button" onClick={() => { setOpen((v) => !v); updatePos(); }} className="block w-full text-left" aria-label="Team project status">
        <div className={cn('relative h-8 w-full rounded-lg bg-[#f3d9fa]', compact && 'h-6')}>
          <div
            className="absolute inset-y-0 left-0 overflow-hidden rounded-lg bg-gradient-to-r from-[#c048d8] to-[#10b981] transition-all duration-700"
            style={{ width: `${Math.max(stats.pct > 0 ? 6 : 0, stats.pct)}%` }}
          >
            <div className="absolute inset-0 opacity-40" style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.7) 0 2px, transparent 2px 6px)' }} />
          </div>
          {/* crowned manager avatar at fill tip */}
          <span className="absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `clamp(16px, ${stats.pct}%, calc(100% - 16px))` }}>
            <Crown className="mx-auto -mb-0.5 h-3 w-5 drop-shadow" />
            <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-emerald-500 to-emerald-600 text-[8px] font-extrabold text-white shadow-md">
              {ini}
            </span>
          </span>
        </div>
        {!compact && <p className="mt-1 truncate text-[10px] font-semibold text-slate-500">{name} · Project Manager</p>}
      </button>

      {show && pos && typeof document !== 'undefined' && createPortal(
        <div className="fixed z-[9999] w-[260px] rounded-2xl border border-slate-100 bg-white dark:bg-[#111113] p-3 shadow-xl" style={{ top: pos.top, left: pos.left }}>
          <div className="rounded-xl bg-[#eff2f7] p-4">
            <p className="mb-3 text-[12px] font-extrabold text-slate-800 dark:text-zinc-100">Team project status report</p>
            <div className="flex items-center gap-3">
              {/* 5-segment donut */}
              <div className="relative h-16 w-16 shrink-0">
                <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
                  {segs.map((s) => s.dash > 0 && (
                    <circle
                      key={s.key} cx="18" cy="18" r={R} fill="none" stroke={s.color} strokeWidth="5"
                      strokeDasharray={`${s.dash} ${C - s.dash}`} strokeDashoffset={s.offset}
                      className="cursor-pointer transition-opacity"
                      opacity={hoverSeg && hoverSeg !== s.key ? 0.3 : 1}
                      onMouseEnter={() => setHoverSeg(s.key)}
                      onMouseLeave={() => setHoverSeg(null)}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[12px] font-extrabold tabular-nums text-slate-800 dark:text-zinc-100">{stats.pct}%</span>
                  <span className="text-[7.5px] font-bold uppercase text-slate-400">done</span>
                </div>
              </div>
              {/* legend */}
              <div className="min-w-0 flex-1 space-y-1">
                {segs.map((s) => (
                  <div
                    key={s.key}
                    onMouseEnter={() => setHoverSeg(s.key)}
                    onMouseLeave={() => setHoverSeg(null)}
                    className={cn('flex items-center gap-1.5 rounded-md px-1 py-0.5 transition', hoverSeg === s.key && 'bg-white/70 dark:bg-[#111113]/70')}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                    <span className="flex-1 truncate text-[9.5px] font-semibold text-slate-600">{s.label}</span>
                    <span className="text-[10px] font-extrabold tabular-nums text-slate-800 dark:text-zinc-100">{s.n}</span>
                  </div>
                ))}
              </div>
            </div>
            <p className="mt-2.5 border-t border-slate-200/60 pt-2 text-[9px] font-bold text-slate-400">{name} · {stats.total} task{stats.total === 1 ? '' : 's'} managed</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

export const ManagerProjectProgressWidget = memo(ManagerProjectProgressWidgetImpl);
