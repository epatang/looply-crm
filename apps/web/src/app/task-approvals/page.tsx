'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Download, ExternalLink, FileText, Filter, Link2, Loader2, Paperclip, RotateCcw, X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fmtDateTime, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DONE_STATUSES, pipelineOf } from '@/lib/task-workflows';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const PAGE_SIZE = 10;

/** Step keys that mean the employee actually submitted work for review. */
const REVIEW_STEP_KEYS = new Set(['submitted', 'admin_review', 'strat_review']);

function currentStep(t: any) {
  const { steps } = pipelineOf(t);
  return steps[Math.min(Math.max(t.creativeStage ?? 0, 0), steps.length - 1)];
}

/** True only when the task was actually submitted into the approval pipeline. */
function isSubmittedForReview(t: any) {
  if (DONE_STATUSES.includes(t.status) || t.status === 'cancelled' || t.status === 'changes_requested') return false;
  // in_review / client_review are only ever set by the submit flow → genuinely submitted.
  if (t.status === 'client_review' || t.status === 'in_review') return true;
  const cur = currentStep(t);
  return !!cur && (REVIEW_STEP_KEYS.has(cur.key) || !!cur.client);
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

const TABS = [
  { key: 'pending', label: 'Pending Approvals' },
  { key: 'approved', label: 'Approved' },
  { key: 'changes', label: 'Changes Required' },
  { key: 'history', label: 'Approval History' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function priorityTone(p?: string | null) {
  switch ((p ?? 'medium').toLowerCase()) {
    case 'high': case 'urgent': return 'bg-rose-50 text-rose-600 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30';
    case 'low': return 'bg-emerald-50 text-emerald-600 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30';
    default: return 'bg-amber-50 text-amber-600 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30';
  }
}

function statusTone(status?: string | null) {
  if (DONE_STATUSES.includes(status ?? '')) return 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30';
  if (status === 'changes_requested') return 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30';
  if (status === 'client_review') return 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30';
  return 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30';
}

function statusLabel(status?: string | null) {
  if (DONE_STATUSES.includes(status ?? '')) return 'Approved';
  if (status === 'changes_requested') return 'Changes Required';
  if (status === 'client_review') return 'Client Review';
  if (status === 'in_review') return 'Pending Approval';
  return status ?? '—';
}

function fmtSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImage(f: any) { return (f.mimeType ?? '').startsWith('image/'); }
function isVideo(f: any) { return (f.mimeType ?? '').startsWith('video/'); }

export default function TaskApprovalsPage() {
  const { role, hasRole } = useAuth();
  const canReview = isManager(role) || hasRole('Strategist');
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>('pending');
  const [projectFilter, setProjectFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [preview, setPreview] = useState<{ url: string; name: string; kind: 'image' | 'video' | 'file' } | null>(null);
  const remarksRef = useRef<HTMLTextAreaElement>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['task-approvals-board'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
    staleTime: 20_000,
  });
  const tasks: any[] = data?.tasks ?? [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['task-approvals-board'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['task'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  // ---- Tab pools (all derived from the same live dataset) ----
  const pools = useMemo(() => {
    const pending = tasks.filter(isSubmittedForReview);
    const approved = tasks
      .filter((t) => DONE_STATUSES.includes(t.status))
      .sort((a, b) => new Date(b.completedAt ?? b.updatedAt).getTime() - new Date(a.completedAt ?? a.updatedAt).getTime());
    const changes = tasks
      .filter((t) => t.status === 'changes_requested')
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    const history = tasks
      .filter((t) => DONE_STATUSES.includes(t.status) || t.status === 'cancelled' || t.status === 'changes_requested')
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return { pending, approved, changes, history };
  }, [tasks]);

  const projectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tasks) {
      const name = t.project?.name ?? t.client?.name;
      if (name && !map.has(name)) map.set(name, name);
    }
    return [...map.keys()].sort();
  }, [tasks]);

  const counts = {
    pending: pools.pending.length,
    approved: pools.approved.length,
    changes: pools.changes.length,
    history: pools.history.length,
  };

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const completedThisMonth = pools.approved.filter((t) => {
    const at = t.completedAt ?? t.updatedAt;
    return at && new Date(at) >= monthStart;
  }).length;

  const pool = pools[tab];
  const filtered = useMemo(
    () => (projectFilter === 'all' ? pool : pool.filter((t) => (t.project?.name ?? t.client?.name) === projectFilter)),
    [pool, projectFilter],
  );

  useEffect(() => { setPage(1); setChecked(new Set()); }, [tab, projectFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Keep a valid selection inside the active pool
  useEffect(() => {
    if (!filtered.length) { setSelectedId(null); return; }
    if (!selectedId || !filtered.some((t) => t.id === selectedId)) setSelectedId(filtered[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered]);

  const selectedRow = useMemo(() => tasks.find((t) => t.id === selectedId) ?? null, [tasks, selectedId]);

  // Full detail (comments + attachments) for the inspector panel
  const { data: detail } = useQuery({
    queryKey: ['task', selectedId],
    queryFn: () => api.get(`/tasks/${selectedId}`).then((r) => r.data),
    enabled: !!selectedId,
  });
  const dtask = detail ?? selectedRow;

  const decide = useMutation({
    mutationFn: async ({ id, action, note }: { id: string; action: string; note?: string }) => {
      if (action === 'approve' && note?.trim()) {
        await api.post(`/tasks/${id}/comments`, { content: `✅ Approved: ${note.trim()}` }).catch(() => {});
      }
      return api.post(`/tasks/${id}/workflow-step`, { action, note }).then((r) => r.data);
    },
    onSuccess: (_d, vars) => {
      invalidate();
      setRemarks('');
      setError('');
      // Advance selection to the next pending task
      const idx = pools.pending.findIndex((t) => t.id === vars.id);
      const next = pools.pending[idx + 1] ?? pools.pending.filter((t) => t.id !== vars.id)[0];
      setSelectedId(next?.id ?? null);
    },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Action failed'),
  });

  const requestChanges = () => {
    if (!selectedId) return;
    if (!remarks.trim()) {
      setError('Please enter review remarks before requesting changes.');
      remarksRef.current?.focus();
      return;
    }
    setError('');
    decide.mutate({ id: selectedId, action: 'revision', note: remarks.trim() });
  };

  const approve = () => {
    if (!selectedId) return;
    setError('');
    decide.mutate({ id: selectedId, action: 'complete', note: remarks.trim() || undefined });
  };

  const bulkApprove = async () => {
    const ids = [...checked].filter((id) => pools.pending.some((t) => t.id === id));
    if (!ids.length || bulkBusy) return;
    setBulkBusy(true);
    setError('');
    try {
      for (const id of ids) {
        await api.post(`/tasks/${id}/workflow-step`, { action: 'complete' }).catch(() => {});
      }
      setChecked(new Set());
      invalidate();
    } finally {
      setBulkBusy(false);
    }
  };

  const toggleCheck = (id: string) =>
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const allPageChecked = pageRows.length > 0 && pageRows.every((t) => checked.has(t.id));
  const toggleAll = () =>
    setChecked((s) => {
      const n = new Set(s);
      if (allPageChecked) pageRows.forEach((t) => n.delete(t.id));
      else pageRows.forEach((t) => n.add(t.id));
      return n;
    });


  const kpis = [
    { key: 'pending', label: 'Pending Approval', count: counts.pending, iconWrap: 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400', countTone: 'text-amber-600 dark:text-amber-400' },
    { key: 'approved', label: 'Approved', count: counts.approved, iconWrap: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400', countTone: 'text-emerald-600 dark:text-emerald-400' },
    { key: 'changes', label: 'Changes Required', count: counts.changes, iconWrap: 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400', countTone: 'text-rose-600 dark:text-rose-400' },
    { key: 'history', label: 'Completed (This Month)', count: completedThisMonth, iconWrap: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400', countTone: 'text-indigo-600 dark:text-indigo-400' },
  ] as const;

  const assigneeOf = (t: any) => t?.assignees?.[0]?.user ?? t?.createdBy ?? null;
  const projectNameOf = (t: any) => t?.project?.name ?? t?.client?.name ?? '—';
  const submittedAtOf = (t: any) => t?.creativeStageAt ?? t?.updatedAt ?? t?.createdAt;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
            <ClipboardCheck className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[20px] font-bold tracking-tight text-gray-900 dark:text-zinc-100">Task Approvals</h1>
            <p className="text-[12.5px] text-gray-500 dark:text-zinc-400">Review, approve or request changes for submitted tasks</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="h-9 appearance-none rounded-xl border border-gray-200 bg-white pl-8 pr-7 text-[12.5px] font-medium text-gray-700 outline-none transition focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:focus:border-indigo-500/50"
            >
              <option value="all">All Projects</option>
              {projectOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <Link
            href="/tasks"
            className="flex h-9 items-center gap-1.5 rounded-xl bg-[#18181B] px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-[#27272A] active:scale-[0.98] dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <Check className="h-4 w-4" /> New Task
          </Link>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {kpis.map((k) => {
          const active = tab === k.key;
          const Icon = k.key === 'pending' ? ClipboardCheck : k.key === 'approved' ? CheckCircle2 : k.key === 'changes' ? RotateCcw : CheckCircle2;
          return (
            <button
              key={k.key}
              type="button"
              onClick={() => setTab(k.key)}
              className={cn(
                'flex items-center gap-3 rounded-2xl border bg-white p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md dark:bg-zinc-900',
                active ? 'border-indigo-300 ring-2 ring-indigo-500/20 dark:border-indigo-500/50' : 'border-gray-200 dark:border-zinc-800',
              )}
            >
              <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', k.iconWrap)}><Icon className="h-4 w-4" /></span>
              <span className="min-w-0">
                <span className={cn('block text-[22px] font-bold leading-none tabular-nums', k.countTone)}>{k.count}</span>
                <span className="mt-1 block truncate text-[11px] font-semibold text-gray-500 dark:text-zinc-400">{k.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Underline tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-gray-200 no-scrollbar dark:border-zinc-800">
        {TABS.map((t) => {
          const active = tab === t.key;
          const badge = t.key === 'pending' ? counts.pending : t.key === 'approved' ? counts.approved : t.key === 'changes' ? counts.changes : counts.history;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'relative flex shrink-0 items-center gap-1.5 px-3.5 pb-2.5 pt-1 text-[12.5px] font-semibold transition-colors',
                active ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-500 hover:text-gray-800 dark:text-zinc-400 dark:hover:text-zinc-200',
              )}
            >
              {t.label}
              <span className={cn(
                'rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums',
                active ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300' : 'bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400',
              )}>{badge}</span>
              {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />}
            </button>
          );
        })}
      </div>

      {/* Master-detail split */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px] xl:grid-cols-[1fr_410px]">
        {/* Left — tasks table */}
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          {isLoading ? (
            <div className="flex h-56 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <ClipboardCheck className="mx-auto h-8 w-8 text-gray-300 dark:text-zinc-600" />
              <p className="mt-3 text-sm font-semibold text-gray-700 dark:text-zinc-300">Nothing here</p>
              <p className="mt-1 text-xs text-gray-400 dark:text-zinc-500">No tasks match this view right now.</p>
            </div>
          ) : (
            <>
              {tab === 'pending' && checked.size > 0 && (
                <div className="flex items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/60 px-4 py-2 dark:border-indigo-500/20 dark:bg-indigo-500/10">
                  <p className="text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">{checked.size} selected</p>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={bulkApprove}
                    className="flex h-7 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white transition hover:bg-[#15803d] disabled:opacity-50"
                  >
                    {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve selected
                  </button>
                </div>
              )}
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[640px] table-fixed text-left text-sm">
                  <colgroup>
                    {tab === 'pending' && <col className="w-[36px]" />}
                    <col className="w-[34%]" />
                    <col className="w-[18%]" />
                    <col className="w-[20%]" />
                    <col className="w-[16%]" />
                    <col className="w-[12%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-gray-100 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:border-zinc-800 dark:text-zinc-500">
                      {tab === 'pending' && (
                        <th className="px-3 py-2.5">
                          <input type="checkbox" checked={allPageChecked} onChange={toggleAll} className="h-3.5 w-3.5 accent-indigo-600" aria-label="Select all" />
                        </th>
                      )}
                      <th className="px-3 py-2.5">Task Title</th>
                      <th className="px-3 py-2.5">Project</th>
                      <th className="px-3 py-2.5">Submitted By</th>
                      <th className="px-3 py-2.5">Submitted On</th>
                      <th className="px-3 py-2.5">Priority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((t) => {
                      const active = selectedId === t.id;
                      const assignee = assigneeOf(t);
                      return (
                        <tr
                          key={t.id}
                          onClick={() => setSelectedId(t.id)}
                          className={cn(
                            'cursor-pointer border-b border-gray-100 transition-colors dark:border-zinc-800/60',
                            active ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : 'hover:bg-slate-50/80 dark:hover:bg-zinc-800/40',
                          )}
                        >
                          {tab === 'pending' && (
                            <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                              <input type="checkbox" checked={checked.has(t.id)} onChange={() => toggleCheck(t.id)} className="h-3.5 w-3.5 accent-indigo-600" aria-label="Select task" />
                            </td>
                          )}
                          <td className="px-3 py-3">
                            <p className="truncate text-[13px] font-semibold text-gray-900 dark:text-zinc-100">{t.title}</p>
                            {t.taskNumber && <p className="mt-0.5 truncate font-mono text-[10.5px] text-gray-400 dark:text-zinc-500">{t.taskNumber}</p>}
                          </td>
                          <td className="truncate px-3 py-3 text-[12.5px] text-gray-600 dark:text-zinc-300">{projectNameOf(t)}</td>
                          <td className="px-3 py-3">
                            <div className="flex min-w-0 items-center gap-2">
                              <UserAvatar user={assignee} size="sm" />
                              <span className="truncate text-[12.5px] font-medium text-gray-700 dark:text-zinc-200">{assignee ? fullName(assignee) : 'Unassigned'}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[12px] text-gray-500 dark:text-zinc-400">{fmtDateTime(submittedAtOf(t))}</td>
                          <td className="px-3 py-3">
                            <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize ring-1 ring-inset', priorityTone(t.priority))}>
                              {(t.priority ?? 'medium')}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* Footer */}
              <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 dark:border-zinc-800">
                <p className="text-[11.5px] font-medium text-gray-400 dark:text-zinc-500">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} tasks
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage(safePage - 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                    aria-label="Previous page"
                  ><ChevronLeft className="h-4 w-4" /></button>
                  <span className="min-w-8 text-center text-[11.5px] font-semibold tabular-nums text-gray-500 dark:text-zinc-400">{safePage} / {pageCount}</span>
                  <button
                    type="button"
                    disabled={safePage >= pageCount}
                    onClick={() => setPage(safePage + 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                    aria-label="Next page"
                  ><ChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right — Task Details inspector (desktop inline) */}
        <div className="hidden lg:block">
          <TaskDetailsPanel
            task={dtask}
            loading={!dtask}
            remarks={remarks}
            setRemarks={setRemarks}
            remarksRef={remarksRef}
            canReview={canReview && tab === 'pending'}
            busy={decide.isPending}
            error={error}
            onApprove={approve}
            onRequestChanges={requestChanges}
            onCancel={() => { setRemarks(''); setError(''); setSelectedId(null); }}
            onOpenFull={() => dtask && window.open(`/tasks/${dtask.id}`, '_blank')}
            onClose={() => setSelectedId(null)}
            onPreview={setPreview}
          />
        </div>
      </div>

      {/* Mobile slide-over sheet */}
      {selectedId && dtask && (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => setSelectedId(null)} />
          <div className="absolute inset-y-0 right-0 flex w-full max-w-[430px] flex-col border-l border-gray-200 bg-white shadow-2xl animate-slide-in-right dark:border-zinc-800 dark:bg-zinc-900">
            <TaskDetailsPanel
              task={dtask}
              loading={false}
              remarks={remarks}
              setRemarks={setRemarks}
              remarksRef={remarksRef}
              canReview={canReview && tab === 'pending'}
              busy={decide.isPending}
              error={error}
              onApprove={approve}
              onRequestChanges={requestChanges}
              onCancel={() => { setRemarks(''); setError(''); setSelectedId(null); }}
              onOpenFull={() => window.open(`/tasks/${dtask.id}`, '_blank')}
              onClose={() => setSelectedId(null)}
              onPreview={setPreview}
              mobile
            />
          </div>
        </div>
      )}

      {/* Media preview modal */}
      {preview && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4" onClick={() => setPreview(null)}>
          {preview.kind === 'video' ? (
            <video src={preview.url} controls autoPlay className="max-h-[85vh] max-w-full rounded-xl" onClick={(e) => e.stopPropagation()} />
          ) : preview.kind === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} alt={preview.name} className="max-h-[85vh] max-w-full rounded-xl object-contain" onClick={(e) => e.stopPropagation()} />
          ) : (
            <a href={preview.url} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-5 py-4 text-sm font-semibold text-gray-900" onClick={(e) => e.stopPropagation()}>{preview.name}</a>
          )}
          <button type="button" onClick={() => setPreview(null)} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}

function TaskDetailsPanel({
  task, loading, remarks, setRemarks, remarksRef, canReview, busy, error,
  onApprove, onRequestChanges, onCancel, onOpenFull, onClose, onPreview, mobile,
}: {
  task: any;
  loading: boolean;
  remarks: string;
  setRemarks: (v: string) => void;
  remarksRef: RefObject<HTMLTextAreaElement | null>;
  canReview: boolean;
  busy: boolean;
  error: string;
  onApprove: () => void;
  onRequestChanges: () => void;
  onCancel: () => void;
  onOpenFull: () => void;
  onClose: () => void;
  onPreview: (p: { url: string; name: string; kind: 'image' | 'video' | 'file' }) => void;
  mobile?: boolean;
}) {
  const attachments: any[] = task?.attachments ?? [];
  const deliverableUrl = task?.deliverableUrl;
  const attCount = attachments.length + (deliverableUrl ? 1 : 0);
  const comments: any[] = (task?.comments ?? []).slice(-6).reverse();
  const assignee = task?.assignees?.[0]?.user ?? task?.createdBy ?? null;
  const closed = DONE_STATUSES.includes(task?.status) || task?.status === 'cancelled';

  if (!task) {
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center rounded-2xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        {loading
          ? <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
          : <p className="text-[12.5px] text-gray-400 dark:text-zinc-500">Select a task to review</p>}
      </div>
    );
  }

  return (
    <div className={cn('flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900', mobile && 'h-full rounded-none border-0')}>
      {/* Panel header */}
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-zinc-800">
        <p className="text-[13px] font-bold text-gray-900 dark:text-zinc-100">Task Details</p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onOpenFull} className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300" title="Open full task" aria-label="Open full task">
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300" aria-label="Close panel">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {/* Task header */}
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400">
            <ClipboardCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold leading-snug text-gray-900 dark:text-zinc-100">{task.title}</p>
            {task.taskNumber && <p className="mt-0.5 font-mono text-[10.5px] text-gray-400 dark:text-zinc-500">{task.taskNumber}</p>}
          </div>
          <span className={cn('mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize ring-1 ring-inset', priorityTone(task.priority))}>
            {task.priority ?? 'medium'}
          </span>
        </div>

        {/* Key-value metadata */}
        <div className="overflow-hidden rounded-xl border border-gray-100 dark:border-zinc-800">
          {[
            ['Project', task.project?.name ?? task.client?.name ?? '—'],
            ['Submitted On', fmtDateTime(task.creativeStageAt ?? task.updatedAt)],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 border-b border-gray-50 px-3 py-2.5 last:border-0 dark:border-zinc-800/60">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">{k}</span>
              <span className="truncate text-[12.5px] font-medium text-gray-700 dark:text-zinc-200">{v}</span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 border-b border-gray-50 px-3 py-2.5 dark:border-zinc-800/60">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Assigned To</span>
            <span className="flex min-w-0 items-center gap-1.5">
              <UserAvatar user={assignee} size="xs" />
              <span className="truncate text-[12.5px] font-medium text-gray-700 dark:text-zinc-200">{assignee ? fullName(assignee) : 'Unassigned'}</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Status</span>
            <span className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset', statusTone(task.status))}>{statusLabel(task.status)}</span>
          </div>
        </div>

        {task.description && (
          <div>
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">Description</p>
            <p className="whitespace-pre-wrap rounded-xl bg-gray-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-gray-600 dark:bg-zinc-800/60 dark:text-zinc-300">{task.description}</p>
          </div>
        )}

        {/* Submission / attachments */}
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">Submission / Attachments ({attCount})</p>
          {attCount === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-200 px-3 py-4 text-center text-[11.5px] text-gray-400 dark:border-zinc-700 dark:text-zinc-500">No attachments submitted</p>
          ) : (
            <div className="space-y-2">
              {deliverableUrl && (
                <a
                  href={deliverableUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2 transition hover:bg-indigo-50 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/15"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                    <span className="truncate text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">{deliverableUrl}</span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                </a>
              )}
              {attachments.map((f: any) => {
                const url = `${API_BASE}${f.url}`;
                const img = isImage(f);
                const vid = isVideo(f);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onPreview({ url, name: f.name, kind: img ? 'image' : vid ? 'video' : 'file' })}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-gray-200 px-3 py-2 text-left transition hover:border-indigo-200 hover:bg-indigo-50/40 dark:border-zinc-700 dark:hover:border-indigo-500/30 dark:hover:bg-indigo-500/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400">
                      {img ? <FileText className="h-4 w-4" /> : vid ? <FileText className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-gray-700 dark:text-zinc-200">{f.name}</span>
                      <span className="block text-[10.5px] text-gray-400 dark:text-zinc-500">{fmtSize(f.size) || (img ? 'Image' : vid ? 'Video' : 'File')}</span>
                    </span>
                    {img || vid
                      ? <ExternalLink className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-zinc-500" />
                      : <Download className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-zinc-500" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Approval history remarks */}
        {comments.length > 0 && (
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">Approval History</p>
            <div className="space-y-1.5">
              {comments.map((c: any) => (
                <div key={c.id} className="flex items-start gap-2 rounded-lg bg-gray-50 px-2.5 py-2 dark:bg-zinc-800/50">
                  <UserAvatar user={c.user} size="xs" />
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-medium text-gray-700 dark:text-zinc-200">{c.user ? fullName(c.user) : 'System'}</p>
                    <p className="truncate text-[11px] text-gray-500 dark:text-zinc-400">{c.content}</p>
                    <p className="text-[9.5px] text-gray-400 dark:text-zinc-500">{relTime(c.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Review remarks */}
        {canReview && !closed && (
          <div>
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">Review Remarks</p>
            <textarea
              ref={remarksRef}
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Enter your feedback or remarks..."
              className="w-full resize-none rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[12.5px] outline-none transition focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-indigo-500/50"
            />
          </div>
        )}
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400">{error}</p>}
      </div>

      {/* Bottom action bar */}
      {canReview && !closed && (
        <div className="grid grid-cols-3 gap-2 border-t border-gray-100 p-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={onRequestChanges}
            disabled={busy}
            className="flex h-9 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50/50 text-[12px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Changes
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="flex h-9 items-center justify-center rounded-xl border border-gray-200 text-[12px] font-semibold text-gray-500 transition hover:bg-gray-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onApprove}
            disabled={busy}
            className="flex h-9 items-center justify-center gap-1 rounded-xl bg-[#16A34A] text-[12px] font-semibold text-white transition hover:bg-[#15803d] active:scale-[0.98] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve
          </button>
        </div>
      )}
    </div>
  );
}
