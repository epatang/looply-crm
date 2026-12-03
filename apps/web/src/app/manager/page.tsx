'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { ReviewActions } from '@/components/task-actions';
import { RemoteTaskControls } from '@/components/remote-task-controls';
import { fmtDate, fullName, initials, isOverdue } from '@/lib/format';
import { FolderKanban, CheckSquare, Send, AlertTriangle, Palette, Users, UserCheck, TrendingUp, CheckCheck, CalendarOff } from 'lucide-react';
import Link from 'next/link';
import { StatCard } from '@/components/ui/stat-card';
import { Stagger } from '@/components/ui/motion';
import { useManagerDashboardStats } from '@/lib/hooks/dashboard';
import { TeamProgressOverview } from '@/components/team-progress-overview';
import { DeliverableZone } from '@/components/deliverable-zone';
import { TaskProgressOverview } from '@/components/task-progress-overview';

const MANAGER_ROLE_NAMES = ['Super Admin', 'Admin', 'Project Manager', 'HR Manager', 'Client'];
const DONE_STATUSES = ['completed', 'approved', 'cancelled'];

/** Stacked progress chart across all projects (Completed / In-Progress / Overdue per project). */
function AllProjectsChart({ tasks, projects }: { tasks: any[]; projects: any[] }) {
  const projectName = (id: string | null) =>
    id ? projects.find((p) => p.id === id)?.name ?? 'Unknown project' : 'Individual tasks';
  const buckets = new Map<string, { name: string; total: number; done: number; active: number; overdue: number }>();
  for (const t of tasks) {
    const key = t.projectId ?? '__none__';
    if (!buckets.has(key)) buckets.set(key, { name: projectName(t.projectId ?? null), total: 0, done: 0, active: 0, overdue: 0 });
    const b = buckets.get(key)!;
    b.total++;
    if (DONE_STATUSES.includes(t.status)) b.done++;
    else if (t.isOverdue || isOverdue(t.deadline, t.status)) b.overdue++;
    else if (['in_progress', 'in_review', 'changes_requested', 'on_hold'].includes(t.status)) b.active++;
  }
  const rows = [...buckets.values()].filter((r) => r.total > 0).sort((a, b) => b.total - a.total).slice(0, 12);
  if (!rows.length) return <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">No tasks yet</p>;
  const max = Math.max(...rows.map((r) => r.total));
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.name}>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-gray-700 dark:text-zinc-300 truncate max-w-[60%]">{r.name}</span>
            <span className="text-gray-400 dark:text-zinc-500">{r.done}/{r.total} done</span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800">
            <div className="bg-brand-600 progress-fill" style={{ width: `${(r.done / max) * 100}%` }} title={`${r.done} completed`} />
            <div className="bg-brand-300" style={{ width: `${(r.active / max) * 100}%` }} title={`${r.active} in progress`} />
            <div className="bg-rose-500" style={{ width: `${(r.overdue / max) * 100}%` }} title={`${r.overdue} overdue`} />
          </div>
        </div>
      ))}
      <div className="flex items-center gap-4 pt-1 text-[11px] text-gray-500 dark:text-zinc-400">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-600" /> Completed</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-300" /> In progress</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" /> Overdue</span>
      </div>
    </div>
  );
}

/** Embedded live view of one employee's dashboard: today queue, carried-over urgent tasks, progress. */
function EmployeeLiveView({ userId }: { userId: string }) {
  const { data } = useQuery({
    queryKey: ['tasks', 'employee-view', userId],
    queryFn: () => api.get('/tasks', { params: { assigneeId: userId, limit: 200 } }).then((r) => r.data),
  });
  const tasks: any[] = data?.tasks ?? [];
  const now = new Date();
  const todayStr = now.toDateString();
  const open = tasks.filter((t) => !DONE_STATUSES.includes(t.status));
  const todayTasks = open.filter((t) => t.deadline && new Date(t.deadline).toDateString() === todayStr);
  const carriedOver = open.filter((t) => t.isOverdue || (t.deadline && new Date(t.deadline) < now));
  const completed = tasks.filter((t) => DONE_STATUSES.includes(t.status));
  const avgProgress = open.length ? Math.round(open.reduce((s, t) => s + (t.progress ?? 0), 0) / open.length) : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { label: "Today's tasks", value: todayTasks.length },
          { label: 'Carried over', value: carriedOver.length, alert: carriedOver.length > 0 },
          { label: 'Open tasks', value: open.length },
          { label: 'Completed', value: completed.length },
        ].map((s) => (
          <div key={s.label} className={`rounded-xl border px-3 py-2 text-center ${s.alert ? 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10' : 'border-gray-100 bg-gray-50/60 dark:bg-[#1B1B1D]/60'}`}>
            <p className={`text-lg font-bold ${s.alert ? 'text-rose-600 dark:text-rose-400' : 'text-gray-900 dark:text-zinc-100'}`}>{s.value}</p>
            <p className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-zinc-500">{s.label}</p>
          </div>
        ))}
      </div>
      {open.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500 mb-1">Avg progress {avgProgress}%</p>
          <div className="h-1.5 rounded-full bg-gray-100 dark:bg-zinc-800 overflow-hidden">
            <div className="h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-400 progress-fill" style={{ width: `${avgProgress}%` }} />
          </div>
        </div>
      )}
      {carriedOver.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-500 mb-1.5">⚠ Carried-over urgent</p>
          <div className="space-y-1.5">
            {carriedOver.slice(0, 5).map((t) => (
              <Link key={t.id} href={`/tasks/${t.id}`} className="flex items-center justify-between rounded-lg border border-rose-100 bg-rose-50/40 dark:bg-rose-500/10/40 px-3 py-2 hover:border-rose-300 dark:border-rose-500/30 transition-colors">
                <span className="text-xs font-medium text-gray-800 dark:text-zinc-200 truncate">{t.title}</span>
                <span className="text-[10px] text-rose-600 dark:text-rose-400 shrink-0 ml-2">{t.progress ?? 0}%</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500 mb-1.5">Today&apos;s queue ({todayTasks.length})</p>
        {todayTasks.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-zinc-500 py-2">Nothing due today</p>
        ) : (
          <div className="space-y-2">
            {todayTasks.slice(0, 6).map((t) => (
              <div key={t.id} className="rounded-lg border border-gray-100 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/tasks/${t.id}`} className="text-xs font-medium text-gray-800 dark:text-zinc-200 hover:text-brand-700 dark:text-brand-300 truncate">{t.title}</Link>
                  <StatusBadge status={t.status} />
                </div>
                <div className="mt-1.5">
                  <RemoteTaskControls task={t} readOnly />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ManagerDashboard() {
  const router = useRouter();
  const [selectedEmployee, setSelectedEmployee] = useState('');

  const { data: stats } = useManagerDashboardStats();

  const { data: allTasksData } = useQuery({
    queryKey: ['tasks', 'manager-overview'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
  });

  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
  });

  const employees = (usersData ?? []).filter(
    (u: any) => u.isActive !== false && !(u.roleNames ?? []).some((r: string) => MANAGER_ROLE_NAMES.includes(r)),
  );

  const { data: reviewQueue } = useQuery({
    queryKey: ['tasks-in-review'],
    queryFn: () => api.get('/tasks', { params: { status: 'in_review', limit: 20 } }).then((r) => r.data),
  });

  const { data: overdueData } = useQuery({
    queryKey: ['tasks-overdue'],
    queryFn: () => api.get('/tasks', { params: { overdue: 'true', limit: 20 } }).then((r) => r.data),
  });

  const { data: projectsData } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
  });

  const { data: pendingLeaveData } = useQuery({
    queryKey: ['leave-pending-manager'],
    queryFn: () => api.get('/leave', { params: { status: 'pending' } }).then((r) => r.data),
  });

  const reviewTasks = reviewQueue?.tasks ?? [];
  const overdueTasks = overdueData?.tasks ?? [];
  const projects = projectsData?.projects ?? [];
  const allTasks = allTasksData?.tasks ?? [];

  const completedCount = allTasks.filter((t: any) => ['completed', 'approved'].includes(t.status)).length;
  const pendingLeaveCount = Array.isArray(pendingLeaveData) ? pendingLeaveData.length : (pendingLeaveData?.requests?.length ?? pendingLeaveData?.length ?? 0);

  const cards = [
    { label: 'Team Members', sub: 'Active employees', value: employees.length, icon: Users, href: '/employees', tone: 'blue' as const },
    { label: 'Managed Projects', sub: 'All projects', value: projects.length, delta: stats?.recent?.projects, icon: FolderKanban, href: '/projects', tone: 'green' as const },
    { label: 'Team Tasks', sub: 'Across the org', value: stats?.tasks?.total ?? allTasks.length, delta: stats?.recent?.tasks, icon: CheckSquare, href: '/tasks', tone: 'orange' as const },
    { label: 'Completed', sub: 'Done tasks', value: completedCount, icon: CheckCheck, href: '/tasks?status=completed', tone: 'emerald' as const },
    { label: 'In Review', sub: 'Pending review', value: reviewTasks.length, delta: stats?.recent?.inReview, icon: Send, href: '/tasks?status=in_review', tone: 'purple' as const },
    { label: 'Overdue', sub: 'Past due tasks', value: stats?.tasks?.overdue ?? overdueTasks.length, delta: stats?.recent?.overdue, icon: AlertTriangle, href: '/tasks?overdue=true', tone: 'red' as const },
    { label: 'Pending Leave', sub: 'Awaiting decision', value: pendingLeaveCount, icon: CalendarOff, href: '/leave', tone: 'sky' as const },
    { label: 'Creative + Video Queue', sub: 'Items in queue', value: (stats?.approvals?.pendingCreatives ?? 0) + (stats?.approvals?.pendingVideos ?? 0), delta: stats?.recent?.approvals, icon: Palette, href: '/creative', tone: 'violet' as const },
  ];

  return (
    <></>
  );
}
