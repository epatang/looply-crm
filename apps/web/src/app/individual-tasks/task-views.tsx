'use client';

import Link from 'next/link';
import { Lock, MoreHorizontal, CalendarDays, User } from 'lucide-react';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { assigneeOf, isOverdueTask, isSelfTask, pctOf } from './utils';

export interface TaskActionVars {
  id: string;
  action: 'start' | 'complete' | 'retrieve' | 'status';
  status?: string;
}

export interface TaskViewCtx {
  viewerId?: string;
  myId?: string;
  userName: (id?: string | null) => string;
  act: (vars: TaskActionVars) => void;
  actionPending: boolean;
  onQuickUpdate: (t: any) => void;
}

function PrivateBadge({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border border-violet-200/80 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300', className)}>
      <Lock className="h-2.5 w-2.5" /> Private Task
    </span>
  );
}

function RevisionPill({ status }: { status: string }) {
  if (status === 'changes_requested') {
    return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">Changes Requested</span>;
  }
  if (['in_review', 'client_review', 'submitted'].includes(status)) {
    return <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-500/15 dark:text-violet-400">Revisions Required</span>;
  }
  return null;
}

function ApprovalCell({ t }: { t: any }) {
  if (t.requiresApproval) {
    return <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/30">Approval Req.</span>;
  }
  return <span className="text-[11px] text-slate-400 dark:text-zinc-500">—</span>;
}

function DueCell({ t }: { t: any }) {
  const overdue = isOverdueTask(t);
  return (
    <span className={cn('whitespace-nowrap text-[12px]', overdue ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-zinc-300')}>
      {t.deadline ? fmtDate(t.deadline) : '—'}
      {overdue && <span className="ml-1 text-[10px] font-bold uppercase">overdue</span>}
    </span>
  );
}

function ProgressCell({ t }: { t: any }) {
  const pct = pctOf(t);
  return (
    <div className="flex min-w-[110px] items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
        <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
      </div>
      <span className="text-[11px] font-bold tabular-nums text-slate-600 dark:text-zinc-300">{pct}%</span>
    </div>
  );
}

function AssigneeCell({ t, ctx }: { t: any; ctx: TaskViewCtx }) {
  const self = isSelfTask(t, ctx.viewerId);
  const owner = assigneeOf(t);
  const ownerName = owner ? fullName(owner) || owner.email : '—';
  return (
    <div className="flex items-center gap-2">
      {owner ? <UserAvatar user={owner} size="xs" /> : <User className="h-4 w-4 text-slate-300" />}
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold text-slate-700 dark:text-zinc-200">{self ? 'Self Task' : ownerName}</p>
        {!self && owner && <p className="truncate text-[10px] text-slate-400 dark:text-zinc-500">by {ctx.userName(t.createdById) || 'Admin'}</p>}
      </div>
    </div>
  );
}

export interface VisibleCols {
  approval: boolean;
  priority: boolean;
  progress: boolean;
}

const ALL_COLS: VisibleCols = { approval: true, priority: true, progress: true };

export function TaskTableView({ tasks, ctx, cols = ALL_COLS }: { tasks: any[]; ctx: TaskViewCtx; cols?: VisibleCols }) {
  return (
    <div className="hidden overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:block dark:border-zinc-800 dark:bg-zinc-900">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-slate-100 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:border-zinc-800 dark:text-zinc-500">
              <th className="px-4 py-3">Task</th>
              <th className="px-4 py-3">Assignee</th>
              <th className="px-4 py-3">Status</th>
              {cols.approval && <th className="px-4 py-3">Approval</th>}
              {cols.priority && <th className="px-4 py-3">Priority</th>}
              <th className="px-4 py-3">Due Date</th>
              {cols.progress && <th className="px-4 py-3">Progress</th>}
              <th className="w-12 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {tasks.map((t: any) => (
              <tr key={t.id} className="border-b border-slate-50 transition-colors last:border-0 hover:bg-slate-50/70 dark:border-zinc-800/60 dark:hover:bg-zinc-800/40">
                <td className="max-w-[280px] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PrivateBadge />
                    <RevisionPill status={t.status} />
                  </div>
                  <Link href={`/tasks/${t.id}`} className="mt-1.5 block">
                    <p className="truncate text-[13px] font-bold text-slate-900 hover:text-emerald-700 dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</p>
                  </Link>
                  <p className="mt-0.5 text-[10.5px] font-medium text-slate-400 dark:text-zinc-500">{t.taskNumber ?? '—'} · No Project (Private)</p>
                </td>
                <td className="px-4 py-3"><AssigneeCell t={t} ctx={ctx} /></td>
                <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                {cols.approval && <td className="px-4 py-3"><ApprovalCell t={t} /></td>}
                {cols.priority && <td className="px-4 py-3"><PriorityBadge priority={t.priority} /></td>}
                <td className="px-4 py-3"><DueCell t={t} /></td>
                {cols.progress && <td className="px-4 py-3"><ProgressCell t={t} /></td>}
                <td className="px-4 py-3">
                  <Link
                    href={`/tasks/${t.id}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    aria-label="Task actions"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MobileTaskCards({ tasks, ctx }: { tasks: any[]; ctx: TaskViewCtx }) {
  return (
    <div className="space-y-3 lg:hidden">
      {tasks.map((t: any) => {
        const pct = pctOf(t);
        const overdue = isOverdueTask(t);
        const owner = assigneeOf(t);
        return (
          <div key={t.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <PrivateBadge />
                <RevisionPill status={t.status} />
              </div>
              <StatusBadge status={t.status} />
            </div>
            <Link href={`/tasks/${t.id}`} className="mt-2 block">
              <p className="text-[14px] font-bold leading-snug text-slate-900 hover:text-emerald-700 dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</p>
            </Link>
            <p className="mt-0.5 text-[10.5px] font-medium text-slate-400 dark:text-zinc-500">{t.taskNumber ?? '—'} · No Project (Private)</p>
            <div className="mt-2.5 flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-zinc-400">
              <span className="flex min-w-0 items-center gap-1.5">
                {owner ? <UserAvatar user={owner} size="xs" /> : <User className="h-3.5 w-3.5 text-slate-400" />}
                <span className="truncate font-semibold text-slate-600 dark:text-zinc-300">{isSelfTask(t, ctx.viewerId) ? 'Self Task' : (fullName(owner) || owner?.email || '—')}</span>
              </span>
              <span className={cn('flex shrink-0 items-center gap-1', overdue && 'font-bold text-rose-600 dark:text-rose-400')}>
                <CalendarDays className="h-3 w-3" />
                {t.deadline ? fmtDate(t.deadline) : '—'}
              </span>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
              </div>
              <span className="text-[11px] font-bold tabular-nums text-slate-600 dark:text-zinc-300">{pct}%</span>
              <PriorityBadge priority={t.priority} className="hidden sm:inline-flex" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
