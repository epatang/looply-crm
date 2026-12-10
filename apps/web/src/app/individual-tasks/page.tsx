'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Plus, Search, X, Loader2, ClipboardList, AlertTriangle, UserCheck, UserPlus } from 'lucide-react';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { TaskActions } from '@/components/task-actions';
import { EmployeeTaskProgressWidget } from '@/components/employee-task-progress';
import { TaskCompletionDonut } from '@/components/task-completion-donut';
import { TaskSubtasksBuilder, subtaskTitles, type SubtaskDraft } from '@/components/task-subtasks-builder';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fullName, initials, isOverdue } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { dueDateFor, fmtShortDate, todayInputValue } from '@/lib/smm-template';
import { useToast, errorMessage } from '@/components/ui/toast';
import { TASK_TYPE_KEYS, TASK_WORKFLOWS } from '@/lib/task-workflows';

const emptyForm = {
  title: '',
  description: '',
  priority: 'medium',
  taskType: 'general',
  approverId: '',
  startDate: todayInputValue(),
  dayOffset: 1,
  dueDate: '',
  projectId: '',
  requiresApproval: false,
  assigneeIds: [] as string[],
};

type Scope = 'all' | 'self' | 'assigned' | 'assigned_by';

const SCOPE_OPTIONS: { key: Scope; label: string }[] = [
  { key: 'all', label: 'All My Tasks' },
  { key: 'self', label: 'Self Tasks Only' },
  { key: 'assigned', label: 'Assigned to Me' },
  { key: 'assigned_by', label: 'Assigned by Me' },
];

function badgeFor(task: any, myId?: string) {
  const assignee = (task.assignees ?? []).some((a: any) => a.userId === myId);
  const creator = task.createdById === myId;
  const self = task.isSelfTask || (creator && assignee);
  if (self) return { label: 'Self Task', cls: 'bg-[#ECFDF5] text-[#047857] ring-[#A7F3D0] dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30' };
  if (assignee) return { label: 'Assigned to Me', cls: 'bg-[#EFF6FF] text-[#1D4ED8] ring-[#BFDBFE] dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30' };
  if (creator) return { label: 'Individual Task', cls: 'bg-[#F5F3FF] text-[#6D28D9] ring-[#DDD6FE] dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-500/30' };
  return null;
}

export default function IndividualTasksPage() {
  const { role, user } = useAuth();
  const manager = isManager(role);
  const myId = user?.id;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [showCreate, setShowCreate] = useState<null | 'self' | 'member'>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ['tasks', 'individual', search],
    queryFn: () =>
      api.get('/tasks', { params: { individual: 'true', limit: 100, ...(search ? { search } : {}) } }).then((r) => r.data),
  });

  const { data: users } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: manager,
  });

  const { data: approverOptions } = useQuery({
    queryKey: ['task-approvers'],
    queryFn: () => api.get('/tasks/approvers').then((r) => r.data),
    staleTime: 60_000,
  });

  const { data: projects } = useQuery({
    queryKey: ['projects', 'individual-task'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
    staleTime: 60_000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const defaultApprover = useMemo(() => {
    const list: any[] = approverOptions ?? [];
    const admin = list.find((u) => /admin/i.test([u.role, u.roleName, ...(u.roleNames ?? []), ...(u.roles ?? []).map((r: any) => r?.role?.name ?? r?.name)].filter(Boolean).join(' ')));
    return admin?.id ?? list[0]?.id ?? '';
  }, [approverOptions]);

  const openCreate = (mode: 'self' | 'member') => {
    setForm({ ...emptyForm, assigneeIds: mode === 'self' && myId ? [myId] : [], approverId: defaultApprover });
    setFormError('');
    setSubtasks([]);
    setMemberSearch('');
    setShowCreate(mode);
  };

  const createTask = useMutation({
    mutationFn: (payload: any) => api.post('/tasks', payload).then((r) => r.data),
    onSuccess: async (res: any) => {
      const newId = res?.id ?? res?.data?.id;
      const titles = subtaskTitles(subtasks);
      if (newId && titles.length) {
        for (const title of titles) {
          try { await api.post(`/tasks/${newId}/checklist`, { title }); } catch { /* non-blocking */ }
        }
      }
      invalidate();
      setShowCreate(null);
      setForm({ ...emptyForm, assigneeIds: [] });
      setSubtasks([]);
      toast.success('Task created', showCreate === 'self' ? 'Self task added to your list.' : 'Individual task assigned.');
    },
    onError: (e: any) => setFormError(errorMessage(e)),
  });

  const quickAdd = useMutation({
    mutationFn: (title: string) =>
      api.post('/tasks', {
        title,
        taskType: 'general',
        priority: 'medium',
        requiresApproval: false,
        isIndividual: true,
        isSelfTask: true,
        assigneeIds: myId ? [myId] : [],
        startDate: new Date().toISOString(),
        dayOffset: 1,
        deadline: new Date(Date.now() + 86400000).toISOString(),
      }).then((r) => r.data),
    onSuccess: () => {
      setQuickTitle('');
      invalidate();
      toast.success('Self task created', 'Added to your task list instantly.');
    },
    onError: (e: any) => toast.error('Could not create task', errorMessage(e)),
  });

  const allTasks: any[] = data?.tasks ?? [];
  const assignees = (users ?? []).filter((u: any) => u.isActive !== false);
  const memberOptions = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = manager ? assignees : assignees.filter((u: any) => u.id === myId);
    if (!q) return list;
    return list.filter((u: any) => fullName(u).toLowerCase().includes(q) || (u.email ?? '').toLowerCase().includes(q) || (u.employeeProfile?.department?.name ?? '').toLowerCase().includes(q));
  }, [assignees, memberSearch, manager, myId]);

  const inScope = (t: any) => {
    const assignee = (t.assignees ?? []).some((a: any) => a.userId === myId);
    const creator = t.createdById === myId;
    const self = t.isSelfTask || (creator && assignee);
    if (scope === 'self') return self;
    if (scope === 'assigned') return assignee && !self;
    if (scope === 'assigned_by') return creator && !assignee;
    return assignee || creator;
  };
  const tasks = allTasks.filter(inScope);
  const selfUser = assignees.find((u: any) => u.id === myId) ?? user;

  const submitForm = () => {
    setFormError('');
    if (!form.title.trim()) { setFormError('Title is required'); return; }
    const isSelfMode = showCreate === 'self';
    const assigneeIds = isSelfMode ? (myId ? [myId] : []) : form.assigneeIds;
    if (!assigneeIds.length) { setFormError(isSelfMode ? 'Your account is not linked' : 'Select a team member'); return; }
    const deadline = form.dueDate
      ? new Date(`${form.dueDate}T23:59:00`).toISOString()
      : form.dayOffset > 0
        ? dueDateFor(form.startDate, form.dayOffset).toISOString()
        : undefined;
    createTask.mutate({
      title: form.title,
      description: form.description || undefined,
      taskType: form.taskType,
      priority: form.priority,
      requiresApproval: form.requiresApproval,
      approverId: form.approverId || undefined,
      startDate: new Date(`${form.startDate}T00:00:00`).toISOString(),
      dayOffset: form.dueDate ? undefined : form.dayOffset,
      deadline,
      isIndividual: true,
      isSelfTask: isSelfMode,
      projectId: form.projectId || undefined,
      assigneeIds,
    });
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-[26px] font-semibold tracking-tight text-gray-900 dark:text-zinc-100">
            <ClipboardList className="h-6 w-6 text-emerald-600 dark:text-emerald-400" /> My Tasks
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">Self tasks &amp; individual assignments — same urgent alarms &amp; overdue escalation apply.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => openCreate('self')} className="rounded-xl border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-400 dark:hover:bg-emerald-500/10">
            <UserCheck className="mr-1.5 h-4 w-4" /> Self Task
          </Button>
          <Button onClick={() => openCreate('member')} className="rounded-xl bg-[#059669] text-white shadow-md shadow-emerald-500/25 hover:bg-[#047857]">
            <UserPlus className="mr-1.5 h-4 w-4" /> Assign Individual Task
          </Button>
        </div>
      </div>

      {/* Filters + scope */}
      <Card className="card-premium">
        <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
            <input
              type="search"
              placeholder="Search my tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-gray-50/60 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#1B1B1D]/60"
            />
          </div>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as Scope)}
            className="h-9 shrink-0 rounded-lg border border-gray-200 bg-white px-3 text-[13px] font-medium text-gray-700 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
          >
            {SCOPE_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </CardContent>
      </Card>

      {/* Inline quick-add self-task bar */}
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <Plus className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <input
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && quickTitle.trim() && !quickAdd.isPending) quickAdd.mutate(quickTitle.trim()); }}
          placeholder="Quick add a self-task... (Press Enter to create)"
          className="h-9 flex-1 bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400 dark:text-zinc-200 dark:placeholder:text-zinc-500"
        />
        <span className="hidden shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200 sm:inline-block dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">+ Self</span>
        <button
          type="button"
          disabled={!quickTitle.trim() || quickAdd.isPending}
          onClick={() => quickAdd.mutate(quickTitle.trim())}
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#059669] px-3 text-xs font-semibold text-white transition hover:bg-[#047857] disabled:opacity-40"
        >
          {quickAdd.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add
        </button>
      </div>

      {!isLoading && tasks.length > 0 && (
        <div className="flex justify-end">
          <TaskCompletionDonut tasks={tasks} members={assignees} />
        </div>
      )}

      {isLoading ? (
        <div className="flex h-48 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-emerald-500 animate-spin" /></div>
      ) : tasks.length === 0 ? (
        <Card className="card-premium">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <ClipboardList className="mb-3 h-8 w-8 text-gray-300" />
            <p className="text-sm text-gray-400 dark:text-zinc-500">No tasks in this view yet</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 stagger">
          {tasks.map((task) => {
            const badge = badgeFor(task, myId);
            return (
              <Card key={task.id} className="card-premium">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-900 dark:text-zinc-100">{task.title}</p>
                      <p className="mt-0.5 text-[11px] text-gray-400 dark:text-zinc-500">{task.taskNumber}{task.dayOffset ? ` · Day ${task.dayOffset}` : ''}</p>
                    </div>
                    <PriorityBadge priority={task.priority} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={task.status} />
                    {badge && (
                      <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${badge.cls}`}>{badge.label}</span>
                    )}
                    {task.isOverdue && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <AlertTriangle className="h-3 w-3" /> carried over
                      </span>
                    )}
                  </div>
                  <p className={`mt-2 text-xs ${isOverdue(task.deadline, task.status) ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-zinc-400'}`}>
                    Due {fmtDate(task.deadline)}
                  </p>
                  <div className="mt-2 flex -space-x-1.5">
                    {(task.assignees ?? []).slice(0, 3).map((a: any) => (
                      <span key={a.id} title={fullName(a.user)} className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-[9px] font-semibold text-white ring-2 ring-white dark:ring-zinc-900">
                        {initials(a.user?.firstName, a.user?.lastName)}
                      </span>
                    ))}
                    {(task.assignees ?? []).length === 0 && <span className="text-xs text-gray-400 dark:text-zinc-500">Unassigned</span>}
                  </div>
                  <div className="mt-3">
                    <EmployeeTaskProgressWidget task={task} />
                  </div>
                  <div className="mt-3">
                    <TaskActions task={task} />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Dual-mode create modal */}
      {showCreate && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] animate-fade-in" onClick={() => setShowCreate(null)}>
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-zinc-100">{showCreate === 'self' ? 'New Self Task' : 'Assign Individual Task'}</h2>
              <button onClick={() => setShowCreate(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:text-zinc-500 dark:hover:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent className="space-y-4 px-6 pb-6">
              {/* Mode toggle */}
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-zinc-800">
                {(['self', 'member'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => openCreate(m)}
                    className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold transition ${showCreate === m ? 'bg-white text-emerald-700 shadow-sm dark:bg-zinc-900 dark:text-emerald-400' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400'}`}
                  >
                    {m === 'self' ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                    {m === 'self' ? 'Assign to Myself' : 'Assign to Team Member'}
                  </button>
                ))}
              </div>

              {formError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400">{formError}</div>}

              {/* Assignee */}
              {showCreate === 'self' ? (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 dark:border-emerald-500/30 dark:bg-emerald-500/10/60">
                  <UserAvatar user={selfUser} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(selfUser) || user?.email}</p>
                    <p className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">Self Task · {selfUser?.employeeProfile?.designation ?? selfUser?.roleName ?? 'You'}</p>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Select Member</label>
                  <input
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search member, department or role..."
                    className="mb-2 h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  />
                  <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-gray-200 p-1 dark:border-zinc-700">
                    {memberOptions.length === 0 && <p className="px-2 py-3 text-center text-[11px] text-gray-400 dark:text-zinc-500">No members found</p>}
                    {memberOptions.map((u: any) => {
                      const sel = form.assigneeIds.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => setForm({ ...form, assigneeIds: [u.id] })}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${sel ? 'bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30' : 'hover:bg-slate-50 dark:hover:bg-zinc-800'}`}
                        >
                          <UserAvatar user={u} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(u) || u.email}</span>
                            <span className="block truncate text-[10px] text-gray-400 dark:text-zinc-500">{u.employeeProfile?.department?.name ?? u.employeeProfile?.designation ?? u.email}</span>
                          </span>
                          {sel && <UserCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Task Title *</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-zinc-800 dark:bg-[#111113]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Description</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={2}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-zinc-800 dark:bg-[#111113]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Task Type</label>
                  <select
                    value={form.taskType}
                    onChange={(e) => setForm({ ...form, taskType: e.target.value })}
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {TASK_TYPE_KEYS.map((k) => <option key={k} value={k}>{TASK_WORKFLOWS[k].label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Send Approval To</label>
                  <select
                    value={form.approverId}
                    onChange={(e) => setForm({ ...form, approverId: e.target.value })}
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {(approverOptions ?? []).length === 0 && <option value="">Admin (default)</option>}
                    {(approverOptions ?? []).map((u: any) => (
                      <option key={u.id} value={u.id}>{fullName(u) || u.email}</option>
                    ))}
                  </select>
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
                  <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Due Date</label>
                  <input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="h-10 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  />
                </div>
              </div>

              {!form.dueDate && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Start Date</label>
                    <DateTimePicker mode="date" value={form.startDate} onChange={(v) => setForm({ ...form, startDate: v })} />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Day Offset</label>
                    <input
                      type="number"
                      min={1}
                      value={form.dayOffset}
                      onChange={(e) => setForm({ ...form, dayOffset: Number(e.target.value) })}
                      className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-zinc-800 dark:bg-[#111113]"
                    />
                    <p className="mt-1 text-[11px] text-gray-400 dark:text-zinc-500">Due {form.dayOffset > 0 ? fmtShortDate(dueDateFor(form.startDate, form.dayOffset)) : '—'} (auto)</p>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-zinc-300">Project / Client Link (optional)</label>
                <select
                  value={form.projectId}
                  onChange={(e) => setForm({ ...form, projectId: e.target.value })}
                  className="h-10 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <option value="">No project — standalone task</option>
                  {(projects?.projects ?? projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.client?.name ? ` · ${p.client.name}` : ''}</option>)}
                </select>
              </div>

              <div>
                <TaskSubtasksBuilder items={subtasks} onChange={setSubtasks} />
                {subtasks.length === 0 && <p className="mt-1 text-[10px] text-gray-400 dark:text-zinc-500">Optional — checklist items saved with the task</p>}
              </div>

              <div className="flex gap-3 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(null)} className="flex-1 rounded-xl">Cancel</Button>
                <Button onClick={submitForm} disabled={createTask.isPending} className="flex-1 rounded-xl bg-[#059669] text-white hover:bg-[#047857]">
                  {createTask.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating...</> : 'Create Task'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
