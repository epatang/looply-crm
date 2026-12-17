'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import {
  CheckCircle2, Circle, Filter, GitBranch, Lock, Plus, Trash2, X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useToast, errorMessage } from '@/components/ui/toast';
import { taskStatusStyle } from '@/components/tasks/status-popover';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const DEP_TYPES: Record<string, string> = {
  finish_to_start: 'Finish to Start',
  start_to_start: 'Start to Start',
  finish_to_finish: 'Finish to Finish',
};
const DONE = new Set(['completed', 'approved']);
const DAY = 86400000;

const isDone = (t: any) => DONE.has(t?.status) || (t?.progress ?? 0) >= 100;
const startOf = (t: any) => new Date(t?.startDate ?? t?.createdAt ?? Date.now()).getTime();
const endOf = (t: any) => new Date(t?.deadline ?? new Date(startOf(t) + 3 * DAY).toISOString()).getTime();
const firstAssignee = (t: any) => t?.assignees?.[0]?.user ?? null;
const assigneeName = (t: any) => {
  const u = firstAssignee(t);
  return u ? (fullName(u) !== '—' ? fullName(u) : u.email) : 'Unassigned';
};

type DepStatus = 'completed' | 'in_progress' | 'blocked' | 'todo';
function depStatusOf(t: any, blockedIds: Set<string>): DepStatus {
  if (isDone(t)) return 'completed';
  if (blockedIds.has(t.id)) return 'blocked';
  if (t.status === 'in_progress' || t.status === 'in_review' || t.status === 'changes_requested') return 'in_progress';
  return 'todo';
}

const STATUS_PILL: Record<DepStatus, string> = {
  completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  in_progress: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  blocked: 'bg-slate-200/80 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300',
  todo: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
};
const STATUS_LABEL: Record<DepStatus, string> = { completed: 'Completed', in_progress: 'In Progress', blocked: 'Blocked', todo: 'Not Started' };

function StatusIcon({ t, blocked }: { t: any; blocked: boolean }) {
  if (isDone(t)) return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />;
  if (blocked) return <Lock className="h-4 w-4 shrink-0 text-violet-500" />;
  if (t.status === 'in_progress' || t.status === 'in_review') return <Circle className="h-4 w-4 shrink-0 text-blue-400" />;
  return <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function DependenciesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'map' | 'list' | 'blocked' | 'waiting'>('map');
  const [projectFilter, setProjectFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DepStatus>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [predId, setPredId] = useState('');
  const [succId, setSuccId] = useState('');
  const [depType, setDepType] = useState('finish_to_start');

  const { data: mapData, isLoading } = useQuery({
    queryKey: ['task-dependencies-map'],
    queryFn: () => api.get('/tasks/dependencies/map').then((r) => r.data),
  });
  const { data: tasksData } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get('/tasks').then((r) => r.data),
    staleTime: 30000,
  });

  const deps: any[] = mapData?.dependencies ?? [];
  const allTasks: any[] = tasksData?.tasks ?? tasksData ?? [];

  /* Involved tasks + blocked computation */
  const involved = useMemo(() => {
    const m = new Map<string, any>();
    for (const d of deps) {
      if (d.task) m.set(d.task.id, d.task);
      if (d.dependsOnTask) m.set(d.dependsOnTask.id, d.dependsOnTask);
    }
    return [...m.values()];
  }, [deps]);

  const blockedIds = useMemo(() => {
    const s = new Set<string>();
    for (const d of deps) {
      const pred = d.dependsOnTask;
      if (pred && !isDone(pred)) s.add(d.taskId);
    }
    return s;
  }, [deps]);

  const blockedTasks = useMemo(() => involved.filter((t) => blockedIds.has(t.id)), [involved, blockedIds]);
  const waitingOnMe = useMemo(() => blockedTasks.filter((t) =>
    deps.some((d) => d.taskId === t.id && (d.dependsOnTask?.assignees ?? []).some((a: any) => a.user?.id === user?.id)),
  ), [blockedTasks, deps, user?.id]);

  const projects = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of involved) if (t.project?.id) m.set(t.project.id, t.project.name);
    return [...m.entries()].map(([id, name]) => ({ id, name }));
  }, [involved]);
  const assignees = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of involved) { const u = firstAssignee(t); if (u) m.set(u.id, fullName(u) !== '—' ? fullName(u) : u.email); }
    return [...m.entries()].map(([id, name]) => ({ id, name }));
  }, [involved]);

  const matchFilters = (t: any) => {
    if (projectFilter !== 'all' && t.project?.id !== projectFilter) return false;
    if (assigneeFilter !== 'all' && !(t.assignees ?? []).some((a: any) => a.user?.id === assigneeFilter)) return false;
    if (statusFilter !== 'all' && depStatusOf(t, blockedIds) !== statusFilter) return false;
    return true;
  };

  const filteredDeps = deps.filter((d) => matchFilters(d.task) && matchFilters(d.dependsOnTask));
  const filteredTasks = involved.filter(matchFilters);
  const ganttTasks = filteredTasks.length ? filteredTasks : involved;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['task-dependencies-map'] });
    queryClient.invalidateQueries({ queryKey: ['task-dependencies'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const addDep = useMutation({
    mutationFn: () => api.post(`/tasks/${succId}/dependencies`, { dependsOnTaskId: predId, type: depType }),
    onSuccess: () => { invalidate(); setShowAdd(false); setPredId(''); setSuccId(''); toast.success('Dependency added'); },
    onError: (e: any) => toast.error('Could not add dependency', errorMessage(e)),
  });
  const removeDep = useMutation({
    mutationFn: (d: any) => api.delete(`/tasks/${d.taskId}/dependencies/${d.dependsOnTaskId}`),
    onSuccess: () => { invalidate(); toast.success('Dependency removed'); },
    onError: (e: any) => toast.error('Could not remove dependency', errorMessage(e)),
  });

  const clearFilters = () => { setProjectFilter('all'); setAssigneeFilter('all'); setStatusFilter('all'); };
  const filtersActive = projectFilter !== 'all' || assigneeFilter !== 'all' || statusFilter !== 'all';

  /* ---------------- Gantt geometry ---------------- */
  const gantt = useMemo(() => {
    const ROW_H = 48, COL_W = 64, PAD_DAYS = 1;
    if (!ganttTasks.length) return null;
    let min = Infinity, max = -Infinity;
    for (const t of ganttTasks) { min = Math.min(min, startOf(t)); max = Math.max(max, endOf(t)); }
    min -= PAD_DAYS * DAY; max += PAD_DAYS * DAY;
    if (max <= min) max = min + 7 * DAY;
    const span = max - min;
    const days = Math.max(2, Math.ceil(span / DAY));
    const bars = new Map<string, { x: number; w: number; y: number }>();
    ganttTasks.forEach((t, i) => {
      const s = Math.max(startOf(t), min), e = Math.min(Math.max(endOf(t), s + DAY / 2), max);
      bars.set(t.id, {
        x: ((s - min) / span) * days * COL_W,
        w: Math.max(100, ((e - s) / span) * days * COL_W),
        y: i * ROW_H + 10,
      });
    });
    const arrows: string[] = [];
    for (const d of filteredDeps.length ? filteredDeps : deps) {
      const a = bars.get(d.dependsOnTaskId), b = bars.get(d.taskId);
      if (!a || !b) continue;
      const x1 = a.x + a.w, y1 = a.y + 14;
      const x2 = b.x, y2 = b.y + 14;
      const midX = x1 + (x2 - x1) / 2;
      arrows.push(`M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`);
    }
    const dayLabels: { label: string; x: number }[] = [];
    for (let i = 0; i <= days; i++) {
      const d = new Date(min + i * DAY);
      dayLabels.push({ label: `${d.getDate()} ${d.toLocaleDateString('en-US', { weekday: 'short' })}`, x: i * COL_W });
    }
    const width = days * COL_W + COL_W;
    const height = ganttTasks.length * ROW_H;
    return { bars, arrows, dayLabels, width, height, COL_W, ROW_H, month: new Date(min).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) };
  }, [ganttTasks, deps, filteredDeps]);

  const taskOptions = allTasks.filter((t: any) => !DONE.has(t.status));

  /* ---------------- Render ---------------- */
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Task Dependencies</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">View and manage task relationships across projects.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-1.5 rounded-xl bg-[#0D9468] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#0A7A55]"
        >
          <Plus className="h-4 w-4" /> Add Dependency
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-5 overflow-x-auto border-b border-slate-200 dark:border-slate-800 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {([
          ['map', 'Dependency Map'],
          ['list', 'List View'],
          ['blocked', `Blocked Tasks (${blockedTasks.length})`],
          ['waiting', `Waiting on Me (${waitingOnMe.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn('whitespace-nowrap border-b-2 px-1 pb-2.5 text-[13px] font-semibold transition', tab === key ? 'border-[#0D9468] text-[#0D9468] dark:text-emerald-400' : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200')}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex gap-4">
        {/* Filter sidebar */}
        <aside className="hidden w-[220px] shrink-0 space-y-4 border-r border-slate-200 p-4 md:block dark:border-slate-800">
          <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-zinc-100"><Filter className="h-4 w-4 text-slate-400" /> Filter</p>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Project</span>
            <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              <option value="all">All Projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Assignee</span>
            <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              <option value="all">All Assignees</option>
              {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Dependency Status</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              <option value="all">All</option>
              <option value="completed">Completed</option>
              <option value="in_progress">In Progress</option>
              <option value="blocked">Blocked</option>
              <option value="todo">Not Started</option>
            </select>
          </label>
          {filtersActive && (
            <button type="button" onClick={clearFilters} className="mx-auto block text-xs font-semibold text-[#0D9468] hover:underline dark:text-emerald-400">Clear Filters</button>
          )}
        </aside>

        {/* Main panel */}
        <div className="min-w-0 flex-1">
          {isLoading ? (
            <div className="flex h-64 items-center justify-center"><div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-500" /></div>
          ) : tab === 'map' ? (
            /* ---------- Dependency Map (Gantt) ---------- */
            gantt ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
                  <p className="text-[13px] font-bold text-slate-800 dark:text-zinc-100">Tasks ({ganttTasks.length})</p>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{gantt.month}</p>
                </div>
                <div className="overflow-x-auto">
                  <div className="flex min-w-max">
                    {/* Left task column */}
                    <div className="w-[290px] shrink-0 border-r border-slate-100 dark:border-slate-800">
                      <div className="h-9 border-b border-slate-100 dark:border-slate-800" />
                      {ganttTasks.map((t) => {
                        const blocked = blockedIds.has(t.id);
                        const ds = depStatusOf(t, blockedIds);
                        return (
                          <Link key={t.id} href={`/tasks/${t.id}`} className="flex h-12 items-center justify-between gap-2 border-b border-slate-100 px-4 transition hover:bg-slate-50 dark:border-slate-800/80 dark:hover:bg-slate-800/40">
                            <span className="flex min-w-0 items-center gap-2">
                              <StatusIcon t={t} blocked={blocked} />
                              <span className="truncate text-[13px] font-medium text-slate-700 dark:text-zinc-200">{t.title}</span>
                            </span>
                            <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold', STATUS_PILL[ds])}>{STATUS_LABEL[ds]}</span>
                          </Link>
                        );
                      })}
                    </div>
                    {/* Right Gantt */}
                    <div className="relative flex-1">
                      {/* Day header */}
                      <div className="relative h-9 border-b border-slate-100 dark:border-slate-800">
                        {gantt.dayLabels.map((d, i) => (
                          <span key={i} className="absolute top-1/2 -translate-y-1/2 text-[10px] font-medium text-slate-400" style={{ left: d.x + 4 }}>{d.label}</span>
                        ))}
                      </div>
                      {/* Grid + bars + arrows */}
                      <div className="relative" style={{ width: gantt.width, height: gantt.height }}>
                        {Array.from({ length: gantt.dayLabels.length }).map((_, i) => (
                          <div key={i} className="absolute top-0 h-full border-l border-slate-100 dark:border-slate-800/60" style={{ left: i * gantt.COL_W }} />
                        ))}
                        <svg className="pointer-events-none absolute inset-0" width={gantt.width} height={gantt.height}>
                          <defs>
                            <marker id="dep-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                              <path d="M0,0 L8,4 L0,8 Z" fill="#64748B" />
                            </marker>
                          </defs>
                          {gantt.arrows.map((d, i) => (
                            <path key={i} d={d} fill="none" stroke="#64748B" strokeWidth="1.5" strokeLinejoin="round" markerEnd="url(#dep-arrow)" />
                          ))}
                        </svg>
                        {ganttTasks.map((t, i) => {
                          const b = gantt.bars.get(t.id)!;
                          const blocked = blockedIds.has(t.id);
                          const ds = depStatusOf(t, blockedIds);
                          const tone = ds === 'completed'
                            ? 'bg-[#22C55E] text-white'
                            : ds === 'in_progress'
                              ? 'bg-[#3B82F6] text-white'
                              : ds === 'blocked'
                                ? 'bg-[#CBD5E1] text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                : 'border border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200';
                          return (
                            <Link
                              key={t.id}
                              href={`/tasks/${t.id}`}
                              className={cn('absolute inline-flex h-7 min-w-[100px] items-center justify-center gap-1 whitespace-nowrap overflow-hidden rounded-md px-3 text-[11px] font-semibold text-ellipsis transition hover:opacity-90', tone)}
                              style={{ left: b.x, top: b.y, width: b.w }}
                              title={t.title}
                            >
                              {ds === 'completed' ? (
                                <><CheckCircle2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Completed</span></>
                              ) : ds === 'in_progress' ? (
                                <span className="truncate">In Progress {Math.round(t.progress ?? 0)}%</span>
                              ) : ds === 'blocked' ? (
                                <><Lock className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Blocked</span></>
                              ) : (
                                <span className="truncate">{taskStatusStyle(t.status).label}</span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-400 dark:border-slate-700">No tasks with dependencies yet — add one to see the map.</div>
            )
          ) : tab === 'list' ? (
            /* ---------- List View ---------- */
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-zinc-400">
                    <th className="px-4 py-2.5">Dependent Task</th>
                    <th className="px-4 py-2.5">Depends On</th>
                    <th className="px-4 py-2.5">Relationship</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {(filteredDeps.length ? filteredDeps : deps).map((d) => {
                    const blocked = !isDone(d.dependsOnTask);
                    const ds = depStatusOf(d.task, blockedIds);
                    return (
                      <tr key={d.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60 dark:border-slate-800/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5">
                          <Link href={`/tasks/${d.taskId}`} className="font-medium text-slate-800 hover:text-emerald-700 dark:text-zinc-200">{d.task?.title}</Link>
                          <p className="text-[11px] text-slate-400">{assigneeName(d.task)}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <Link href={`/tasks/${d.dependsOnTaskId}`} className="font-medium text-slate-800 hover:text-emerald-700 dark:text-zinc-200">{d.dependsOnTask?.title}</Link>
                          <p className="text-[11px] text-slate-400">{assigneeName(d.dependsOnTask)}</p>
                        </td>
                        <td className="px-4 py-2.5"><span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">{DEP_TYPES[d.type] ?? 'Finish to Start'}</span></td>
                        <td className="px-4 py-2.5">
                          {blocked ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">🔒 Blocked</span> : <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', STATUS_PILL[ds])}>{STATUS_LABEL[ds]}</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button type="button" onClick={() => removeDep.mutate(d)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/30" title="Remove dependency"><Trash2 className="h-4 w-4" /></button>
                        </td>
                      </tr>
                    );
                  })}
                  {!deps.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-400">No dependencies yet.</td></tr>}
                </tbody>
              </table>
            </div>
          ) : (
            /* ---------- Blocked / Waiting on Me ---------- */
            <div className="space-y-2">
              {(tab === 'blocked' ? blockedTasks : waitingOnMe).filter(matchFilters).map((t) => {
                const preds = deps.filter((d) => d.taskId === t.id && !isDone(d.dependsOnTask));
                return (
                  <div key={t.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex min-w-0 items-center gap-3">
                      <Lock className="h-4 w-4 shrink-0 text-violet-500" />
                      <div className="min-w-0">
                        <Link href={`/tasks/${t.id}`} className="block truncate text-[13px] font-semibold text-slate-800 hover:text-emerald-700 dark:text-zinc-200">{t.title}</Link>
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">
                          Waiting on: {preds.map((d) => d.dependsOnTask?.title).join(', ') || '—'} · Assignee: {assigneeName(t)}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">Blocked</span>
                  </div>
                );
              })}
              {((tab === 'blocked' ? blockedTasks : waitingOnMe).filter(matchFilters).length === 0) && (
                <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-400 dark:border-slate-700">
                  {tab === 'blocked' ? 'No blocked tasks — everything is unblocked.' : 'Nothing is waiting on tasks assigned to you.'}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add Dependency modal */}
      {showAdd && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]" onClick={() => setShowAdd(false)}>
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white"><GitBranch className="h-4 w-4 text-emerald-600" /> Add Dependency</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Predecessor (blocking task)</span>
                <select value={predId} onChange={(e) => setPredId(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                  <option value="">Select task…</option>
                  {taskOptions.map((t: any) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Dependent task (blocked task)</span>
                <select value={succId} onChange={(e) => setSuccId(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                  <option value="">Select task…</option>
                  {taskOptions.filter((t: any) => t.id !== predId).map((t: any) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Relationship Type</span>
                <select value={depType} onChange={(e) => setDepType(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                  {Object.entries(DEP_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <button
                type="button"
                disabled={!predId || !succId || predId === succId || addDep.isPending}
                onClick={() => addDep.mutate()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0D9468] text-sm font-semibold text-white transition hover:bg-[#0A7A55] disabled:opacity-50"
              >
                {addDep.isPending ? 'Adding…' : 'Add Dependency'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
