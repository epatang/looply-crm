'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  Bell, Check, ChevronDown, ChevronRight, Loader2, Lock, MoreHorizontal, Pencil, RotateCcw, Trash2, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { fullName } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { StatusBadgePopover } from '@/components/tasks/status-popover';
import { buildGroups, type ZGroup } from '@/components/zoho-task-grid';

const DONE = ['completed', 'approved'];
const isDone = (t: any) => DONE.includes(t.status);
const isManagerRole = (r?: string) => r === 'admin' || r === 'manager';

function pctOf(t: any): number {
  if (typeof t.progress === 'number') return Math.max(0, Math.min(100, Math.round(t.progress)));
  return DONE.includes(t.status) ? 100 : ['in_review', 'client_review'].includes(t.status) ? 80 : t.status === 'in_progress' ? 50 : 0;
}

function approvalInfo(t: any): { label: string; cls: string } {
  if (DONE.includes(t.status) || t.status === 'approved') return { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30' };
  if (['in_review', 'client_review'].includes(t.status)) return { label: 'Pending Review', cls: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30' };
  if (t.status === 'changes_requested') return { label: 'Changes Requested', cls: 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30' };
  if (t.requiresApproval || t.approverId) return { label: 'Not Submitted', cls: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700' };
  return { label: '—', cls: 'text-zinc-400 dark:text-zinc-500' };
}

const PRIORITY_STYLE: Record<string, { label: string; cls: string }> = {
  urgent: { label: 'Urgent', cls: 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900' },
  high: { label: 'High', cls: 'bg-orange-500 text-white' },
  medium: { label: 'Medium', cls: 'bg-amber-400 text-amber-950' },
  low: { label: 'Low', cls: 'bg-slate-200 text-slate-600 dark:bg-zinc-700 dark:text-zinc-300' },
};

const RECURRENCE_LABELS: Record<string, string> = {
  DAILY: 'Daily',
  WEEKDAYS: 'Weekdays',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
};

function dueParts(t: any): { date: string; sub: string; subCls: string } {
  if (!t.deadline) return { date: '—', sub: '', subCls: '' };
  const d = new Date(t.deadline);
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  if (isDone(t)) return { date, sub: '', subCls: '' };
  const diff = Math.ceil((d.getTime() - Date.now()) / 86400000);
  if (diff < 0) return { date, sub: `(${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'} overdue)`, subCls: 'text-rose-600 dark:text-rose-400 font-semibold' };
  if (diff === 0) return { date, sub: '(Due today)', subCls: 'text-amber-600 dark:text-amber-400 font-semibold' };
  return { date, sub: `(${diff} day${diff === 1 ? '' : 's'} to go)`, subCls: 'text-emerald-600 dark:text-emerald-400' };
}

function RowMenu({ task: t, canEdit, onEdit, onDelete, onRetrieve, onQuickUpdate }: {
  task: any; canEdit: boolean; onEdit?: (t: any) => void; onDelete?: (t: any) => void; onRetrieve?: (t: any) => void; onQuickUpdate?: (t: any) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Node;
      if (btnRef.current?.contains(el)) return;
      if ((el as HTMLElement).closest?.('[data-row-menu]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [open]);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: Math.min(Math.max(8, r.right - 176), Math.max(8, window.innerWidth - 184)) });
    }
    setOpen((o) => !o);
  };
  const item = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-600 transition hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800';

  return (
    <div className="relative">
      <button ref={btnRef} type="button" onClick={(e) => { e.stopPropagation(); toggle(); }} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200" aria-label="Task actions">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div data-row-menu className="fixed z-[9999] w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900" style={{ top: pos.top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
          {canEdit && onEdit && <button type="button" className={item} onClick={() => { setOpen(false); onEdit(t); }}><Pencil className="h-3.5 w-3.5" /> Edit</button>}
          {onQuickUpdate && t.status === 'changes_requested' && <button type="button" className={item} onClick={() => { setOpen(false); onQuickUpdate(t); }}><Bell className="h-3.5 w-3.5" /> Request Update / Add Feedback</button>}
          {isDone(t) && onRetrieve && <button type="button" className={item} onClick={() => { setOpen(false); onRetrieve(t); }}><RotateCcw className="h-3.5 w-3.5" /> Retrieve</button>}
          {onDelete && <button type="button" className={cn(item, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40')} onClick={() => { setOpen(false); onDelete(t); }}><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
          {!canEdit && !onDelete && !onRetrieve && !onQuickUpdate && <p className="px-3 py-2 text-xs text-slate-400">No actions</p>}
        </div>,
        document.body,
      )}
    </div>
  );
}

const thCls = 'sticky top-0 z-10 border-b border-[#0A7A55] border-r border-emerald-500/40 bg-[#0D9468] px-3.5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-white select-none last:border-r-0 dark:border-b dark:border-emerald-700 dark:bg-emerald-800 dark:border-r dark:border-emerald-600/50 whitespace-nowrap';
const tdCls = 'border-r border-slate-200 px-3.5 py-2.5 align-middle dark:border-slate-700/80 last:border-r-0';

export function CleanTaskTable({
  tasks, groupBy = 'tasklist', flat = true, users = [], canEdit,
  viewerRole, viewerId, onEdit, onDelete, onStatus, onRetrieve, onReview, onSubmitApproval, onBulkDelete, hideCols, onQuickUpdate, extraMeta,
}: {
  tasks: any[];
  groupBy?: string;
  flat?: boolean;
  users?: any[];
  canEdit: boolean;
  viewerRole?: string;
  viewerId?: string;
  onEdit?: (t: any) => void;
  onDelete?: (t: any) => void;
  onStatus?: (id: string, status: string) => void;
  onRetrieve?: (t: any) => void;
  onReview?: (id: string, action: 'approve' | 'changes', feedback?: string) => void;
  onSubmitApproval?: (ids: string[], routeTo: 'strategist' | 'admin') => void;
  onBulkDelete?: (ids: string[]) => void;
  hideCols?: Set<string>;
  /** Opens the quick-update drawer — offered on "..." menu + Changes Requested pill. */
  onQuickUpdate?: (t: any) => void;
  /** Optional extra chip rendered under the task title (e.g. "Assigned by …"). */
  extraMeta?: (t: any) => ReactNode;
}) {
  const isManagerViewer = isManagerRole(viewerRole);
  const hidden = (c: string) => !!hideCols?.has(c);
  const TOGGLEABLE_COLS = ['assignee', 'status', 'approval', 'priority', 'due', 'progress'] as const;
  const colSpan = 8 - TOGGLEABLE_COLS.filter(hidden).length;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const allIds = useMemo(() => tasks.map((t) => t.id), [tasks]);
  const allSelected = allIds.length > 0 && allIds.every((id) => sel.has(id));
  const toggleSel = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSel(allSelected ? new Set() : new Set(allIds));
  const clearSel = () => setSel(new Set());
  const runBulk = (fn: (id: string) => void) => {
    const ids = [...sel];
    if (!ids.length) return;
    setBusy(true);
    ids.forEach(fn);
    setSel(new Set());
    setTimeout(() => setBusy(false), 800);
  };

  const groups = useMemo<ZGroup[]>(() => {
    if (flat || groupBy === 'tasklist') return [{ key: '__flat', label: '', tasks } as ZGroup];
    return buildGroups(groupBy, tasks, users);
  }, [flat, groupBy, tasks, users]);
  const showGroupChrome = groups.length > 1;
  const isOpen = (k: string) => openGroups[k] ?? true;

  const circleFor = (t: any) => {
    const selected = sel.has(t.id);
    return (
      <button
        type="button"
        title={selected ? 'Deselect task' : 'Select task'}
        onClick={() => toggleSel(t.id)}
        className={cn('flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 transition', selected ? 'border-emerald-600 bg-emerald-600 text-white ring-2 ring-emerald-400/60' : 'border-slate-300 bg-transparent hover:border-emerald-500 dark:border-slate-600 dark:bg-transparent')}
      >
        {selected && <Check className="h-2.5 w-2.5" strokeWidth={3.5} />}
      </button>
    );
  };

  const renderRow = (t: any) => {
    const pct = pctOf(t);
    const due = dueParts(t);
    const appr = approvalInfo(t);
    const pri = PRIORITY_STYLE[t.priority] ?? PRIORITY_STYLE.medium;
    const assignees: any[] = t.assignees ?? [];
    const owner = assignees[0]?.user ?? assignees[0];
    return (
      <tr key={t.id} className={cn('group/row border-b border-slate-200 transition-colors hover:bg-emerald-50/40 dark:border-slate-700/80 dark:hover:bg-emerald-950/20', sel.has(t.id) ? '!bg-emerald-50/60 dark:!bg-emerald-950/30' : 'even:bg-slate-50/50 dark:even:bg-slate-800/25')}>
        <td className={cn(tdCls, 'w-[150px] min-w-[150px]')}>
          <div className="flex items-center gap-2">
            {circleFor(t)}
            <div className="min-w-0">
              <Link href={`/tasks/${t.id}`} className="block truncate text-[13px] font-semibold text-slate-900 hover:text-emerald-700 dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</Link>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                {t.isIndividual ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-px text-[10px] font-bold text-violet-600 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30"><Lock className="h-2.5 w-2.5" /> Private Task</span>
                ) : t.project?.name ? (
                  <span className="truncate text-[11px] text-slate-400 dark:text-zinc-500">{t.project.name}</span>
                ) : null}
                {t.isRecurring && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-50 px-1.5 py-px text-[10px] font-bold text-sky-600 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/30" title="Recurring task">
                    ↻ {RECURRENCE_LABELS[t.recurrenceRule] ?? 'Recurring'}
                  </span>
                )}
                {extraMeta?.(t)}
              </div>
            </div>
          </div>
        </td>
        {!hidden('assignee') && <td className={cn(tdCls, 'w-[150px] min-w-[150px]')}>
          {owner ? (
            <span className="flex items-center gap-1.5">
              <UserAvatar name={fullName(owner)} src={owner.avatar ?? owner.avatarUrl ?? owner.image ?? owner.profilePicture} className="h-6 w-6 text-[8px]" />
              <span className="min-w-0">
                <span className="block truncate text-[12px] font-medium text-slate-700 dark:text-zinc-200">{fullName(owner)}</span>
                {assignees.length > 1 && <span className="text-[10px] text-slate-400">+{assignees.length - 1}</span>}
              </span>
            </span>
          ) : <span className="text-xs text-zinc-400 dark:text-zinc-500">Unassigned</span>}
        </td>}
        {!hidden('status') && <td className={cn(tdCls, 'w-[130px] min-w-[130px]')}>
          <StatusBadgePopover task={t} isManagerViewer={isManagerViewer} viewerRole={viewerRole} viewerId={viewerId} onStatus={onStatus} onReview={onReview} />
        </td>}
        {!hidden('approval') && <td className={cn(tdCls, 'w-[130px] min-w-[130px]')}>
          {onQuickUpdate && t.status === 'changes_requested' ? (
            <button
              type="button"
              onClick={() => onQuickUpdate(t)}
              title="Request update / add feedback"
              className={cn('inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset transition hover:brightness-95', appr.cls)}
            >
              {appr.label}
            </button>
          ) : (
            <span className={cn('inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset', appr.cls)}>{appr.label}</span>
          )}
        </td>}
        {!hidden('priority') && <td className={cn(tdCls, 'w-[100px] min-w-[100px]')}>
          <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-bold', pri.cls)}>
            <span className="flex items-end gap-px"><span className="h-1.5 w-0.5 rounded bg-current" /><span className="h-2.5 w-0.5 rounded bg-current" /><span className="h-3.5 w-0.5 rounded bg-current" /></span>
            {pri.label}
          </span>
        </td>}
        {!hidden('due') && <td className={cn(tdCls, 'w-[130px] min-w-[130px] whitespace-nowrap')}>
          <span className="text-[12px] font-medium text-slate-600 dark:text-zinc-300">{due.date}</span>
          {due.sub && <span className={cn('block text-[10px]', due.subCls)}>{due.sub}</span>}
        </td>}
        {!hidden('progress') && <td className={cn(tdCls, 'w-[130px] min-w-[130px]')}>
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-700">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
            </div>
            <span className="text-[11px] font-bold tabular-nums text-slate-600 dark:text-zinc-300">{pct}%</span>
          </div>
        </td>}
        <td className={cn(tdCls, 'w-[44px] min-w-[44px] text-right')}>
          <RowMenu task={t} canEdit={canEdit} onEdit={onEdit} onDelete={onDelete} onRetrieve={onRetrieve} onQuickUpdate={onQuickUpdate} />
        </td>
      </tr>
    );
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs dark:border-slate-700 dark:bg-slate-900">
      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-emerald-200 bg-emerald-50/70 px-3 py-2 dark:border-emerald-500/25 dark:bg-emerald-500/10">
          <span className="flex items-center gap-1.5 text-[11px] font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {sel.size} Selected
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <button type="button" disabled={busy || !onStatus} onClick={() => runBulk((id) => onStatus?.(id, 'completed'))} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50">
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Complete
            </button>
            <button type="button" disabled={busy || !onStatus} onClick={() => runBulk((id) => onStatus?.(id, 'changes_requested'))} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-400 dark:hover:bg-rose-950/50">
              <X className="h-3 w-3" /> Reject
            </button>
            {onBulkDelete && (
              <button type="button" disabled={busy} onClick={() => { const ids = [...sel]; setSel(new Set()); onBulkDelete(ids); }} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/30">
                <Trash2 className="h-3 w-3" /> Delete
              </button>
            )}
            <button type="button" onClick={clearSel} className="p-1 text-slate-400 transition hover:text-slate-600 dark:hover:text-zinc-200" aria-label="Clear selection"><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-[12px]">
          <thead>
            <tr>
              <th className={cn(thCls, 'w-[150px] min-w-[150px]')}>
                <span className="flex items-center gap-1.5">
                  <button
                    type="button"
                    title={allSelected ? 'Deselect all' : 'Select all'}
                    onClick={toggleAll}
                    className={cn('flex h-[15px] w-[15px] items-center justify-center rounded-full border-2 transition', allSelected ? 'border-white bg-white text-emerald-700' : 'border-white/80 bg-transparent text-white hover:border-white')}
                  >
                    {allSelected && <Check className="h-2 w-2" strokeWidth={4} />}
                  </button>
                  Task <ChevronDown className="h-3 w-3 rotate-180" />
                </span>
              </th>
              {!hidden('assignee') && <th className={cn(thCls, 'w-[150px] min-w-[150px]')}>Assignee</th>}
              {!hidden('status') && <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Status</th>}
              {!hidden('approval') && <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Approval</th>}
              {!hidden('priority') && <th className={cn(thCls, 'w-[100px] min-w-[100px]')}>Priority</th>}
              {!hidden('due') && <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Due Date</th>}
              {!hidden('progress') && <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Progress</th>}
              <th className={cn(thCls, 'w-[44px] min-w-[44px]')}></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const open = isOpen(g.key);
              return (
                <Fragment key={g.key}>
                  {showGroupChrome && (
                    <tr className="bg-slate-50/80 dark:bg-slate-900/60">
                      <td className={tdCls} colSpan={colSpan}>
                        <button type="button" onClick={() => setOpenGroups((m) => ({ ...m, [g.key]: !open }))} className="flex items-center gap-1.5 text-[12px] font-extrabold text-slate-800 hover:text-emerald-700 dark:text-zinc-100">
                          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          {g.label} <span className="font-semibold text-slate-500 dark:text-zinc-400">({g.tasks.length})</span>
                        </button>
                      </td>
                    </tr>
                  )}
                  {(!showGroupChrome || open) && g.tasks.map(renderRow)}
                </Fragment>
              );
            })}
            {tasks.length === 0 && (
              <tr><td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-slate-400 dark:text-zinc-500">No tasks match the current filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
