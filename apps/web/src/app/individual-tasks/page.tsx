'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Search, X, Loader2, Lock, UserPlus, UserCheck, CalendarDays, ChevronDown,
  Columns3, Filter, Check,
} from 'lucide-react';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fullName, statusLabel } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { useToast, errorMessage } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { TaskQuickUpdateDrawer } from '@/components/tasks/task-quick-update-drawer';
import { KpiCards } from './kpi-cards';
import { AnalyticsRow } from './analytics-row';
import { TaskTableView, MobileTaskCards, type TaskViewCtx, type VisibleCols } from './task-views';
import {
  PENDING, isAssignee, isDueToday, isOverdueTask, isSelfTask, taskKpi,
} from './utils';

const emptyForm = {
  title: '',
  description: '',
  priority: 'medium',
  assigneeId: '',
  dueDate: '',
};

type TabKey = 'all' | 'mine' | 'assigned' | 'approval' | 'overdue' | 'due';
type StatusFilter = 'all' | string;
type PriorityFilter = 'all' | 'low' | 'medium' | 'high' | 'urgent';

const STATUS_OPTIONS = ['todo', 'in_progress', 'in_review', 'changes_requested', 'on_hold', 'submitted', 'completed', 'approved'];
const PRIORITY_OPTIONS: PriorityFilter[] = ['all', 'low', 'medium', 'high', 'urgent'];

export default function IndividualTasksPage() {
  const { role, user } = useAuth();
  const myId = user?.id;
  const isAdmin = role === 'admin';
  const manager = isManager(role);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<TabKey>('all');
  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const [cols, setCols] = useState<VisibleCols>({ approval: true, priority: true, progress: true });
  const [createOpen, setCreateOpen] = useState(false);
  const [modal, setModal] = useState<null | 'self' | 'assign'>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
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
  // When Admin inspects a specific employee, tabs are relative to that employee.
  const viewerId = isAdmin && memberFilter !== 'all' ? memberFilter : myId;
  const pool = useMemo(() => {
    if (isAdmin) return allTasks;
    return allTasks.filter((t) => {
      const assignee = isAssignee(t, viewerId);
      const creator = t.createdById === viewerId;
      return assignee || creator;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allTasks, viewerId, isAdmin, memberFilter]);

  const tabCounts = useMemo(() => {
    const now = Date.now();
    const c: Record<TabKey, number> = { all: pool.length, mine: 0, assigned: 0, approval: 0, overdue: 0, due: 0 };
    for (const t of pool) {
      if (isAssignee(t, viewerId)) c.mine++;
      if (t.createdById === viewerId && !isSelfTask(t, viewerId)) c.assigned++;
      if (PENDING.includes(t.status)) c.approval++;
      if (isOverdueTask(t, now)) c.overdue++;
      if (isDueToday(t)) c.due++;
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, viewerId]);

  const tasks = useMemo(() => {
    const now = Date.now();
    let list = pool;
    if (tab === 'mine') list = list.filter((t) => isAssignee(t, viewerId));
    else if (tab === 'assigned') list = list.filter((t) => t.createdById === viewerId && !isSelfTask(t, viewerId));
    else if (tab === 'approval') list = list.filter((t) => PENDING.includes(t.status));
    else if (tab === 'overdue') list = list.filter((t) => isOverdueTask(t, now));
    else if (tab === 'due') list = list.filter((t) => isDueToday(t));
    if (statusFilter !== 'all') list = list.filter((t) => t.status === statusFilter);
    if (priorityFilter !== 'all') list = list.filter((t) => t.priority === priorityFilter);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, tab, viewerId, statusFilter, priorityFilter]);

  const kpi = useMemo(() => taskKpi(pool), [pool]);

  // Card actions: start / complete / retrieve / status move
  const actMut = useMutation({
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

  const createTask = useMutation({
    mutationFn: (payload: any) => api.post('/tasks', payload).then((r) => r.data),
    onSuccess: () => {
      invalidate();
      setModal(null);
      setCreateOpen(false);
      setForm({ ...emptyForm });
      setFormError('');
      toast.success('Private task created', 'Visible only to Admin and the assigned person.');
    },
    onError: (e: any) => setFormError(errorMessage(e)),
  });

  const openModal = (mode: 'self' | 'assign') => {
    setForm({ ...emptyForm, assigneeId: mode === 'self' ? (myId ?? '') : '' });
    setFormError('');
    setCreateOpen(false);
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

  const TABS: { key: TabKey; label: string }[] = [
    { key: 'all', label: 'All Individual Tasks' },
    { key: 'mine', label: 'My Tasks' },
    { key: 'assigned', label: 'Assigned by Me' },
    { key: 'approval', label: 'Needs My Approval' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'due', label: 'Due Today' },
  ];

  const ctx: TaskViewCtx = {
    viewerId,
    myId,
    userName,
    act: (vars) => actMut.mutate(vars),
    actionPending: actMut.isPending,
    onQuickUpdate: (t) => setQuickTask(t),
  };

  const selectCls =
    'h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[12.5px] font-medium text-slate-600 outline-none focus:border-emerald-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300';

  return (
    <div className="w-full max-w-full space-y-4 overflow-x-hidden px-4 py-3 animate-fade-in sm:px-5 lg:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Individual Tasks</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Manage and monitor standalone and private individual tasks</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-600 shadow-xs transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <CalendarDays className="h-4 w-4 text-slate-400" />
            01 Dec - 15 Dec 2026
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setCreateOpen((v) => !v)}
              className="flex h-10 items-center gap-1.5 rounded-lg bg-[#0D9468] px-4 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#0B7A57]"
            >
              + Create Task <ChevronDown className="h-3.5 w-3.5" />
            </button>
            {createOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setCreateOpen(false)} />
                <div className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                  <button
                    type="button"
                    onClick={() => openModal('self')}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[13px] font-medium text-slate-700 transition hover:bg-emerald-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <UserCheck className="h-4 w-4 text-emerald-600" /> Self Task
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => openModal('assign')}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[13px] font-medium text-slate-700 transition hover:bg-emerald-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <UserPlus className="h-4 w-4 text-emerald-600" /> Assign Individual Task
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Upper KPI cards */}
      <KpiCards stats={kpi} />

      {/* Charts & analytics */}
      {!isLoading && <AnalyticsRow tasks={pool} />}

      {/* Tabs */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[12.5px] font-semibold transition',
              tab === t.key
                ? 'border-[#0D9468] bg-[#0D9468] text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100',
            )}
          >
            {t.label}
            <span className={cn('rounded-full px-1.5 py-px text-[10.5px] font-bold tabular-nums', tab === t.key ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400')}>
              {tabCounts[t.key]}
            </span>
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <Card className="card-premium">
        <CardContent className="space-y-3 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                placeholder="Search private tasks..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-9 pr-3 text-[13px] outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              />
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setColsOpen((v) => !v)}
                  className={cn('flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold transition', colsOpen ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800')}
                >
                  <Columns3 className="h-4 w-4" /> Columns
                </button>
                {colsOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setColsOpen(false)} />
                    <div className="absolute right-0 z-50 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                      {([
                        ['approval', 'Approval'],
                        ['priority', 'Priority'],
                        ['progress', 'Progress'],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setCols((c) => ({ ...c, [key]: !c[key] }))}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-slate-700 transition hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <span className={cn('flex h-4 w-4 items-center justify-center rounded border', cols[key] ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 dark:border-zinc-600')}>
                            {cols[key] && <Check className="h-3 w-3" />}
                          </span>
                          {label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={cn('flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold transition lg:hidden', showFilters ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 bg-white text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300')}
              >
                <Filter className="h-4 w-4" /> Filters
              </button>
            </div>
          </div>
          <div className={cn('flex flex-wrap items-center gap-2', !showFilters && 'hidden lg:flex')}>
            {isAdmin && (
              <label className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 dark:text-zinc-400">
                Group by
                <select value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)} className={selectCls}>
                  <option value="all">All Account Strategists</option>
                  {members.map((u: any) => <option key={u.id} value={u.id}>{fullName(u) || u.email}</option>)}
                </select>
              </label>
            )}
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectCls} aria-label="Task status">
              <option value="all">All Task Statuses</option>
              {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
            <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)} className={selectCls} aria-label="Priority">
              {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p === 'all' ? 'Priority' : p[0].toUpperCase() + p.slice(1)}</option>)}
            </select>
            {(statusFilter !== 'all' || priorityFilter !== 'all' || memberFilter !== 'all') && (
              <button
                type="button"
                onClick={() => { setStatusFilter('all'); setPriorityFilter('all'); setMemberFilter('all'); }}
                className="flex h-9 items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
              >
                <X className="h-3.5 w-3.5" /> Clear
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Task list */}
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
      ) : (
        <>
          <TaskTableView tasks={tasks} ctx={ctx} cols={cols} />
          <MobileTaskCards tasks={tasks} ctx={ctx} />
        </>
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
