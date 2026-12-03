'use client';

import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { avatarSrc } from '@/lib/format';
import type { TrendPoint } from './dashboard';

/**
 * Shared data layer for the workspace shell (sidebar, header, overview).
 * Every widget that shows the cycle completion % reads it from
 * `useCycleCompletion`, so the header ring, hero KPI and sprint card can
 * never disagree.
 */

export const DONE_STATUSES = ['completed', 'approved', 'done'];
export const REVIEW_STATUSES = ['in_review', 'pending_approval', 'changes_requested'];
const CLOSED_STATUSES = [...DONE_STATUSES, 'cancelled'];

const visibleInterval = () =>
  typeof document !== 'undefined' && document.visibilityState === 'visible' ? 60000 : false;

export function listOf(data: any, ...keys: string[]): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  for (const k of [...keys, 'items', 'data']) if (Array.isArray(data[k])) return data[k];
  return [];
}

export const statusOf = (t: any) => String(t?.status ?? 'todo').toLowerCase();
export const isDone = (t: any) => DONE_STATUSES.includes(statusOf(t));
export const isOpen = (t: any) => !CLOSED_STATUSES.includes(statusOf(t));
export const isTaskOverdue = (t: any) =>
  !!t?.isOverdue || (!!t?.deadline && new Date(t.deadline).getTime() < Date.now() && isOpen(t));

/** Role-scoped dashboard stats. Query keys mirror `lib/hooks/dashboard` so the cache is shared. */
export function useRoleStats(role: string) {
  const isAdmin = role === 'admin';
  const scope = role === 'manager' ? 'manager' : role === 'hr' ? 'hr' : 'my';
  return useQuery({
    queryKey: isAdmin ? ['dashboard', 'stats', 'all'] : ['dashboard', scope, 'stats'],
    queryFn: () =>
      api.get(isAdmin ? '/dashboard/stats' : `/dashboard/${scope}-stats`, isAdmin ? { params: {} } : undefined).then((r) => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: visibleInterval,
  });
}

export function useWorkspaceTasks() {
  const query = useQuery({
    queryKey: ['overview-v2', 'tasks'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data).catch(() => null),
    staleTime: 30_000,
  });
  const tasks = useMemo(() => listOf(query.data, 'tasks'), [query.data]);
  return { ...query, tasks };
}

export function useWorkspaceProjects(limit = 12) {
  const query = useQuery({
    queryKey: ['overview-v2', 'projects', limit],
    queryFn: () => api.get('/projects', { params: { limit } }).then((r) => r.data).catch(() => null),
    staleTime: 60_000,
  });
  const projects = useMemo(() => listOf(query.data, 'projects'), [query.data]);
  return { ...query, projects };
}

/* ------------------------------------------------------------------ */
/* Cycle completion                                                     */
/* ------------------------------------------------------------------ */

export function useCycleCompletion(role: string) {
  const { data: stats } = useRoleStats(role);
  const { tasks } = useWorkspaceTasks();
  return useMemo(() => {
    let total = 0;
    let done = 0;
    const byStatus: Record<string, number> | undefined = stats?.tasks?.byStatus;
    if (byStatus && Object.keys(byStatus).length) {
      total = stats?.tasks?.total ?? Object.values(byStatus).reduce((a, b) => a + b, 0);
      done = DONE_STATUSES.reduce((a, s) => a + (byStatus[s] ?? 0), 0);
    } else if (tasks.length) {
      total = tasks.length;
      done = tasks.filter(isDone).length;
    } else if (stats?.tasks?.my) {
      const my: Record<string, number> = stats.tasks.my;
      total = Object.values(my).reduce((a, b) => a + b, 0);
      done = DONE_STATUSES.reduce((a, s) => a + (my[s] ?? 0), 0);
    }
    const pct = total ? Math.round((done / total) * 100) : 0;
    const inProgress = tasks.filter((t) => statusOf(t) === 'in_progress').length;
    const overdue = stats?.tasks?.overdue ?? tasks.filter(isTaskOverdue).length;
    const open = Math.max(0, total - done);
    return { pct, done, total, open, inProgress, overdue, onTrack: open === 0 || overdue / open < 0.25 };
  }, [stats, tasks]);
}

/* ------------------------------------------------------------------ */
/* Team members — deduplicated, clients excluded                        */
/* ------------------------------------------------------------------ */

export interface TeamMember {
  key: string;
  id?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  name: string;
  avatar?: string;
  /** Free-text gender from the employee profile, when set. */
  gender?: string;
}

const norm = (s?: string | null) => (s ?? '').trim().toLowerCase();

function toMember(u: any): TeamMember | null {
  if (!u) return null;
  const name = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.name || u.email;
  if (!name) return null;
  return {
    key: u.id || norm(u.email) || norm(name),
    id: u.id,
    email: u.email,
    firstName: u.firstName ?? name.split(' ')[0],
    lastName: u.lastName ?? name.split(' ').slice(1).join(' '),
    name,
    avatar: avatarSrc(u.avatar) ?? undefined,
    gender: u.employeeProfile?.gender ?? u.gender ?? undefined,
  };
}

function dedupe(list: (TeamMember | null)[]): TeamMember[] {
  const ids = new Set<string>();
  const emails = new Set<string>();
  const names = new Set<string>();
  const out: TeamMember[] = [];
  for (const m of list) {
    if (!m) continue;
    const e = norm(m.email);
    const n = norm(m.name);
    if ((m.id && ids.has(m.id)) || (e && emails.has(e)) || names.has(n)) continue;
    if (m.id) ids.add(m.id);
    if (e) emails.add(e);
    names.add(n);
    out.push(m);
  }
  return out;
}

const isClientUser = (u: any) =>
  [...(u?.roleNames ?? []), ...(u?.roles ?? []).map((r: any) => r?.role?.name ?? r?.name), u?.primaryRole]
    .some((r) => norm(r) === 'client');

/** Every assignee candidate on a task (multi-assignee + legacy single fields). */
export function taskAssignees(t: any): TeamMember[] {
  const raw: any[] = [];
  for (const a of t?.assignees ?? []) raw.push(a?.user ? { ...a.user, id: a.user.id ?? a.userId } : { id: a?.userId });
  if (t?.assignee) raw.push(t.assignee);
  if (t?.assigneeId || t?.assignedToId) raw.push({ id: t.assigneeId ?? t.assignedToId, name: t.assigneeName, email: t.assigneeEmail });
  else if (t?.assigneeName) raw.push({ name: t.assigneeName, email: t.assigneeEmail });
  return raw
    .map((u) => (u?.firstName || u?.lastName || u?.name || u?.email ? toMember(u) : u?.id ? { key: u.id, id: u.id, name: '' } : null))
    .filter(Boolean) as TeamMember[];
}

/** True when the task is assigned to `m`, matching by id, email or name. */
export function taskBelongsTo(t: any, m: TeamMember) {
  const e = norm(m.email);
  const n = norm(m.name);
  return taskAssignees(t).some(
    (a) => (m.id && a.id === m.id) || (e && norm(a.email) === e) || (n && a.name && norm(a.name) === n),
  );
}

export function useTeamMembers(role: string) {
  const canListUsers = role === 'admin' || role === 'manager' || role === 'hr';
  const { data } = useQuery({
    queryKey: ['overview-v2', 'users'],
    queryFn: () => api.get('/users', { params: { status: 'active' } }).then((r) => r.data).catch(() => null),
    staleTime: 60_000,
    retry: false,
    enabled: canListUsers,
  });
  const { tasks } = useWorkspaceTasks();
  return useMemo(() => {
    const users = listOf(data, 'users').filter(
      (u: any) => u && u.isActive !== false && !u.rejectedAt && !isClientUser(u),
    );
    const fromUsers = dedupe(users.map(toMember));
    if (fromUsers.length) return fromUsers;
    return dedupe(tasks.flatMap(taskAssignees).filter((m) => m.name));
  }, [data, tasks]);
}

/* ------------------------------------------------------------------ */
/* Trend                                                                */
/* ------------------------------------------------------------------ */

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 14-day created/completed series — server trend when available, else derived from the task list. */
export function useTaskTrend(role: string, days = 14): TrendPoint[] {
  const { data: stats } = useRoleStats(role);
  const { tasks } = useWorkspaceTasks();
  return useMemo(() => {
    if (Array.isArray(stats?.trend) && stats.trend.length) return stats.trend as TrendPoint[];
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));
    const series: TrendPoint[] = Array.from({ length: days }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { date: dayKey(d), created: 0, completed: 0 };
    });
    const index = new Map(series.map((p, i) => [p.date, i]));
    for (const t of tasks) {
      const c = t.createdAt ? index.get(dayKey(new Date(t.createdAt))) : undefined;
      if (c !== undefined) series[c].created++;
      const doneAt = t.completedAt ?? (isDone(t) ? t.updatedAt : null);
      const d = doneAt ? index.get(dayKey(new Date(doneAt))) : undefined;
      if (d !== undefined) series[d].completed++;
    }
    return series;
  }, [stats, tasks, days]);
}
