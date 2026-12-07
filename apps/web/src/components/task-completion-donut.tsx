'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName, initials } from '@/lib/format';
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
  { key: 'done', label: 'Done', color: '#10B981' },
  { key: 'active', label: 'Active', color: '#F59E0B' },
  { key: 'pending', label: 'Pending', color: '#F43F5E' },
  { key: 'todo', label: 'Todo', color: '#64748B', darkColor: '#52525B' },
] as const;

const BREAKDOWN_SECTIONS = [
  { key: 'done', title: 'Completed', hint: 'Done', color: '#10B981' },
  { key: 'active', title: 'In Progress', hint: 'Active', color: '#F59E0B' },
  { key: 'pending', title: 'Pending / Overdue', hint: 'Pending', color: '#F43F5E' },
  { key: 'todo', title: 'Not Started', hint: 'Todo', color: '#64748B' },
] as const;

/**
 * Compact TASK COMPLETION donut.
 * Admin: ring always shows overall team completion; clicking the ring opens a
 * member-wise status breakdown (click a member to filter the task list below).
 * Non-admin: strictly personal progress, no dropdown, no breakdown.
 */
export function TaskCompletionDonut({
  tasks,
  allTasks,
  members,
  memberId,
  onMemberChange,
  className,
  variant = 'default',
  title,
}: {
  tasks: any[];
  /** Unfiltered task set for the admin ring + breakdown (falls back to `tasks`). */
  allTasks?: any[];
  members?: any[];
  memberId?: string;
  onMemberChange?: (id: string) => void;
  className?: string;
  /** 'kpi' = dashboard KPI-cell variant: 112px ring, larger center %, legend below. */
  variant?: 'default' | 'kpi';
  title?: string;
}) {
  const { user, role } = useAuth();
  const normalizedRole = String(role ?? '').toUpperCase();
  const isAdmin = role === 'admin' || ['SUPER_ADMIN', 'ADMIN', 'OWNER'].includes(normalizedRole);

  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const cancelClose = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setHoverOpen(false), 150);
  };

  // Pinned popover: outside click / Esc dismisses.
  useEffect(() => {
    if (!pinned) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (cardRef.current?.contains(t)) return;
      setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPinned(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [pinned]);

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  const breakdownVisible = (hoverOpen || pinned) && isAdmin;
  const closeBreakdown = () => { setHoverOpen(false); setPinned(false); };

  // Lazily fetch team directory for the admin breakdown when parent didn't supply it.
  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: isAdmin && !members,
    staleTime: 60_000,
  });
  const memberList = useMemo(() => {
    const raw = members ?? usersData?.users ?? usersData ?? [];
    return (Array.isArray(raw) ? raw : []).filter((u: any) => u.isActive !== false);
  }, [members, usersData]);

  // Ring scope: admin → overall team (allTasks ?? tasks); others → strictly personal.
  const scoped = useMemo(() => {
    if (isAdmin) return allTasks ?? tasks;
    const uid = user?.id;
    if (!uid) return tasks;
    return tasks.filter((t) => assigneeIds(t).includes(uid) || t.createdById === uid || t.ownerId === uid);
  }, [tasks, allTasks, isAdmin, user?.id]);

  const seg = useMemo(() => segOf(scoped), [scoped]);
  const total = scoped.length;
  // Weighted completion: average of each task's progress % (backend taskProgress:
  // completed/approved=100, in_review=80, client_review=85, in_progress/changes_requested=50, else 0).
  const STATUS_PCT: Record<string, number> = {
    completed: 100, approved: 100, in_review: 80, client_review: 85,
    in_progress: 50, changes_requested: 50,
  };
  const taskPct = (t: any) => (typeof t?.progress === 'number' ? t.progress : (STATUS_PCT[t?.status] ?? 0));
  const pct = total ? Math.round(scoped.reduce((s, t) => s + taskPct(t), 0) / total) : 0;

  // Member-wise breakdown (admin only) — computed from the unfiltered set.
  const breakdown = useMemo(() => {
    if (!isAdmin) return null;
    const source = allTasks ?? tasks;
    const rows = memberList.map((u: any) => {
      const mine = source.filter((t: any) => assigneeIds(t).includes(u.id));
      const counts = segOf(mine);
      const activeTitles = mine.filter((t: any) => bucketOf(t) === 'active').slice(0, 2).map((t: any) => t.title);
      return { user: u, counts, total: mine.length, activeTitles };
    }).filter((r) => r.total > 0);
    const unassigned = source.filter((t: any) => assigneeIds(t).length === 0);
    const unCounts = segOf(unassigned);
    return { rows, unassigned: unassigned.length ? { counts: unCounts, total: unassigned.length } : null };
  }, [isAdmin, allTasks, tasks, memberList]);

  // Donut geometry — default 164px ring / kpi 112px ring, rounded caps, small gaps
  const kpi = variant === 'kpi';
  const SIZE = kpi ? 112 : 140, STROKE = kpi ? 13 : 15, R = (SIZE - STROKE) / 2, C = 2 * Math.PI * R;
  const GAP = total > 1 ? 2.5 : 0; // degrees of breathing room between arcs
  let acc = 0;
  const arcs = SEGMENTS.map((s) => {
    const n = seg[s.key as keyof typeof seg];
    const frac = total ? n / total : 0;
    const len = Math.max(0, frac * C - (frac > 0 ? (GAP / 360) * C : 0));
    const arc = { ...s, n, dash: len, offset: -acc };
    acc += frac * C;
    return arc;
  });

  const ring = (
    <div className={cn('relative shrink-0', kpi ? 'h-[112px] w-[112px]' : 'h-[140px] w-[140px]')}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-slate-100 dark:stroke-zinc-800" />
        {arcs.map((a) =>
          a.n > 0 ? (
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
              className={a.key === 'todo' ? 'stroke-[#64748B] dark:stroke-[#52525B]' : undefined}
              style={a.key === 'todo' ? undefined : { stroke: a.color }}
            />
          ) : null,
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('font-extrabold tabular-nums leading-none text-slate-900 dark:text-white', kpi ? 'text-xl' : 'text-2xl')}>{pct}%</span>
        <span className={cn('font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-400', kpi ? 'mt-0.5 text-[9px]' : 'mt-1 text-[10px]')}>{total} {total === 1 ? 'task' : 'tasks'}</span>
      </div>
    </div>
  );

  return (
    <div ref={cardRef} className={cn('relative flex min-w-0 w-full flex-col justify-between overflow-visible rounded-2xl border border-slate-200 bg-white/95 p-3.5 dark:border-zinc-800 dark:bg-[#111113]', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">{title ?? 'Task Completion'}</p>
        {isAdmin && (
          <span className="hidden text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 sm:inline">Hover or click for details</span>
        )}
      </div>

      <div className={cn('flex flex-1 flex-wrap items-center justify-center gap-x-6 gap-y-2 py-2', kpi ? 'flex-col gap-3' : 'px-2')}>
        {isAdmin ? (
          <div
            ref={anchorRef}
            className="cursor-pointer rounded-full transition hover:ring-2 hover:ring-emerald-400/60"
            onMouseEnter={() => { cancelClose(); setHoverOpen(true); }}
            onMouseLeave={scheduleClose}
          >
            <button
              type="button"
              onClick={() => { setHoverOpen(true); setPinned((p) => !p); }}
              className="block rounded-full focus:outline-none"
              title="Team task status breakdown"
              aria-expanded={breakdownVisible}
            >
              {ring}
            </button>
          </div>
        ) : (
          ring
        )}
        <div className={cn('min-w-0', kpi ? 'grid w-full grid-cols-2 gap-x-2 gap-y-1 space-y-0' : 'w-[125px] shrink-0 space-y-2.5')}>
          {SEGMENTS.map((s) => (
            <div key={s.key} className={cn('flex items-center gap-1.5 whitespace-nowrap font-semibold text-slate-500 dark:text-zinc-400', kpi ? 'text-[9px]' : 'text-[11px]')}>
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', s.key === 'todo' ? 'bg-[#64748B] dark:bg-[#52525B]' : undefined)} style={s.key === 'todo' ? undefined : { background: s.color }} />
              <span>{s.label}</span>
              <span className="ml-auto tabular-nums text-slate-400 dark:text-zinc-500">{seg[s.key as keyof typeof seg]}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Admin member-wise status breakdown — hover + click floating popover */}
      {breakdownVisible && (
        <div
          ref={popRef}
          className="absolute left-1/2 top-full z-50 mt-2 max-h-72 w-72 -translate-x-1/2 animate-scale-in overflow-y-auto rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md dark:border-zinc-800 dark:bg-[#111113]/95 sm:w-80"
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
        >
            <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-zinc-700">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Team Task Status Breakdown</h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">Click a member to filter the task list</p>
              </div>
              <button type="button" onClick={() => closeBreakdown()} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[60vh] space-y-3 overflow-y-auto p-3.5">
              {/* All Team reset */}
              <button
                type="button"
                onClick={() => { onMemberChange?.('all'); closeBreakdown(); }}
                className={cn('flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition', memberId === 'all' || !memberId ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-500/40 dark:bg-emerald-500/10' : 'border-slate-200 hover:border-emerald-300 dark:border-zinc-700 dark:hover:border-emerald-500/40')}
              >
                <span className="text-[12px] font-bold text-slate-800 dark:text-zinc-100">All Team</span>
                <span className="text-[10px] font-semibold tabular-nums text-slate-500 dark:text-zinc-400">{total} tasks</span>
              </button>

              {BREAKDOWN_SECTIONS.map((sec) => {
                const rows = breakdown?.rows.filter((r) => r.counts[sec.key] > 0) ?? [];
                const un = breakdown?.unassigned && breakdown.unassigned.counts[sec.key] > 0 ? breakdown.unassigned : null;
                if (!rows.length && !un) return null;
                return (
                  <div key={sec.key}>
                    <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: sec.color }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: sec.color }} />
                      {sec.title}
                    </p>
                    <div className="space-y-1">
                      {rows.map((r) => (
                        <button
                          key={r.user.id}
                          type="button"
                          onClick={() => { onMemberChange?.(r.user.id); closeBreakdown(); }}
                          className={cn('flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition', memberId === r.user.id ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-500/40 dark:bg-emerald-500/10' : 'border-slate-200/80 hover:border-emerald-300 dark:border-zinc-700/80 dark:hover:border-emerald-500/40')}
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#18181B] text-[8px] font-bold text-white dark:bg-zinc-200 dark:text-zinc-900">
                            {initials(r.user.firstName, r.user.lastName)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11.5px] font-semibold text-slate-800 dark:text-zinc-100">{fullName(r.user)}</span>
                            {sec.key === 'active' && r.activeTitles.length > 0 && (
                              <span className="block truncate text-[9.5px] text-slate-400 dark:text-zinc-500">{r.activeTitles.join(' · ')}</span>
                            )}
                          </span>
                          <span className="shrink-0 text-[11px] font-bold tabular-nums" style={{ color: sec.color }}>{r.counts[sec.key]}</span>
                        </button>
                      ))}
                      {un && (
                        <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 dark:border-zinc-600">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-500 dark:bg-zinc-700 dark:text-zinc-300">?</span>
                          <span className="min-w-0 flex-1 text-[11.5px] font-semibold text-slate-500 dark:text-zinc-400">Unassigned</span>
                          <span className="shrink-0 text-[11px] font-bold tabular-nums" style={{ color: sec.color }}>{un.counts[sec.key]}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
        </div>
      )}
    </div>
  );
}
