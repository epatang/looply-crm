'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, Lock, Loader2, ListChecks } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { Card, CardContent } from '@/components/ui/card';
import { CleanTaskTable } from '@/components/tasks/clean-task-table';
import { TaskQuickUpdateDrawer } from '@/components/tasks/task-quick-update-drawer';
import { useToast, errorMessage } from '@/components/ui/toast';
import { fullName } from '@/lib/format';
import { cn } from '@/lib/utils';

const DONE_STATUSES = ['completed', 'approved', 'done'];
const isDoneTask = (t: any) => DONE_STATUSES.includes(String(t?.status ?? '').toLowerCase()) || String(t?.approvalStatus ?? '').toLowerCase() === 'approved';
const isOverdueTask = (t: any) => !isDoneTask(t) && !!t?.deadline && new Date(t.deadline).getTime() < Date.now();
const normStatus = (t: any) => String(t?.status ?? '').toLowerCase().replace(/[\s_]+/g, '');

type StatusPill = 'all' | 'todo' | 'in_progress' | 'review' | 'overdue' | 'completed';
type TypeFilter = 'all' | 'team' | 'individual';

const PILLS: { key: StatusPill; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Pending Review' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'completed', label: 'Completed' },
];

const matchesPill = (t: any, pill: StatusPill) => {
  if (pill === 'all') return true;
  if (pill === 'overdue') return isOverdueTask(t);
  if (pill === 'completed') return isDoneTask(t);
  const s = normStatus(t);
  if (pill === 'todo') return ['todo', 'notstarted', ''].includes(s) || ['onhold'].includes(s);
  if (pill === 'in_progress') return s === 'inprogress';
  if (pill === 'review') return ['inreview', 'clientreview', 'pendingreview', 'pendingapproval', 'changesrequested', 'submitted'].includes(s);
  return true;
};

export default function MyTasksPage() {
  const { user, role, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [pill, setPill] = useState<StatusPill>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [quickTask, setQuickTask] = useState<any>(null);

  const isAdmin = role === 'admin'; // 'admin' covers Admin + Super Admin after normalization

  // Server-side assignee filter — returns every task assigned to me, including
  // private/individual tasks (admins can see them) with no grouping applied.
  const { data, isLoading } = useQuery({
    queryKey: ['my-tasks', user?.id],
    queryFn: () => api.get('/tasks', { params: { assigneeId: user?.id, limit: 200 } }).then((r) => r.data),
    enabled: !!user?.id && isAdmin,
  });

  const { data: users } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: isAdmin,
  });
  const members: any[] = users?.users ?? users ?? [];
  const creatorName = (id?: string | null) => {
    if (!id) return '';
    if (id === user?.id) return 'You';
    const u = members.find((m) => m.id === id);
    return u ? fullName(u) || u.email : '';
  };

  const allTasks: any[] = data?.tasks ?? [];

  const kpi = useMemo(() => {
    const c = { total: allTasks.length, todo: 0, progress: 0, overdue: 0, done: 0 };
    for (const t of allTasks) {
      const s = normStatus(t);
      if (isDoneTask(t)) c.done++;
      else if (s === 'inprogress') c.progress++;
      else if (['todo', 'notstarted', 'onhold', ''].includes(s)) c.todo++;
      if (isOverdueTask(t)) c.overdue++;
    }
    return c;
  }, [allTasks]);

  const tasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTasks.filter((t) => {
      if (typeFilter === 'individual' && !t.isIndividual) return false;
      if (typeFilter === 'team' && !!t.isIndividual) return false;
      if (!matchesPill(t, pill)) return false;
      if (q && !`${t.title ?? ''} ${t.description ?? ''} ${t.taskNumber ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allTasks, pill, typeFilter, search]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['my-tasks'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['overview-v2', 'tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.post(`/tasks/${id}/status`, { status }),
    onSuccess: invalidate,
    onError: (e: any) => toast.error('Could not update task', errorMessage(e)),
  });

  const retrieveTask = (t: any) => {
    const status = t.startDate || Number(t.actualHours) > 0 ? 'in_progress' : 'todo';
    updateStatus.mutate({ id: t.id, status });
    toast.success('Task retrieved and moved back to active tasks');
  };

  const KPI_CARDS = [
    { label: 'Total Assigned', value: kpi.total, cls: 'text-slate-900 dark:text-zinc-100' },
    { label: 'Pending / To Do', value: kpi.todo, cls: 'text-slate-900 dark:text-zinc-100' },
    { label: 'In Progress', value: kpi.progress, cls: 'text-blue-600 dark:text-blue-400' },
    { label: 'Overdue', value: kpi.overdue, cls: 'text-rose-600 dark:text-rose-400' },
    { label: 'Completed', value: kpi.done, cls: 'text-emerald-600 dark:text-emerald-400' },
  ];

  if (authLoading) {
    return <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-500" /></div>;
  }

  if (!isAdmin) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Card className="card-premium max-w-sm">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Lock className="h-8 w-8 text-gray-300 dark:text-zinc-600" />
            <p className="text-sm font-semibold text-gray-700 dark:text-zinc-200">Admins only</p>
            <p className="text-xs text-gray-400 dark:text-zinc-500">My Tasks is available to Admin and Super Admin accounts.</p>
            <button type="button" onClick={() => router.push('/tasks')} className="mt-1 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400">Go to Tasks</button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const pillCount = (key: StatusPill) => key === 'all' ? allTasks.length : allTasks.filter((t) => matchesPill(t, key)).length;

  return (
    <div className="w-full max-w-full space-y-4 overflow-x-hidden px-4 py-3 animate-fade-in sm:px-5 lg:px-6">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          <ListChecks className="h-6 w-6 text-emerald-600" /> My Tasks
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Tasks assigned directly to you across projects and teams</p>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {KPI_CARDS.map((c) => (
          <Card key={c.label} className="card-premium">
            <CardContent className="p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">{c.label}</p>
              <p className={cn('mt-1 text-2xl font-bold tabular-nums', c.cls)}>{c.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Status pills + type toggle */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1">
        {PILLS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPill(p.key)}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[12.5px] font-semibold transition',
              pill === p.key
                ? 'border-[#0D9468] bg-[#0D9468] text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100',
            )}
          >
            {p.label}
            <span className={cn('rounded-full px-1.5 py-px text-[10.5px] font-bold tabular-nums', pill === p.key ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400')}>
              {pillCount(p.key)}
            </span>
          </button>
        ))}
        <div className="ml-auto flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white p-1 dark:border-zinc-700 dark:bg-zinc-900">
          {(['all', 'team', 'individual'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={cn('rounded-full px-3 py-1 text-[11.5px] font-semibold transition', typeFilter === t ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200')}
            >
              {t === 'all' ? 'All' : t === 'team' ? 'Team' : 'Individual'}
            </button>
          ))}
        </div>
      </div>

      {/* Toolbar */}
      <Card className="card-premium">
        <CardContent className="p-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Search your tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-9 pr-3 text-[13px] outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            />
          </div>
        </CardContent>
      </Card>

      {/* Task list */}
      {isLoading ? (
        <div className="flex h-48 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-emerald-500 animate-spin" /></div>
      ) : tasks.length === 0 ? (
        <Card className="card-premium">
          <CardContent className="flex flex-col items-center justify-center py-14">
            <ListChecks className="mb-3 h-8 w-8 text-gray-300 dark:text-zinc-600" />
            <p className="text-sm font-medium text-gray-400 dark:text-zinc-500">{allTasks.length ? 'No tasks match the current filters' : 'No tasks assigned to you yet'}</p>
            <p className="mt-1 text-xs text-gray-400 dark:text-zinc-600">Tasks assigned to you by anyone will appear here.</p>
          </CardContent>
        </Card>
      ) : (
        <CleanTaskTable
          tasks={tasks}
          groupBy="tasklist"
          flat
          users={members}
          canEdit
          viewerRole={role}
          viewerId={user?.id}
          onStatus={(id, s) => updateStatus.mutate({ id, status: s })}
          onRetrieve={retrieveTask}
          onQuickUpdate={(t) => setQuickTask(t)}
          extraMeta={(t) => {
            const name = creatorName(t.createdById);
            return name ? <span className="truncate text-[11px] text-slate-400 dark:text-zinc-500">Assigned by {name}</span> : null;
          }}
        />
      )}

      <TaskQuickUpdateDrawer task={quickTask} onClose={() => setQuickTask(null)} onChanged={invalidate} />
    </div>
  );
}
