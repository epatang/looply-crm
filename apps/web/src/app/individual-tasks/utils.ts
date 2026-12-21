export const DONE = ['completed', 'approved'];
export const PENDING = ['in_review', 'changes_requested', 'client_review', 'submitted'];

export function pctOf(t: any): number {
  if (DONE.includes(t.status)) return 100;
  if (PENDING.includes(t.status)) return 80;
  if (t.status === 'in_progress') return 50;
  return 0;
}

export function isDone(t: any) {
  return DONE.includes(t.status);
}

export function isOverdueTask(t: any, now = Date.now()) {
  if (isDone(t) || !t.deadline) return false;
  return new Date(t.deadline).getTime() < now;
}

export function isDueToday(t: any, now = new Date()) {
  if (isDone(t) || !t.deadline) return false;
  const d = new Date(t.deadline);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export function isSelfTask(t: any, myId?: string) {
  const assignee = (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === myId);
  const creator = t.createdById === myId;
  return !!t.isSelfTask || (creator && assignee);
}

export function isAssignee(t: any, uid?: string) {
  return (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === uid);
}

export function assigneeOf(t: any) {
  return (t.assignees ?? [])[0]?.user ?? (t.assignees ?? [])[0];
}

export function createdAtOf(t: any): number {
  const raw = t.createdAt ?? t.created_at ?? t.updatedAt ?? t.updated_at;
  const ts = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(ts) ? ts : 0;
}

export interface TaskKpi {
  total: number;
  todo: number;
  inProgress: number;
  pending: number;
  overdue: number;
  completed: number;
}

export function taskKpi(tasks: any[]): TaskKpi {
  const c: TaskKpi = { total: tasks.length, todo: 0, inProgress: 0, pending: 0, overdue: 0, completed: 0 };
  const now = Date.now();
  for (const t of tasks) {
    if (isDone(t)) c.completed++;
    else if (isOverdueTask(t, now)) c.overdue++;
    else if (t.status === 'in_progress') c.inProgress++;
    else if (PENDING.includes(t.status)) c.pending++;
    else c.todo++;
  }
  return c;
}
