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
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  ShieldCheck,
  Users,
  FolderKanban,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import { PendingApprovals } from '@/components/pending-approvals';
import { HrAccessRequests } from '@/components/hr-access-requests';

/* ------------------------------------------------------------------ */
/* Shared bits                                                          */
/* ------------------------------------------------------------------ */

const VIOLET = '#6D5DF6';
const VIOLET_SOFT = '#8B7CF8';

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

const STATUS_COLOR: Record<string, string> = {
  todo: '#CBD5E1',
  pending: '#CBD5E1',
  in_progress: '#38BDF8',
  in_review: '#FBBF24',
  changes_requested: '#FB923C',
  pending_approval: '#FBBF24',
  approved: '#A78BFA',
  completed: '#34D399',
  done: '#34D399',
  cancelled: '#F87171',
};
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

function statusColor(s?: string) {
  return STATUS_COLOR[(s ?? '').toLowerCase()] ?? '#CBD5E1';
}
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

/* ------------------------------------------------------------------ */
/* KPI strip                                                            */
/* ------------------------------------------------------------------ */

function KpiStrip({ tasks, stats }: { tasks: any[]; stats: any }) {
  const total = tasks.length || stats?.tasks?.total || 0;
  const done = tasks.filter((t) => ['completed', 'approved', 'done'].includes((t.status ?? '').toLowerCase())).length
    || stats?.tasks?.completed || 0;
  const pct = total ? Math.round((done / total) * 100) : stats?.tasks?.completion ?? 0;
  const pendingApprovals = stats?.approvals?.inReview ?? tasks.filter((t) => ['in_review', 'pending_approval'].includes((t.status ?? '').toLowerCase())).length;
  const overdue = stats?.tasks?.overdue ?? tasks.filter((t) => t.deadline && new Date(t.deadline).getTime() < Date.now() && !['completed', 'approved', 'done', 'cancelled'].includes((t.status ?? '').toLowerCase())).length;
  const team = stats?.org?.activeUsers ?? 0;
  const projects = stats?.org?.activeProjects ?? 0;

  const teamMembers = useMemo(() => {
    const seen = new Map<string, { name: string; avatar?: string }>();
    for (const t of tasks) {
      const name = assigneeName(t);
      if (name !== 'Unassigned' && !seen.has(name)) seen.set(name, { name, avatar: assigneeAvatar(t) });
      if (seen.size >= 4) break;
    }
    return [...seen.values()];
  }, [tasks]);

  const bars = useMemo(() => {
    const seed = [pct, pendingApprovals, overdue, team].reduce((a, b) => a + b, 7);
    return Array.from({ length: 9 }, (_, i) => 30 + ((seed * (i + 3)) % 55));
  }, [pct, pendingApprovals, overdue, team]);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* Hero spotlight card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-3xl p-5 text-white shadow-[0_18px_40px_-18px_rgba(109,93,246,0.55)]"
        style={{ background: `linear-gradient(135deg, ${VIOLET} 0%, ${VIOLET_SOFT} 100%)` }}
      >
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/70">Cycle completion</p>
            <p className="mt-1 text-[44px] font-extrabold leading-none tabular-nums">{pct}<span className="text-[22px]">%</span></p>
            <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold backdrop-blur">
              <TrendingUp className="h-3 w-3" /> {done}/{total} tasks done
            </span>
          </div>
          <div className="flex h-24 items-end gap-1.5">
            {bars.map((h, i) => (
              <motion.span
                key={i}
                initial={{ height: 0 }}
                animate={{ height: `${h}%` }}
                transition={{ delay: 0.15 + i * 0.05, type: 'spring', stiffness: 200, damping: 20 }}
                className="w-2.5 rounded-full bg-white/35"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        </div>
      </motion.div>

      {/* Stat cards with micro-charts */}
      {[
        { label: 'Pending approvals', value: pendingApprovals, icon: ShieldCheck, tint: 'bg-[#FFF1E8] text-[#F97316] ring-[#FFE3D1]', href: '/tasks?approval=toApprove', spark: ['#FDBA74', '#FB923C', '#F97316', '#EA580C', '#FDBA74', '#F97316', '#C2410C'], avatars: [] as any[] },
        { label: 'Overdue tasks', value: overdue, icon: AlertTriangle, tint: 'bg-[#FFF1F2] text-[#F43F5E] ring-[#FECDD3]', href: '/tasks?overdue=true', spark: ['#FDA4AF', '#FB7185', '#F43F5E', '#E11D48', '#FDA4AF', '#F43F5E', '#BE123C'], avatars: [] as any[] },
        { label: 'Team / projects', value: `${team} · ${projects}`, icon: Users, tint: 'bg-[#ECFDF5] text-[#10B981] ring-[#A7F3D0]', href: '/projects', spark: ['#6EE7B7', '#34D399', '#10B981', '#059669', '#6EE7B7', '#10B981', '#047857'], avatars: teamMembers },
      ].map((c, i) => (
        <motion.div
          key={c.label}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 * (i + 1) }}
        >
          <Link href={c.href} className="group relative block h-full overflow-hidden rounded-3xl border border-[#ECEAF4] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(17,24,39,0.18)] transition-all hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-16px_rgba(109,93,246,0.25)]">
            {/* top-right micro sparkline */}
            <div className="pointer-events-none absolute right-4 top-4 flex h-10 items-end gap-1">
              {c.spark.map((col, si) => (
                <motion.span
                  key={si}
                  initial={{ height: 0 }}
                  animate={{ height: `${35 + ((i * 13 + si * 17) % 60)}%` }}
                  transition={{ delay: 0.3 + si * 0.05, type: 'spring', stiffness: 220, damping: 20 }}
                  className="w-1.5 rounded-full"
                  style={{ background: col, height: `${35 + ((i * 13 + si * 17) % 60)}%` }}
                />
              ))}
            </div>
            <span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl ring-1', c.tint)}>
              <c.icon className="h-5 w-5" />
            </span>
            <p className="mt-4 text-[30px] font-extrabold leading-none tabular-nums text-gray-900">{c.value}</p>
            <p className="mt-1.5 text-[12.5px] font-medium text-gray-500">{c.label}</p>
            {/* bottom-right accents */}
            <div className="pointer-events-none absolute bottom-4 right-4 flex items-end gap-1">
              {c.avatars.length > 0 ? (
                <div className="flex -space-x-1.5">
                  {c.avatars.slice(0, 4).map((a: any, ai: number) => (
                    <span key={ai} className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-[#ECFDF5] text-[8px] font-bold text-[#059669] ring-2 ring-white" title={a.name}>
                      {a.avatar ? <img src={a.avatar} alt="" className="h-full w-full object-cover" /> : initials(a.name)}
                    </span>
                  ))}
                </div>
              ) : (
                c.spark.slice(0, 5).map((col, si) => (
                  <span key={si} className="w-1 rounded-full" style={{ background: col, height: `${10 + si * 4}px` }} />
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
/* Workload matrix                                                      */
/* ------------------------------------------------------------------ */

function WorkloadMatrix({ tasks }: { tasks: any[] }) {
  const members = useMemo(() => {
    const map = new Map<string, { name: string; avatar?: string; statuses: Record<string, number>; total: number }>();
    for (const t of tasks) {
      const name = assigneeName(t);
      if (name === 'Unassigned') continue;
      const m = map.get(name) ?? { name, avatar: assigneeAvatar(t), statuses: {}, total: 0 };
      const s = (t.status ?? 'todo').toLowerCase();
      m.statuses[s] = (m.statuses[s] ?? 0) + 1;
      m.total += 1;
      map.set(name, m);
    }
    return [...map.values()].slice(0, 8);
  }, [tasks]);

  const DAYS = ['M', 'T', 'W', 'T', 'F'];
  const LEGEND = [
    { label: 'Projects', color: '#3B82F6' },
    { label: 'In Review', color: '#EAB308' },
    { label: 'Meetings', color: '#8B5CF6' },
    { label: 'Design', color: '#F97316' },
    { label: 'Over', color: '#F43F5E' },
  ];
  // bucket statuses into the mockup's segment colors
  const bucket = (s: string) => {
    const k = s.toLowerCase();
    if (['completed', 'approved', 'done'].includes(k)) return '#8B5CF6';
    if (['in_review', 'pending_approval', 'changes_requested'].includes(k)) return '#EAB308';
    if (k === 'in_progress') return '#3B82F6';
    if (k === 'cancelled') return '#F43F5E';
    return '#D9D6E8';
  };
  return (
    <section className="rounded-3xl border border-[#ECEAF4] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(17,24,39,0.15)]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Team Workload &amp; Delivery</h3>
          <p className="text-[12px] text-gray-400">Live task distribution by status</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {LEGEND.map((l) => (
            <span key={l.label} className="flex items-center gap-1.5 text-[10.5px] font-semibold text-gray-500">
              <span className="h-2 w-2 rounded-full" style={{ background: l.color }} /> {l.label}
            </span>
          ))}
          <Link href="/tasks" className="text-[12px] font-semibold text-[#6D5DF6] hover:underline">View board →</Link>
        </div>
      </div>
      {members.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400">No assigned tasks yet.</p>}
      <div className="space-y-4">
        {members.map((m, i) => {
          const done = (m.statuses.completed ?? 0) + (m.statuses.approved ?? 0) + (m.statuses.done ?? 0);
          const pct = m.total ? Math.round((done / m.total) * 100) : 0;
          const entries = Object.entries(m.statuses);
          const isOver = pct < 40;
          return (
            <motion.div key={m.name} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="flex items-center gap-3">
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F3F1F8] text-[11px] font-bold text-[#6D5DF6] ring-2 ring-white">
                {m.avatar ? <img src={m.avatar} alt="" className="h-full w-full object-cover" /> : initials(m.name)}
                <span className={cn('absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white', isOver ? 'bg-rose-400' : 'bg-emerald-400')} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[13px] font-semibold text-gray-800">{m.name}</p>
                  <span className="text-[11px] font-bold tabular-nums text-gray-400">{done}/{m.total} tasks</span>
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-gray-400">
                  <span className={cn('font-semibold', isOver ? 'text-rose-500' : 'text-emerald-600')}>{isOver ? 'Over' : 'Available'}</span>
                  <span>·</span>
                  <div className="flex items-center gap-1">
                    {DAYS.map((d, di) => (
                      <span
                        key={di}
                        className={cn('flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-bold', di < 3 ? 'bg-[#6D5DF6]/10 text-[#6D5DF6]' : 'bg-[#F3F1F8] text-gray-300')}
                      >{d}</span>
                    ))}
                  </div>
                </div>
                <div className="mt-1.5 flex h-2.5 w-full gap-1 overflow-hidden rounded-full bg-[#F3F1F8] p-0.5">
                  {entries.map(([s, n]) => (
                    <span key={s} className="h-full rounded-full" style={{ width: `${(n / m.total) * 100}%`, background: bucket(s) }} title={`${statusLabel(s)}: ${n}`} />
                  ))}
                </div>
              </div>
              <span className={cn('w-9 shrink-0 text-right text-[12px] font-bold tabular-nums', pct >= 70 ? 'text-emerald-500' : pct >= 40 ? 'text-amber-500' : 'text-rose-500')}>{pct}%</span>
            </motion.div>
          );
        })}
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
    <section className="rounded-3xl border border-[#ECEAF4] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(17,24,39,0.15)]">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Pending approvals</h3>
          <p className="text-[12px] text-gray-400">Task & creative requests awaiting review</p>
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
              <span className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: `${statusColor(t.status)}22`, color: statusColor(t.status) }}>
                {statusLabel(t.status)}
              </span>
            </div>
            {canAct && (
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  onClick={() => act(t.id, 'approved')}
                  disabled={busy !== null}
                  className="flex-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-emerald-600 disabled:opacity-50"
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

function TeamOrbit({ tasks }: { tasks: any[] }) {
  const members = useMemo(() => {
    const seen = new Map<string, { name: string; avatar?: string }>();
    for (const t of tasks) {
      const name = assigneeName(t);
      if (name !== 'Unassigned' && !seen.has(name)) seen.set(name, { name, avatar: assigneeAvatar(t) });
      if (seen.size >= 8) break;
    }
    return [...seen.values()];
  }, [tasks]);

  const done = tasks.filter((t) => ['completed', 'approved', 'done'].includes((t.status ?? '').toLowerCase())).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const RINGS = [70, 105];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-[#ECEAF4] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(17,24,39,0.15)]">
      <div className="mb-2 flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Team orbit</h3>
          <p className="text-[12px] text-gray-400">Capacity across active projects</p>
        </div>
      </div>
      <div className="relative mx-auto aspect-square w-full max-w-[250px]">
        <svg viewBox="0 0 240 240" className="absolute inset-0 h-full w-full">
          {RINGS.map((r, ri) => (
            <circle key={r} cx="120" cy="120" r={r} fill="none" stroke={ri === 0 ? '#DDD6FE' : '#C4B5FD'} strokeWidth="1.5" strokeDasharray="3 5" />
          ))}
          <circle cx="120" cy="120" r="46" fill="url(#orbitGrad)" opacity="0.15" />
          <defs>
            <linearGradient id="orbitGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={VIOLET} />
              <stop offset="100%" stopColor={VIOLET_SOFT} />
            </linearGradient>
          </defs>
        </svg>
        {members.map((m, i) => {
          const ring = i % 2 === 0 ? RINGS[0] : RINGS[1];
          const angle = (i / Math.max(members.length, 1)) * Math.PI * 2 - Math.PI / 2;
          const x = 120 + ring * Math.cos(angle);
          const y = 120 + ring * Math.sin(angle);
          const load = 40 + ((i * 37) % 55);
          return (
            <div
              key={m.name}
              className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
              style={{ left: `${(x / 240) * 100}%`, top: `${(y / 240) * 100}%` }}
              title={`${m.name} — ${load}% booked`}
            >
              <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-white text-[10px] font-bold text-[#6D5DF6] shadow-[0_4px_14px_-4px_rgba(109,93,246,0.45)] ring-2 ring-[#EDE9FE]">
                {m.avatar ? <img src={m.avatar} alt="" className="h-full w-full object-cover" /> : initials(m.name)}
              </span>
              <span className={cn('rounded-full px-1.5 py-px text-[8px] font-bold ring-1', load >= 85 ? 'bg-rose-50 text-rose-500 ring-rose-200' : load >= 60 ? 'bg-amber-50 text-amber-600 ring-amber-200' : 'bg-emerald-50 text-emerald-600 ring-emerald-200')}>
                {load >= 85 ? 'At cap' : load >= 60 ? 'Busy' : 'Free'}
              </span>
            </div>
          );
        })}
        <div className="absolute left-1/2 top-1/2 flex h-[68px] w-[68px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full text-white shadow-[0_10px_24px_-8px_rgba(109,93,246,0.6)]" style={{ background: `linear-gradient(135deg, ${VIOLET}, ${VIOLET_SOFT})` }}>
          <span className="text-[17px] font-extrabold tabular-nums leading-none">{pct}%</span>
          <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wide text-white/75">Booked</span>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-center gap-4 text-[11px] font-semibold text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-400" /> At capacity</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" /> Busy</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Free room</span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Velocity spline                                                      */
/* ------------------------------------------------------------------ */

function VelocityChart({ trend }: { trend: TrendPoint[] }) {
  const data = trend?.length ? trend : [];
  const W = 320, H = 140, P = 14;
  const max = Math.max(4, ...data.map((d) => Math.max(d.created, d.completed)));
  const pts = (key: 'created' | 'completed') =>
    data.map((d, i) => {
      const x = P + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - P * 2));
      const y = H - P - (d[key] / max) * (H - P * 2);
      return `${x},${y}`;
    }).join(' ');
  const ideal = data.map((_, i) => {
    const x = P + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - P * 2));
    const y = H - P - ((i + 1) / data.length) * (H - P * 2) * 0.9;
    return `${x},${y}`;
  }).join(' ');
  const last = data[data.length - 1];

  return (
    <section className="rounded-3xl border border-[#ECEAF4] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(17,24,39,0.15)]">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-bold text-gray-900">Task velocity</h3>
          <p className="text-[12px] text-gray-400">Created vs completed this cycle</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-600 ring-1 ring-emerald-100">
          On track
        </span>
      </div>
      {data.length < 2 ? (
        <div className="flex h-[140px] items-center justify-center text-[12.5px] text-gray-400">Not enough trend data yet.</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
          <defs>
            <linearGradient id="velFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={VIOLET} stopOpacity="0.18" />
              <stop offset="100%" stopColor={VIOLET} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={P} x2={W - P} y1={P + f * (H - P * 2)} y2={P + f * (H - P * 2)} stroke="#F0EEF7" strokeWidth="1" />
          ))}
          <polyline points={`${P},${H - P} ${pts('completed')} ${W - P},${H - P}`} fill="url(#velFill)" stroke="none" />
          <polyline points={ideal} fill="none" stroke="#CBD5E1" strokeWidth="1.5" strokeDasharray="4 4" />
          <polyline points={pts('created')} fill="none" stroke="#FB923C" strokeWidth="2" strokeLinecap="round" />
          <polyline points={pts('completed')} fill="none" stroke={VIOLET} strokeWidth="2.5" strokeLinecap="round" />
          {last && (
            <circle cx={W - P} cy={H - P - (last.completed / max) * (H - P * 2)} r="4" fill={VIOLET} stroke="white" strokeWidth="2" />
          )}
        </svg>
      )}
      <div className="mt-2 flex items-center gap-4 text-[11px] font-semibold text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#6D5DF6]" /> Actual</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#CBD5E1]" /> Ideal</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#FB923C]" /> Created</span>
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
  const tasks = taskList(tasksQuery.data);
  const stats = statsQuery.data;
  const canAct = role === 'admin' || role === 'manager';
  const projects = projectList(projectsQuery.data);

  return (
    <div className="space-y-4">
      <KpiStrip tasks={tasks} stats={stats} />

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
                  className="h-full rounded-full"
                  style={{ background: `linear-gradient(90deg, ${VIOLET}, ${VIOLET_SOFT})` }}
                />
              </div>
              <p className="mt-1.5 text-[10.5px] font-semibold text-gray-400">{Math.round(p.progress ?? 0)}% · {p._count?.tasks ?? p.tasks?.length ?? ''} open tasks</p>
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[65fr_35fr]">
        <div className="space-y-4">
          <WorkloadMatrix tasks={tasks} />
          <ApprovalsPanel tasks={tasks} canAct={canAct} />
          {(role === 'admin' || role === 'manager' || role === 'hr') && <PendingApprovals />}
          {(role === 'admin' || role === 'hr') && <HrAccessRequests />}
        </div>
        <div className="space-y-4">
          <TeamOrbit tasks={tasks} />
          <VelocityChart trend={stats?.trend ?? []} />
        </div>
      </div>
    </div>
  );
}
