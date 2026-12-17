'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, ChevronDown, Circle, Info, MoreVertical, Plus, Search, Trash2, X } from 'lucide-react';
import api from '@/lib/api-client';
import { taskStatusStyle } from '@/components/tasks/status-popover';
import { fmtDate, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useToast, errorMessage } from '@/components/ui/toast';

const DEP_TYPES: Record<string, string> = {
  finish_to_start: 'Finish to Start',
  start_to_start: 'Start to Start',
  finish_to_finish: 'Finish to Finish',
};

const DONE = new Set(['completed', 'approved']);

function depTaskSummary(t: any) {
  const assignee = t?.assignees?.[0]?.user;
  return assignee ? (fullName(assignee) !== '—' ? fullName(assignee) : assignee.email) : 'Unassigned';
}

function StatusDot({ status }: { status: string }) {
  const done = DONE.has(status);
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold', done ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>
      <span className={cn('h-1.5 w-1.5 rounded-full', done ? 'bg-emerald-500' : 'bg-slate-400')} />
      {done ? 'Completed' : taskStatusStyle(status).label}
    </span>
  );
}

export function TaskDependenciesPanel({ taskId, currentTask }: { taskId: string; currentTask?: any }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [predId, setPredId] = useState('');
  const [depType, setDepType] = useState('finish_to_start');
  const [depQuery, setDepQuery] = useState('');
  const [includeAllProjects, setIncludeAllProjects] = useState(false);
  const [predOpen, setPredOpen] = useState(false);
  const [relOpen, setRelOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const predWrapRef = useRef<HTMLDivElement>(null);
  const relWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!predOpen && !relOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (predWrapRef.current?.contains(target) || relWrapRef.current?.contains(target)) return;
      setPredOpen(false);
      setRelOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPredOpen(false);
        setRelOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [predOpen, relOpen]);

  const { data, isLoading } = useQuery({
    queryKey: ['task-dependencies', taskId],
    queryFn: () => api.get(`/tasks/${taskId}/dependencies`).then((r) => r.data),
  });
  const { data: allTasks } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.get('/tasks', { params: { limit: 200 } }).then((r) => r.data),
    staleTime: 30000,
  });

  const deps: any[] = data?.dependencies ?? [];
  const dependsOn = deps.filter((d) => d.taskId === taskId); // this task depends on d.dependsOnTask
  const blocks = deps.filter((d) => d.dependsOnTaskId === taskId); // d.task is blocked by this task

  const currentProjectId = currentTask?.projectId ?? currentTask?.project?.id ?? null;
  const currentProjectName = currentTask?.project?.name ?? '';
  const projectLabelFor = (t: any) => t?.project?.name ?? (t?.projectId === currentProjectId ? currentProjectName : '');

  const candidates = useMemo(() => {
    const list: any[] = allTasks?.tasks ?? allTasks ?? [];
    const linked = new Set<string>([
      ...dependsOn.map((d) => d.dependsOnTaskId),
      ...blocks.map((d) => d.taskId),
    ]);
    const scoped = currentProjectId && !includeAllProjects
      ? list.filter((t: any) => (t.projectId ?? t.project?.id) === currentProjectId)
      : list;
    const q = depQuery.trim().toLowerCase();
    return scoped
      .filter((t: any) => t.id !== taskId && !linked.has(t.id))
      .filter((t: any) => {
        if (!q) return true;
        const projectName = t.project?.name ?? '';
        return `${t.title ?? ''} ${t.taskNumber ?? ''} ${projectName}`.toLowerCase().includes(q);
      })
      .sort((a: any, b: any) => {
        const aSame = !currentProjectId || (a.projectId ?? a.project?.id) === currentProjectId;
        const bSame = !currentProjectId || (b.projectId ?? b.project?.id) === currentProjectId;
        if (aSame !== bSame) return aSame ? -1 : 1;
        return String(a.title ?? '').localeCompare(String(b.title ?? ''));
      });
  }, [allTasks, dependsOn, blocks, currentProjectId, includeAllProjects, depQuery, taskId]);

  const taskOptions: any[] = allTasks?.tasks ?? allTasks ?? [];
  const selectedPred = taskOptions.find((t: any) => t.id === predId);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['task-dependencies', taskId] });
    queryClient.invalidateQueries({ queryKey: ['task-dependencies-map'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const addDep = useMutation({
    mutationFn: () => api.post(`/tasks/${taskId}/dependencies`, { dependsOnTaskId: predId, type: depType }),
    onSuccess: () => { invalidate(); setShowAdd(false); setPredId(''); setDepQuery(''); toast.success('Dependency added'); },
    onError: (e: any) => toast.error('Could not add dependency', errorMessage(e)),
  });

  const removeDep = useMutation({
    mutationFn: ({ depTaskId, predId }: { depTaskId: string; predId: string }) => api.delete(`/tasks/${depTaskId}/dependencies/${predId}`),
    onSuccess: () => { invalidate(); toast.success('Dependency removed'); },
    onError: (e: any) => toast.error('Could not remove dependency', errorMessage(e)),
  });

  const Row = ({ d, blocked }: { d: any; blocked?: boolean }) => {
    const other = blocked ? d.task : d.dependsOnTask;
    if (!other) return null;
    const menuKey = `${d.id}`;
    return (
      <div className="flex items-center justify-between gap-4 border-t border-slate-100 px-4 py-3 first:border-t-0 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-3">
          {DONE.has(other.status) ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
          )}
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-zinc-100">{other.title}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">Assignee: {depTaskSummary(other)}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">{DEP_TYPES[d.type] ?? 'Finish to Start'}</span>
          {blocked ? (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">Blocked</span>
          ) : (
            <StatusDot status={other.status} />
          )}
          <span className="hidden text-[11px] text-slate-400 sm:block">{other.status === 'completed' || other.status === 'approved' ? `Completed: ${fmtDate(other.completedAt ?? other.deadline)}` : `Due: ${fmtDate(other.deadline)}`}</span>
          <div className="relative">
            <button type="button" onClick={() => setMenuFor(menuFor === menuKey ? null : menuKey)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800" aria-label="Dependency actions">
              <MoreVertical className="h-4 w-4" />
            </button>
            {menuFor === menuKey && (
              <div className="absolute right-0 top-full z-30 mt-1 w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => { setMenuFor(null); removeDep.mutate({ depTaskId: d.taskId, predId: d.dependsOnTaskId }); }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove Dependency
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const Group = ({ title, subtitle, items, blocked }: { title: string; subtitle: string; items: any[]; blocked?: boolean }) => (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/60">
      <p className="px-4 pt-3 text-[13px] font-bold text-slate-800 dark:text-zinc-100">{title} <span className="font-normal text-slate-400">({items.length})</span></p>
      <p className="px-4 pb-1 pt-0.5 text-[11px] text-slate-400">{subtitle}</p>
      {items.length === 0 && <p className="border-t border-slate-100 px-4 py-3 text-[12px] text-slate-400 dark:border-slate-800">None</p>}
      {items.map((d) => <Row key={d.id} d={d} blocked={blocked} />)}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">Task Dependencies <Info className="h-3.5 w-3.5 text-slate-400" /></p>
          <p className="mt-0.5 text-[11px] text-slate-400">Define task relationships to control the sequence of work.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowAdd((v) => !v);
            if (!showAdd) {
              setDepQuery('');
              setIncludeAllProjects(false);
              setPredOpen(false);
              setRelOpen(false);
            }
          }}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-[#0D9468] transition hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" /> Add Dependency
        </button>
      </div>

      {showAdd && (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/30 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/5">
          {currentProjectId && (
            <div className="flex justify-end">
              <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-zinc-900 dark:text-emerald-300">
                <input
                  type="checkbox"
                  checked={includeAllProjects}
                  onChange={(e) => setIncludeAllProjects(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                />
                Include other projects
              </label>
            </div>
          )}

          <div>
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Depends on (predecessor)</span>
            <div ref={predWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setPredOpen((o) => !o);
                  setRelOpen(false);
                }}
                className="flex h-9 w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-left text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="min-w-0 flex-1 truncate">
                  {selectedPred ? `${selectedPred.title}${projectLabelFor(selectedPred) ? ` — ${projectLabelFor(selectedPred)}` : ''}` : 'Select task…'}
                </span>
                <ChevronDown className={cn('ml-2 h-4 w-4 shrink-0 text-slate-400 transition-transform', predOpen && 'rotate-180')} />
              </button>
              {predOpen && (
                <div className="absolute left-0 top-full z-50 mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="relative mb-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={depQuery}
                      onChange={(e) => setDepQuery(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Search task..."
                      className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-2.5 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    {candidates.map((t: any) => {
                      const projectName = projectLabelFor(t);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setPredId(t.id);
                            setPredOpen(false);
                            setDepQuery('');
                          }}
                          className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-700 transition hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-950/40"
                        >
                          <span className="block truncate">{t.title}</span>
                          {projectName && <span className="block truncate text-[11px] text-slate-400">{projectName}</span>}
                        </button>
                      );
                    })}
                    {candidates.length === 0 && (
                      <p className="px-3 py-5 text-center text-xs text-slate-400">No tasks found</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-end gap-2">
            <div ref={relWrapRef} className="relative min-w-0 flex-1">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Relationship</span>
              <button
                type="button"
                onClick={() => {
                  setRelOpen((o) => !o);
                  setPredOpen(false);
                }}
                className="flex h-9 w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-left text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="truncate">{DEP_TYPES[depType] ?? 'Finish to Start'}</span>
                <ChevronDown className={cn('ml-2 h-4 w-4 shrink-0 text-slate-400 transition-transform', relOpen && 'rotate-180')} />
              </button>
              {relOpen && (
                <div className="absolute left-0 top-full z-50 mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  {Object.entries(DEP_TYPES).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setDepType(key);
                        setRelOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition hover:bg-emerald-50 dark:hover:bg-emerald-950/40',
                        depType === key ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-200',
                      )}
                    >
                      {label}
                      {depType === key && <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" disabled={!predId || addDep.isPending} onClick={() => addDep.mutate()} className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0D9468] px-4 text-xs font-semibold text-white transition hover:bg-[#0A7A55] disabled:opacity-50">
              {addDep.isPending ? 'Adding…' : 'Add'}
            </button>
            <button type="button" onClick={() => setShowAdd(false)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition hover:bg-slate-50 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800" aria-label="Cancel dependency">
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-1 text-[11px] text-slate-400">
            {currentProjectId && !includeAllProjects
              ? `Showing tasks from ${currentProjectName || 'this project'}. Use “Include other projects” for cross-project links.`
              : 'All visible workspace tasks are available.'}
          </p>
        </div>
      )}

      {isLoading ? (
        <div className="flex h-24 items-center justify-center"><div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-500" /></div>
      ) : (
        <>
          <Group title="⌄ Depends On" subtitle="Tasks that must be completed before this task can start." items={dependsOn} />
          <Group title="⌄ Blocks" subtitle="Tasks that can only start after this task is completed." items={blocks} blocked />
        </>
      )}
    </div>
  );
}
