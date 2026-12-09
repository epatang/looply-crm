'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, CheckCircle2, ClipboardCheck, Clock3, Globe, Search, Settings2, UserCheck, X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fullName, isOverdue } from '@/lib/format';
import { cn } from '@/lib/utils';

// Mirrors apps/api/src/tasks/tasks.service.ts TASK_WORKFLOWS — keep in sync.
interface WStep { key: string; label: string; status: string; client?: boolean; final?: boolean }
const WORKFLOWS: Record<string, { label: string; steps: WStep[] }> = {
  general: { label: 'General Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  manager_reviewed: { label: 'Manager-Reviewed', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'manager_review', label: 'Manager Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  creative: { label: 'Creative Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'strat_review', label: 'Strategist Review', status: 'in_review' },
    { key: 'client', label: 'Client (optional)', status: 'client_review', client: true },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  social: { label: 'Social Media Posting', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'strat_review', label: 'Strategist Review', status: 'in_review' },
    { key: 'client', label: 'Client (optional)', status: 'client_review', client: true },
    { key: 'published', label: 'Published', status: 'completed', final: true },
  ]},
  research: { label: 'Research Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'reviewer_review', label: 'Reviewer Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  sales: { label: 'Sales Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'manager_review', label: 'Manager Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  operations: { label: 'Operations Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'ops_review', label: 'Operations Manager Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  client_deliverable: { label: 'Client Deliverable', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'internal_review', label: 'Internal Review', status: 'in_review' },
    { key: 'client', label: 'Client Approval', status: 'client_review', client: true },
    { key: 'delivered', label: 'Delivered', status: 'completed', final: true },
  ]},
};

const TYPE_KEYS = ['general', 'manager_reviewed', 'creative', 'social', 'research', 'sales', 'operations', 'client_deliverable'] as const;
const TYPE_TONES: Record<string, string> = {
  general: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700',
  manager_reviewed: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30',
  creative: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200 dark:bg-fuchsia-500/10 dark:text-fuchsia-400 dark:ring-fuchsia-500/30',
  social: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30',
  research: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30',
  sales: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30',
  operations: 'bg-cyan-50 text-cyan-700 ring-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-400 dark:ring-cyan-500/30',
  client_deliverable: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-500/30',
};
const DONE = ['completed', 'approved'];

function pipelineOf(task: any): { key: string; label: string; steps: WStep[] } {
  const type = task.taskType && WORKFLOWS[task.taskType] ? task.taskType : 'general';
  const def = WORKFLOWS[type];
  let steps = def.steps;
  if (type === 'sales' && !task.requiresApproval) steps = steps.filter((s) => s.key !== 'manager_review');
  return { key: type, label: def.label, steps };
}

function StageStepper({ task }: { task: any }) {
  const { steps } = pipelineOf(task);
  const current = Math.min(Math.max(task.creativeStage ?? 0, 0), steps.length - 1);
  const closed = DONE.includes(task.status) || task.status === 'cancelled';
  return (
    <div className="flex min-w-[220px] max-w-[340px] items-center gap-1 overflow-x-auto py-1">
      {steps.map((s, i) => {
        const doneStep = closed || i < current;
        const active = !closed && i === current;
        return (
          <div key={s.key} className="flex shrink-0 items-center gap-1">
            {i > 0 && <ArrowRight className="h-3 w-3 shrink-0 text-slate-300 dark:text-zinc-600" />}
            <span
              className={cn(
                'whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset',
                doneStep
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30'
                  : active
                    ? 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30'
                    : 'bg-slate-50 text-slate-400 ring-slate-200 dark:bg-zinc-800/60 dark:text-zinc-500 dark:ring-zinc-700',
                s.client && !doneStep && !active && 'border-dashed',
              )}
            >
              {s.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const KPI_CARDS = [
  { key: 'internal', label: 'Pending Internal Review', sub: 'Awaiting first-level review', icon: ClipboardCheck, tab: 'internal' },
  { key: 'strat', label: 'Strategist Review', sub: 'Design & content strategy', icon: UserCheck, tab: 'strat' },
  { key: 'client', label: 'Client Approval Optional', sub: 'Pending client sign-off', icon: Globe, tab: 'client' },
  { key: 'done', label: 'Completed / Published', sub: 'Work fulfilled & delivered', icon: CheckCircle2, tab: 'done' },
] as const;

export default function TaskApprovalsPage() {
  const { user, role, hasRole } = useAuth();
  const reviewer = isManager(role) || hasRole('Strategist');
  const queryClient = useQueryClient();
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [kpiFilter, setKpiFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showRules, setShowRules] = useState(false);
  const [revisionFor, setRevisionFor] = useState<string | null>(null);
  const [revisionNote, setRevisionNote] = useState('');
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
    onSuccess: () => { invalidate(); setRevisionFor(null); setRevisionNote(''); setActionError(''); },
    onError: (e: any) => setActionError(e?.response?.data?.message ?? 'Action failed'),
  });

  // KPI buckets derived from each task's current pipeline step
  const buckets = useMemo(() => {
    const b = { internal: 0, strat: 0, client: 0, done: 0 };
    for (const t of tasks) {
      if (DONE.includes(t.status) || t.status === 'cancelled') { b.done++; continue; }
      const { steps } = pipelineOf(t);
      const cur = steps[Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)];
      if (t.status === 'client_review' || cur?.client) b.client++;
      else if (cur?.key === 'strat_review') b.strat++;
      else b.internal++;
    }
    return b;
  }, [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      // Completed/cancelled rows only appear under the Completed KPI filter
      if (kpiFilter !== 'done' && (DONE.includes(t.status) || t.status === 'cancelled')) return false;
      if (typeFilter !== 'all' && (t.taskType || 'general') !== typeFilter) return false;
      if (kpiFilter !== 'all' && !inKpi(t, kpiFilter as keyof typeof buckets)) return false;
      if (q) {
        const hay = `${t.title} ${t.taskNumber ?? ''} ${fullName(t.assignees?.[0]?.user) || ''} ${t.project?.name ?? ''} ${t.client?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, typeFilter, kpiFilter, search, buckets]);

  function inKpi(t: any, k: keyof typeof buckets): boolean {
    if (DONE.includes(t.status) || t.status === 'cancelled') return k === 'done';
    const { steps } = pipelineOf(t);
    const cur = steps[Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)];
    if (k === 'done') return false;
    if (k === 'client') return t.status === 'client_review' || !!cur?.client;
    if (k === 'strat') return cur?.key === 'strat_review';
    return k === 'internal' && t.status !== 'client_review' && cur?.key !== 'strat_review';
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tasks.length };
    for (const k of TYPE_KEYS) c[k] = tasks.filter((t) => (t.taskType || 'general') === k).length;
    return c;
  }, [tasks]);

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
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {KPI_CARDS.map((k) => {
          const Icon = k.icon;
          const active = kpiFilter === k.tab;
          return (
            <button key={k.key} type="button" onClick={() => setKpiFilter(active ? 'all' : k.tab)} className="text-left">
              <Card className={cn('card-premium h-full transition', active ? 'border-emerald-300 ring-2 ring-emerald-500/30 dark:border-emerald-500/50' : 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md')}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"><Icon className="h-4 w-4" /></span>
                    <span className="text-2xl font-semibold tabular-nums text-gray-900 dark:text-zinc-100">{buckets[k.key]}</span>
                  </div>
                  <p className="mt-3 text-[11px] font-semibold text-gray-700 dark:text-zinc-200">{k.label}</p>
                  <p className="text-[10px] text-gray-400 dark:text-zinc-500">{k.sub}</p>
                </CardContent>
              </Card>
            </button>
          );
        })}
      </div>

      <Card className="card-premium overflow-hidden">
        <div className="space-y-3 border-b border-gray-100 p-4 dark:border-zinc-800">
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => setTypeFilter('all')} className={cn('whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset transition', typeFilter === 'all' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700')}>
              All Types ({counts.all})
            </button>
            {TYPE_KEYS.map((k) => (
              <button key={k} onClick={() => setTypeFilter(k)} className={cn('whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset transition', typeFilter === k ? 'bg-emerald-600 text-white ring-emerald-600' : cn('bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700', TYPE_TONES[k]))}>
                {WORKFLOWS[k].label} ({counts[k] ?? 0})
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
                  <th className="whitespace-nowrap px-4 py-3">Assignee</th>
                  <th className="whitespace-nowrap px-4 py-3">Current Stage</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const { key: tKey, steps } = pipelineOf(t);
                  const cur = steps[Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)];
                  const closed = DONE.includes(t.status) || t.status === 'cancelled';
                  const next = steps[(Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)) + 1];
                  const assignee = t.assignees?.[0]?.user;
                  return (
                    <tr key={t.id} className="border-b border-gray-100 transition hover:bg-slate-50/80 dark:border-zinc-800/60 dark:hover:bg-zinc-800/40">
                      <td className="max-w-[230px] px-4 py-3">
                        <p className="truncate text-[13.5px] font-semibold text-gray-900 dark:text-zinc-100">{t.title}</p>
                        <p className="mt-0.5 truncate whitespace-nowrap text-[11.5px] text-gray-400 dark:text-zinc-500">{t.taskNumber ?? ''}{t.project?.name ? ` · ${t.project.name}` : ''}{isOverdue(t.deadline, t.status) ? ' · overdue' : ''}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium ring-1 ring-inset', TYPE_TONES[tKey] ?? TYPE_TONES.general)}>{WORKFLOWS[tKey]?.label ?? 'General Task'}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3"><StageStepper task={t} /></td>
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
                        <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ring-1 ring-inset',
                          closed ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30'
                          : t.status === 'changes_requested' ? 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30'
                          : 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30')}>
                          <Clock3 className="h-3 w-3 shrink-0" /> {closed ? (steps[steps.length - 1].label) : cur?.label ?? t.status}
                        </span>
                        {t.deadline && <p className="mt-1 whitespace-nowrap text-[11px] text-gray-400 dark:text-zinc-500">Due {fmtDate(t.deadline)}</p>}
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
                              disabled={stepAction.isPending}
                              onClick={() => { setActionError(''); stepAction.mutate({ id: t.id, action: 'approve' }); }}
                              className="h-7 whitespace-nowrap rounded-lg bg-[#059669] px-3 text-[12px] font-medium text-white shadow-sm transition hover:bg-[#047857] disabled:opacity-50"
                            >Approve Next</button>
                            <button
                              type="button"
                              disabled={stepAction.isPending}
                              onClick={() => { setRevisionFor(t.id); setRevisionNote(''); setActionError(''); }}
                              className="h-7 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 text-[12px] font-medium text-amber-700 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400"
                            >Revision</button>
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
        {actionError && <p className="border-t border-gray-100 px-4 py-2 text-xs text-rose-600 dark:border-zinc-800 dark:text-rose-400">{actionError}</p>}
      </Card>

      {/* Revision note modal */}
      {revisionFor && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setRevisionFor(null)}>
          <Card className="w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between px-5 pt-5">
              <div><h2 className="text-base font-semibold text-gray-900 dark:text-zinc-100">Request revision</h2><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">The task returns to In Progress with your note.</p></div>
              <button onClick={() => setRevisionFor(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-zinc-800" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <CardContent className="space-y-3 p-5">
              <textarea autoFocus rows={4} value={revisionNote} onChange={(e) => setRevisionNote(e.target.value)} placeholder="What needs to change?" className="w-full resize-y rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-300 focus:ring-2 focus:ring-amber-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setRevisionFor(null)}>Cancel</Button>
                <Button
                  disabled={stepAction.isPending || !revisionNote.trim()}
                  onClick={() => stepAction.mutate({ id: revisionFor, action: 'revision', note: revisionNote })}
                  className="bg-amber-500 text-white hover:bg-amber-600"
                >{stepAction.isPending ? 'Sending…' : 'Send revision'}</Button>
              </div>
            </CardContent>
          </Card>
        </div>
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
              {TYPE_KEYS.map((k) => (
                <div key={k} className="rounded-xl border border-gray-100 p-4 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-gray-900 dark:text-zinc-100">{WORKFLOWS[k].label}</p>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">{counts[k] ?? 0} tasks</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    {WORKFLOWS[k].steps.map((s, i) => (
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
