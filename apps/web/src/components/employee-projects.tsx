'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, ArrowRight } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';

const DONE = ['completed', 'approved'];

const STATUS_PILL: Record<string, { label: string; cls: string }> = {
  planning: { label: 'Planning', cls: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300' },
  active: { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
  on_hold: { label: 'On Hold', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  completed: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
  cancelled: { label: 'Cancelled', cls: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300' },
};

/**
 * Lightweight assigned-projects grid for Employee-role users on /projects.
 * A project counts as "assigned" when the employee is a project member OR
 * has at least one task inside it — so it never shows 0 when work exists.
 */
export function EmployeeProjectsView() {
  const { user } = useAuth();

  const { data: projectsData, isLoading: projectsLoading } = useQuery({
    queryKey: ['projects', 'employee-all'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
  });
  const { data: tasksData, isLoading: tasksLoading } = useQuery({
    queryKey: ['tasks', 'my', 'employee-projects'],
    queryFn: () => api.get('/tasks/my', { params: { limit: 500 } }).then((r) => r.data),
  });

  const projects: any[] = projectsData?.projects ?? [];
  const tasks: any[] = tasksData?.tasks ?? [];

  const assigned = projects.filter((p) => {
    const isMember = (p.members ?? []).some((m: any) => m?.user?.id === user?.id);
    const hasTask = tasks.some((t) => (t.projectId ?? t.project?.id) === p.id);
    return isMember || hasTask;
  });

  const statsOf = (p: any) => {
    const list = tasks.filter((t) => (t.projectId ?? t.project?.id) === p.id);
    const done = list.filter((t) => DONE.includes(t.status)).length;
    const active = list.filter((t) => !DONE.includes(t.status) && t.status !== 'cancelled').length;
    return { total: list.length, done, active, pct: list.length ? Math.round((done / list.length) * 100) : Math.min(100, Math.round(p.progress ?? 0)) };
  };

  if (projectsLoading || tasksLoading) {
    return (
      <div className="flex h-48 items-center justify-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-500" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-zinc-100">Projects</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">{assigned.length} project{assigned.length === 1 ? '' : 's'} assigned to you</p>
      </div>

      {assigned.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 py-16 text-center dark:border-zinc-700 dark:bg-[#111113]/60">
          <FolderKanban className="mb-3 h-10 w-10 text-slate-300 dark:text-zinc-600" />
          <p className="text-sm font-semibold text-slate-600 dark:text-zinc-300">No projects assigned yet</p>
          <p className="mt-1 text-xs text-slate-400 dark:text-zinc-500">Projects you join will appear here automatically.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assigned.map((p) => {
            const s = statsOf(p);
            const pill = STATUS_PILL[p.status] ?? STATUS_PILL.planning;
            const members = (p.members ?? []).slice(0, 4);
            return (
              <Link
                key={p.id}
                href={`/tasks?projectId=${p.id}`}
                className="group flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition hover:border-emerald-500/60 hover:shadow-md dark:border-zinc-800 dark:bg-[#111113]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-bold text-[#09090B] dark:text-[#FAFAFA]">{p.name}</h3>
                    <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      {p.client?.name ?? p.section ?? 'General'}
                    </p>
                  </div>
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold', pill.cls)}>{pill.label}</span>
                </div>

                <div className="mt-3 flex items-center gap-4 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  <span><b className="tabular-nums text-[#09090B] dark:text-white">{s.total}</b> Total</span>
                  <span><b className="tabular-nums text-amber-600 dark:text-amber-400">{s.active}</b> In Progress</span>
                  <span><b className="tabular-nums text-emerald-600 dark:text-emerald-400">{s.done}</b> Done</span>
                </div>

                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                  <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${s.pct}%` }} />
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] font-semibold text-slate-400 dark:text-zinc-500">
                  <span>{s.pct}% complete</span>
                  {members.length > 0 && (
                    <span className="flex -space-x-1.5">
                      {members.map((m: any) => (
                        <UserAvatar key={m.user?.id} name={fullName(m.user)} src={m.user?.avatar ?? m.user?.avatarUrl ?? m.user?.image} className="h-5 w-5 text-[7px] ring-2 ring-white dark:ring-[#111113]" />
                      ))}
                    </span>
                  )}
                </div>

                <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 transition group-hover:gap-1.5 dark:text-emerald-400">
                  View Project Tasks <ArrowRight className="h-3 w-3" />
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
