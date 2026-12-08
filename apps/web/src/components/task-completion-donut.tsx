'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { ArrowRight } from 'lucide-react';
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

  const [open, setOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'done' | 'active' | 'pending'>('all');
  const cardRef = useRef<HTMLDivElement>(null);

  // Click-only breakdown: outside click / Esc dismisses.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (cardRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const breakdownVisible = open && isAdmin;
  const closeBreakdown = () => setOpen(false);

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
    const roleTag = (u: any) => {
      const s = [u.roleName, u.role?.name, u.role?.role?.name, ...(u.roleNames ?? []), u.designation, u.role].filter(Boolean).join(' ');
      if (/strateg/i.test(s)) return 'Strategist';
      if (/manager/i.test(s)) return 'Manager';
      if (/\bhr\b|human resource/i.test(s)) return 'HR';
      if (/employee/i.test(s)) return 'Employee';
      return s.trim().split(/\s+/)[0] || 'Member';
    };
    const rows = memberList.map((u: any) => {
      const mine = source.filter((t: any) => assigneeIds(t).includes(u.id));
      const counts = segOf(mine);
      const activeTasks = mine.filter((t: any) => bucketOf(t) === 'active');
      const activePct = activeTasks.length ? Math.round(activeTasks.reduce((s, t) => s + taskPct(t), 0) / activeTasks.length) : 0;
      return { user: u, counts, incomplete: counts.pending + counts.todo, total: mine.length, activePct, roleTag: roleTag(u), items: mine };
    }).filter((r) => r.total > 0);
    const unassigned = source.filter((t: any) => assigneeIds(t).length === 0);
    const unCounts = segOf(unassigned);
    return {
      rows,
      unassigned: unassigned.length
        ? { counts: unCounts, incomplete: unCounts.pending + unCounts.todo, total: unassigned.length, items: unassigned }
        : null,
    };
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
        <span className={cn('font-extrabold tabular-nums leading-none text-[#0F172A] dark:text-[#FFFFFF]', kpi ? 'text-xl' : 'text-2xl')}>{pct}%</span>
        <span className={cn('font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400', kpi ? 'mt-0.5 text-[9px]' : 'mt-1 text-[10px]')}>{total} {total === 1 ? 'task' : 'tasks'}</span>
      </div>
    </div>
  );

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
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}
            className="block cursor-pointer rounded-full transition hover:ring-2 hover:ring-emerald-400/60 focus:outline-none"
            title="Team task breakdown"
            aria-expanded={breakdownVisible}
          >
            {ring}
          </button>
        ) : (
          ring
        )}
        <div className={cn('min-w-0', kpi ? 'grid w-full grid-cols-2 gap-x-2 gap-y-1 space-y-0' : 'w-[125px] shrink-0 space-y-2.5')}>
          {SEGMENTS.map((s) => {
            const filterFor = s.key === 'done' ? 'done' : s.key === 'active' ? 'active' : 'pending';
            const inner = (
              <>
                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', s.key === 'todo' ? 'bg-[#64748B] dark:bg-[#52525B]' : undefined)} style={s.key === 'todo' ? undefined : { background: s.color }} />
                <span>{s.label}</span>
                <span className="ml-auto tabular-nums text-[#0F172A] dark:text-zinc-100">{seg[s.key as keyof typeof seg]}</span>
              </>
            );
            const cls = cn('flex w-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 font-semibold text-slate-500 transition dark:text-zinc-400', kpi ? 'text-[9px]' : 'text-[11px]', isAdmin && 'cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-800/70');
            return isAdmin ? (
              <button key={s.key} type="button" className={cls} onClick={(e) => { e.stopPropagation(); setStatusFilter(filterFor); setOpen(true); }}>
                {inner}
              </button>
            ) : (
              <div key={s.key} className={cls}>{inner}</div>
            );
          })}
        </div>
      </div>

      {/* Admin member-wise breakdown — click-only centered modal */}
      {breakdownVisible && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-sm" onClick={closeBreakdown}>
          <div
            className="flex max-h-[85vh] w-[92vw] max-w-2xl animate-scale-in flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_24px_60px_-15px_rgba(0,0,0,0.25)] dark:border-zinc-800 dark:bg-[#111113]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-zinc-800/80">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Team Task Breakdown</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Member-wise progress — click a member or <span className="font-semibold">View Tasks</span> to filter the task table</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => { onMemberChange?.('all'); closeBreakdown(); }}
                  className={cn('rounded-full border px-3 py-1 text-[11px] font-bold transition', memberId === 'all' || !memberId ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 dark:border-zinc-700 dark:text-zinc-400')}
                >
                  All Team · {total} {total === 1 ? 'Task' : 'Tasks'}
                </button>
                <button type="button" onClick={closeBreakdown} className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800" aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Status filter strip — counts derive from the exact same per-member buckets */}
            {(() => {
              const rows = breakdown?.rows ?? [];
              const un = breakdown?.unassigned;
              // Pill counts bucket every task exactly once (multi-assignee safe) so
              // Done + Active + Pending & Todo always equals All Tasks.
              const globalSeg = segOf(allTasks ?? tasks);
              const sums = {
                done: globalSeg.done,
                active: globalSeg.active,
                pending: globalSeg.pending + globalSeg.todo,
              };
              const matchItems = (items: any[] | undefined) =>
                (items ?? []).filter((t) => statusFilter === 'all' || (statusFilter === 'done' ? bucketOf(t) === 'done' : statusFilter === 'active' ? bucketOf(t) === 'active' : ['pending', 'todo'].includes(bucketOf(t))));
              const titlesFor = (items: any[] | undefined) =>
                matchItems(items).slice(0, 3).map((t) => t.title ?? t.taskNumber ?? 'Task');
              const pills = [
                { key: 'all' as const, label: `All Tasks (${total})`, dot: '#059669' },
                { key: 'done' as const, label: `Done (${sums.done})`, dot: '#10B981' },
                { key: 'active' as const, label: `Active / In Progress (${sums.active})`, dot: '#F59E0B' },
                { key: 'pending' as const, label: `Pending & Todo (${sums.pending})`, dot: '#F43F5E' },
              ];
              const matchFilter = (counts: any, incomplete: number) =>
                statusFilter === 'all' ||
                (statusFilter === 'done' && counts.done > 0) ||
                (statusFilter === 'active' && counts.active > 0) ||
                (statusFilter === 'pending' && incomplete > 0);
              const visibleRows = rows.filter((r) => matchFilter(r.counts, r.incomplete));
              const showUnassigned = !!un && matchFilter(un.counts, un.incomplete);

              const MemberRow = ({ avatar, name, roleTag, counts, incomplete, totalTasks, selected, onPick, unassigned, matchTitles, matchCount }: {
                avatar?: any; name: string; roleTag: string;
                counts: { done: number; active: number; pending: number; todo: number };
                incomplete: number; totalTasks: number; selected?: boolean;
                onPick: () => void; unassigned?: boolean; matchTitles?: string[]; matchCount?: number;
              }) => {
                const pendingTodo = counts.pending + counts.todo;
                const segs = [
                  { n: counts.done, color: '#10B981' },
                  { n: counts.active, color: '#F59E0B' },
                  { n: pendingTodo, color: '#F43F5E' },
                ];
                return (
                  <div className={cn('flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 transition', selected ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-500/50 dark:bg-emerald-500/10' : 'border-slate-200/80 bg-white hover:border-emerald-300 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:border-emerald-500/40 dark:hover:bg-zinc-900/70')}>
                    {unassigned ? (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-500 dark:bg-zinc-700 dark:text-zinc-300">?</span>
                    ) : (
                      <UserAvatar user={avatar} size="md" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <p className="truncate text-[13px] font-bold text-slate-800 dark:text-zinc-100">{name}</p>
                        <span className="shrink-0 text-[10px] font-semibold text-slate-400 dark:text-zinc-500">{roleTag}</span>
                      </div>
                      {/* Segmented progress bar */}
                      <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                        {segs.map((s, i) => s.n > 0 && totalTasks > 0 ? (
                          <span key={i} className="h-full" style={{ width: `${(s.n / totalTasks) * 100}%`, background: s.color }} />
                        ) : null)}
                      </div>
                      <p className="mt-1 text-[10px] font-bold tabular-nums text-slate-500 dark:text-zinc-400">
                        {counts.done} Done · {counts.active} Active · {incomplete} Pending
                      </p>
                      {matchTitles && matchTitles.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {matchTitles.map((title, i) => (
                            <p key={i} className="truncate text-[10px] font-medium text-slate-400 dark:text-zinc-500">· {title}</p>
                          ))}
                          {((matchCount ?? 0) > matchTitles.length) && (
                            <p className="text-[9.5px] font-semibold text-slate-400 dark:text-zinc-500">+{(matchCount ?? 0) - matchTitles.length} more</p>
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onPick(); }}
                      className="flex shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-bold text-slate-600 transition hover:border-emerald-400 hover:text-emerald-600 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-400"
                    >
                      View Tasks <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                );
              };

              return (
                <>
                  {/* Filter pills */}
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-6 py-3 dark:border-zinc-800/80">
                    {pills.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setStatusFilter(p.key)}
                        className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition', statusFilter === p.key ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-zinc-700 dark:text-zinc-400')}
                      >
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.dot }} />
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {/* Member rows */}
                  <div className="grid grid-cols-1 gap-2.5 overflow-y-auto p-5">
                    {visibleRows.map((r) => (
                      <MemberRow
                        key={r.user.id}
                        avatar={r.user}
                        name={fullName(r.user)}
                        roleTag={r.roleTag}
                        counts={r.counts}
                        incomplete={r.incomplete}
                        totalTasks={r.total}
                        selected={memberId === r.user.id}
                        matchTitles={statusFilter === 'all' ? undefined : titlesFor(r.items)}
                        matchCount={statusFilter === 'all' ? undefined : matchItems(r.items).length}
                        onPick={() => { onMemberChange?.(r.user.id); closeBreakdown(); }}
                      />
                    ))}
                    {showUnassigned && un && (
                      <MemberRow
                        unassigned
                        name="Unassigned"
                        roleTag="No owner"
                        counts={un.counts}
                        incomplete={un.incomplete}
                        totalTasks={un.total}
                        matchTitles={statusFilter === 'all' ? undefined : titlesFor(un.items)}
                        matchCount={statusFilter === 'all' ? undefined : matchItems(un.items).length}
                        onPick={() => { onMemberChange?.('__unassigned__'); closeBreakdown(); }}
                      />
                    )}
                    {!visibleRows.length && !showUnassigned && (
                      <p className="py-10 text-center text-xs font-medium text-slate-400 dark:text-zinc-500">
                        {statusFilter === 'done' ? 'No completed tasks yet.' : statusFilter === 'active' ? 'No active tasks right now.' : statusFilter === 'pending' ? 'No pending or todo tasks.' : 'No members match this filter.'}
                      </p>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
