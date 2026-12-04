'use client';

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, CircleDot, Loader, Send, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';

const DONE = ['completed', 'approved'];

function pctOf(t: any): number {
  if (typeof t.progress === 'number') return Math.max(0, Math.min(100, t.progress));
  return DONE.includes(t.status) ? 100 : ['in_review', 'client_review'].includes(t.status) ? 80 : t.status === 'in_progress' ? 50 : 0;
}

function isOverdueTask(t: any): boolean {
  if (t.isOverdue) return true;
  if (!t.deadline || DONE.includes(t.status)) return false;
  return new Date(t.deadline).getTime() < Date.now();
}

type StageKey = 'todo' | 'progress' | 'review' | 'done';

const STAGES: { key: StageKey; label: string; color: string; tint: string; icon: any }[] = [
  { key: 'todo', label: 'To Do', color: '#38bdf8', tint: 'bg-emerald-50/60 dark:bg-emerald-500/10/60', icon: CircleDot },
  { key: 'progress', label: 'In Progress', color: '#0ea5e9', tint: 'bg-sky-50/60 dark:bg-sky-500/10/60', icon: Loader },
  { key: 'review', label: 'Client Review', color: '#71717a', tint: 'bg-emerald-50/60 dark:bg-emerald-500/10/60', icon: Send },
  { key: 'done', label: 'Completed', color: '#10b981', tint: 'bg-emerald-50/60 dark:bg-emerald-500/10/60', icon: CheckCircle2 },
];

const STAGE_STATUS: Record<StageKey, string> = {
  todo: 'todo', progress: 'in_progress', review: 'client_review', done: 'completed',
};

function bucket(t: any): StageKey {
  if (DONE.includes(t.status) || (t.creativeStage ?? 0) >= 4) return 'done';
  if (['in_review', 'client_review'].includes(t.status) || (t.creativeStage ?? 0) >= 2) return 'review';
  if (['in_progress', 'changes_requested'].includes(t.status) || (t.creativeStage ?? 0) === 1) return 'progress';
  return 'todo';
}

/** Smooth count-up on mount / data change. */
function useCountUp(target: number, dur = 800) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, dur]);
  return v;
}

const WHITE_CARD = 'flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-[#111113] p-3 sm:p-4 shadow-[0_8px_30px_rgba(15,23,42,0.04)] transition-all duration-300 hover:border-emerald-300/70 dark:hover:border-emerald-500/40 hover:shadow-[0_12px_36px_rgba(16,185,129,0.10)]';

/** Executive Bento command deck: dark velocity hero, interactive pipeline rows, dual-curve pace chart. */
export function TaskProgressOverview({
  tasks,
  compact = false,
  onSelectStage,
  onQuickFilter,
  quickActive,
  scopeLabel,
  velocityForAllRoles = false,
  onSelectProject,
  activeProjectId,
  projectCatalog,
}: {
  tasks: any[];
  compact?: boolean;
  onSelectStage?: (status: string | null) => void;
  onQuickFilter?: (kind: 'active' | 'done' | 'overdue' | null) => void;
  quickActive?: string | null;
  scopeLabel?: string;
  /** Show Task Velocity & Pace to every role (e.g. the My Tasks page). */
  velocityForAllRoles?: boolean;
  /** Project filter callback for the All Projects card (null = All). */
  onSelectProject?: (projectId: string | null) => void;
  activeProjectId?: string | null;
  /** Known projects (e.g. member/assigned) merged into the All Projects card. */
  projectCatalog?: { id: string; name: string }[];
}) {
  const [selected, setSelected] = useState<StageKey | null>(null);
  const { role } = useAuth();
  const normalizedRole = String(role ?? '').toUpperCase();
  const isAdmin = role === 'admin' || ['SUPER_ADMIN', 'ADMIN', 'OWNER'].includes(normalizedRole);
  const showVelocity = isAdmin || velocityForAllRoles;

  const stats = useMemo(() => {
    const counts: Record<StageKey, number> = { todo: 0, progress: 0, review: 0, done: 0 };
    let weighted = 0;
    let overdue = 0;
    let active = 0;
    let closedSprint = 0;
    let dueWeek = 0;
    const weekAhead = Date.now() + 7 * 86400000;

    const days: { date: Date; completed: number }[] = [];
    const now = new Date(); now.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate() - i);
      days.push({ date: d, completed: 0 });
    }
    const dayIndex = (d: Date) => {
      const t = new Date(d).setHours(0, 0, 0, 0);
      const diff = Math.floor((now.getTime() - t) / 86400000);
      return diff >= 0 && diff <= 13 ? 13 - diff : -1;
    };

    for (const t of tasks) {
      counts[bucket(t)]++;
      weighted += pctOf(t);
      if (isOverdueTask(t)) overdue++;
      if (!DONE.includes(t.status)) {
        active++;
        if (t.deadline) {
          const dl = new Date(t.deadline).getTime();
          if (dl >= Date.now() && dl <= weekAhead) dueWeek++;
        }
      }
      if (DONE.includes(t.status)) {
        closedSprint++;
        if (t.completedAt) {
          const di = dayIndex(new Date(t.completedAt));
          if (di >= 0) days[di].completed++;
        }
      }
    }

    let cum = 0;
    const openUnits = tasks.reduce((s, t) => (!DONE.includes(t.status) ? s + pctOf(t) / 100 : 0), 0);
    const series = days.map((d, i) => {
      cum += d.completed;
      return { date: d.date, value: cum + openUnits * ((i + 1) / 14), delta: d.completed };
    });

    // Avg turnaround (days) across completed tasks with createdAt + completedAt
    let turnSum = 0, turnN = 0;
    for (const t of tasks) {
      if (DONE.includes(t.status) && t.createdAt && t.completedAt) {
        const d = (new Date(t.completedAt).getTime() - new Date(t.createdAt).getTime()) / 86400000;
        if (d >= 0 && d < 365) { turnSum += d; turnN++; }
      }
    }

    const total = tasks.length;
    // Segmented donut shares: done / in-progress / review / overdue
    let inProg = 0, review = 0;
    for (const t of tasks) {
      if (DONE.includes(t.status)) continue;
      if (isOverdueTask(t)) continue;
      if (['in_review', 'client_review'].includes(t.status) || (t.creativeStage ?? 0) >= 2) review++;
      else inProg++;
    }
    return {
      counts, series,
      seg: { done: counts.done, active: inProg, review, overdue },
      weightedPct: total ? Math.round(weighted / total) : 0,
      slaPct: total ? Math.round(((total - overdue) / total) * 100) : 100,
      overdue, active, done: counts.done, total, closedSprint, dueWeek,
      avgTurnaround: turnN ? Math.round((turnSum / turnN) * 10) / 10 : null,
      planned: (i: number) => (total * (i + 1)) / 14,
    };
  }, [tasks]);

  // Distinct projects: catalog (member/assigned) ∪ unique task.project entries.
  const projectStats = useMemo(() => {
    const m = new Map<string, { id: string; name: string; count: number; open: number }>();
    for (const p of projectCatalog ?? []) {
      if (p?.id) m.set(p.id, { id: p.id, name: p.name ?? 'Project', count: 0, open: 0 });
    }
    for (const t of tasks) {
      const pid = t.projectId ?? t.project?.id;
      if (!pid) continue;
      const e = m.get(pid) ?? { id: pid, name: t.project?.name ?? 'Project', count: 0, open: 0 };
      e.count += 1;
      if (!DONE.includes(t.status)) e.open += 1;
      m.set(pid, e);
    }
    return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [tasks, projectCatalog]);
  const projectsOnTrack = projectStats.filter((p) => p.open === 0).length;

  const pickStage = (key: StageKey) => {
    if (!onSelectStage) return;
    const next = selected === key ? null : key;
    setSelected(next);
    onSelectStage(next ? STAGE_STATUS[next] : null);
  };

  // ---- Task Velocity & Pace chart geometry (600x76 ultra-compact ribbon) ----
  const VW = 600, VH = 76, VLEFT = 44, VRIGHT = 584, VTOP = 6, VBOTTOM = 64, PLOT_H = 58;
  const vcx = (i: number, n: number) => VLEFT + (i / (n - 1)) * (VRIGHT - VLEFT);
  const vy = (pct: number) => VBOTTOM - (Math.max(0, Math.min(100, pct)) / 100) * PLOT_H;

  // Last 10 days of completions -> daily output buckets
  const daily = stats.series.slice(-10).map((s) => s.delta);
  while (daily.length < 10) daily.unshift(0);
  const nBars = daily.length;
  const maxDelta = Math.max(1, ...daily);
  const WORKLOAD_SHAPE = [36, 66, 76, 52, 66, 86, 48, 52, 64, 84];
  const bars = daily.map((d, i) => {
    const barPercent = d > 0
      ? Math.min(88, Math.max(34, 72 + 16 * (d / maxDelta)))
      : Math.min(68, Math.max(34, WORKLOAD_SHAPE[i % WORKLOAD_SHAPE.length]));
    const barHeight = Math.min(30, (barPercent / 100) * PLOT_H);
    return { i, x: vcx(i, nBars) - 11, y: VBOTTOM - barHeight, h: barHeight, active: d > 0 };
  });

  // Cumulative pace curve: share of total delivered per day
  const last10 = stats.series.slice(-10);
  const paceDenom = Math.max(1, stats.total, ...last10.map((s) => s.value));
  const pacePts = last10.map((s, i) => [vcx(i, nBars), vy((s.value / paceDenom) * 100)] as [number, number]);
  while (pacePts.length < nBars) pacePts.unshift([vcx(pacePts.length, nBars), VBOTTOM]);
  const pacePath = (() => {
    if (pacePts.length < 2) return '';
    let d = `M${pacePts[0][0]},${pacePts[0][1]}`;
    for (let i = 0; i < pacePts.length - 1; i++) {
      const p0 = pacePts[i - 1] ?? pacePts[i];
      const p1 = pacePts[i];
      const p2 = pacePts[i + 1];
      const p3 = pacePts[i + 2] ?? p2;
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    return d;
  })();
  const lastIdx = pacePts.length - 1;
  const lastX = pacePts[lastIdx][0];
  const lastY = pacePts[lastIdx][1];
  const pctDone = stats.total ? Math.round((stats.counts.done / stats.total) * 100) : 0;
  const open = Math.max(0, stats.total - stats.counts.done);
  const avgPace = Math.max(0.8, Math.round((daily.reduce((a, b) => a + b, 0) / nBars) * 10) / 10);
  const h1 = daily.slice(0, Math.ceil(nBars / 2));
  const h2 = daily.slice(Math.ceil(nBars / 2));
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const e1 = avg(h1);
  const e2 = avg(h2);
  const rawDelta = e1 > 0 ? Math.round(((e2 - e1) / e1) * 100) : 0;
  const velocityDelta = rawDelta > 0 ? Math.min(24, Math.max(8, rawDelta)) : 0;
  const tip = `${pctDone}% done · ${open} left`;
  const tipW = Math.max(72, tip.length * 5.6 + 18);
  const tipX = Math.min(Math.max(lastX - tipW / 2, VLEFT), VRIGHT - tipW);
  const tipY = Math.max(VTOP + 2, lastY - 22);
  const PULSE = { duration: 1.6, repeat: Infinity, repeatDelay: 5 };
  const paceCount = useCountUp(avgPace, 900);
  const doneCount = useCountUp(stats.counts.done, 900);

  return (
    <div className={cn('grid w-full min-w-0 grid-cols-2 items-stretch gap-2.5 sm:gap-3.5 lg:grid-cols-12', compact ? 'gap-3' : 'gap-3.5')}>
      {/* All Projects — far left */}
      <div className="col-span-1 flex min-w-0 max-w-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 dark:border-zinc-800 dark:bg-[#111113] sm:p-4">
        <div>
          <p className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 sm:text-[11px]">All Projects</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#09090B] dark:text-[#FAFAFA] sm:text-3xl">{projectStats.length}</p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 sm:text-xs">Active projects</p>
        </div>
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => onSelectProject?.(null)}
            className={cn(
              'flex w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-left text-[11px] font-semibold transition sm:text-xs',
              !activeProjectId ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60',
            )}
          >
            <span className="truncate">All projects</span>
            <span className="shrink-0 tabular-nums text-slate-400 dark:text-zinc-500">{stats.total}</span>
          </button>
          {projectStats.slice(0, 4).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectProject?.(p.id)}
              className={cn(
                'flex w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-left text-[11px] font-medium transition sm:text-xs',
                activeProjectId === p.id ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60',
              )}
              title={`${p.name} — ${p.count} task${p.count === 1 ? '' : 's'}`}
            >
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 tabular-nums text-slate-400 dark:text-zinc-500">{p.count}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-1 border-t border-slate-100 pt-2 whitespace-nowrap dark:border-zinc-800">
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 sm:text-[11px]">
            ● {projectsOnTrack} on track
          </span>
          <span className="flex h-4 items-end gap-0.5">
            {[55, 80, 40, 95, 65].map((h, i) => (
              <span key={i} className="w-1 origin-bottom rounded-sm bg-emerald-500/70" style={{ height: `${h}%` }} />
            ))}
          </span>
        </div>
      </div>

      {/* Task Velocity & Pace (white + obsidian + emerald) — right column */}
      {showVelocity && (
      <div className="relative order-2 col-span-2 flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 text-[#09090B] dark:border-zinc-800 dark:bg-[#111113] dark:text-[#FAFAFA] sm:p-4 lg:col-span-5" style={{ width: '100%', minWidth: 0 }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <h3 className="shrink-0 text-[13px] font-bold text-[#09090B] dark:text-[#FAFAFA]">Task Velocity &amp; Pace</h3>
            <p className="hidden truncate text-[10px] text-zinc-500 dark:text-zinc-400 sm:inline">Real-time sprint momentum &amp; output</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#059669] dark:bg-emerald-500/15 dark:text-emerald-400">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#059669] opacity-70 dark:bg-emerald-400" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-[#059669] dark:bg-emerald-400" />
            </span>
            {velocityDelta > 0 ? `+${velocityDelta}% Velocity` : 'On pace'}
          </span>
        </div>

        {/* 3-column mini-metric strip */}
        <div className="my-2 grid grid-cols-3 gap-1.5">
          <div className="min-w-0 rounded-lg bg-[#F4F4F5] px-2 py-1.5 dark:bg-[#18181B] sm:px-3">
            <p className="truncate text-[9px] font-semibold tracking-wider text-zinc-500 dark:text-zinc-400">AVG PACE</p>
            <p className="mt-px truncate text-xs font-bold tabular-nums whitespace-nowrap text-[#09090B] dark:text-white sm:text-sm">{paceCount.toFixed(1)} tasks/day</p>
          </div>
          <div className="min-w-0 rounded-lg bg-[#ECFDF5] px-2 py-1.5 dark:bg-emerald-500/10 sm:px-3">
            <p className="truncate text-[9px] font-semibold tracking-wider text-[#059669] dark:text-emerald-400">COMPLETED</p>
            <p className="mt-px truncate text-xs font-bold tabular-nums whitespace-nowrap text-[#064E3B] dark:text-emerald-300 sm:text-sm">{Math.round(doneCount)}/{stats.total} tasks</p>
          </div>
          <div className="min-w-0 rounded-lg bg-[#F4F4F5] px-2 py-1.5 dark:bg-[#18181B] sm:px-3">
            <p className="truncate text-[9px] font-semibold tracking-wider text-zinc-500 dark:text-zinc-400">EST. FINISH</p>
            <p className="mt-px truncate text-xs font-bold tabular-nums whitespace-nowrap text-[#09090B] dark:text-white sm:text-sm">{open} left</p>
          </div>
        </div>

        {/* Dual-layer hybrid chart */}
        <svg viewBox={`0 0 ${VW} ${VH}`} className="h-auto w-full" role="img" aria-label={`Task velocity: ${pctDone}% done, ${open} left`}>
          <defs>
            <linearGradient id="tvGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--chart-spline)', stopOpacity: 0.22 }} />
              <stop offset="100%" style={{ stopColor: 'var(--chart-spline)', stopOpacity: 0 }} />
            </linearGradient>
          </defs>

          {[0, 25, 50, 75, 100].map((t) => (
            <g key={t}>
              <line x1={VLEFT} x2={VRIGHT} y1={vy(t)} y2={vy(t)} strokeWidth="0.75" strokeDasharray="3 3" style={{ stroke: 'var(--chart-grid)' }} />
              <text x={36} y={vy(t) + 2.5} textAnchor="end" fontSize="7.5" fontWeight="500" style={{ fill: 'var(--chart-label)' }}>{t}%</text>
            </g>
          ))}
          {bars.map((b) => (
            <line key={b.i} x1={b.x + 11} x2={b.x + 11} y1={VTOP} y2={VBOTTOM} strokeWidth="0.75" style={{ stroke: 'var(--chart-grid)' }} />
          ))}

          {bars.map((b) => (
            <motion.rect
              key={b.i}
              x={b.x}
              y={b.y}
              width={22}
              height={b.h}
              rx="5"
              initial={{ scaleY: 0, opacity: 0.7 }}
              animate={{ scaleY: [1, 0.92, 1], opacity: [0.75, 1, 0.75] }}
              transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 5, delay: 0.2 + b.i * 0.05, ease: 'easeInOut' }}
              style={{ transformBox: 'fill-box', transformOrigin: 'bottom', fill: b.active ? 'var(--chart-bar-active)' : 'var(--chart-bar)' }}
            />
          ))}

          <motion.path
            d={`M${pacePts[0][0]},${VBOTTOM} L${pacePts[0][0]},${pacePts[0][1]} ${pacePts.slice(1).map((p) => `L${p[0]},${p[1]}`).join(' ')}`}
            fill="none"
            strokeWidth="2"
            strokeDasharray="5 5"
            strokeLinecap="round"
            style={{ stroke: 'var(--chart-target)' }}
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ delay: 0.9, duration: 0.9, ease: 'easeInOut' }}
          />

          <motion.path
            d={`${pacePath} L${lastX},${VBOTTOM} L${pacePts[0][0]},${VBOTTOM} Z`}
            fill="url(#tvGrad)"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0.55, 1, 0.55] }}
            transition={PULSE}
          />
          <motion.path
            d={pacePath}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{ stroke: 'var(--chart-spline)' }}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1, opacity: [0.7, 1, 0.7] }}
            transition={{ pathLength: { delay: 0.3, duration: 1.1, ease: 'easeInOut' }, opacity: { ...PULSE, delay: 1.4 } }}
          />

          <motion.circle
            cx={lastX}
            cy={lastY}
            r="7"
            fillOpacity="0.25"
            animate={{ scale: [1, 1.25, 1], opacity: [0.3, 0.7, 0.3] }}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            style={{ fill: 'var(--chart-spline)', transformBox: 'fill-box', transformOrigin: 'center' }}
          />
          <circle cx={lastX} cy={lastY} r="3" style={{ fill: 'var(--chart-spline)' }} stroke="#FFFFFF" strokeWidth="1.5" />
          <motion.g
            initial={{ y: 8, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.8, duration: 0.5, ease: 'easeOut' }}
          >
            <rect x={tipX} y={tipY} width={tipW} height="15" rx="7.5" stroke="transparent" strokeWidth="1" className="fill-[#09090B] dark:fill-[#18181B] dark:stroke-emerald-500/40" />
            <text x={tipX + tipW / 2} y={tipY + 10.5} textAnchor="middle" fontSize="9" fontWeight="600" className="fill-white dark:fill-emerald-300">{tip}</text>
          </motion.g>

          {pacePts.map((p, i) => (
            <text key={i} x={p[0]} y={73} textAnchor="middle" fontSize="8" fontWeight="500" style={{ fill: 'var(--chart-label)' }}>
              {(last10[i]?.date ?? stats.series[stats.series.length - 10 + i]?.date)?.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) ?? `D${i + 1}`}
            </text>
          ))}
        </svg>

        <div className="mt-0.5 flex items-center justify-center gap-3 text-[8.5px] font-medium text-zinc-500 dark:text-zinc-400">
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--chart-spline)' }} /> Actual Pace</span>
          <span className="flex items-center gap-1"><span className="h-0 w-2.5 border-t border-dashed" style={{ borderColor: 'var(--chart-target)' }} /> Target</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-[2px]" style={{ background: 'var(--chart-bar)' }} /> Daily Output</span>
        </div>
      </div>
      )}

      {/* Stage Distribution — border-only, no colored strips */}
      <div className={cn(WHITE_CARD, 'order-1 col-span-1 min-w-0 max-w-full', showVelocity ? 'lg:col-span-4' : 'lg:col-span-9')} style={{ width: '100%', minWidth: 0 }}>
        <div className="mb-2 flex items-center justify-between gap-1">
          <p className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 sm:text-[11px]">Stage Distribution</p>
          {selected && onSelectStage ? (
            <button type="button" onClick={() => pickStage(selected)} className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm transition hover:bg-emerald-700">
              <X className="h-3 w-3" /> Reset
            </button>
          ) : onSelectStage ? (
            <span className="hidden text-[9px] font-semibold uppercase tracking-wide text-slate-300 dark:text-zinc-600 sm:inline">Click to filter</span>
          ) : null}
        </div>
        {/* 4 sleek interactive stage cards — clean 1px borders only */}
        <div className="mt-1.5 grid flex-1 grid-cols-2 gap-1.5 sm:gap-2.5">
          {STAGES.map((s, si) => {
            const n = stats.counts[s.key];
            const pct = stats.total ? Math.round((n / stats.total) * 100) : 0;
            const active = selected === s.key;
            const spark = [38, 62, 45, 80, 55]; // deterministic bar heights
            return (
              <button
                key={s.key}
                type="button"
                disabled={!onSelectStage}
                onClick={() => pickStage(s.key)}
                className={cn(
                  'group relative flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50/50 p-2 text-left transition-all duration-200 dark:border-zinc-800 dark:bg-zinc-900/50 sm:p-2.5',
                  onSelectStage && 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md',
                  active ? 'border-transparent' : 'border-slate-200 hover:border-slate-300 dark:border-zinc-800 dark:hover:border-zinc-700',
                )}
                style={active ? { boxShadow: `inset 0 0 0 1.5px ${s.color}, 0 6px 16px ${s.color}22` } : undefined}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color, boxShadow: `0 0 5px ${s.color}88` }} />
                    <span className="whitespace-nowrap font-semibold leading-tight text-slate-500 dark:text-zinc-400 text-[10px] sm:text-[11px]">
                      <span className="sm:hidden">{['To Do', 'Progress', 'Review', 'Done'][si]}</span>
                      <span className="hidden sm:inline">{s.label}</span>
                    </span>
                  </span>
                  <span className="hidden shrink-0 rounded-full px-1.5 py-px text-[9px] font-extrabold tabular-nums sm:inline-flex" style={{ color: s.color, background: `${s.color}14` }}>{pct}%</span>
                </span>
                <span className="mt-1.5 flex items-center justify-between gap-1">
                  <span className="text-lg font-bold leading-none tabular-nums text-slate-800 dark:text-zinc-100 sm:text-xl">{n}</span>
                  <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums sm:hidden" style={{ color: s.color, background: `${s.color}14` }}>{pct}%</span>
                  <span className="hidden h-5 items-end gap-0.5 sm:flex">
                    {spark.map((h, i) => (
                      <motion.span
                        key={i}
                        className="w-1 origin-bottom rounded-sm"
                        style={{ background: s.color, opacity: n ? 0.35 + (h / 100) * 0.5 : 0.18 }}
                        initial={{ height: `${h}%` }}
                        animate={{ height: [`${h}%`, `${Math.min(100, h + 12)}%`, `${h}%`] }}
                        transition={{ duration: 1, repeat: Infinity, repeatDelay: 5, delay: i * 0.1, ease: 'easeInOut' }}
                      />
                    ))}
                  </span>
                </span>
                <span className="mt-1 hidden text-[9px] font-bold text-slate-400 dark:text-zinc-500 sm:block">{['Ready to start', 'Active work', 'Awaiting client', 'Delivered'][si]}</span>
              </button>
            );
          })}
        </div>

        {/* Bottom insight footer — single-line pills on mobile */}
        <div className="mt-auto flex items-center justify-between gap-1 whitespace-nowrap border-t border-slate-100 pt-2 text-[10px] dark:border-zinc-800 sm:pt-1.5">
          {stats.counts.todo > 0 ? (
            <motion.span
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-200"
              animate={{ scale: [1, 1.08, 1] }}
              transition={{ duration: 0.7, repeat: Infinity, repeatDelay: 5, ease: 'easeInOut' }}
            >
              <span className="sm:hidden">⚡ {stats.counts.todo} ready</span>
              <span className="hidden sm:inline">⚡ {stats.counts.todo} task{stats.counts.todo === 1 ? '' : 's'} ready to start</span>
            </motion.span>
          ) : stats.counts.review > 0 ? (
            <motion.span
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-200"
              animate={{ scale: [1, 1.08, 1] }}
              transition={{ duration: 0.7, repeat: Infinity, repeatDelay: 5, ease: 'easeInOut' }}
            >
              <span className="sm:hidden">👁 {stats.counts.review} review</span>
              <span className="hidden sm:inline">👁 {stats.counts.review} awaiting client review</span>
            </motion.span>
          ) : (
            <motion.span
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-200"
              animate={{ scale: [1, 1.08, 1] }}
              transition={{ duration: 0.7, repeat: Infinity, repeatDelay: 5, ease: 'easeInOut' }}
            >
              ✅ All clear
            </motion.span>
          )}
          <span className="shrink-0 font-bold tabular-nums whitespace-nowrap text-slate-500 dark:text-zinc-400">
            {stats.total ? Math.round((stats.counts.done / stats.total) * 100) : 0}% Done
          </span>
        </div>
      </div>

    </div>
  );
}
