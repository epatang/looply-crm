'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { X, ArrowRight, Clock } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { fullName, fmtDate } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';

const DONE = ['completed', 'approved'];

function isDone(t: any) { return DONE.includes(t.status); }
function isOverdueT(t: any) {
  if (isDone(t) || !t.deadline) return false;
  return new Date(t.deadline).getTime() < Date.now();
}
function assigneeIds(t: any): string[] {
  return (t.assignees ?? []).map((a: any) => a.userId ?? a.user?.id).filter(Boolean);
}
function bucketOf(t: any): 'done' | 'active' | 'pending' | 'todo' {
  if (isDone(t)) return 'done';
  if (isOverdueT(t)) return 'pending';
  if (['in_progress', 'in_review', 'client_review', 'changes_requested'].includes(t.status)) return 'active';
  return 'todo';
}
function emptySeg() { return { done: 0, active: 0, pending: 0, todo: 0 }; }
function segOf(list: any[]) {
  const c = emptySeg();
  for (const t of list) c[bucketOf(t)]++;
  return c;
}

const SEGMENTS = [
  { key: 'done', label: 'Completed', color: '#10B981', filter: 'completed' },
  { key: 'active', label: 'In Progress', color: '#F59E0B', filter: 'in_progress' },
  { key: 'pending', label: 'Pending', color: '#F43F5E', filter: 'overdue' },
  { key: 'todo', label: 'Todo', color: '#64748B', darkColor: '#52525B', filter: 'todo' },
] as const;

type StatusKey = 'all' | 'done' | 'active' | 'pending' | 'todo';

const STATUS_TITLES: Record<StatusKey, string> = {
  all: 'All Tasks',
  done: 'Completed Tasks',
  active: 'In Progress Tasks',
  pending: 'Pending Tasks',
  todo: 'Todo Tasks',
};

const EMPTY_MESSAGES: Record<StatusKey, string> = {
  all: 'No tasks yet.',
  done: 'No completed tasks yet.',
  active: 'No tasks in progress yet — tasks appear here once moved to In Progress.',
  pending: 'No pending tasks right now.',
  todo: 'No todo tasks right now.',
};

function dueLabel(t: any): { text: string; cls: string } {
  if (!t.deadline) return { text: 'No due date', cls: 'text-slate-400 dark:text-zinc-500' };
  const d = new Date(t.deadline);
  const days = Math.ceil((d.getTime() - Date.now()) / 86400000);
  if (days < 0 && !isDone(t)) return { text: `${Math.abs(days)}d overdue`, cls: 'text-rose-600 dark:text-rose-400 font-semibold' };
  if (days === 0 && !isDone(t)) return { text: 'Due today', cls: 'text-amber-600 dark:text-amber-400 font-semibold' };
  return { text: fmtDate(d), cls: 'text-slate-500 dark:text-zinc-400' };
}

/**
 * Compact TASK COMPLETION donut.
 * Admin: ring shows overall team completion; clicking any arc/legend row opens a
 * direct "Tasks by Status" list. Non-admin: strictly personal progress, no modal.
 */
export function TaskCompletionDonut({
  tasks,
  allTasks,
  members: _members,
  memberId: _memberId,
  onMemberChange: _onMemberChange,
  className,
  variant = 'default',
  title,
}: {
  tasks: any[];
  /** Unfiltered task set for the admin ring (falls back to `tasks`). */
  allTasks?: any[];
  /** @deprecated member-breakdown props kept for call-site compatibility */
  members?: any[];
  memberId?: string;
  onMemberChange?: (id: string) => void;
  className?: string;
  /** 'kpi' = dashboard KPI-cell variant: 112px ring, larger center %, legend below. */
  variant?: 'default' | 'kpi';
  title?: string;
}) {
  const { user, role } = useAuth();
  const router = useRouter();
  const normalizedRole = String(role ?? '').toUpperCase();
  const isAdmin = role === 'admin' || ['SUPER_ADMIN', 'ADMIN', 'OWNER'].includes(normalizedRole);

  const [open, setOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusKey>('all');
  const cardRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  // Click-only modal: outside click / Esc dismisses. The dialog is portaled to
  // document.body, so it sits OUTSIDE cardRef — check modalRef too or every
  // inner click (status pills, rows) would be treated as an outside click.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (cardRef.current?.contains(t) || modalRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  // Ring scope: admin → overall team (allTasks ?? tasks); others → strictly personal.
  const scoped = useMemo(() => {
    if (isAdmin) return allTasks ?? tasks;
    const uid = user?.id;
    if (!uid) return tasks;
    return tasks.filter((t) => assigneeIds(t).includes(uid) || t.createdById === uid || t.ownerId === uid);
  }, [tasks, allTasks, isAdmin, user?.id]);

  const seg = useMemo(() => segOf(scoped), [scoped]);
  const total = scoped.length;
  // Weighted completion: average of each task's progress %.
  const STATUS_PCT: Record<string, number> = {
    completed: 100, approved: 100, in_review: 80, client_review: 85,
    in_progress: 50, changes_requested: 50,
  };
  const taskPct = (t: any) => (typeof t?.progress === 'number' ? t.progress : (STATUS_PCT[t?.status] ?? 0));
  const pct = total ? Math.round(scoped.reduce((s, t) => s + taskPct(t), 0) / total) : 0;

  const openStatusList = (s: StatusKey) => { setStatusFilter(s); setOpen(true); };

  // Donut geometry — all 4 segments always render; zero-count arcs get a muted min-sliver.
  const kpi = variant === 'kpi';
  const SIZE = kpi ? 112 : 140, STROKE = kpi ? 13 : 15, R = (SIZE - STROKE) / 2, C = 2 * Math.PI * R;
  const GAP = total > 1 ? 2.5 : 0;
  const MIN_ARC = C * 0.035; // ~3.5% muted sliver so every color is always visible
  let acc = 0;
  const arcs = SEGMENTS.map((s) => {
    const n = seg[s.key as keyof typeof seg];
    const frac = total ? n / total : 0;
    const active = n > 0;
    const len = active ? Math.max(0, frac * C - (frac > 0 ? (GAP / 360) * C : 0)) : MIN_ARC;
    const arc = { ...s, n, active, dash: len, offset: -acc, color: active ? s.color : (s.key === 'active' ? '#FCD34D' : s.color) };
    acc += active ? frac * C : MIN_ARC;
    return arc;
  });

  const ring = (
    <div className={cn('relative shrink-0', kpi ? 'h-[112px] w-[112px]' : 'h-[140px] w-[140px]')}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-slate-100 dark:stroke-zinc-800" />
        {arcs.map((a) => (
          <circle
            key={a.key}
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={R}
            fill="none"
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={`${a.dash} ${C - a.dash}`}
            strokeDashoffset={a.offset}
            className={cn(!a.active && 'opacity-40')}
            style={a.key === 'todo' ? (a.active ? { stroke: a.color } : { stroke: a.color, opacity: 0.4 }) : { stroke: a.color, opacity: a.active ? 1 : 0.4 }}
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('font-extrabold tabular-nums leading-none text-[#0F172A] dark:text-[#FFFFFF]', kpi ? 'text-xl' : 'text-2xl')}>{pct}%</span>
        <span className={cn('font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400', kpi ? 'mt-0.5 text-[9px]' : 'mt-1 text-[10px]')}>{total} {total === 1 ? 'task' : 'tasks'}</span>
      </div>
    </div>
  );

  // Tasks matching the active status filter (same `scoped` dataset as the ring).
  const filteredTasks = useMemo(() => {
    if (statusFilter === 'all') return scoped;
    return scoped.filter((t) => bucketOf(t) === statusFilter);
  }, [scoped, statusFilter]);

  return (
    <div ref={cardRef} className={cn('relative flex min-w-0 w-full flex-col justify-between overflow-visible rounded-2xl border border-slate-200 bg-white/95 p-3.5 dark:border-zinc-800 dark:bg-[#111113]', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">{title ?? 'Task Completion'}</p>
        {isAdmin && (
          <span className="hidden text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 sm:inline">Click for details</span>
        )}
      </div>

      <div className={cn('flex flex-1 flex-wrap items-center justify-center gap-x-6 gap-y-2 py-2', kpi ? 'flex-col gap-3' : 'px-2')}>
        {isAdmin ? (
          <div
            role="button"
            tabIndex={0}
            onClick={() => openStatusList('all')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStatusList('all'); } }}
            className="block cursor-pointer rounded-full transition hover:ring-2 hover:ring-emerald-400/60 focus:outline-none"
            title="Task status breakdown"
            aria-expanded={open}
          >
            <span className="relative block">
              {ring}
              {/* Arc-level click targets: transparent wedge buttons over each segment */}
              {arcs.map((a) => {
                const startDeg = (a.offset / C) * 360 - 90;
                const spanDeg = (a.dash / C) * 360;
                const rad = (d: number) => (d * Math.PI) / 180;
                const x1 = 50 + 50 * Math.cos(rad(startDeg));
                const y1 = 50 + 50 * Math.sin(rad(startDeg));
                const x2 = 50 + 50 * Math.cos(rad(startDeg + spanDeg));
                const y2 = 50 + 50 * Math.sin(rad(startDeg + spanDeg));
                return (
                  <button
                    key={a.key}
                    type="button"
                    aria-label={`${a.label} tasks`}
                    title={`${a.label} (${a.n})`}
                    onClick={(e) => { e.stopPropagation(); openStatusList(a.key as StatusKey); }}
                    className="absolute inset-0 h-full w-full cursor-pointer rounded-full"
                    style={{ clipPath: `polygon(50% 50%, ${x1}% ${y1}%, ${x2}% ${y2}%)` }}
                  />
                );
              })}
            </span>
          </div>
        ) : (
          ring
        )}
        <div className={cn('min-w-0', kpi ? 'grid w-full grid-cols-2 gap-x-2 gap-y-1 space-y-0' : 'w-[125px] shrink-0 space-y-2.5')}>
          {SEGMENTS.map((s) => {
            const cls = cn('flex w-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 font-semibold text-slate-500 transition dark:text-zinc-400', kpi ? 'text-[9px]' : 'text-[11px]', isAdmin && 'cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-800/70');
            const inner = (
              <>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: seg[s.key as keyof typeof seg] > 0 ? s.color : (s.key === 'active' ? '#FCD34D' : s.key === 'todo' ? '#94A3B8' : s.color), opacity: seg[s.key as keyof typeof seg] > 0 ? 1 : 0.5 }} />
                <span>{s.label}</span>
                <span className="ml-auto tabular-nums text-[#0F172A] dark:text-zinc-100">{seg[s.key as keyof typeof seg]}</span>
              </>
            );
            return isAdmin ? (
              <button key={s.key} type="button" className={cls} onClick={(e) => { e.stopPropagation(); openStatusList(s.key as StatusKey); }}>
                {inner}
              </button>
            ) : (
              <div key={s.key} className={cls}>{inner}</div>
            );
          })}
        </div>
      </div>

      {/* Direct "Tasks by Status" modal */}
      {open && isAdmin && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div
            ref={modalRef}
            className="flex max-h-[85vh] w-[94vw] max-w-2xl animate-scale-in flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_24px_60px_-15px_rgba(0,0,0,0.25)] dark:border-zinc-800 dark:bg-[#111113]"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-zinc-800/80">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{STATUS_TITLES[statusFilter]} <span className="text-slate-400 dark:text-zinc-500">({filteredTasks.length})</span></h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Direct task list for the selected status</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Status switcher pills */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-6 py-3 dark:border-zinc-800/80">
              {([...SEGMENTS.map((s) => s.key), 'all'] as StatusKey[]).map((k) => {
                const meta = k === 'all' ? { label: `All (${total})`, color: '#059669' } : { label: `${SEGMENTS.find((s) => s.key === k)!.label} (${seg[k as keyof typeof seg]})`, color: SEGMENTS.find((s) => s.key === k)!.color };
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setStatusFilter(k); }}
                    className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition', statusFilter === k ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-zinc-700 dark:text-zinc-400')}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.color }} />
                    {meta.label}
                  </button>
                );
              })}
            </div>

            {/* Task rows */}
            <div className="grid grid-cols-1 gap-2 overflow-y-auto p-4">
              {filteredTasks.length === 0 && (
                <p className="flex items-center justify-center gap-2 py-12 text-center text-xs font-medium text-slate-400 dark:text-zinc-500">
                  <Clock className="h-3.5 w-3.5" /> {EMPTY_MESSAGES[statusFilter]}
                </p>
              )}
              {filteredTasks.map((t) => {
                const owner = t.assignees?.[0]?.user ?? t.assignees?.[0];
                const due = dueLabel(t);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => { setOpen(false); router.push(`/tasks/${t.id}`); }}
                    className="flex w-full items-center gap-3 rounded-2xl border border-slate-200/80 px-3.5 py-2.5 text-left transition hover:border-emerald-300 hover:bg-slate-50 dark:border-zinc-800 dark:hover:border-emerald-500/40 dark:hover:bg-zinc-900/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold text-slate-800 dark:text-zinc-100">{t.title}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px]">
                        {owner && (
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-500 dark:text-zinc-400">
                            <UserAvatar user={owner} size="xs" /> {fullName(owner)}
                          </span>
                        )}
                        <span className={due.cls}>{due.text}</span>
                        {t.project?.name && (
                          <span className="rounded-full bg-slate-100 px-2 py-px text-[9.5px] font-bold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">{t.project.name}</span>
                        )}
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:text-emerald-500 dark:text-zinc-600" />
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="border-t border-slate-100 px-6 py-3 dark:border-zinc-800/80">
              <button
                type="button"
                onClick={() => { setOpen(false); router.push(`/tasks?status=${SEGMENTS.find((s) => s.key === statusFilter)?.filter ?? 'all'}`); }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 transition hover:text-emerald-700 dark:text-emerald-400"
              >
                Go to Tasks Page <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
