'use client';

import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Card, CardContent } from '@/components/ui/card';
import { Gauge, AlertTriangle } from 'lucide-react';
import {
  ResponsiveContainer, ComposedChart, Area, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { cn } from '@/lib/utils';
import { fullName, initials } from '@/lib/format';
import {
  useProgressData,
  buildProjectStats,
  type ProjectStat,
} from './team-progress-overview';

const DONE_STATUSES = ['completed', 'approved'];
const REVIEW_STATUSES = ['in_review', 'client_review', 'changes_requested'];

const STAGE_TILES = [
  { key: 'completed', label: 'Completed', color: '#10b981', tint: 'bg-emerald-50 dark:bg-emerald-500/10', text: 'text-emerald-600 dark:text-emerald-400', match: (s: string) => DONE_STATUSES.includes(s) },
  { key: 'in_progress', label: 'In Progress', color: '#3b82f6', tint: 'bg-sky-50 dark:bg-sky-500/10', text: 'text-sky-600 dark:text-sky-400', match: (s: string) => s === 'in_progress' || s === 'changes_requested' },
  { key: 'review', label: 'Client Review', color: '#71717a', tint: 'bg-emerald-50 dark:bg-emerald-500/10', text: 'text-emerald-600 dark:text-emerald-400', match: (s: string) => s === 'in_review' || s === 'client_review' },
  { key: 'todo', label: 'To Do', color: '#64748b', tint: 'bg-slate-50 dark:bg-zinc-800', text: 'text-slate-500 dark:text-zinc-400', match: (s: string) => s === 'todo' || s === 'on_hold' },
] as const;

function taskPid(t: any): string | null {
  return t.projectId ?? (typeof t.project === 'object' ? t.project?.id : null) ?? null;
}
function stageOf(t: any): string {
  if (DONE_STATUSES.includes(t.status)) return 'completed';
  if (REVIEW_STATUSES.includes(t.status)) return 'review';
  if (t.status === 'in_progress') return 'in_progress';
  return 'todo';
}
const isOverdueT = (t: any) => !DONE_STATUSES.includes(t.status) && t.status !== 'cancelled' && t.deadline && new Date(t.deadline).getTime() < Date.now();

function MiniGauge({ pct, late }: { pct: number; late?: boolean }) {
  const r = 15.5, c = 2 * Math.PI * r;
  const color = late ? '#f43f5e' : '#10b981';
  return (
    <div className="relative h-11 w-11 shrink-0">
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="#f4f4f5" strokeWidth="4" />
        <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, pct) / 100)}
          style={{ filter: `drop-shadow(0 0 3px ${color}66)`, transition: 'stroke-dashoffset .6s' }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[9px] font-extrabold tabular-nums text-slate-700 dark:text-zinc-300">{pct}%</span>
    </div>
  );
}

/* ---------- weekly combo chart tooltip ---------- */
function WeekTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="min-w-[190px] rounded-xl border border-slate-200/80 bg-white/95 dark:bg-[#111113]/95 p-3.5 shadow-xl backdrop-blur-md">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">{d.date} {label}</p>
      <div className="mt-2 space-y-1">
        <p className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-slate-500"><span className="h-2 w-2 rounded-full bg-emerald-500" />Completed</span>
          <b className="tabular-nums text-emerald-600 dark:text-emerald-400">{d.completed}</b>
        </p>
        <p className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-slate-500"><span className="h-2 w-2 rounded-full bg-sky-500" />In Progress</span>
          <b className="tabular-nums text-sky-600 dark:text-sky-400">{d.inProgress}</b>
        </p>
        <p className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-slate-500"><span className="h-2 w-2 rounded-full bg-emerald-500" />Pending</span>
          <b className="tabular-nums text-emerald-600 dark:text-emerald-400">{d.pending}</b>
        </p>
        <div className="my-1.5 border-t border-slate-100 dark:border-zinc-800" />
        <p className="flex items-center justify-between text-[10.5px] text-slate-500">
          <span>�️ Creatives</span><b className="tabular-nums text-slate-700 dark:text-zinc-200">{d.creatives}</b>
        </p>
        <p className="flex items-center justify-between text-[10.5px] text-slate-500">
          <span>🎥 Videos</span><b className="tabular-nums text-slate-700 dark:text-zinc-200">{d.videos}</b>
        </p>
        <p className="flex items-center justify-between text-[10.5px] text-slate-500">
          <span>📋 Tasks</span><b className="tabular-nums text-slate-700 dark:text-zinc-200">{d.dayTotal}</b>
        </p>
        <p className="flex items-center justify-between text-[10.5px] text-slate-500">
          <span>Momentum</span><b className="tabular-nums text-emerald-600 dark:text-emerald-400">{d.momentum}</b>
        </p>
      </div>
    </div>
  );
}

/** Executive "Project Command & Deliverable Analytics" panel for /projects. */
export function ProjectVelocityOverview() {
  const { tasks, projects } = useProgressData();
  const [projectScope, setProjectScope] = useState<string | null>(null);
  const [stageScope, setStageScope] = useState<string | null>(null);

  const projectStats = useMemo(() => buildProjectStats(tasks, projects), [tasks, projects]);

  // Scoped task list: selected project + selected stage
  const scopedTasks = useMemo(() => {
    return (tasks ?? []).filter((t: any) => {
      if (t.status === 'cancelled') return false;
      if (projectScope && taskPid(t) !== projectScope) return false;
      if (stageScope && stageOf(t) !== stageScope) return false;
      return true;
    });
  }, [tasks, projectScope, stageScope]);

  const avgProgress = projectStats.length
    ? Math.round(projectStats.reduce((s, p) => s + p.progress, 0) / projectStats.length)
    : 0;

  /* ---------- Column 2: current week (Sun–Sat) deliverable velocity ---------- */
  const weekData = useMemo(() => {
    const days: { label: string; date: string; completed: number; scheduled: number; inProgress: number; pending: number; dayTotal: number; creatives: number; videos: number; momentum: number }[] = [];
    const now = new Date(); now.setHours(0, 0, 0, 0);
    // Sunday-start current week
    const sunday = new Date(now); sunday.setDate(now.getDate() - now.getDay());
    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday); d.setDate(sunday.getDate() + i);
      days.push({
        label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i],
        date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        completed: 0, scheduled: 0, inProgress: 0, pending: 0, dayTotal: 0, creatives: 0, videos: 0, momentum: 0,
      });
    }
    const dayIdx = (t: any) => {
      const raw = t.deadline ?? t.completedAt ?? t.createdAt;
      if (!raw) return -1;
      const diff = Math.floor((new Date(raw).setHours(0, 0, 0, 0) - sunday.getTime()) / 86400000);
      return diff >= 0 && diff <= 6 ? diff : -1;
    };
    scopedTasks.forEach((t: any) => {
      const i = dayIdx(t);
      if (i < 0) return;
      const isDone = DONE_STATUSES.includes(t.status);
      const st = stageOf(t);
      const txt = `${t.category ?? ''} ${t.title ?? ''} ${t.project?.name ?? ''}`;
      const isCreative = /creative|design|graphic|banner|post|content/i.test(txt) && !/video|reel|youtube/i.test(txt);
      const isVideo = /video|reel|youtube|edit/i.test(txt);
      days[i].dayTotal++;
      if (isDone) days[i].completed++;
      else if (st === 'in_progress' || st === 'review') { days[i].scheduled++; days[i].inProgress++; }
      else { days[i].scheduled++; days[i].pending++; }
      if (isCreative) days[i].creatives++;
      if (isVideo) days[i].videos++;
    });
    // momentum = cumulative scoped tasks scheduled/completed up to each day
    let cum = 0;
    return days.map((d) => {
      cum += d.dayTotal;
      return { ...d, momentum: cum };
    });
  }, [scopedTasks]);

  const yMax = useMemo(() => {
    let m = 5;
    for (const d of weekData) m = Math.max(m, d.completed, d.scheduled, d.dayTotal, Math.ceil(d.momentum / 5) * 5);
    return Math.ceil(m / 5) * 5;
  }, [weekData]);
  const yTicks = useMemo(() => {
    const step = yMax > 25 ? 5 : yMax > 10 ? 5 : 5;
    const t: number[] = [];
    for (let v = 0; v <= yMax; v += step) t.push(v);
    return t;
  }, [yMax]);

  /* ---------- Column 3: department workload pulse ---------- */
  const deptStats = useMemo(() => {
    const map = new Map<string, { name: string; total: number; done: number; overdue: number; owner?: any; tasks: any[] }>();
    for (const t of scopedTasks) {
      const name = t.department?.name ?? 'General';
      if (!map.has(name)) map.set(name, { name, total: 0, done: 0, overdue: 0, tasks: [] });
      const d = map.get(name)!;
      d.total++;
      if (DONE_STATUSES.includes(t.status)) d.done++;
      if (isOverdueT(t)) d.overdue++;
      d.tasks.push(t);
      if (!d.owner && t.assignees?.[0]?.user) d.owner = t.assignees[0].user;
    }
    return [...map.values()]
      .map((d) => ({ ...d, pct: d.total ? Math.round((d.done / d.total) * 100) : 0, sla: d.total ? Math.round(((d.total - d.overdue) / d.total) * 100) : 100 }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  }, [scopedTasks]);

  const slaPct = useMemo(() => {
    const total = scopedTasks.length;
    const overdue = scopedTasks.filter(isOverdueT).length;
    return total ? Math.round(((total - overdue) / total) * 100) : 100;
  }, [scopedTasks]);

  const bottleneck = deptStats.reduce((worst, d) => (d.sla < (worst?.sla ?? 101) ? d : worst), deptStats[0] as any);

  if (!projectStats.length) return null;

  return (
    <Card className="card-premium w-full min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5 sm:px-6">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-zinc-100">
            <Gauge className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Project Command &amp; Deliverable Analytics
          </h3>
          <p className="mt-0.5 text-[11px] text-gray-400 dark:text-zinc-500">Live-synced project health, weekly velocity &amp; team workload</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200">
            {projectStats.length} Active Projects
          </span>
          <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-zinc-800 px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:text-zinc-300 ring-1 ring-slate-200 dark:ring-zinc-700">
            Avg Progress: {avgProgress}%
          </span>
          <span className="inline-flex items-center rounded-full border border-emerald-300 dark:border-emerald-500/30 bg-white dark:bg-[#111113] px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
            {scopedTasks.length} Tasks In Scope
          </span>
        </div>
      </div>
      <CardContent className="w-full min-w-0 overflow-hidden px-5 pb-5 pt-4 sm:px-6">
        <div className="grid gap-6 xl:grid-cols-3">
          {/* ===== Column 1: Project Health & Stage Breakdown ===== */}
          <div className="flex min-w-0 flex-col">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Project Health &amp; Stage Breakdown</p>
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {projectStats.map((p) => {
                const active = projectScope === p.projectId;
                const isLate = p.status !== 'completed' && p.progress < 100 && p.deadline && new Date(p.deadline) < new Date();
                const segTotal = Math.max(1, p.seg.completed + p.seg.in_progress + p.seg.review + p.seg.todo);
                const daysLeft = p.deadline ? Math.ceil((new Date(p.deadline).getTime() - Date.now()) / 86400000) : null;
                const cat = [p.section, p.service].filter(Boolean).join(' • ');
                return (
                  <button
                    key={p.projectId}
                    type="button"
                    onClick={() => setProjectScope(active ? null : p.projectId)}
                    className={cn(
                      'block w-full rounded-xl border p-3 text-left transition-all duration-200',
                      active ? 'border-emerald-300 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-500/10/40 shadow-sm ring-1 ring-emerald-200' : 'border-slate-200 bg-white dark:bg-[#111113] hover:border-slate-300 hover:shadow-sm',
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <MiniGauge pct={p.progress} late={!!isLate} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[12.5px] font-bold text-slate-800 dark:text-zinc-100">{p.name}</span>
                          {cat && <span className="shrink-0 truncate rounded-full bg-slate-100 dark:bg-zinc-800 px-1.5 py-px text-[8.5px] font-bold text-slate-500 dark:text-zinc-400">{cat}</span>}
                        </div>
                        <div className="mt-1.5 flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                          {([
                            { n: p.seg.completed, c: '#10b981' },
                            { n: p.seg.in_progress, c: '#3b82f6' },
                            { n: p.seg.review, c: '#71717a' },
                            { n: p.seg.todo, c: '#cbd5e1' },
                          ]).map((s, i) => (
                            <div key={i} className="h-full rounded-full" style={{ width: `${(s.n / segTotal) * 100}%`, background: s.c, minWidth: s.n ? 3 : 0 }} />
                          ))}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[12px] font-extrabold tabular-nums text-slate-800 dark:text-zinc-100">{p.done}/{p.total} Tasks</p>
                        <p className="text-[9px] font-bold tabular-nums text-slate-400">{p.progress}%</p>
                        <span className={cn('mt-0.5 inline-block rounded-full px-1.5 py-px text-[8px] font-extrabold ring-1', isLate ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 ring-rose-200' : 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-emerald-200')}>
                          {daysLeft != null && daysLeft >= 0 ? `Due ${new Date(p.deadline!).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} • ${daysLeft}d left` : isLate ? 'Overdue' : 'On Track'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 4 stage mini-cards — click to filter columns 2 & 3 */}
            <p className="mb-2 mt-4 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Stage Filter</p>
            <div className="grid grid-cols-4 gap-2">
              {STAGE_TILES.map((s, i) => {
                const n = scopedTasks.filter((t: any) => stageOf(t) === s.key).length;
                const total = Math.max(1, scopedTasks.length);
                const pct = Math.round((n / total) * 100);
                const active = stageScope === s.key;
                return (
                  <motion.button
                    key={s.key}
                    type="button"
                    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                    onClick={() => setStageScope(active ? null : s.key)}
                    className={cn('rounded-xl border p-2 text-center transition-all', s.tint, active ? 'ring-2' : 'border-slate-100 dark:border-zinc-800 hover:shadow-sm')}
                    style={active ? { borderColor: s.color, boxShadow: `0 0 0 2px ${s.color}33` } : undefined}
                  >
                    <span className="mx-auto mb-1 block h-1 w-6 rounded-full" style={{ background: s.color }} />
                    <p className={cn('text-base font-extrabold tabular-nums leading-none', s.text)}>{n}</p>
                    <p className="mt-0.5 text-[8px] font-extrabold uppercase tracking-wide text-slate-400">{s.label}</p>
                    <p className="text-[8.5px] font-bold tabular-nums text-slate-400">{pct}%</p>
                  </motion.button>
                );
              })}
            </div>
            {(projectScope || stageScope) && (
              <button type="button" onClick={() => { setProjectScope(null); setStageScope(null); }} className="mt-2 self-start text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline">
                ✕ Clear scope filters
              </button>
            )}
          </div>

          {/* ===== Column 2: Weekly deliverable velocity combo chart ===== */}
          <div className="flex min-w-0 flex-col">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Deliverable Type &amp; Weekly Velocity</p>
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-500">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Completed</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" /> Scheduled / Active</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Momentum</span>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weekData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={3} barCategoryGap="30%">
                  <defs>
                    <linearGradient id="wk-done" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" /><stop offset="100%" stopColor="#059669" />
                    </linearGradient>
                    <linearGradient id="wk-sched" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" /><stop offset="100%" stopColor="#2563eb" />
                    </linearGradient>
                    <linearGradient id="wk-mom" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#71717a" stopOpacity="0.30" />
                      <stop offset="100%" stopColor="#71717a" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="rgba(148,163,184,0.14)" strokeDasharray="4 6" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94A3B8' }} />
                  <YAxis
                    domain={[0, yMax]} ticks={yTicks} tickLine={false} axisLine={false}
                    tick={{ fontSize: 10, fill: '#64748B' }} width={34} allowDecimals={false}
                  />
                  <Tooltip content={<WeekTip />} cursor={{ fill: 'rgba(16,185,129,0.05)' }} />
                  <Bar dataKey="completed" name="Completed" fill="url(#wk-done)" radius={[5, 5, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="scheduled" name="Scheduled" fill="url(#wk-sched)" radius={[5, 5, 0, 0]} maxBarSize={18} />
                  <Area
                    type="monotone" dataKey="momentum" name="Momentum" stroke="#71717a" strokeWidth={2}
                    fill="url(#wk-mom)" dot={{ r: 2.5, fill: '#fff', stroke: '#71717a', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: '#71717a', stroke: '#fff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">Last 7 days · {projectScope ? projectStats.find((p) => p.projectId === projectScope)?.name : 'All projects'} · {stageScope ? STAGE_TILES.find((s) => s.key === stageScope)?.label : 'All stages'}</p>
          </div>

          {/* ===== Column 3: Department & Owner Workload Pulse ===== */}
          <div className="flex min-w-0 flex-col">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Department &amp; Owner Workload Pulse</p>
              <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ring-1', slaPct >= 90 ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200' : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-200')}>
                {slaPct >= 90 ? '✓' : <AlertTriangle className="h-2.5 w-2.5" />} {slaPct}% On-Time SLA
              </span>
            </div>
            <div className="flex-1 space-y-2.5">
              {deptStats.map((d) => (
                <div key={d.name} className="rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/50 p-2.5">
                  <div className="flex items-center gap-2">
                    {d.owner ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-[7.5px] font-extrabold text-white ring-2 ring-white dark:ring-zinc-800" title={fullName(d.owner)}>
                        {initials(d.owner.firstName, d.owner.lastName)}
                      </span>
                    ) : <span className="h-6 w-6 shrink-0 rounded-full bg-slate-200 dark:bg-zinc-700 ring-2 ring-white dark:ring-zinc-800" />}
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-bold text-slate-700 dark:text-zinc-200">{d.name}</span>
                    <span className="shrink-0 text-[10px] font-extrabold tabular-nums text-slate-500">{d.done}/{d.total}</span>
                    {d === bottleneck && d.overdue > 0 && (
                      <span className="shrink-0 rounded-full bg-rose-100 dark:bg-rose-500/15 px-1.5 py-px text-[8px] font-extrabold text-rose-600 dark:text-rose-400">Bottleneck</span>
                    )}
                  </div>
                  <div className="mt-1.5 flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-slate-200/70 dark:bg-zinc-800">
                    <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${(d.done / Math.max(1, d.total)) * 100}%` }} />
                    <div className="h-full flex-1 rounded-full bg-sky-400/60" />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[9px] font-semibold text-slate-400">
                    <span>{d.pct}% complete{d.overdue ? ` • ${d.overdue} overdue` : ''}</span>
                    <span>SLA {d.sla}%</span>
                  </div>
                </div>
              ))}
              {!deptStats.length && <p className="py-8 text-center text-xs text-slate-400">No tasks in scope</p>}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
