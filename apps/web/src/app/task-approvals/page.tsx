'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Eye, Globe, Paperclip, Search, Settings2, UserCheck, X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fullName, isOverdue } from '@/lib/format';
import { cn } from '@/lib/utils';
import { TASK_WORKFLOWS, TASK_TYPE_KEYS, TASK_TYPE_TONES, DONE_STATUSES, pipelineOf } from '@/lib/task-workflows';
import { DeliverableReviewModal } from '@/components/approvals/deliverable-review-modal';

/** Clean 3-node visual pipeline: Submitted → active review stage → Completed. */
function MiniPipeline({ task }: { task: any }) {
  const closed = DONE_STATUSES.includes(task.status) || task.status === 'cancelled';
  const cur = currentStep(task);
  const isClient = !closed && (task.status === 'client_review' || !!cur?.client);
  const isAdmin = !closed && !isClient && (cur?.key === 'admin_review' || cur?.key === 'strat_review');
  const midLabel = closed
    ? 'Approved'
    : isClient
      ? 'Client Review'
      : isAdmin
        ? (cur?.key === 'strat_review' ? 'Strategist Review' : 'Admin Review')
        : 'Internal Review';
  const nodes = [
    { label: 'Submitted', state: 'done' as const },
    { label: midLabel, state: closed ? ('done' as const) : ('active' as const) },
    { label: 'Completed', state: closed ? ('done' as const) : ('pending' as const) },
  ];
  return (
    <div className="flex min-w-[210px] max-w-[280px] items-center">
      {nodes.map((n, i) => (
        <div key={i} className={cn('flex items-center', i < nodes.length - 1 && 'flex-1')}>
          <div className="flex flex-col items-center gap-1">
            <span
              className={cn(
                'flex h-[18px] w-[18px] items-center justify-center rounded-full',
                n.state === 'done' && 'bg-[#059669] text-white',
                n.state === 'active' && 'bg-amber-500 text-white ring-4 ring-amber-400/25',
                n.state === 'pending' && 'bg-slate-200 text-slate-400 dark:bg-zinc-700 dark:text-zinc-500',
              )}
            >
              {n.state === 'done' ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : n.state === 'active' ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : <span className="h-1 w-1 rounded-full bg-current" />}
            </span>
            <span className={cn('whitespace-nowrap text-[8.5px] font-semibold leading-none',
              n.state === 'done' ? 'text-emerald-600 dark:text-emerald-400'
              : n.state === 'active' ? 'text-amber-600 dark:text-amber-400'
              : 'text-slate-400 dark:text-zinc-500')}>
              {n.label}
            </span>
          </div>
          {i < nodes.length - 1 && <span className={cn('mx-1.5 mb-4 h-px flex-1', n.state === 'done' ? 'bg-emerald-300 dark:bg-emerald-500/40' : 'bg-slate-200 dark:bg-zinc-700')} />}
        </div>
      ))}
    </div>
  );
}

const KPI_CARDS = [
  {
    key: 'internal', label: 'In Review / Discussion', sub: 'Awaiting first-level review', icon: ClipboardCheck, tab: 'internal',
    spark: [12, 17, 14, 21, 18, 25, 23], stroke: '#F59E0B', gid: 'spark-amber',
    tint: 'bg-amber-50/40 dark:bg-amber-950/20', border: 'border-amber-300/80 dark:border-amber-700/60', hover: 'hover:border-amber-500 dark:hover:border-amber-500/70',
    ring: 'ring-amber-400/50', iconWrap: 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400', count: 'text-amber-600 dark:text-amber-400',
    trend: '+14% this week', trendTone: 'bg-amber-100/80 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
  {
    key: 'strat', label: 'Pending Admin Review', sub: 'Awaiting admin decision', icon: UserCheck, tab: 'strat',
    spark: [9, 12, 10, 14, 12, 15, 14], stroke: '#3B82F6', gid: 'spark-blue',
    tint: 'bg-blue-50/40 dark:bg-blue-950/20', border: 'border-blue-300/80 dark:border-blue-700/60', hover: 'hover:border-blue-500 dark:hover:border-blue-500/70',
    ring: 'ring-blue-400/50', iconWrap: 'bg-blue-100 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400', count: 'text-blue-600 dark:text-blue-400',
    trend: '+8% this week', trendTone: 'bg-blue-100/80 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  },
  {
    key: 'client', label: 'Client Review Optional', sub: 'Pending client sign-off', icon: Globe, tab: 'client',
    spark: [6, 7, 6, 8, 7, 8, 7], stroke: '#8B5CF6', gid: 'spark-violet',
    tint: 'bg-violet-50/40 dark:bg-violet-950/20', border: 'border-violet-300/80 dark:border-violet-700/60', hover: 'hover:border-violet-500 dark:hover:border-violet-500/70',
    ring: 'ring-violet-400/50', iconWrap: 'bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400', count: 'text-violet-600 dark:text-violet-400',
    trend: 'Steady', trendTone: 'bg-violet-100/80 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  },
  {
    key: 'done', label: 'Approved This Week', sub: 'Completed in the last 7 days', icon: CheckCircle2, tab: 'done',
    spark: [5, 8, 6, 10, 8, 12, 11], stroke: '#10B981', gid: 'spark-emerald',
    tint: 'bg-emerald-50/40 dark:bg-emerald-950/20', border: 'border-emerald-300/80 dark:border-emerald-700/60', hover: 'hover:border-emerald-500 dark:hover:border-emerald-500/70',
    ring: 'ring-emerald-400/50', iconWrap: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400', count: 'text-emerald-600 dark:text-emerald-400',
    trend: '+28% monthly', trendTone: 'bg-emerald-100/80 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  },
] as const;

function sparkPoints(data: readonly number[], w: number, h: number) {
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  return data.map((v, i) => ({ x: (i / (data.length - 1)) * w, y: h - 4 - ((v - min) / span) * (h - 9) }));
}

function smoothPath(pts: { x: number; y: number }[]) {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function KpiSparkline({ data, stroke, gid }: { data: readonly number[]; stroke: string; gid: string }) {
  const W = 132, H = 40;
  const pts = sparkPoints(data, W, H - 4);
  const line = smoothPath(pts);
  const area = `${line} L ${W} ${H} L 0 ${H} Z`;
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-11 w-full" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.20" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} className="animate-spark-area" />
      <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" className="animate-spark" />
      <circle cx={last.x} cy={last.y} r="5" fill={stroke} opacity="0.25" className="animate-ping-dot" />
      <circle cx={last.x} cy={last.y} r="2.6" fill={stroke} stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}

/** Active review-stage label for the Approver & Stage column. */
function reviewStageLabel(t: any) {
  const cur = currentStep(t);
  if (t.status === 'client_review' || cur?.client) return 'Client Review';
  if (cur?.key === 'admin_review') return 'Admin Review';
  if (cur?.key === 'strat_review') return 'Strategist Review';
  return 'Internal Review';
}

/** Step keys that mean the employee actually submitted work for review. */
const REVIEW_STEP_KEYS = new Set(['submitted', 'admin_review', 'strat_review']);

function currentStep(t: any) {
  const { steps } = pipelineOf(t);
  return steps[Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)];
}

/** True only when the task was actually submitted into the approval pipeline. */
function isSubmittedForReview(t: any) {
  if (DONE_STATUSES.includes(t.status) || t.status === 'cancelled' || t.status === 'changes_requested') return false;
  if (t.status === 'client_review' || t.status === 'in_review') return true;
  const cur = currentStep(t);
  return !!cur && (REVIEW_STEP_KEYS.has(cur.key) || !!cur.client);
}

function isApprovedThisWeek(t: any) {
  if (!DONE_STATUSES.includes(t.status) && t.status !== 'cancelled') return false;
  const at = t.completedAt ?? t.updatedAt;
  if (!at) return false;
  return Date.now() - new Date(at).getTime() < 7 * 86400000;
}

function relTime(d?: string | null) {
  if (!d) return '';
  const diff = Date.now() - new Date(d).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  return days < 7 ? `${days}d ago` : fmtDate(d);
}

/** Compact deliverable summary pill for the Task Name cell. */
function deliverableBadge(t: any) {
  const parts: string[] = [];
  const atts: any[] = t.attachments ?? [];
  const vids = atts.filter((a) => (a.mimeType ?? '').startsWith('video/')).length;
  const imgs = atts.filter((a) => (a.mimeType ?? '').startsWith('image/')).length;
  const other = atts.length - vids - imgs;
  if (vids) parts.push(`${vids} Video${vids > 1 ? 's' : ''}`);
  if (imgs) parts.push(`${imgs} Screenshot${imgs > 1 ? 's' : ''}`);
  if (other > 0) parts.push(`${other} File${other > 1 ? 's' : ''}`);
  if (t.deliverableUrl) parts.push(parts.length ? 'Deliverable Link' : 'Link Attached');
  if (!parts.length) return t.workNote ? 'Note submitted' : 'No attachment';
  return parts.join(' + ');
}

export default function TaskApprovalsPage() {
  const { user, role, hasRole } = useAuth();
  const reviewer = isManager(role) || hasRole('Strategist');
  const queryClient = useQueryClient();
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [kpiFilter, setKpiFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showRules, setShowRules] = useState(false);
  const [reviewTaskId, setReviewTaskId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['task-approvals-board'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
    staleTime: 20_000,
  });
  const tasks: any[] = data?.tasks ?? [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['task-approvals-board'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const stepAction = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: string; note?: string }) =>
      api.post(`/tasks/${id}/workflow-step`, { action, note }).then((r) => r.data),
    onSuccess: () => { invalidate(); setReviewTaskId(null); setActionError(''); },
    onError: (e: any) => setActionError(e?.response?.data?.message ?? 'Action failed'),
  });

  // Queue = ONLY tasks actually submitted for review; KPI buckets classify them.
  const submittedTasks = useMemo(() => tasks.filter(isSubmittedForReview), [tasks]);
  const approvedWeek = useMemo(() => tasks.filter(isApprovedThisWeek), [tasks]);

  const buckets = useMemo(() => {
    const b = { internal: 0, strat: 0, client: 0, done: 0 };
    for (const t of submittedTasks) {
      const cur = currentStep(t);
      if (t.status === 'client_review' || cur?.client) b.client++;
      else if (cur?.key === 'admin_review' || cur?.key === 'strat_review') b.strat++;
      else b.internal++;
    }
    b.done = approvedWeek.length;
    return b;
  }, [submittedTasks, approvedWeek]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pool = kpiFilter === 'done' ? approvedWeek : submittedTasks;
    return pool.filter((t) => {
      if (typeFilter !== 'all' && (t.taskType || 'general') !== typeFilter) return false;
      if (kpiFilter !== 'all' && kpiFilter !== 'done' && !inKpi(t, kpiFilter as keyof typeof buckets)) return false;
      if (q) {
        const hay = `${t.title} ${t.taskNumber ?? ''} ${fullName(t.assignees?.[0]?.user) || ''} ${t.project?.name ?? ''} ${t.client?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submittedTasks, approvedWeek, typeFilter, kpiFilter, search]);

  function inKpi(t: any, k: keyof typeof buckets): boolean {
    const cur = currentStep(t);
    if (k === 'done') return true;
    if (k === 'client') return t.status === 'client_review' || !!cur?.client;
    if (k === 'strat') return cur?.key === 'admin_review' || cur?.key === 'strat_review';
    return k === 'internal' && !(t.status === 'client_review' || cur?.client) && cur?.key !== 'admin_review' && cur?.key !== 'strat_review';
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: submittedTasks.length };
    for (const k of TASK_TYPE_KEYS) c[k] = submittedTasks.filter((t) => (t.taskType || 'general') === k).length;
    return c;
  }, [submittedTasks]);

  // Client-side pagination keeps the footer snug under the rows.
  const PAGE_SIZE = 8;
  useEffect(() => { setPage(1); }, [typeFilter, kpiFilter, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-400">Approvals</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-gray-900 dark:text-zinc-100">Task Approvals</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">Configurable workflow pipelines by task type.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowRules(true)} className="rounded-xl">
            <Settings2 className="h-4 w-4" /> Workflow Rules
          </Button>
          <Button onClick={() => setShowRules(true)} className="gradient-brand-btn text-white">
            <Settings2 className="h-4 w-4" /> Configure Workflows
          </Button>
        </div>
      </div>

      {/* KPI cards — click to filter the queue */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_CARDS.map((k, idx) => {
          const Icon = k.icon;
          const active = kpiFilter === k.tab;
          const value = k.key === 'done' ? buckets.done : buckets[k.key as 'internal' | 'strat' | 'client'];
          return (
            <button
              key={k.key}
              type="button"
              onClick={() => setKpiFilter(active ? 'all' : k.tab)}
              style={{ animationDelay: `${idx * 60}ms` }}
              className={cn(
                'animate-fade-in-up rounded-2xl border-[1.5px] p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md',
                k.tint, k.border, k.hover,
                active && cn('shadow-md ring-2 ring-inset', k.ring),
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', k.iconWrap)}><Icon className="h-4 w-4" /></span>
                <span className={cn('text-[26px] font-bold leading-none tabular-nums', k.count)}>{value}</span>
              </div>
              <p className="mt-2.5 text-[12px] font-semibold text-gray-800 dark:text-zinc-100">{k.label}</p>
              <p className="text-[10.5px] text-gray-400 dark:text-zinc-500">{k.sub}</p>
              <div className="mt-1.5 -mx-1"><KpiSparkline data={k.spark} stroke={k.stroke} gid={k.gid} /></div>
              <div className="mt-0.5 flex justify-end">
                <span className={cn('rounded-full px-2 py-0.5 text-[9.5px] font-bold', k.trendTone)}>{k.trend}</span>
              </div>
            </button>
          );
        })}
      </div>

      <Card className="card-premium overflow-hidden">
        <div className="space-y-3 border-b border-gray-100 p-4 dark:border-zinc-800">
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => setTypeFilter('all')} className={cn('whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset transition', typeFilter === 'all' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700')}>
              Pending Approval ({counts.all})
            </button>
            {TASK_TYPE_KEYS.map((k) => (
              <button key={k} onClick={() => setTypeFilter(k)} className={cn('whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset transition', typeFilter === k ? 'bg-emerald-600 text-white ring-emerald-600' : cn('bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700', TASK_TYPE_TONES[k]))}>
                {TASK_WORKFLOWS[k].label} ({counts[k] ?? 0})
              </button>
            ))}
          </div>
          <label className="relative block max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search task, assignee or client..." className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-emerald-500/50" />
          </label>
        </div>

        {isLoading ? (
          <div className="flex h-48 items-center justify-center"><span className="h-5 w-5 animate-spin rounded-full border-2 border-gray-200 border-t-emerald-500 dark:border-zinc-700" /></div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardCheck className="mx-auto h-8 w-8 text-gray-300 dark:text-zinc-600" />
            <p className="mt-3 text-sm font-semibold text-gray-700 dark:text-zinc-300">No tasks in this queue</p>
            <p className="mt-1 text-xs text-gray-400 dark:text-zinc-500">Adjust the filters or create tasks with a workflow type.</p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[1140px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[230px]" />
                <col className="w-[125px]" />
                <col className="w-[240px]" />
                <col className="w-[175px]" />
                <col className="w-[155px]" />
                <col className="w-[215px]" />
              </colgroup>
              <thead>
                <tr className="border-b border-gray-100 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:border-zinc-800 dark:text-zinc-500">
                  <th className="whitespace-nowrap px-4 py-3">Task Name</th>
                  <th className="whitespace-nowrap px-4 py-3">Task Type</th>
                  <th className="whitespace-nowrap px-4 py-3">Workflow Pipeline</th>
                  <th className="whitespace-nowrap px-4 py-3">Submitted By</th>
                  <th className="whitespace-nowrap px-4 py-3">Approver &amp; Stage</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((t) => {
                  const { key: tKey, steps } = pipelineOf(t);
                  const closed = DONE_STATUSES.includes(t.status) || t.status === 'cancelled';
                  const next = steps[(Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)) + 1];
                  const assignee = t.assignees?.[0]?.user;
                  return (
                    <tr key={t.id} className="border-b border-gray-100 transition hover:bg-slate-50/80 dark:border-zinc-800/60 dark:hover:bg-zinc-800/40">
                      <td className="max-w-[230px] px-4 py-3">
                        <Link href={`/tasks/${t.id}`} className="block truncate text-[13.5px] font-semibold text-gray-900 transition hover:text-emerald-700 hover:underline dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</Link>
                        <p className="mt-0.5 truncate whitespace-nowrap text-[11.5px] text-gray-400 dark:text-zinc-500">{t.taskNumber ?? ''}{t.project?.name ? ` · ${t.project.name}` : ''}{isOverdue(t.deadline, t.status) ? ' · overdue' : ''}</p>
                        <span className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 ring-1 ring-inset ring-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/30">
                          <Paperclip className="h-2.5 w-2.5 shrink-0" /> {deliverableBadge(t)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium ring-1 ring-inset', TASK_TYPE_TONES[tKey] ?? TASK_TYPE_TONES.general)}>{TASK_WORKFLOWS[tKey]?.label ?? 'General Task'}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3"><MiniPipeline task={t} /></td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-2.5 whitespace-nowrap">
                          <UserAvatar user={assignee} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-gray-800 dark:text-zinc-200">{assignee ? fullName(assignee) : 'Unassigned'}</p>
                            <p className="truncate text-[11px] text-slate-400 dark:text-zinc-500">{assignee?.employeeProfile?.designation ?? assignee?.roles?.[0]?.role?.name ?? 'Team'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {closed ? (
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">Approved</p>
                              <p className="truncate text-[10.5px] text-gray-400 dark:text-zinc-500">Completed {relTime(t.completedAt ?? t.updatedAt)}</p>
                            </div>
                          </div>
                        ) : (
                          <div>
                            {(() => {
                              const stage = reviewStageLabel(t);
                              const isClientStage = stage === 'Client Review';
                              return (
                                <span className={cn(
                                  'inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset',
                                  isClientStage
                                    ? 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30'
                                    : 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30',
                                )}>
                                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', isClientStage ? 'bg-violet-500' : 'bg-amber-500')} />
                                  {stage} · Submitted {relTime(t.creativeStageAt ?? t.updatedAt)}
                                </span>
                              );
                            })()}
                            {t.deadline && <p className="mt-1 whitespace-nowrap text-[11px] text-gray-400 dark:text-zinc-500">Due {fmtDate(t.deadline)}</p>}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {reviewer && !closed ? (
                          <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                            {next?.client && !t.clientApprovalRequired && (
                              <button
                                type="button"
                                disabled={stepAction.isPending}
                                onClick={() => { setActionError(''); stepAction.mutate({ id: t.id, action: 'skip' }); }}
                                className="h-7 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 text-[12px] font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                              >Skip Client</button>
                            )}
                            <button
                              type="button"
                              onClick={() => setReviewTaskId(t.id)}
                              className="flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                            ><Eye className="h-3.5 w-3.5" /> Review</button>
                            <button
                              type="button"
                              disabled={stepAction.isPending}
                              onClick={() => { setActionError(''); stepAction.mutate({ id: t.id, action: 'complete' }); }}
                              className="flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[#059669] px-3 text-[12px] font-medium text-white shadow-sm transition hover:bg-[#047857] disabled:opacity-50"
                            ><CheckCircle2 className="h-3.5 w-3.5" /> Approve</button>
                          </div>
                        ) : closed ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Closed</span>
                        ) : (
                          <span className="whitespace-nowrap text-[11px] text-gray-400 dark:text-zinc-500">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!isLoading && filtered.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 dark:border-zinc-800">
            <p className="text-[11.5px] font-medium text-gray-400 dark:text-zinc-500">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} tasks
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[12px] font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Previous
              </button>
              <button
                type="button"
                disabled={safePage >= pageCount}
                onClick={() => setPage(safePage + 1)}
                className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[12px] font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {actionError && <p className="border-t border-gray-100 px-4 py-2 text-xs text-rose-600 dark:border-zinc-800 dark:text-rose-400">{actionError}</p>}
      </Card>

      {/* Deliverable review modal */}
      {reviewTaskId && (
        <DeliverableReviewModal taskId={reviewTaskId} onClose={() => setReviewTaskId(null)} />
      )}

      {/* Workflow rules modal */}
      {showRules && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setShowRules(false)}>
          <Card className="max-h-[88vh] w-full max-w-2xl overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-gray-100 px-6 py-5 dark:border-zinc-800">
              <div><h2 className="text-lg font-semibold text-gray-900 dark:text-zinc-100">Workflow Rules</h2><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Each task type generates its approval pipeline automatically. Set the type when creating or editing a task.</p></div>
              <button onClick={() => setShowRules(false)} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 dark:hover:bg-zinc-800" aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
            <CardContent className="space-y-3 p-6">
              {TASK_TYPE_KEYS.map((k) => (
                <div key={k} className="rounded-xl border border-gray-100 p-4 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-gray-900 dark:text-zinc-100">{TASK_WORKFLOWS[k].label}</p>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">{counts[k] ?? 0} tasks</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    {TASK_WORKFLOWS[k].steps.map((s, i) => (
                      <span key={s.key} className="flex items-center gap-1">
                        {i > 0 && <ArrowRight className="h-3 w-3 text-slate-300 dark:text-zinc-600" />}
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset', s.client ? 'border-dashed bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-500/30' : s.final ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30' : 'bg-slate-50 text-slate-600 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700')}>{s.label}</span>
                      </span>
                    ))}
                  </div>
                  {(k === 'creative' || k === 'social' || k === 'client_deliverable') && (
                    <p className="mt-2 text-[10px] text-gray-400 dark:text-zinc-500">Client step is optional — reviewers can Skip Client unless “Client Approval Required” is enabled on the task.</p>
                  )}
                  {k === 'sales' && <p className="mt-2 text-[10px] text-gray-400 dark:text-zinc-500">Manager Review step appears only when the task requires approval.</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
