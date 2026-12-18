'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Search, X, Loader2, Lock, ClipboardCheck, UserPlus, UserCheck, User, Bell,
  CalendarDays, RotateCcw, Play, CheckCircle2, LayoutGrid, Kanban,
} from 'lucide-react';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fullName } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { useToast, errorMessage } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { TaskQuickUpdateDrawer } from '@/components/tasks/task-quick-update-drawer';

const DONE = ['completed', 'approved'];
const PENDING = ['in_review', 'changes_requested', 'client_review', 'submitted'];

const emptyForm = {
  title: '',
  description: '',
  priority: 'medium',
  assigneeId: '',
  dueDate: '',
};

type Tab = 'all' | 'assigned' | 'self';

function pctOf(t: any): number {
  if (DONE.includes(t.status)) return 100;
  if (PENDING.includes(t.status)) return 80;
  if (t.status === 'in_progress') return 50;
  return 0;
}

function isSelfTask(t: any, myId?: string) {
  const assignee = (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === myId);
  const creator = t.createdById === myId;
  return !!t.isSelfTask || (creator && assignee);
}

function assigneeOf(t: any) {
  return (t.assignees ?? [])[0]?.user ?? (t.assignees ?? [])[0];
}

export default function IndividualTasksPage() {
  const { role, user } = useAuth();
  const myId = user?.id;
  const isAdmin = role === 'admin';
  const manager = isManager(role);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [modal, setModal] = useState<null | 'self' | 'assign'>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [view, setViewState] = useState<'grid' | 'kanban'>(() =>
    typeof window !== 'undefined' && localStorage.getItem('individual-tasks-view') === 'kanban' ? 'kanban' : 'grid');
  const setView = (v: 'grid' | 'kanban') => {
    setViewState(v);
    try { localStorage.setItem('individual-tasks-view', v); } catch {}
  };
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropCol, setDropCol] = useState<string | null>(null);
  const [quickAdd, setQuickAdd] = useState('');
  const [quickTask, setQuickTask] = useState<any>(null);

  const params: any = { individual: 'true', limit: 100 };
  if (search.trim()) params.search = search.trim();
  if (isAdmin && memberFilter !== 'all') params.assigneeId = memberFilter;

  const { data, isLoading } = useQuery({
    queryKey: ['tasks', 'individual', search, memberFilter],
    queryFn: () => api.get('/tasks', { params }).then((r) => r.data),
  });

  const { data: users } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: manager,
  });
  const members: any[] = (users?.users ?? users ?? []).filter((u: any) => u.isActive !== false);
  const userName = (id?: string | null) => {
    if (!id) return '';
    if (id === myId) return fullName(user) || user?.email || 'You';
    const u = members.find((m) => m.id === id);
    return u ? fullName(u) || u.email : 'Admin';
  };

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const allTasks: any[] = data?.tasks ?? [];

  // Tab buckets — backend already enforces 1-on-1 privacy server-side.
  // When Admin inspects a specific employee, self/assigned are relative to that employee.
  const viewerId = isAdmin && memberFilter !== 'all' ? memberFilter : myId;
  const buckets = useMemo(() => {
    const scoped = allTasks.filter((t) => {
      if (isAdmin && memberFilter === 'all') return true;
      const assignee = (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === viewerId);
      const creator = t.createdById === viewerId;
      return assignee || creator;
    });
    return {
      all: isAdmin ? allTasks : scoped,
      assigned: scoped.filter((t) => !isSelfTask(t, viewerId)),
      self: scoped.filter((t) => isSelfTask(t, viewerId)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allTasks, viewerId, isAdmin, memberFilter]);

  const tasks = buckets[tab];

  // Compact KPI strip
  const kpi = useMemo(() => {
    const c = { completed: 0, inProgress: 0, pending: 0, todo: 0 };
    for (const t of tasks) {
      if (DONE.includes(t.status)) c.completed++;
      else if (t.status === 'in_progress') c.inProgress++;
      else if (PENDING.includes(t.status)) c.pending++;
      else c.todo++;
    }
    const pct = tasks.length ? Math.round((c.completed / tasks.length) * 100) : 0;
    return { ...c, pct, total: tasks.length };
  }, [tasks]);

  // Card actions: start / complete / retrieve / status move
  const act = useMutation({
    mutationFn: ({ id, action, status }: { id: string; action: 'start' | 'complete' | 'retrieve' | 'status'; status?: string }) => {
      if (action === 'start') return api.post(`/tasks/${id}/start`);
      if (action === 'complete') return api.post(`/tasks/${id}/submit`, {});
      return api.post(`/tasks/${id}/status`, { status: action === 'retrieve' ? 'in_progress' : status });
    },
    onSuccess: (_d, vars) => {
      invalidate();
      if (vars.action === 'retrieve') toast.success('Task retrieved and moved back to active tasks');
      else if (vars.action === 'complete') toast.success('Task marked as completed');
      else if (vars.action === 'status') toast.success('Task moved');
      else toast.success('Task started');
    },
    onError: (e: any) => toast.error('Action failed', errorMessage(e)),
  });

  // Kanban drag-and-drop: map a board column onto the correct status transition.
  const KANBAN_COLS = useMemo(() => [
    { key: 'todo', label: 'To Do', dot: 'bg-slate-400', cls: 'bg-slate-50/80 dark:bg-zinc-900/60', match: (s: string) => s === 'todo' },
    { key: 'in_progress', label: 'In Progress', dot: 'bg-amber-500', cls: 'bg-amber-50/40 dark:bg-amber-950/20', match: (s: string) => s === 'in_progress' },
    { key: 'pending', label: 'Pending', dot: 'bg-rose-500', cls: 'bg-rose-50/40 dark:bg-rose-950/20', match: (s: string) => ['in_review', 'changes_requested', 'client_review', 'on_hold', 'submitted'].includes(s) },
    { key: 'completed', label: 'Completed', dot: 'bg-emerald-500', cls: 'bg-emerald-50/40 dark:bg-emerald-950/20', match: (s: string) => DONE.includes(s) },
  ], []);
  const colOf = (t: any) => KANBAN_COLS.find((c) => c.match(t.status))?.key ?? 'todo';

  const moveTo = (t: any, col: string) => {
    if (colOf(t) === col) return;
    if (col === 'completed') act.mutate({ id: t.id, action: 'complete' });
    else if (col === 'in_progress') act.mutate({ id: t.id, action: 'status', status: 'in_progress' });
    else if (col === 'todo') act.mutate({ id: t.id, action: 'status', status: 'todo' });
    else act.mutate({ id: t.id, action: 'status', status: 'on_hold' });
  };

  // Quick-add a self task from the To Do column footer
  const quickAddMut = useMutation({
    mutationFn: (title: string) =>
      api.post('/tasks', {
        title, taskType: 'general', priority: 'medium', requiresApproval: false,
        isIndividual: true, isSelfTask: true, projectId: null,
        assigneeIds: myId ? [myId] : [],
        startDate: new Date().toISOString(),
        deadline: new Date(Date.now() + 86400000).toISOString(),
      }).then((r) => r.data),
    onSuccess: () => { setQuickAdd(''); invalidate(); toast.success('Self task created'); },
    onError: (e: any) => toast.error('Could not create task', errorMessage(e)),
  });

  const createTask = useMutation({
    mutationFn: (payload: any) => api.post('/tasks', payload).then((r) => r.data),
    onSuccess: () => {
      invalidate();
      setModal(null);
      setForm({ ...emptyForm });
      setFormError('');
      toast.success('Private task created', 'Visible only to Admin and the assigned person.');
    },
    onError: (e: any) => setFormError(errorMessage(e)),
  });

  const openModal = (mode: 'self' | 'assign') => {
    setForm({ ...emptyForm, assigneeId: mode === 'self' ? (myId ?? '') : '' });
    setFormError('');
    setModal(mode);
  };

  const selectedMember = members.find((u: any) => u.id === form.assigneeId);

  const submitForm = () => {
    setFormError('');
    if (!form.title.trim()) { setFormError('Task title is required'); return; }
    const assigneeId = modal === 'self' ? myId : form.assigneeId;
    if (!assigneeId) { setFormError('Select an employee'); return; }
    if (!form.dueDate) { setFormError('Due date is required'); return; }
    createTask.mutate({
      title: form.title.trim(),
      description: form.description || undefined,
      priority: form.priority,
      taskType: 'general',
      requiresApproval: false,
      isIndividual: true,
      isSelfTask: modal === 'self',
      projectId: null,
      assigneeIds: [assigneeId],
      startDate: new Date().toISOString(),
      deadline: new Date(form.dueDate).toISOString(),
    });
  };

  const TABS: { key: Tab; label: string; count: number }[] = [
    { key: 'all', label: 'All My Private Tasks', count: buckets.all.length },
    { key: 'assigned', label: 'Assigned by Admin', count: buckets.assigned.length },
    { key: 'self', label: 'Self Tasks', count: buckets.self.length },
  ];

  return (
    <div className="w-full max-w-full space-y-5 overflow-x-hidden animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 p-2.5 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
            <ClipboardCheck className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[24px] font-bold tracking-tight text-gray-900 dark:text-zinc-100">Individual Tasks</h1>
            <p className="mt-0.5 text-[13px] text-gray-500 dark:text-zinc-400">Private 1-on-1 tasks assigned directly by Admin — visible only to Admin and the assigned person.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => openModal('self')} className="rounded-lg border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
            <UserCheck className="mr-1.5 h-4 w-4" /> Self Task
          </Button>
          {isAdmin && (
            <Button onClick={() => openModal('assign')} className="rounded-lg bg-[#1E5641] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#174333]">
              <UserPlus className="mr-1.5 h-4 w-4" /> Assign Individual Task
            </Button>
          )}
        </div>
      </div>

      {/* Privacy banner */}
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/80 px-4 py-2.5 text-sm text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
        <Lock className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span><span className="font-bold">Private Visibility Active:</span> Individual tasks have no project and are strictly visible only to Admin and the assigned employee.</span>
      </div>

      {/* Tabs + search + filters */}
      <Card className="card-premium">
        <CardContent className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1 overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={cn(
                  'relative whitespace-nowrap px-3 py-2 text-[13px] font-semibold transition',
                  tab === t.key ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200',
                )}
              >
                {t.label} ({t.count})
                {tab === t.key && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[#1E5641]" />}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 sm:ml-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
              <input
                type="search"
                placeholder="Search private tasks..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-gray-50/60 pl-8 pr-3 text-[13px] outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              />
            </div>
            {/* Grid / Kanban view switcher */}
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setView('grid')}
                title="Grid view"
                className={cn('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-bold transition', view === 'grid' ? 'bg-[#1E5641] text-white shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200')}
              >
                <LayoutGrid className="h-3.5 w-3.5" /> Grid
              </button>
              <button
                type="button"
                onClick={() => setView('kanban')}
                title="Kanban board view"
                className={cn('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-bold transition', view === 'kanban' ? 'bg-[#1E5641] text-white shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200')}
              >
                <Kanban className="h-3.5 w-3.5" /> Kanban
              </button>
            </div>
          </div>
        </CardContent>
        {isAdmin && (
          <CardContent className="border-t border-slate-100 pt-3 dark:border-zinc-800">
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Inspect tasks of employee</label>
            <select value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)} className="h-9 w-full max-w-xs rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] outline-none focus:border-emerald-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              <option value="all">All Employees</option>
              {members.map((u: any) => <option key={u.id} value={u.id}>{fullName(u) || u.email}</option>)}
            </select>
          </CardContent>
        )}
      </Card>

      {/* Compact KPI strip */}
      {!isLoading && tasks.length > 0 && (
        <Card className="card-premium">
          <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90">
                <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" className="stroke-slate-200 dark:stroke-zinc-700" />
                <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" strokeLinecap="round" stroke="#059669" strokeDasharray={`${kpi.pct} 100`} />
              </svg>
              <div>
                <p className="text-[15px] font-bold tabular-nums text-gray-900 dark:text-zinc-100">{kpi.pct}%</p>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Complete</p>
              </div>
            </div>
            {([
              ['Completed', kpi.completed, 'text-emerald-600 dark:text-emerald-400'],
              ['In Progress', kpi.inProgress, 'text-sky-600 dark:text-sky-400'],
              ['Pending', kpi.pending, 'text-amber-600 dark:text-amber-400'],
              ['Todo', kpi.todo, 'text-slate-500 dark:text-zinc-400'],
            ] as const).map(([label, n, cls]) => (
              <div key={label} className="text-center">
                <p className={cn('text-[15px] font-bold tabular-nums', cls)}>{n}</p>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">{label}</p>
              </div>
            ))}
            <span className="ml-auto hidden rounded-full bg-violet-50 px-3 py-1 text-[11px] font-bold text-violet-700 ring-1 ring-inset ring-violet-200 md:inline-block dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30">
              {kpi.total} Individual / Standalone Tasks (Outside Projects)
            </span>
          </CardContent>
        </Card>
      )}

      {/* Task cards */}
      {isLoading ? (
        <div className="flex h-48 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-emerald-500 animate-spin" /></div>
      ) : tasks.length === 0 ? (
        <Card className="card-premium">
          <CardContent className="flex flex-col items-center justify-center py-14">
            <Lock className="mb-3 h-8 w-8 text-gray-300 dark:text-zinc-600" />
            <p className="text-sm font-medium text-gray-400 dark:text-zinc-500">No private tasks in this view</p>
            <p className="mt-1 text-xs text-gray-400 dark:text-zinc-600">Individual tasks are visible only to Admin and the assigned person.</p>
          </CardContent>
        </Card>
      ) : view === 'kanban' ? (
        /* ---------- Kanban board ---------- */
        <div className="grid grid-cols-1 gap-4 overflow-x-auto pb-2 md:grid-cols-3 lg:grid-cols-4">
          {KANBAN_COLS.map((col) => {
            const colTasks = tasks.filter((t: any) => col.match(t.status));
            return (
              <div
                key={col.key}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropCol(col.key); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropCol((d) => (d === col.key ? null : d)); }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData('text/plain') || dragId;
                  const t = tasks.find((x: any) => x.id === id);
                  setDragId(null); setDropCol(null);
                  if (t) moveTo(t, col.key);
                }}
                className={cn('flex min-h-[220px] flex-col rounded-2xl border p-3 transition-colors', col.cls, dropCol === col.key ? 'border-emerald-400 ring-2 ring-emerald-300/60 dark:border-emerald-500/60' : 'border-transparent')}
              >
                <div className="mb-3 flex items-center gap-2 px-1">
                  <span className={cn('h-2 w-2 rounded-full', col.dot)} />
                  <p className="text-[12px] font-extrabold uppercase tracking-wide text-slate-600 dark:text-zinc-300">{col.label}</p>
                  <span className="ml-auto rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-slate-500 shadow-xs dark:bg-zinc-800 dark:text-zinc-400">{colTasks.length}</span>
                </div>
                <div className="flex-1 space-y-2.5">
                  {colTasks.map((t: any) => {
                    const pct = pctOf(t);
                    const self = isSelfTask(t, viewerId);
                    const owner = assigneeOf(t);
                    const ownerName = owner ? fullName(owner) || owner.email : '—';
                    return (
                      <div
                        key={t.id}
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; setDragId(t.id); }}
                        onDragEnd={() => { setDragId(null); setDropCol(null); }}
                        className={cn('cursor-grab rounded-xl border border-slate-200/85 bg-white p-3.5 shadow-xs transition-all hover:shadow-md active:cursor-grabbing dark:border-zinc-800 dark:bg-zinc-900', dragId === t.id && 'rotate-[1deg] scale-[1.02] opacity-80 ring-2 ring-emerald-400/60')}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-200/70 bg-violet-50 px-1.5 py-px text-[9px] font-bold text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">
                            <Lock className="h-2 w-2" /> Individual Task
                          </span>
                          <PriorityBadge priority={t.priority} />
                        </div>
                        <Link href={`/tasks/${t.id}`} className="mt-1.5 block">
                          <p className="text-[13px] font-bold leading-snug text-gray-900 hover:text-emerald-700 dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</p>
                        </Link>
                        <p className="mt-0.5 text-[10px] font-medium text-slate-400 dark:text-zinc-500">{t.taskNumber ?? '—'} · No Project (Private)</p>
                        <div className="mt-1.5 space-y-0.5 text-[10.5px] text-slate-500 dark:text-zinc-400">
                          <p className="flex items-center gap-1 truncate"><User className="h-2.5 w-2.5 shrink-0 text-slate-400" />{self ? 'Self Task' : `Assigned by ${userName(t.createdById)} → ${ownerName}`}</p>
                          <p className="flex items-center gap-1"><CalendarDays className="h-2.5 w-2.5 shrink-0 text-slate-400" />Due {t.deadline ? fmtDate(t.deadline) : '—'}</p>
                        </div>
                        <div className="mt-2 h-[5px] overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                          <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
                        </div>
                        <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-zinc-800">
                          {DONE.includes(t.status) ? (
                            <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: 'retrieve' })} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 text-[10.5px] font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400">
                              <RotateCcw className="h-3 w-3" /> Retrieve
                            </button>
                          ) : ['todo', 'changes_requested', 'on_hold'].includes(t.status) ? (
                            <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: 'start' })} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-[#1E5641] text-[10.5px] font-bold text-white transition hover:bg-[#174333] disabled:opacity-50">
                              {act.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Start
                            </button>
                          ) : t.status === 'in_progress' ? (
                            <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: 'complete' })} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-[#1E5641] text-[10.5px] font-bold text-white transition hover:bg-[#174333] disabled:opacity-50">
                              {act.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Done
                            </button>
                          ) : null}
                          {t.status === 'changes_requested' && (
                            <button type="button" onClick={() => setQuickTask(t)} className="flex h-7 items-center justify-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 text-[10.5px] font-bold text-amber-700 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20">
                              <Bell className="h-3 w-3" /> Update
                            </button>
                          )}
                          <Link href={`/tasks/${t.id}`} className="flex h-7 items-center justify-center rounded-md border border-slate-200 px-2 text-[10.5px] font-bold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">Edit</Link>
                        </div>
                      </div>
                    );
                  })}
                  {colTasks.length === 0 && (
                    <p className="rounded-lg border border-dashed border-slate-200/80 px-3 py-4 text-center text-[11px] text-slate-400 dark:border-zinc-700/60 dark:text-zinc-500">No tasks</p>
                  )}
                </div>
                {col.key === 'todo' && (
                  <div className="mt-3 border-t border-slate-200/60 pt-2.5 dark:border-zinc-800">
                    <input
                      value={quickAdd}
                      onChange={(e) => setQuickAdd(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && quickAdd.trim() && !quickAddMut.isPending) quickAddMut.mutate(quickAdd.trim()); }}
                      placeholder="+ Quick Add self task..."
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white/80 px-2.5 text-[11.5px] outline-none placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {tasks.map((t: any) => {
            const pct = pctOf(t);
            const self = isSelfTask(t, viewerId);
            const owner = assigneeOf(t);
            const ownerName = owner ? fullName(owner) || owner.email : '—';
            return (
              <div key={t.id} className="flex flex-col rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs transition hover:shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="inline-flex items-center gap-1 rounded-full border border-violet-200/70 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">
                      <Lock className="h-2.5 w-2.5" /> Individual Task
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <StatusBadge status={t.status} />
                    <PriorityBadge priority={t.priority} />
                  </span>
                </div>
                <Link href={`/tasks/${t.id}`} className="mt-2.5 block">
                  <p className="text-[14.5px] font-bold leading-snug text-gray-900 hover:text-emerald-700 dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</p>
                </Link>
                <p className="mt-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">{t.taskNumber ?? '—'} · No Project (Private)</p>
                <div className="mt-2 space-y-1 text-[11.5px] text-slate-500 dark:text-zinc-400">
                  <p className="flex items-center gap-1.5">
                    <User className="h-3 w-3 text-slate-400" />
                    {self ? 'Self Task' : <>Assigned by <span className="font-semibold text-slate-600 dark:text-zinc-300">{userName(t.createdById)}</span> → To: <span className="font-semibold text-slate-600 dark:text-zinc-300">{ownerName}</span></>}
                  </p>
                  <p className="flex items-center gap-1.5">
                    <CalendarDays className="h-3 w-3 text-slate-400" /> Due {t.deadline ? fmtDate(t.deadline) : '—'}
                  </p>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                  <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
                </div>
                <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-zinc-800">
                  {DONE.includes(t.status) ? (
                    <button
                      type="button"
                      disabled={act.isPending}
                      onClick={() => act.mutate({ id: t.id, action: 'retrieve' })}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-[12px] font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Retrieve
                    </button>
                  ) : ['todo', 'changes_requested', 'on_hold'].includes(t.status) ? (
                    <button
                      type="button"
                      disabled={act.isPending}
                      onClick={() => act.mutate({ id: t.id, action: 'start' })}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1E5641] text-[12px] font-bold text-white transition hover:bg-[#174333] disabled:opacity-50"
                    >
                      {act.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Start Task
                    </button>
                  ) : t.status === 'in_progress' ? (
                    <button
                      type="button"
                      disabled={act.isPending}
                      onClick={() => act.mutate({ id: t.id, action: 'complete' })}
                      className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1E5641] text-[12px] font-bold text-white transition hover:bg-[#174333] disabled:opacity-50"
                    >
                      {act.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Mark Completed
                    </button>
                  ) : (
                    <span className="flex h-8 flex-1 items-center justify-center text-[12px] font-semibold text-slate-400 dark:text-zinc-500">{t.status.replace(/_/g, ' ')}</span>
                  )}
                  {t.status === 'changes_requested' && (
                    <button
                      type="button"
                      onClick={() => setQuickTask(t)}
                      className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-[12px] font-bold text-amber-700 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20"
                    >
                      <Bell className="h-3.5 w-3.5" /> Update
                    </button>
                  )}
                  <Link
                    href={`/tasks/${t.id}`}
                    className="flex h-8 items-center justify-center rounded-lg border border-slate-200 px-3 text-[12px] font-bold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Edit
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick-update drawer — Revisions Required / Changes Requested tasks */}
      <TaskQuickUpdateDrawer task={quickTask} onClose={() => setQuickTask(null)} onChanged={invalidate} />

      {/* Assign / Self task modal */}
      {modal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] animate-fade-in" onClick={() => setModal(null)}>
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-zinc-100">
                <Lock className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                {modal === 'self' ? 'New Self Task' : 'Assign Individual Task (Private)'}
              </h2>
              <button onClick={() => setModal(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:text-zinc-500 dark:hover:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent className="space-y-4 px-6 pb-6">
              {formError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400">{formError}</div>}

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Task Title *</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Prepare weekly report"
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-zinc-800 dark:bg-[#111113]"
                />
              </div>

              {/* Assign To — single employee */}
              {modal === 'self' ? (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 dark:border-emerald-500/30 dark:bg-emerald-500/10/60">
                  <UserAvatar user={user} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(user) || user?.email}</p>
                    <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">SELF TASK · assigned to you</p>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Assign To (Single Employee) *</label>
                  <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-gray-200 p-1 dark:border-zinc-700">
                    {members.length === 0 && <p className="px-2 py-3 text-center text-[11px] text-gray-400 dark:text-zinc-500">No members found</p>}
                    {members.map((u: any) => {
                      const sel = form.assigneeId === u.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => setForm({ ...form, assigneeId: u.id })}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${sel ? 'bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30' : 'hover:bg-slate-50 dark:hover:bg-zinc-800'}`}
                        >
                          <UserAvatar user={u} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(u) || u.email}</span>
                            <span className="block truncate text-[10px] text-gray-400 dark:text-zinc-500">{u.employeeProfile?.designation ?? u.email}</span>
                          </span>
                          {sel && <UserCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Locked project */}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Project</label>
                <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[13px] text-slate-500 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400">
                  <Lock className="h-3.5 w-3.5" /> None (Standalone Private Task)
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Priority</label>
                  <div className="flex gap-1.5">
                    {(['low', 'medium', 'high', 'urgent'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setForm({ ...form, priority: p })}
                        className={`flex-1 rounded-lg border px-1 py-2 text-[11px] font-bold capitalize transition ${form.priority === p ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'border-gray-200 text-gray-500 hover:border-gray-300 dark:border-zinc-700 dark:text-zinc-400'}`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Due Date *</label>
                  <DateTimePicker mode="datetime" value={form.dueDate} onChange={(v) => setForm({ ...form, dueDate: v })} />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Description / Brief</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={2}
                  placeholder="Optional details..."
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-zinc-800 dark:bg-[#111113]"
                />
              </div>

              {/* Privacy confirmation */}
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/80 px-3.5 py-2.5 text-[12.5px] text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  <span className="font-bold">Strictly Private:</span>{' '}
                  Only Admin{modal === 'assign' && selectedMember ? ` and ${fullName(selectedMember) || selectedMember.email}` : ''} will see this task. Hidden from all other team members.
                </span>
              </div>

              <div className="flex gap-3 pt-1">
                <Button type="button" variant="outline" onClick={() => setModal(null)} className="flex-1 rounded-xl">Cancel</Button>
                <Button onClick={submitForm} disabled={createTask.isPending} className="flex-1 rounded-xl bg-[#1E5641] text-white hover:bg-[#174333]">
                  {createTask.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating...</> : modal === 'self' ? 'Create Self Task' : 'Assign Private Task'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
