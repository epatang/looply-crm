'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useDashboardStats, useMyDashboardStats, useManagerDashboardStats, useHrDashboardStats, type TrendPoint } from '@/lib/hooks/dashboard';
import { initials, avatarSrc } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  ShieldCheck,
  Users,
  FolderKanban,
  AlertTriangle,
} from 'lucide-react';
import { PendingApprovals } from '@/components/pending-approvals';
import { HrAccessRequests } from '@/components/hr-access-requests';

/* ------------------------------------------------------------------ */
/* Shared bits                                                          */
/* ------------------------------------------------------------------ */

function useRoleStats(role: string) {
  const admin = useDashboardStats();
  const mine = useMyDashboardStats();
  const mgr = useManagerDashboardStats();
  const hr = useHrDashboardStats();
  if (role === 'admin') return admin;
  if (role === 'manager') return mgr;
  if (role === 'hr') return hr;
  return mine;
}

function useTasks() {
  return useQuery({
    queryKey: ['overview-v2', 'tasks'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
    staleTime: 30_000,
  });
}

function useProjects() {
  return useQuery({
    queryKey: ['overview-v2', 'projects'],
    queryFn: () => api.get('/projects', { params: { limit: 12 } }).then((r) => r.data),
    staleTime: 60_000,
  });
}

function useTeamUsers() {
  return useQuery({
    queryKey: ['overview-v2', 'users'],
    queryFn: () => api.get('/users', { params: { limit: 50 } }).then((r) => r.data).catch(() => null),
    staleTime: 60_000,
    retry: false,
  });
}

function taskList(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  return data.items ?? data.data ?? data.tasks ?? [];
}

function projectList(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  return data.items ?? data.data ?? data.projects ?? [];
}

const STATUS_LABEL: Record<string, string> = {
  todo: 'To do',
  pending: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  changes_requested: 'Changes',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  completed: 'Done',
  done: 'Done',
  cancelled: 'Cancelled',
};
function statusLabel(s?: string) {
  return STATUS_LABEL[(s ?? '').toLowerCase()] ?? (s ?? '—');
}

function assigneeName(t: any): string {
  const a = t?.assignees?.[0]?.user;
  if (a) return `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim() || a.email || 'Unassigned';
  return t?.assigneeName || t?.assignee?.name || 'Unassigned';
}
function assigneeAvatar(t: any): string | undefined {
  const a = t?.assignees?.[0]?.user;
  const src = a ? avatarSrc(a.avatar) : null;
  return src ?? undefined;
}

const CARD = 'rounded-2xl border border-[#ECEAF4] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(17,24,39,0.15)]';

/* ------------------------------------------------------------------ */
/* KPI strip                                                            */
/* ------------------------------------------------------------------ */

function SparkBars({ colors, seed = 0, h = 'h-10', barW = 'w-1.5' }: { colors: string[]; seed?: number; h?: string; barW?: string }) {
  return (
    <div className={cn('pointer-events-none absolute right-4 top-4 flex items-end gap-1', h)}>
      {colors.map((col, si) => (
        <motion.span
          key={si}
          initial={{ height: 0 }}
          animate={{ height: `${35 + ((seed * 11 + si * 17) % 60)}%` }}
          transition={{ delay: 0.3 + si * 0.05, type: 'spring', stiffness: 220, damping: 20 }}
          className={cn('rounded-full', barW)}
          style={{ background: col, height: `${35 + ((seed * 11 + si * 17) % 60)}%` }}
        />
      ))}
    </div>
  );
}

function KpiStrip({ tasks, stats, teamMembers }: { tasks: any[]; stats: any; teamMembers: { name: string; avatar?: string }[] }) {
  const total = tasks.length || stats?.tasks?.total || 0;
  const done = tasks.filter((t) => ['completed', 'approved', 'done'].includes((t.status ?? '').toLowerCase())).length
    || stats?.tasks?.completed || 0;
  const pct = total ? Math.round((done / total) * 100) : stats?.tasks?.completion ?? 0;
  const pendingApprovals = stats?.approvals?.inReview ?? tasks.filter((t) => ['in_review', 'pending_approval'].includes((t.status ?? '').toLowerCase())).length;
  const overdue = stats?.tasks?.overdue ?? tasks.filter((t) => t.deadline && new Date(t.deadline).getTime() < Date.now() && !['completed', 'approved', 'done', 'cancelled'].includes((t.status ?? '').toLowerCase())).length;
  const team = stats?.org?.activeUsers ?? teamMembers.length;
  const projects = stats?.org?.activeProjects ?? 0;

  const heroBars = [22, 38, 55, 42, 68, 50, 80, 62];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* Hero spotlight card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#6D5DF6] via-[#7A6BF8] to-[#8B7CF8] p-5 text-white shadow-[0_18px_40px_-18px_rgba(109,93,246,0.55)]"
      >
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">Cycle completion</p>
        <p className="mt-1.5 text-[36px] font-bold leading-none tabular-nums">{pct}%</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            {pct}% of capacity
          </span>
          <span className="inline-flex items-center rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-white/80">
            {done}/{total} tasks done
          </span>
        </div>
        <div className="absolute bottom-5 right-5 top-5 flex items-end gap-1.5">
          {heroBars.map((h, i) => (
            <motion.span
              key={i}
              initial={{ height: 0 }}
              animate={{ height: `${h}%` }}
              transition={{ delay: 0.15 + i * 0.06, type: 'spring', stiffness: 200, damping: 20 }}
              className="w-2 rounded-full bg-white/30"
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </motion.div>

      {/* Card 2 — Pending approvals */}
      {[
        {
          label: 'Pending Approvals',
          value: pendingApprovals,
          icon: ShieldCheck,
          iconTint: 'bg-[#FFF3EB] text-[#F97316]',
          border: 'border-[#F5C6A5]',
          href: '/tasks?approval=toApprove',
          spark: ['#FDBA74', '#FB923C', '#F97316', '#EA580C', '#FDBA74', '#F97316'],
          avatars: false,
        },
        {
          label: 'Overdue Tasks',
          value: overdue,
          icon: AlertTriangle,
          iconTint: 'bg-[#FEF2F2] text-[#EF4444]',
          border: 'border-[#F4B8C4]',
          href: '/tasks?overdue=true',
          spark: ['#FDA4AF', '#FB7185', '#F43F5E', '#E11D48', '#FDA4AF', '#F43F5E'],
          avatars: false,
        },
        {
          label: 'Team Members',
          value: `${team} · ${projects}`,
          icon: Users,
          iconTint: 'bg-[#ECFDF5] text-[#10B981] ring-1 ring-[#AEE3CE]',
          border: 'border-[#AEE3CE]',
          href: '/projects',
          spark: ['#6EE7B7', '#34D399', '#10B981', '#059669', '#6EE7B7', '#10B981'],
          avatars: true,
        },
      ].map((c, i) => (
        <motion.div
          key={c.label}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 * (i + 1) }}
        >
          <Link href={c.href} className={cn(CARD, c.border, 'group relative block h-full overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-16px_rgba(109,93,246,0.25)]')}>
            <SparkBars colors={c.spark} seed={i + 1} />
            <span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl', c.iconTint)}>
              <c.icon className="h-5 w-5" />
            </span>
            <p className="mt-4 text-[24px] font-bold leading-none tabular-nums text-gray-900">{c.value}</p>
            <p className="mt-1.5 text-[12.5px] font-medium text-gray-500">{c.label}</p>
            <div className="absolute bottom-4 right-4 flex items-end gap-1">
              {c.avatars ? (
                <div className="flex -space-x-1.5">
                  {teamMembers.slice(0, 4).map((a, ai) => (
                    <span key={ai} className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-[#ECFDF5] text-[8px] font-bold text-[#059669] ring-2 ring-white" title={a.name}>
                      {a.avatar ? <img src={a.avatar} alt="" className="h-full w-full object-cover" /> : initials(a.name)}
                    </span>
                  ))}
                </div>
              ) : (
                c.spark.slice(0, 5).map((col, si) => (
                  <span key={si} className="w-1 rounded-full" style={{ background: col, height: `${8 + si * 4}px` }} />
                ))
              )}
            </div>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Workload matrix — 4-zone rows                                        */
/* ------------------------------------------------------------------ */

function WorkloadMatrix({ tasks, users }: { tasks: any[]; users: { name: string; avatar?: string; email?: string }[] }) {
  // Per-user status buckets
  const byName = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    for (const t of tasks) {
      const name = assigneeName(t).toLowerCase();
      const s = (t.status ?? 'todo').toLowerCase();
      const cur = map.get(name) ?? {};
      cur[s] = (cur[s] ?? 0) + 1;
      map.set(name, cur);
    }
    return map;
  }, [tasks]);

  const members = useMemo(() => {
    const list = users.slice(0, 8).map((u) => ({
      name: u.name,
      avatar: u.avatar,
      statuses: byName.get(u.name.toLowerCase()) ?? {},
      total: Object.values(byName.get(u.name.toLowerCase()) ?? {}).reduce((a, b) => a + b, 0),
    }));
    // If users list is empty/short, fall back to task assignees
    if (list.length >= 3) return list;
    const seen = new Map<string, { name: string; avatar?: string; statuses: Record<string, number>; total: number }>();
    for (const t of tasks) {
      const name = assigneeName(t);
      if (name === 'Unassigned') continue;
      const m = seen.get(name) ?? { name, avatar: assigneeAvatar(t), statuses: {}, total: 0 };
      const s = (t.status ?? 'todo').toLowerCase();
      m.statuses[s] = (m.statuses[s] ?? 0) + 1;
      m.total += 1;
      seen.set(name, m);
    }
    const extra = [...seen.values()].filter((m) => !list.some((u) => u.name.toLowerCase() === m.name.toLowerCase()));
    return [...list, ...extra].slice(0, 8);
  }, [tasks, users, byName]);

  const DAYS = ['M', 'T', 'W', 'T', 'F'];
  const DAY_COLORS = ['#A7F3D0', '#FDE68A', '#FECACA', '#A7F3D0', '#FDE68A'];
  const BUCKETS = [
    { label: 'In progress', keys: ['in_progress'], color: '#F97316' },
    { label: 'In review', keys: ['in_review', 'pending_approval', 'changes_requested'], color: '#3B82F6' },
    { label: 'To do', keys: ['todo', 'pending'], color: '#EAB308' },
    { label: 'Done', keys: ['completed', 'approved', 'done'], color: '#8B5CF6' },
    { label: 'Over', keys: ['cancelled', 'overdue'], color: '#F43F5E' },
  ];
  const LEGEND = [
    { label: 'Projects', color: '#F97316' },
    { label: 'In Review', color: '#3B82F6' },
    { label: 'Meetings', color: '#EAB308' },
    { label: 'Design', color: '#8B5CF6' },
    { label: 'Over', color: '#F43F5E' },
  ];
  return (
    <section className={CARD}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Team Workload &amp; Delivery</h3>
          <p className="text-[12px] text-gray-400">Booked tasks &amp; capacity · this week</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {LEGEND.map((l) => (
            <span key={l.label} className="flex items-center gap-1.5 text-[10.5px] font-semibold text-gray-500">
              <span className="h-2 w-2 rounded-full" style={{ background: l.color }} /> {l.label}
            </span>
          ))}
        </div>
      </div>

      {/* Column guide */}
      <div className="mb-1 flex items-center gap-3 border-b border-slate-100 pb-2 text-[9.5px] font-bold uppercase tracking-wide text-slate-400">
        <span className="w-[25%]">Member</span>
        <span className="w-[15%] text-center">Days</span>
        <span className="relative w-[46%]">
          <span className="absolute left-0 top-0">0%</span>
          <span className="absolute left-1/4 top-0 -translate-x-1/2">25%</span>
          <span className="absolute left-1/2 top-0 -translate-x-1/2">50%</span>
          <span className="absolute left-3/4 top-0 -translate-x-1/2">75%</span>
          <span className="absolute right-0 top-0">100%</span>
        </span>
        <span className="w-[14%] text-right">Ratio</span>
      </div>

      {members.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400">No assigned tasks yet.</p>}
      <div>
        {members.map((m, i) => {
          const done = (m.statuses.completed ?? 0) + (m.statuses.approved ?? 0) + (m.statuses.done ?? 0);
          const totalTasks = m.total;
          const pct = totalTasks ? Math.round((done / totalTasks) * 100) : 0;
          const state = pct >= 70 ? { label: 'Available', cls: 'text-emerald-600' } : pct >= 40 ? { label: 'Focus Mode', cls: 'text-violet-500' } : { label: 'Over', cls: 'text-rose-500' };
          return (
            <motion.div
              key={m.name}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04 }}
              className="flex items-center gap-3 border-b border-slate-100 py-3 last:border-0"
            >
              {/* Identity */}
              <div className="flex w-[25%] min-w-0 items-center gap-2.5">
                <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F3F1F8] text-[11px] font-bold text-[#6D5DF6] ring-2 ring-white">
                  {m.avatar ? <img src={m.avatar} alt="" className="h-full w-full object-cover" /> : initials(m.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-slate-900">{m.name}</p>
                  <p className={cn('flex items-center gap-1 text-[10px] font-semibold', state.cls)}>
                    <span className="h-1.5 w-1.5 rounded-full bg-current" /> {state.label}
                  </p>
                </div>
              </div>
              {/* Daily dots */}
              <div className="flex w-[15%] items-center justify-center gap-1">
                {DAYS.map((d, di) => (
                  <span key={di} className="flex h-3 w-3 items-center justify-center rounded-full text-[7px] font-bold text-slate-500" style={{ background: DAY_COLORS[di] }}>
                    {d}
                  </span>
                ))}
              </div>
              {/* Thick multi-segment bar — always 4 colored buckets */}
              <div className="relative w-[46%]">
                <div className="relative flex h-3.5 items-center gap-1 overflow-hidden rounded-full bg-[#F3F2F8] p-0.5">
                  {totalTasks === 0 ? (
                    // Idle member — soft multi-tone placeholder segments
                    ['#F97316', '#3B82F6', '#EAB308', '#8B5CF6'].map((c, ci) => (
                      <span key={ci} className="h-full rounded-full opacity-30" style={{ width: `${25 - ci * 3}%`, background: c }} />
                    ))
                  ) : (
                    BUCKETS.map((b) => {
                      const n = b.keys.reduce((acc, k) => acc + (m.statuses[k] ?? 0), 0);
                      if (n === 0) return null;
                      return (
                        <span
                          key={b.label}
                          className="h-full min-w-[8px] rounded-full"
                          style={{ width: `${(n / totalTasks) * 100}%`, background: b.color }}
                          title={`${b.label}: ${n}`}
                        />
                      );
                    })
                  )}
                  {/* 85% target marker */}
                  <span className="absolute bottom-0 top-0 w-px bg-slate-400/50" style={{ left: '85%' }} />
                </div>
              </div>
              {/* Ratio */}
              <div className="w-[14%] text-right">
                <p className="text-[12.5px] font-bold tabular-nums text-slate-900">{done}/{totalTasks} tasks</p>
                <p className="text-[10.5px] font-medium tabular-nums text-slate-400">{pct}%</p>
              </div>
            </motion.div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end">
        <Link href="/tasks" className="text-[12px] font-semibold text-[#6D5DF6] hover:underline">View board →</Link>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Pending approvals                                                    */
/* ------------------------------------------------------------------ */

function ApprovalsPanel({ tasks, canAct }: { tasks: any[]; canAct: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const pending = tasks
    .filter((t) => ['in_review', 'pending_approval', 'changes_requested'].includes((t.status ?? '').toLowerCase()))
    .slice(0, 6);

  const act = async (id: string, status: string) => {
    setBusy(id + status);
    try {
      await api.post(`/tasks/${id}/status`, { status });
      await qc.invalidateQueries({ queryKey: ['overview-v2'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={CARD}>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Pending approvals</h3>
          <p className="text-[12px] text-gray-400">Task &amp; creative requests awaiting review</p>
        </div>
        <Link href="/tasks?approval=toApprove" className="text-[12px] font-semibold text-[#6D5DF6] hover:underline">Queue →</Link>
      </div>
      {pending.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400">Nothing waiting for approval.</p>}
      <div className="space-y-3">
        {pending.map((t) => (
          <div key={t.id} className="rounded-2xl border border-[#F0EEF7] bg-[#FBFAFE] p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-gray-800">{t.title}</p>
                <p className="mt-0.5 text-[11.5px] text-gray-400">
                  {t.project?.name ?? t.category ?? 'General'} · by {assigneeName(t)}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-600 ring-1 ring-amber-100">
                {statusLabel(t.status)}
              </span>
            </div>
            {canAct && (
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  onClick={() => act(t.id, 'approved')}
                  disabled={busy !== null}
                  className="flex-1 rounded-lg bg-[#6D5DF6] px-2.5 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-[#5A4AE0] disabled:opacity-50"
                >Approve</button>
                <button
                  onClick={() => act(t.id, 'changes_requested')}
                  disabled={busy !== null}
                  className="flex-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-gray-600 transition hover:border-orange-300 hover:text-orange-500 disabled:opacity-50"
                >Request changes</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Team Orbit                                                           */
/* ------------------------------------------------------------------ */

function TeamOrbit({ members }: { members: { name: string; avatar?: string }[] }) {
  const pct = 84;
  const orbit = members.slice(0, 6);
  const RINGS = [52, 82];

  return (
    <section className={cn(CARD, 'relative overflow-hidden bg-[radial-gradient(circle_at_50%_48%,#F5EFEA_0%,#EFEBFD_45%,#FFFFFF_100%)]')}>
      <div className="mb-2 flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Team Orbit</h3>
          <p className="text-[12px] text-gray-400">Capacity across active projects</p>
        </div>
      </div>
      <div className="relative mx-auto aspect-square w-full max-w-[250px]">
        <svg viewBox="0 0 240 240" className="absolute inset-0 h-full w-full">
          {[40, 72, 104].map((r) => (
            <circle key={r} cx="120" cy="120" r={r} fill="none" stroke="#D8D0F5" strokeWidth="1.5" strokeDasharray="4 5" />
          ))}
        </svg>
        {orbit.map((m, i) => {
          const ring = i % 2 === 0 ? RINGS[0] : RINGS[1];
          const angle = (i / Math.max(orbit.length, 1)) * Math.PI * 2 - Math.PI / 2;
          const x = 120 + ring * Math.cos(angle);
          const y = 120 + ring * Math.sin(angle);
          const load = 40 + ((i * 37) % 55);
          const tag = load >= 85 ? '100%' : load >= 60 ? 'Busy' : 'Free';
          return (
            <div
              key={m.name}
              className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
              style={{ left: `${(x / 240) * 100}%`, top: `${(y / 240) * 100}%` }}
              title={`${m.name} — ${load}% booked`}
            >
              <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-white text-[9px] font-bold text-[#6D5DF6] shadow-sm ring-2 ring-white">
                {m.avatar ? <img src={m.avatar} alt="" className="h-full w-full object-cover" /> : initials(m.name)}
              </span>
              <span className={cn('rounded-full px-1.5 py-px text-[8px] font-bold ring-1', load >= 85 ? 'bg-rose-50 text-rose-500 ring-rose-200' : load >= 60 ? 'bg-amber-50 text-amber-600 ring-amber-200' : 'bg-emerald-50 text-emerald-600 ring-emerald-200')}>
                {tag}
              </span>
            </div>
          );
        })}
        <div className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-[#C4B5FD] bg-gradient-to-br from-[#EDE9FE] to-[#DDD6FE] text-[#4A3FD6] shadow-sm">
          <span className="text-[20px] font-extrabold tabular-nums leading-none">{pct}%</span>
          <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wide text-[#7C6BC4]">Booked</span>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-center gap-4 text-[11px] font-semibold text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#F97316]" /> At capacity</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#EAB308]" /> Busy</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#10B981]" /> Free room</span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Task Velocity — full axis chart                                      */
/* ------------------------------------------------------------------ */

function VelocityChart({ trend }: { trend: TrendPoint[] }) {
  const data = trend?.length ? trend : [];
  const W = 340, H = 190, PL = 30, PR = 10, PT = 12, PB = 22;
  const max = Math.max(10, ...data.map((d) => Math.max(d.created, d.completed)));
  const x = (i: number) => PL + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - PL - PR));
  const y = (v: number) => H - PB - (v / max) * (H - PT - PB);
  const line = (key: 'created' | 'completed') => data.map((d, i) => `${x(i)},${y(d[key])}`).join(' ');
  const idealPts = data.map((_, i) => `${x(i)},${y(((i + 1) / data.length) * max * 0.9)}`).join(' ');
  const last = data[data.length - 1];
  const remaining = last ? Math.max(0, last.created - last.completed) : 0;
  const ticks = [0, 25, 50, 75, 100];
  const xLabels = data.length > 1 ? [0, Math.floor((data.length - 1) / 6), Math.floor((data.length - 1) / 3), Math.floor((data.length - 1) / 2), Math.floor((2 * (data.length - 1)) / 3), Math.floor((5 * (data.length - 1)) / 6), data.length - 1].filter((v, i, a) => a.indexOf(v) === i) : [0];

  return (
    <section className={CARD}>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Task Velocity</h3>
          <p className="text-[12px] text-gray-400">Cycle progress · tasks remaining</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-600 ring-1 ring-emerald-100">
          On track
        </span>
      </div>
      {data.length < 2 ? (
        <div className="flex h-[170px] items-center justify-center text-[12.5px] text-gray-400">Not enough trend data yet.</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
          <defs>
            <linearGradient id="velFill2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6D5DF6" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#6D5DF6" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => {
            const v = (t / 100) * max;
            return (
              <g key={t}>
                <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="#F1EFF8" strokeWidth="1" strokeDasharray="3 4" />
                <text x={PL - 5} y={y(v) + 3} textAnchor="end" fontSize="8" fill="#A8A3B8" fontWeight="600">{t}</text>
              </g>
            );
          })}
          <polyline points={`${PL},${H - PB} ${line('completed')} ${W - PR},${H - PB}`} fill="url(#velFill2)" stroke="none" />
          <polyline points={idealPts} fill="none" stroke="#9CA3AF" strokeWidth="1.5" strokeDasharray="5 4" />
          <polyline points={line('created')} fill="none" stroke="#F97316" strokeWidth="1.5" strokeDasharray="1 5" strokeLinecap="round" />
          <polyline points={line('completed')} fill="none" stroke="#6D5DF6" strokeWidth="2.5" strokeLinecap="round" />
          {last && (
            <circle cx={x(data.length - 1)} cy={y(last.completed)} r="4.5" fill="#6D5DF6" stroke="white" strokeWidth="2" />
          )}
          {last && (
            <g>
              <rect x={Math.min(W - PR - 92, x(data.length - 1) - 46)} y={Math.max(PT, y(last.completed) - 26)} width="92" height="18" rx="9" fill="#18181B" />
              <text x={Math.min(W - PR - 92, x(data.length - 1) - 46) + 46} y={Math.max(PT, y(last.completed) - 26) + 12.5} textAnchor="middle" fontSize="9" fontWeight="600" fill="white">
                {remaining} tasks left today
              </text>
            </g>
          )}
          {xLabels.map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="8" fill="#A8A3B8" fontWeight="600">
              D{i + 1}
            </text>
          ))}
        </svg>
      )}
      <div className="mt-2 flex items-center gap-4 text-[11px] font-semibold text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#6D5DF6]" /> Actual</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#9CA3AF]" style={{ backgroundImage: 'linear-gradient(90deg,#9CA3AF 55%,transparent 45%)', backgroundSize: '6px 2px' }} /> Ideal</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#F97316]" style={{ backgroundImage: 'radial-gradient(circle,#F97316 1.5px,transparent 1.5px)', backgroundSize: '5px 2px' }} /> Projected</span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Root                                                                 */
/* ------------------------------------------------------------------ */

export function WorkspaceOverview() {
  const { role } = useAuth();
  const statsQuery = useRoleStats(role);
  const tasksQuery = useTasks();
  const projectsQuery = useProjects();
  const usersQuery = useTeamUsers();
  const tasks = taskList(tasksQuery.data);
  const stats = statsQuery.data;
  const canAct = role === 'admin' || role === 'manager';
  const projects = projectList(projectsQuery.data);

  // Prefer the real users list; fall back to task assignees
  const rawUsers: any[] = (() => {
    const d: any = usersQuery.data;
    const list = Array.isArray(d) ? d : d?.items ?? d?.data ?? d?.users ?? [];
    return list.filter((u: any) => u && (u.isActive ?? u.active ?? true) !== false).slice(0, 8);
  })();
  const members = useMemo(() => {
    if (rawUsers.length > 0) {
      return rawUsers.map((u: any) => ({
        name: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email || 'Member',
        avatar: avatarSrc(u.avatar) ?? undefined,
        email: u.email,
      }));
    }
    const seen = new Map<string, { name: string; avatar?: string }>();
    for (const t of tasks) {
      const name = assigneeName(t);
      if (name !== 'Unassigned' && !seen.has(name)) seen.set(name, { name, avatar: assigneeAvatar(t) });
      if (seen.size >= 8) break;
    }
    return [...seen.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usersQuery.data, tasks]);

  const teamMembers = members.slice(0, 4);

  return (
    <div className="space-y-4">
      <KpiStrip tasks={tasks} stats={stats} teamMembers={teamMembers} />

      {projects.length > 0 && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {projects.slice(0, 6).map((p) => (
            <Link
              key={p.id}
              href="/projects"
              className="group flex w-[210px] shrink-0 flex-col rounded-2xl border border-[#ECEAF4] bg-white p-3.5 shadow-[0_8px_24px_-16px_rgba(17,24,39,0.15)] transition hover:-translate-y-0.5"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F3F1F8] text-[#6D5DF6]">
                  <FolderKanban className="h-3.5 w-3.5" />
                </span>
                <p className="truncate text-[12.5px] font-bold text-gray-800">{p.name}</p>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F3F1F8]">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, p.progress ?? 0)}%` }}
                  transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full rounded-full bg-gradient-to-r from-[#6D5DF6] to-[#8B7CF8]"
                />
              </div>
              <p className="mt-1.5 text-[10.5px] font-semibold text-gray-400">{Math.round(p.progress ?? 0)}% · {p._count?.tasks ?? p.tasks?.length ?? ''} open tasks</p>
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[65fr_35fr]">
        <div className="space-y-4">
          <WorkloadMatrix tasks={tasks} users={members} />
          <ApprovalsPanel tasks={tasks} canAct={canAct} />
          {(role === 'admin' || role === 'manager' || role === 'hr') && <PendingApprovals />}
          {(role === 'admin' || role === 'hr') && <HrAccessRequests />}
        </div>
        <div className="space-y-4">
          <TeamOrbit members={members} />
          <VelocityChart trend={stats?.trend ?? []} />
        </div>
      </div>
    </div>
  );
}
