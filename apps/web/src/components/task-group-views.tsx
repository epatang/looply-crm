'use client';

import { memo, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, Pencil, User, FolderKanban, UserCheck, Briefcase, AlertTriangle } from 'lucide-react';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { TaskProgressBar } from '@/components/task-progress-bar';
import { fmtDate, fullName, initials, isOverdue } from '@/lib/format';
import { cn } from '@/lib/utils';

const DONE = ['completed', 'approved'];
const REVIEW = ['in_review', 'client_review'];

const STATUS_OPTIONS = [
  { value: 'todo', label: 'Not Started' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'in_review', label: 'Internal Review' },
  { value: 'changes_requested', label: 'Revisions Required' },
  { value: 'client_review', label: 'Awaiting Client Approval' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

function pctOf(t: any): number {
  if (typeof t.progress === 'number') return Math.max(0, Math.min(100, t.progress));
  return DONE.includes(t.status) ? 100 : REVIEW.includes(t.status) ? 80 : t.status === 'in_progress' ? 50 : 0;
}
const isDone = (t: any) => DONE.includes(t.status);
const isOverdueT = (t: any) => !isDone(t) && t.deadline && new Date(t.deadline).getTime() < Date.now();

function roleNamesOf(u: any): string[] {
  const raw = u?.roles ?? u?.roleNames;
  if (Array.isArray(raw)) {
    return raw.map((r: any) => (typeof r === 'string' ? r : r?.role?.name ?? r?.name ?? '')).filter(Boolean);
  }
  return u?.role ? [u.role] : [];
}
const hasRole = (u: any, re: RegExp) => roleNamesOf(u).some((r) => re.test(r)) || re.test(u?.primaryRole ?? '');

interface Group {
  key: string;
  label: string;
  sub?: string;
  user?: any;
  tasks: any[];
}

function groupTasks(mode: string, tasks: any[], users: any[]): Group[] {
  const map = new Map<string, Group>();
  const ensure = (key: string, label: string, sub?: string, user?: any) => {
    if (!map.has(key)) map.set(key, { key, label, sub, user, tasks: [] });
    return map.get(key)!;
  };

  if (mode === 'employee') {
    for (const t of tasks) {
      const assignees = t.assignees ?? [];
      if (!assignees.length) { ensure('__none', 'Unassigned').tasks.push(t); continue; }
      for (const a of assignees) {
        const u = a.user ?? a;
        const id = u?.id ?? a.userId ?? 'unknown';
        ensure(id, fullName(u) || 'Unknown', roleNamesOf(u)[0] ?? u?.primaryRole ?? 'Employee', u).tasks.push(t);
      }
    }
  } else if (mode === 'project') {
    for (const t of tasks) {
      const pid = t.projectId ?? t.project?.id ?? '__none';
      const g = ensure(pid, t.project?.name ?? 'No project', t.project?.client?.name ? `Client: ${t.project.client.name}` : undefined);
      g.tasks.push(t);
    }
  } else if (mode === 'strategist') {
    const userById = new Map((users ?? []).map((u: any) => [u.id, u]));
    for (const t of tasks) {
      const stratAssignees = (t.assignees ?? []).filter((a: any) => hasRole(a.user ?? userById.get(a.userId), /strateg/i));
      if (stratAssignees.length) {
        for (const a of stratAssignees) {
          const u = a.user ?? userById.get(a.userId);
          ensure(u?.id ?? a.userId, fullName(u) || 'Strategist', 'Strategist', u).tasks.push(t);
        }
      } else if (REVIEW.includes(t.status)) {
        ensure('__queue', 'Review Queue', 'Pending strategist review').tasks.push(t);
      } else {
        ensure('__other', 'Other Tasks').tasks.push(t);
      }
    }
  } else if (mode === 'manager') {
    const userById = new Map((users ?? []).map((u: any) => [u.id, u]));
    for (const t of tasks) {
      const mid = t.project?.managerId ?? t.project?.leadId;
      const mu = mid ? userById.get(mid) : null;
      const label = mu ? fullName(mu) : t.project?.manager?.name ?? (mid ? 'Project Manager' : 'No manager');
      ensure(mid ?? '__none', label, t.project?.name ? `Manages: ${t.project.name}` : 'Unassigned projects').tasks.push(t);
    }
  }
  return [...map.values()].sort((a, b) => b.tasks.length - a.tasks.length);
}

const MODE_META: Record<string, { label: string; icon: any; color: string }> = {
  employee: { label: 'Employee', icon: User, color: 'bg-sky-500' },
  project: { label: 'Project', icon: FolderKanban, color: 'bg-emerald-500' },
  strategist: { label: 'Strategist', icon: UserCheck, color: 'bg-emerald-500' },
  manager: { label: 'Manager', icon: Briefcase, color: 'bg-amber-500' },
};

function GroupCard({
  g, mode, open, onToggle, onFocus, focused, onStatus, onEdit, canEdit,
}: {
  g: Group; mode: string; open: boolean; onToggle: () => void;
  onFocus: () => void; focused: boolean;
  onStatus?: (id: string, status: string) => void; onEdit?: (t: any) => void; canEdit: boolean;
}) {
  const total = g.tasks.length;
  const done = g.tasks.filter(isDone).length;
  const overdue = g.tasks.filter(isOverdueT).length;
  const review = g.tasks.filter((t) => REVIEW.includes(t.status)).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const avg = total ? Math.round(g.tasks.reduce((s, t) => s + pctOf(t), 0) / total) : 0;
  const meta = MODE_META[mode];
  const Icon = meta.icon;

  return (
    <div className={cn('overflow-hidden rounded-2xl border bg-white dark:bg-[#111113] shadow-sm transition', focused ? 'border-emerald-400 ring-2 ring-emerald-200' : 'border-slate-200')}>
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50/70 dark:hover:bg-zinc-800/50">
        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm', meta.color)}>
          {g.user ? <span className="text-[11px] font-extrabold">{initials(g.user.firstName, g.user.lastName)}</span> : <Icon className="h-4.5 w-4.5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[13px] font-bold text-slate-800 dark:text-white">{g.label}</span>
            {focused && <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/15 px-1.5 py-px text-[8px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400">Analyzing</span>}
          </span>
          <span className="block truncate text-[10.5px] text-slate-400">{g.sub ?? meta.label}{review ? ` · ${review} in review` : ''}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-right">
          <span className="hidden sm:block">
            <span className="block text-[13px] font-extrabold tabular-nums text-slate-800 dark:text-zinc-100">{pct}%</span>
            <span className="block text-[8.5px] font-bold uppercase text-slate-400">done</span>
          </span>
          <span className="hidden md:block">
            <span className={cn('block text-[13px] font-extrabold tabular-nums', overdue ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-zinc-100')}>{overdue}</span>
            <span className="block text-[8.5px] font-bold uppercase text-slate-400">overdue</span>
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-slate-600 dark:text-zinc-300">{total}</span>
          <ChevronDown className={cn('h-4 w-4 text-slate-400 transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {/* workload bar */}
      <div className="mx-4 mb-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <motion.div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-400" initial={{ width: 0 }} animate={{ width: `${avg}%` }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }} />
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden border-t border-slate-100">
            <div className="max-h-72 divide-y divide-slate-50 overflow-y-auto">
              {g.tasks.map((t) => (
                <div key={t.id} className="flex items-center gap-2.5 px-4 py-2.5 hover:bg-slate-50/60 dark:hover:bg-zinc-800/40">
                  <div className="min-w-0 flex-1">
                    <Link href={`/tasks/${t.id}`} className="block truncate text-[12px] font-semibold text-slate-800 hover:text-emerald-700 dark:text-emerald-400">{t.title}</Link>
                    <p className="truncate text-[10px] text-slate-400">{t.taskNumber} · {fmtDate(t.deadline)}{t.project?.name && mode !== 'project' ? ` · ${t.project.name}` : ''}</p>
                  </div>
                  {onStatus && (
                    <select
                      value={t.status}
                      onChange={(e) => onStatus(t.id, e.target.value)}
                      className="h-7 rounded-lg border border-slate-200 bg-white dark:bg-[#111113] px-1.5 text-[10px] font-semibold text-slate-600 outline-none focus:border-emerald-400"
                    >
                      {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  )}
                  <PriorityBadge priority={t.priority} />
                  <span className="hidden w-20 shrink-0 sm:block"><TaskProgressBar status={t.status} progress={t.progress} creativeStage={t.creativeStage} compact /></span>
                  {canEdit && onEdit && (
                    <button onClick={() => onEdit(t)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                  )}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {overdue > 0 && (
        <div className="flex items-center gap-1.5 border-t border-rose-100 bg-rose-50/50 dark:bg-rose-500/10/50 px-4 py-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
          <AlertTriangle className="h-3 w-3" /> {overdue} overdue task{overdue === 1 ? '' : 's'}
        </div>
      )}
    </div>
  );
}

function TaskGroupViewsImpl({
  mode, tasks, users, onEdit, onStatus, focusKey, onFocus, canEdit,
}: {
  mode: string;
  tasks: any[];
  users?: any[];
  onEdit?: (t: any) => void;
  onStatus?: (id: string, status: string) => void;
  focusKey?: string | null;
  onFocus?: (key: string | null, label?: string, groupTasks?: any[]) => void;
  canEdit: boolean;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const groups = useMemo(() => groupTasks(mode, tasks, users ?? []), [mode, tasks, users]);

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <GroupCard
          key={g.key}
          g={g}
          mode={mode}
          canEdit={canEdit}
          open={openKey === g.key}
          focused={focusKey === `${mode}:${g.key}`}
          onToggle={() => setOpenKey((k) => (k === g.key ? null : g.key))}
          onFocus={() => onFocus?.(focusKey === `${mode}:${g.key}` ? null : `${mode}:${g.key}`, g.label, g.tasks)}
          onStatus={onStatus}
          onEdit={onEdit}
        />
      ))}
      {!groups.length && <p className="col-span-full py-12 text-center text-sm text-slate-400">No tasks in this view</p>}
    </div>
  );
}

export const TaskGroupViews = memo(TaskGroupViewsImpl);
