'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { X, Calendar, Users, TrendingUp, UserPlus, Wand2, Check, Sparkles, Video } from 'lucide-react';
import { fullName, initials, fmtDate } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { createMeetingRoom } from '@/lib/meet';
import { SlimProgressBar } from './team-progress-overview';
import { TaskProgressBar } from './task-progress-bar';
import { TaskProgressOverview } from './task-progress-overview';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';

const STATUS_OPTIONS = [
  { value: 'todo', label: 'Not Started' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'in_review', label: 'Internal Review' },
  { value: 'completed', label: 'Completed' },
];

function taskProgress(status?: string | null): number {
  switch (status) {
    case 'completed':
    case 'approved':
      return 100;
    case 'in_review':
      return 80;
    case 'in_progress':
    case 'changes_requested':
      return 50;
    default:
      return 0;
  }
}

/** Slide-over project detail view: live progress, team, and every project task with inline controls. */
export function ProjectDetailDrawer({
  project,
  tasks,
  assignableUsers,
  canManage,
  onClose,
  onChanged,
}: {
  project: any;
  tasks: any[];
  assignableUsers: any[];
  canManage: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user } = useAuth();
  const [meetStarting, setMeetStarting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [assignMenu, setAssignMenu] = useState<{ taskId: string; top: number; left: number } | null>(null);
  const [assignOverride, setAssignOverride] = useState<Record<string, string[]>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Drop optimistic overrides once fresh task data arrives
  useEffect(() => setAssignOverride({}), [tasks]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['projects'] });
    onChanged?.();
  };

  const unassigned = tasks.filter((t) => !(t.assignees?.length)).length;

  const stats = useMemo(() => {
    const active = tasks.filter((t) => !['completed', 'approved', 'cancelled'].includes(t.status));
    const weighted = tasks.reduce((s, t) => s + taskProgress(t.status), 0);
    const done = tasks.filter((t) => ['completed', 'approved'].includes(t.status)).length;
    return {
      pct: tasks.length ? Math.round(weighted / tasks.length) : 0,
      done,
      total: tasks.length,
      active: active.length,
    };
  }, [tasks]);

  const memberIds = new Set((project.members ?? []).map((m: any) => m.userId ?? m.user?.id));
  const addCandidates = assignableUsers.filter((u) => u.isActive !== false && !memberIds.has(u.id));

  const autoAssign = useMutation({
    mutationFn: () => api.post(`/projects/${project.id}/auto-assign`).then((r) => r.data),
    onSuccess: refresh,
    onError: (e: any) => setError(e.response?.data?.message || 'Auto-assign failed'),
  });

  const smartAssign = useMutation({
    mutationFn: () => api.post(`/projects/${project.id}/smart-assign`).then((r) => r.data),
    onSuccess: (data: any) => {
      const roles = data?.byRole ? `: ${Object.entries(data.byRole).map(([r, n]) => `${r} ×${n}`).join(', ')}` : '';
      setNotice(`${data?.assigned ?? 0} tasks auto-assigned by role${roles}`);
      setError('');
      refresh();
    },
    onError: (e: any) => setError(e.response?.data?.message || 'Smart auto-assign failed'),
  });

  const addMember = useMutation({
    mutationFn: (userId: string) => api.post(`/projects/${project.id}/members`, { userId }).then((r) => r.data),
    onSuccess: () => { refresh(); setAddOpen(false); },
    onError: (e: any) => setError(e.response?.data?.message || 'Could not add member'),
  });

  const setStatus = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: string }) =>
      api.post(`/tasks/${taskId}/status`, { status }).then((r) => r.data),
    onSuccess: refresh,
    onError: (e: any) => setError(e.response?.data?.message || 'Status update failed'),
  });

  const setAssignee = useMutation({
    mutationFn: ({ taskId, userIds }: { taskId: string; userIds: string[] }) =>
      api.put(`/tasks/${taskId}`, { assigneeIds: userIds }).then((r) => r.data),
    onSuccess: (_d, vars) => {
      refresh();
      setAssignMenu((m) => (m?.taskId === vars.taskId ? null : m));
    },
    onError: (e: any) => setError(e.response?.data?.message || 'Assignee update failed'),
  });

  // Current assignee ids for a task: optimistic override → API fields
  const assigneeIdsOf = (t: any): string[] => {
    if (assignOverride[t.id]) return assignOverride[t.id];
    const fromList = (t.assignees ?? []).map((a: any) => a.userId ?? a.user?.id).filter(Boolean);
    if (fromList.length) return fromList;
    if (Array.isArray(t.assigneeIds) && t.assigneeIds.length) return t.assigneeIds;
    return t.assignedTo ? [t.assignedTo] : [];
  };

  const toggleAssignee = (t: any, userId: string) => {
    const ids = assigneeIdsOf(t);
    const next = ids.includes(userId) ? ids.filter((x) => x !== userId) : [...ids, userId];
    setAssignOverride((o) => ({ ...o, [t.id]: next }));
    setAssignee.mutate({ taskId: t.id, userIds: next });
  };

  const members = project.members ?? [];

  const startClientMeeting = async () => {
    setMeetStarting(true);
    try {
      const id = await createMeetingRoom({
        title: `${project.name} — Client Meeting`,
        projectId: project.id,
        projectName: project.name,
        clientId: project.client?.id,
        clientName: project.client?.name,
        hostName: user ? fullName(user) || user.email : 'Host',
      });
      router.push(`/meet/${id}`);
    } catch {
      setMeetStarting(false);
      setError('Could not start meeting — please try again.');
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10 animate-fade-in" onClick={onClose}>
      <div
        className="flex h-[85vh] w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl md:h-[72vh] md:w-[70vw] md:max-w-5xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mx-auto w-full max-w-6xl border-b border-gray-100 px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="mb-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 transition hover:bg-emerald-50 dark:bg-emerald-500/10"
          >
            ← Back to Projects
          </button>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold text-gray-900 dark:text-zinc-100">{project.name}</h2>
                <StatusBadge status={project.status} />
                <PriorityBadge priority={project.priority} />
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400">
                <Calendar className="h-3.5 w-3.5" />
                {project.deadline ? `Deadline ${fmtDate(project.deadline)}` : 'No deadline'}
                {project.projectType === 'recurring' && ` · Cycle ${project.currentCycle ?? 1}`}
              </p>
            </div>
            <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-3">
            <SlimProgressBar percent={stats.pct} done={stats.done} total={stats.total} />
          </div>

          {/* Team row + controls */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="flex -space-x-2">
              {members.slice(0, 6).map((m: any) => {
                const u = m.user ?? m;
                return (
                  <span
                    key={u.id}
                    title={fullName(u)}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[9px] font-bold text-emerald-700 dark:text-emerald-400 ring-2 ring-white"
                  >
                    {initials(u.firstName, u.lastName)}
                  </span>
                );
              })}
            </div>
            <span className="text-xs font-medium text-gray-500 dark:text-zinc-400">{members.length} member{members.length === 1 ? '' : 's'}</span>
            <button
              type="button"
              disabled={meetStarting}
              onClick={() => void startClientMeeting()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-emerald-500 to-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:from-emerald-600 hover:to-emerald-700 disabled:opacity-50"
            >
              <Video className="h-3.5 w-3.5" /> {meetStarting ? 'Starting…' : 'Start Client Meeting'}
            </button>
            {canManage && (
              <div className="relative ml-auto flex items-center gap-1.5">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setAddOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2 py-1 text-[11px] font-semibold text-gray-600 dark:text-zinc-400 hover:border-emerald-300 dark:border-emerald-500/30 hover:text-emerald-700 dark:text-emerald-400"
                  >
                    <UserPlus className="h-3 w-3" /> Add
                  </button>
                  {addOpen && (
                    <div className="absolute right-0 top-8 z-10 max-h-56 w-56 overflow-y-auto rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] shadow-xl">
                      {addCandidates.length === 0 && <p className="px-3 py-2 text-[11px] text-gray-400 dark:text-zinc-500">Everyone is already on this project</p>}
                      {addCandidates.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          disabled={addMember.isPending}
                          onClick={() => addMember.mutate(u.id)}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] font-medium text-gray-700 dark:text-zinc-300 hover:bg-emerald-50 dark:bg-emerald-500/10"
                        >
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[8px] font-bold text-emerald-700 dark:text-emerald-400">
                            {initials(u.firstName, u.lastName)}
                          </span>
                          {fullName(u)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={smartAssign.isPending}
                  onClick={() => smartAssign.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Sparkles className="h-3 w-3" /> {smartAssign.isPending ? 'Assigning…' : 'Smart Auto-Assign by Role'}
                </button>
                {unassigned > 0 && (
                  <button
                    type="button"
                    disabled={autoAssign.isPending}
                    onClick={() => autoAssign.mutate()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Wand2 className="h-3 w-3" /> Auto-Assign ({unassigned})
                  </button>
                )}
              </div>
            )}
          </div>
          {error && <p className="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">{error}</p>}
          {notice && <p className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">{notice}</p>}
        </div>

        {/* Task list */}
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col overflow-y-auto px-5 py-4 sm:px-6">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-zinc-500">
              Project Tasks · {stats.active} active · {stats.done} done
            </p>
          </div>
          {tasks.length > 0 && <div className="mb-3"><TaskProgressOverview tasks={tasks} compact /></div>}
          {tasks.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-400 dark:text-zinc-500">No tasks generated for this project yet</p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
              {tasks.map((t: any) => {
                const pct = taskProgress(t.status);
                return (
                  <Card key={t.id} className="card-premium">
                    <CardContent className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-gray-900 dark:text-zinc-100">{t.title}</p>
                          <p className="mt-0.5 text-[10px] text-gray-400 dark:text-zinc-500">
                            {t.taskNumber ?? ''}{t.dayOffset ? ` · Day ${t.dayOffset}` : ''}{t.deadline ? ` · ${fmtDate(t.deadline)}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{pct}%</span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {/* Status dropdown */}
                        {canManage ? (
                          <select
                            value={['todo', 'in_progress', 'in_review', 'completed'].includes(t.status) ? t.status : 'todo'}
                            disabled={setStatus.isPending}
                            onChange={(e) => setStatus.mutate({ taskId: t.id, status: e.target.value })}
                            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2 py-1 text-[11px] font-medium text-gray-700 dark:text-zinc-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                          >
                            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            {!['todo', 'in_progress', 'in_review', 'completed'].includes(t.status) && (
                              <option value={t.status}>{t.status.replace(/_/g, ' ')}</option>
                            )}
                          </select>
                        ) : (
                          <StatusBadge status={t.status} />
                        )}
                        {/* Interactive "Assigned To" pill — avatar + name • role; opens portal dropdown */}
                        {(() => {
                          const ids = assigneeIdsOf(t);
                          const users = ids
                            .map((id) =>
                              (t.assignees ?? []).find((a: any) => (a.userId ?? a.user?.id) === id)?.user ??
                              assignableUsers.find((x) => x.id === id),
                            )
                            .filter(Boolean);
                          const displayUser = users[0] as any;
                          const extra = Math.max(0, users.length - 1);
                          const role = displayUser
                            ? displayUser.employeeProfile?.designation ?? displayUser.roles?.[0]?.role?.name ?? displayUser.roleNames?.[0]
                            : null;
                          return (
                            <button
                              type="button"
                              disabled={!canManage || setAssignee.isPending}
                              onClick={(e) => {
                                if (!canManage) return;
                                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                setAssignMenu({
                                  taskId: t.id,
                                  top: Math.min(rect.bottom + 4, window.innerHeight - 292),
                                  left: Math.max(8, Math.min(rect.left, window.innerWidth - 296)),
                                });
                              }}
                              title={displayUser ? `${fullName(displayUser)}${role ? ` • ${role}` : ''}` : 'Unassigned — click to assign'}
                              className={`inline-flex max-w-[210px] items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-semibold ring-1 transition ${
                                displayUser
                                  ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/15'
                                  : 'bg-slate-100 text-slate-500 ring-slate-200 hover:bg-slate-200/70'
                              } ${canManage ? 'cursor-pointer' : 'cursor-default'}`}
                            >
                              {displayUser ? (
                                <>
                                  <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-emerald-200/70 text-[8px] font-bold">
                                    {initials(displayUser.firstName, displayUser.lastName)}
                                  </span>
                                  <span className="truncate">
                                    {fullName(displayUser)}{role ? ` · ${role}` : ''}{extra > 0 ? ` +${extra}` : ''}
                                  </span>
                                </>
                              ) : (
                                <span className="truncate">{canManage ? '+ Assign' : 'Unassigned'}</span>
                              )}
                            </button>
                          );
                        })()}
                      </div>
                      <div className="mt-2">
                        <TaskProgressBar status={t.status} progress={taskProgress(t.status)} creativeStage={t.creativeStage} compact />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Assignee popover — rendered in a portal so it is never clipped by cards */}
      {assignMenu && canManage && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={() => setAssignMenu(null)} />
          {(() => {
            const menuTask = tasks.find((x: any) => x.id === assignMenu.taskId);
            if (!menuTask) return null;
            const currentIds = assigneeIdsOf(menuTask);
            return (
              <div
                className="fixed z-[9999] w-[280px] max-h-[280px] min-w-[260px] overflow-y-auto rounded-xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl"
                style={{ top: assignMenu.top, left: assignMenu.left }}
              >
                <button
                  type="button"
                  onClick={() => { setAssignOverride((o) => ({ ...o, [menuTask.id]: [] })); setAssignee.mutate({ taskId: menuTask.id, userIds: [] }); }}
                  className="flex w-full items-center gap-2 border-b border-slate-100 dark:border-zinc-800 px-3 py-2.5 text-left text-[12px] font-semibold text-slate-500 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                >
                  Unassigned
                </button>
                {assignableUsers.filter((u) => u.isActive !== false).map((u) => {
                  const checked = currentIds.includes(u.id);
                  const r = u.employeeProfile?.designation ?? u.roles?.[0]?.role?.name ?? u.roleNames?.[0];
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={setAssignee.isPending}
                      onClick={() => toggleAssignee(menuTask, u.id)}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] font-medium text-gray-700 dark:text-zinc-300 transition hover:bg-emerald-50 dark:bg-emerald-500/10 ${checked ? 'bg-emerald-50/60 dark:bg-emerald-500/10/60' : ''}`}
                    >
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-300 bg-white dark:bg-[#111113]'}`}>
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[8px] font-bold text-emerald-700 dark:text-emerald-400">
                        {initials(u.firstName, u.lastName)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{fullName(u)}</span>
                        {r && <span className="block truncate text-[10px] font-normal text-gray-400 dark:text-zinc-500">{r}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </>,
        document.body,
      )}
    </div>,
    document.body,
  );
}
