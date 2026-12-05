'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName } from '@/lib/format';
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

const SEGMENTS = [
  { key: 'done', label: 'Done', color: '#10B981' },
  { key: 'active', label: 'Active', color: '#F59E0B' },
  { key: 'pending', label: 'Pending', color: '#F43F5E' },
  { key: 'todo', label: 'Todo', color: '#64748B', darkColor: '#52525B' },
] as const;

/**
 * Compact low-height TASK COMPLETION donut.
 * Admin: optional member selector filters the ring (and notifies parent to filter the list).
 * Non-admin: strictly personal — only the logged-in user's assigned tasks.
 */
export function TaskCompletionDonut({
  tasks,
  members,
  memberId,
  onMemberChange,
  className,
  variant = 'default',
  title,
}: {
  tasks: any[];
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

  const [innerMember, setInnerMember] = useState('all');
  const sel = memberId ?? innerMember;
  const setSel = (id: string) => { setInnerMember(id); onMemberChange?.(id); };

  // Lazily fetch team directory for the admin selector when parent didn't supply it.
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

  const scoped = useMemo(() => {
    if (isAdmin) {
      if (sel === 'all') return tasks;
      return tasks.filter((t) => assigneeIds(t).includes(sel));
    }
    const uid = user?.id;
    if (!uid) return tasks;
    return tasks.filter((t) => assigneeIds(t).includes(uid) || t.createdById === uid || t.ownerId === uid);
  }, [tasks, isAdmin, sel, user?.id]);

  const seg = useMemo(() => {
    const c = { done: 0, active: 0, pending: 0, todo: 0 };
    for (const t of scoped) {
      if (isDone(t)) c.done++;
      else if (isOverdueT(t)) c.pending++;
      else if (['in_progress', 'in_review', 'client_review', 'changes_requested'].includes(t.status)) c.active++;
      else c.todo++;
    }
    return c;
  }, [scoped]);

  const total = scoped.length;
  const pct = total ? Math.round((seg.done / total) * 100) : 0;

  // Donut geometry — default 116px ring / kpi 112px ring, 13px stroke, rounded caps, small gaps
  const kpi = variant === 'kpi';
  const SIZE = kpi ? 112 : 116, R = kpi ? 49 : 51, C = 2 * Math.PI * R;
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

  return (
    <div className={cn('flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white/95 p-3.5 dark:border-zinc-800 dark:bg-[#111113]', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">{title ?? 'Task Completion'}</p>
        {isAdmin && memberList.length > 0 && (
          <select
            value={sel}
            onChange={(e) => setSel(e.target.value)}
            className="h-6 max-w-[130px] cursor-pointer truncate rounded-md border border-slate-200 bg-white px-1.5 text-[10px] font-semibold text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            title="Filter by member"
          >
            <option value="all">All Team</option>
            {memberList.map((u: any) => (
              <option key={u.id} value={u.id}>{fullName(u)}</option>
            ))}
          </select>
        )}
      </div>

      <div className={cn('flex flex-1 items-center gap-3 py-2', kpi ? 'flex-col' : 'justify-between')}>
        <div className={cn('relative shrink-0', kpi ? 'h-[112px] w-[112px]' : 'h-[116px] w-[116px]')}>
          <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90">
            <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={13} className="stroke-slate-100 dark:stroke-zinc-800" />
            {arcs.map((a) =>
              a.n > 0 ? (
                <circle
                  key={a.key}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={R}
                  fill="none"
                  strokeWidth={13}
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
            <span className={cn('font-extrabold tabular-nums leading-none text-slate-900 dark:text-white', kpi ? 'text-xl' : 'text-sm')}>{pct}%</span>
            <span className={cn('mt-0.5 font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-400', kpi ? 'text-[9px]' : 'text-[8px]')}>{total} {total === 1 ? 'task' : 'tasks'}</span>
          </div>
        </div>
        <div className={cn('min-w-0 flex-1 space-y-1', kpi && 'grid w-full grid-cols-2 gap-x-2 gap-y-1 space-y-0')}>
          {SEGMENTS.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5 text-[9px] font-semibold text-slate-500 dark:text-zinc-400">
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', s.key === 'todo' ? 'bg-[#64748B] dark:bg-[#52525B]' : undefined)} style={s.key === 'todo' ? undefined : { background: s.color }} />
              <span className="truncate">{s.label}</span>
              <span className="ml-auto tabular-nums text-slate-400 dark:text-zinc-500">{seg[s.key as keyof typeof seg]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
