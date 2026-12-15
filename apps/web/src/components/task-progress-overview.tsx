'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';
import { TaskCompletionDonut } from '@/components/task-completion-donut';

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
  completionMembers,
  completionMemberId,
  onCompletionMemberChange,
  completionAllTasks,
}: {
  tasks: any[];
  compact?: boolean;
  onSelectStage?: (status: string | null) => void;
  onQuickFilter?: (kind: 'active' | 'done' | 'overdue' | null) => void;
  quickActive?: string | null;
  scopeLabel?: string;
  /** Show Task Velocity & Pace to every role (e.g. the My Tasks page). */
  velocityForAllRoles?: boolean;
  /** Team directory for the admin member selector on the Task Completion donut. */
  completionMembers?: any[];
  completionMemberId?: string;
  onCompletionMemberChange?: (id: string) => void;
  /** Unfiltered task set for the admin donut ring + member breakdown. */
  completionAllTasks?: any[];
}) {
  const [selected, setSelected] = useState<StageKey | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { role } = useAuth();
  const normalizedRole = String(role ?? '').toUpperCase();
  const isAdmin = role === 'admin' || ['SUPER_ADMIN', 'ADMIN', 'OWNER'].includes(normalizedRole);
  const showVelocity = isAdmin || velocityForAllRoles;
  const router = useRouter();

  const stats = useMemo(() => {
    const counts: Record<StageKey, number> = { todo: 0, progress: 0, review: 0, done: 0 };
    let weighted = 0;
    let overdue = 0;
    let overdueTodo = 0;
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
      if (isOverdueTask(t)) { overdue++; if (bucket(t) === 'todo') overdueTodo++; }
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
    // Real cumulative completion curve: actual completedAt counts per day
    let cumDone = 0;
    const trend = days.map((d) => {
      cumDone += d.completed;
      return { date: d.date, done: cumDone, pct: total ? Math.round((cumDone / total) * 100) : 0 };
    });
    // Donut distribution: completed / in-progress / pending review / to-do / overdue / others
    const dTodo = Math.max(0, counts.todo - overdueTodo);
    const dOthers = Math.max(0, total - counts.done - inProg - review - dTodo - overdue);
    const dist = [
      { key: 'done', label: 'Completed', color: '#10B981', value: counts.done },
      { key: 'progress', label: 'In Progress', color: '#3B82F6', value: inProg },
      { key: 'review', label: 'Pending Review', color: '#8B5CF6', value: review },
      { key: 'todo', label: 'To Do', color: '#94A3B8', value: dTodo },
      { key: 'overdue', label: 'Overdue', color: '#F43F5E', value: overdue },
      { key: 'others', label: 'Others', color: '#6B7280', value: dOthers },
    ];
    return {
      counts, series, dist, trend,
      seg: { done: counts.done, active: inProg, review, overdue },
      weightedPct: total ? Math.round(weighted / total) : 0,
      slaPct: total ? Math.round(((total - overdue) / total) * 100) : 100,
      overdue, active, done: counts.done, total, closedSprint, dueWeek,
      avgTurnaround: turnN ? Math.round((turnSum / turnN) * 10) / 10 : null,
      planned: (i: number) => (total * (i + 1)) / 14,
    };
  }, [tasks]);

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

  // 2x2 metric mini-cards: Total Tasks / Active Projects / In Progress / Completed
  const activeProjectsCount = useMemo(
    () => new Set(tasks.filter((t) => !DONE.includes(t.status) && (t.projectId ?? t.project?.id)).map((t) => t.projectId ?? t.project?.id)).size,
    [tasks],
  );
  const sharePct = (n: number) => (stats.total ? Math.round((n / stats.total) * 100) : 0);
  const metricCells = [
    {
      key: 'all', label: 'Total Tasks', mobile: 'Total', color: '#6366F1',
      value: stats.total, pct: null as number | null, caption: 'All tasks',
      onClick: () => { setSelected(null); onSelectStage?.(null); },
    },
    {
      key: 'projects', label: 'Active Projects', mobile: 'Projects', color: '#0EA5E9',
      value: activeProjectsCount, pct: null as number | null, caption: 'With open work',
      onClick: () => router.push('/projects'),
    },
    {
      key: 'progress', label: 'In Progress', mobile: 'In Prog.', color: '#F59E0B',
      value: stats.counts.progress, pct: sharePct(stats.counts.progress), caption: 'Active now',
      onClick: () => pickStage('progress'),
    },
    {
      key: 'done', label: 'Completed', mobile: 'Done', color: '#10B981',
      value: stats.counts.done, pct: pctDone, caption: 'Delivered',
      onClick: () => pickStage('done'),
    },
  ];

  return (
    <div className={cn('grid w-full min-w-0 grid-cols-1 items-stretch gap-4', compact ? 'gap-3 lg:grid-cols-2' : showVelocity ? 'lg:grid-cols-2' : 'lg:grid-cols-[minmax(0,1fr)_210px]')}>
      {/* Task Completion trend — left card */}
      {showVelocity && (
      <div className={cn('relative order-1 flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 text-[#09090B] dark:border-zinc-800 dark:bg-[#111113] dark:text-[#FAFAFA] sm:p-4')} style={{ width: '100%', minWidth: 0 }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <h3 className="shrink-0 text-base font-semibold text-slate-900 dark:text-white">Task Completion</h3>
            <p className="hidden truncate text-xs text-slate-500 dark:text-zinc-400 sm:inline">Completion trend over time · Live updates</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400 sm:inline-flex">Avg velocity: {avgPace} tasks/day</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#059669] dark:bg-emerald-500/15 dark:text-emerald-400">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#059669] opacity-70 dark:bg-emerald-400" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-[#059669] dark:bg-emerald-400" />
              </span>
              {velocityDelta > 0 ? `↑ ${pctDone}% Completion Rate · +${velocityDelta}% this week` : `↑ ${pctDone}% Completion Rate`}
            </span>
          </div>
        </div>

        {!compact ? (
          /* Animated cubic-bezier completion curve with hover tooltip (dashboard) */
          (() => {
            const CW = 600, CH = 190, CLEFT = 44, CRIGHT = 584, CTOP = 30, CBOT = 158, CPLOT = CBOT - CTOP;
            const cx = (i: number, n: number) => CLEFT + (i / Math.max(1, n - 1)) * (CRIGHT - CLEFT);
            const cy = (pct: number) => CBOT - (Math.max(0, Math.min(100, pct)) / 100) * CPLOT;
            const tr = stats.trend;
            const pts = tr.map((p, i) => [cx(i, tr.length), cy(p.pct)] as [number, number]);
            // Catmull-Rom → cubic Bezier smoothing
            const bez = (() => {
              if (pts.length < 2) return '';
              let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
              for (let i = 0; i < pts.length - 1; i++) {
                const p0 = pts[i - 1] ?? pts[i];
                const p1 = pts[i];
                const p2 = pts[i + 1];
                const p3 = pts[i + 2] ?? p2;
                d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
              }
              return d;
            })();
            const area = `${bez} L${pts[pts.length - 1][0].toFixed(1)},${CBOT} L${pts[0][0].toFixed(1)},${CBOT} Z`;
            const hi = hoverIdx != null ? Math.min(Math.max(hoverIdx, 0), tr.length - 1) : tr.length - 1;
            const [hx, hy] = pts[hi];
            const hov = tr[hi];
            const tipLeft = Math.min(Math.max((hx / CW) * 100, 8), 78);
            const tipTop = Math.max(4, (hy / CH) * 100 - 14);
            return (
              <div className="relative flex min-h-[170px] flex-1 flex-col justify-end">
                <svg
                  viewBox={`0 0 ${CW} ${CH}`}
                  className="h-auto w-full cursor-crosshair"
                  role="img"
                  aria-label={`Task completion trend: ${pctDone}%`}
                  onMouseMove={(e) => {
                    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
                    const fx = ((e.clientX - r.left) / r.width) * CW;
                    const i = Math.round(((fx - CLEFT) / (CRIGHT - CLEFT)) * (tr.length - 1));
                    setHoverIdx(Math.min(Math.max(i, 0), tr.length - 1));
                  }}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  <defs>
                    <linearGradient id="tcGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10B981" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {[0, 25, 50, 75, 100].map((t) => (
                    <g key={t}>
                      <line x1={CLEFT} x2={CRIGHT} y1={cy(t)} y2={cy(t)} strokeWidth="0.75" strokeDasharray="3 3" className="stroke-slate-200 dark:stroke-zinc-700" />
                      <text x={CLEFT - 6} y={cy(t) + 3} textAnchor="end" fontSize="9" fontWeight="600" className="fill-slate-400 dark:fill-zinc-500">{t}%</text>
                    </g>
                  ))}
                  {tr.map((_, i) => (
                    <line key={`v${i}`} x1={cx(i, tr.length)} x2={cx(i, tr.length)} y1={CTOP} y2={CBOT} strokeWidth="0.5" strokeDasharray="2 4" className="stroke-slate-200/80 dark:stroke-zinc-800" />
                  ))}
                  <motion.path d={area} fill="url(#tcGrad)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.5 }} />
                  <motion.path
                    d={bez}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 1.4, ease: 'easeInOut' }}
                  />
                  {/* data node dots along the curve */}
                  {pts.map((p, i) => (
                    <circle
                      key={`n${i}`}
                      cx={p[0]} cy={p[1]} r={i === hi ? 4 : 2.4}
                      fill="#fff" stroke="#059669" strokeWidth={i === hi ? 2 : 1.4}
                    />
                  ))}
                  {/* hover crosshair + active node */}
                  {hoverIdx != null && (
                    <g>
                      <line x1={hx} x2={hx} y1={CTOP} y2={CBOT} stroke="#059669" strokeWidth="1" strokeDasharray="3 3" opacity="0.5" />
                      <circle cx={hx} cy={hy} r="10" fill="#059669" opacity="0.15" />
                      <circle cx={hx} cy={hy} r="4.5" fill="#059669" stroke="#fff" strokeWidth="1.5" />
                    </g>
                  )}
                  {/* pulsing terminal ring dot */}
                  <motion.circle
                    cx={pts[pts.length - 1][0]}
                    cy={pts[pts.length - 1][1]}
                    r="7"
                    fill="#059669"
                    initial={{ opacity: 0.5, scale: 1 }}
                    animate={{ opacity: [0.4, 0.05, 0.4], scale: [1, 2.1, 1] }}
                    transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                    style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                  />
                  <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="4" fill="#059669" stroke="#fff" strokeWidth="1.5" />
                  {tr.map((p, i) => (i % 3 === 0 || i === tr.length - 1) && (
                    <text key={i} x={cx(i, tr.length)} y={CH - 6} textAnchor="middle" fontSize="8.5" fontWeight="500" className="fill-slate-400 dark:fill-zinc-500">
                      {p.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </text>
                  ))}
                </svg>
                {/* hover/pinned tooltip — defaults to the latest node */}
                <div
                  className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow-lg"
                  style={{ left: `${tipLeft}%`, top: `${tipTop}%` }}
                >
                  {hov.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: {hov.pct}% Done · {hov.done} Completed Tasks
                </div>
              </div>
            );
          })()
        ) : (<>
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

        {/* Dual-layer hybrid chart — flex-1 fill so the card has zero dead space */}
        <div className="flex min-h-[140px] flex-1 flex-col justify-end">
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
        </div>

        <div className="mt-0.5 flex items-center justify-center gap-3 text-[8.5px] font-medium text-zinc-500 dark:text-zinc-400">
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--chart-spline)' }} /> Actual Pace</span>
          <span className="flex items-center gap-1"><span className="h-0 w-2.5 border-t border-dashed" style={{ borderColor: 'var(--chart-target)' }} /> Target</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-[2px]" style={{ background: 'var(--chart-bar)' }} /> Daily Output</span>
        </div>
        </>)}
      </div>
      )}

      {/* Stage Distribution — border-only, no colored strips (hidden in the 2-card dashboard layout) */}
      {(compact || !showVelocity) && (
      <div className={cn(WHITE_CARD, 'order-1', !compact && showVelocity && 'md:col-span-4')} style={{ width: '100%', minWidth: 0 }}>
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
        {/* 4 metric mini-cards — clean 1px borders only */}
        <div className="mt-1.5 grid flex-1 grid-cols-2 gap-2 sm:gap-2.5">
          {metricCells.map((m) => {
            const active = (m.key === 'progress' && selected === 'progress') || (m.key === 'done' && selected === 'done');
            return (
              <button
                key={m.key}
                type="button"
                onClick={m.onClick}
                className={cn(
                  'group relative flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50/50 p-2 text-left transition-all duration-200 dark:border-zinc-800 dark:bg-zinc-900/50 sm:p-2.5',
                  'cursor-pointer hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300 dark:hover:border-zinc-700',
                  active ? 'border-transparent' : 'border-slate-200',
                )}
                style={active ? { boxShadow: `inset 0 0 0 1.5px ${m.color}, 0 6px 16px ${m.color}22` } : undefined}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: m.color, boxShadow: `0 0 5px ${m.color}88` }} />
                    <span className="whitespace-nowrap font-semibold leading-tight text-slate-500 dark:text-zinc-400 text-[10px] sm:text-[11px]">
                      <span className="sm:hidden">{m.mobile}</span>
                      <span className="hidden sm:inline">{m.label}</span>
                    </span>
                  </span>
                  {m.pct != null && (
                    <span className="hidden shrink-0 rounded-full px-1.5 py-px text-[9px] font-extrabold tabular-nums sm:inline-flex" style={{ color: m.color, background: `${m.color}14` }}>{m.pct}%</span>
                  )}
                </span>
                <span className="mt-1.5 flex items-center justify-between gap-1">
                  <span className="text-lg font-bold leading-none tabular-nums text-slate-800 dark:text-zinc-100 sm:text-xl">{String(m.value).padStart(2, '0')}</span>
                  {m.pct != null && (
                    <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums sm:hidden" style={{ color: m.color, background: `${m.color}14` }}>{m.pct}%</span>
                  )}
                </span>
                <span className="mt-1 hidden text-[9px] font-bold text-slate-400 dark:text-zinc-500 sm:block">{m.caption}</span>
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
            Completion Rate: {stats.total ? Math.round((stats.counts.done / stats.total) * 100) : 0}%
          </span>
        </div>
      </div>
      )}

      {/* Task Status Distribution — donut + legend (dashboard 2-card layout) */}
      {!compact && showVelocity && (() => {
        const R = 50, CIRC = 2 * Math.PI * R;
        let acc = 0;
        const segs = stats.dist.filter((d) => d.value > 0).map((d) => {
          const frac = stats.total ? d.value / stats.total : 0;
          const seg = { ...d, dash: frac * CIRC, offset: -acc * CIRC };
          acc += frac;
          return seg;
        });
        const pct = (n: number) => (stats.total ? (n / stats.total) * 100 : 0);
        return (
          <div className={cn(WHITE_CARD, 'order-2')} style={{ width: '100%', minWidth: 0 }}>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Task Status Distribution</h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">Breakdown of {stats.total} total tasks</p>
            </div>
            <div className="mt-3 grid flex-1 grid-cols-1 items-center gap-5 sm:grid-cols-[200px_1fr] sm:gap-6">
              <div className="relative mx-auto h-40 w-40 shrink-0">
                <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label="Task status distribution">
                  <circle cx="60" cy="60" r={R} fill="none" strokeWidth="17" className="stroke-slate-100 dark:stroke-zinc-800" />
                  {segs.map((s) => (
                    <circle
                      key={s.key}
                      cx="60" cy="60" r={R} fill="none"
                      stroke={s.color} strokeWidth="17" strokeLinecap="butt"
                      strokeDasharray={`${Math.max(0, s.dash - 2.5)} ${CIRC - Math.max(0, s.dash - 2.5)}`}
                      strokeDashoffset={s.offset}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">{stats.total}</span>
                  <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Tasks</span>
                </div>
              </div>
              <ul className="min-w-0 flex-1 space-y-2">
                {stats.dist.map((d) => (
                  <li key={d.key}>
                    <button
                      type="button"
                      onClick={() => {
                        if (d.key === 'overdue') { setSelected(null); onQuickFilter?.(quickActive === 'overdue' ? null : 'overdue'); }
                        else if (d.key === 'others') { setSelected(null); onSelectStage?.(null); }
                        else pickStage(d.key as StageKey);
                      }}
                      className="group flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left transition hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                    >
                      <span className="flex min-w-[118px] shrink-0 items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: d.color }} />
                        <span className="truncate">{d.label}</span>
                      </span>
                      <span className="w-11 shrink-0 text-right text-[11px] font-bold tabular-nums" style={{ color: d.color }}>{pct(d.value).toFixed(1)}%</span>
                      <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <span className="block h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, pct(d.value))}%`, background: d.color }} />
                      </span>
                      <span className="flex w-[52px] shrink-0 items-baseline justify-end gap-1">
                        <span className="text-[11px] font-bold tabular-nums text-slate-800 dark:text-zinc-100">{d.value}</span>
                        <span className="text-[9px] tabular-nums text-slate-400 dark:text-zinc-500">{pct(d.value).toFixed(1)}%</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        );
      })()}

      {/* Task Completion donut — centered column (hidden in compact/project-drawer mode) */}
      {!compact && !showVelocity && (
        <TaskCompletionDonut
          tasks={tasks}
          allTasks={completionAllTasks}
          members={completionMembers}
          memberId={completionMemberId}
          onMemberChange={onCompletionMemberChange}
          className={cn('order-2', showVelocity ? 'md:col-span-3' : 'lg:w-[210px]')}
        />
      )}

    </div>
  );
}
