'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  Check, ChevronDown, ChevronRight, Loader2, Lock, MoreHorizontal, Pencil, RotateCcw, ShieldCheck, Trash2, UserCheck, X,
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

function RowMenu({ task: t, canEdit, onEdit, onDelete, onRetrieve }: {
  task: any; canEdit: boolean; onEdit?: (t: any) => void; onDelete?: (t: any) => void; onRetrieve?: (t: any) => void;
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
          {isDone(t) && onRetrieve && <button type="button" className={item} onClick={() => { setOpen(false); onRetrieve(t); }}><RotateCcw className="h-3.5 w-3.5" /> Retrieve</button>}
          {onDelete && <button type="button" className={cn(item, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40')} onClick={() => { setOpen(false); onDelete(t); }}><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
          {!canEdit && !onDelete && !onRetrieve && <p className="px-3 py-2 text-xs text-slate-400">No actions</p>}
        </div>,
        document.body,
      )}
    </div>
  );
}

const thCls = 'border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap dark:border-slate-800 dark:bg-slate-900/60 dark:text-zinc-400';
const tdCls = 'border-b border-slate-100 px-3 py-2.5 align-middle dark:border-slate-800/70';

export function CleanTaskTable({
  tasks, groupBy = 'tasklist', flat = true, users = [], canEdit,
  viewerRole, viewerId, onEdit, onDelete, onStatus, onRetrieve, onReview, onSubmitApproval, hideCols,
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
  hideCols?: Set<string>;
}) {
  const isManagerViewer = isManagerRole(viewerRole);
  const isStrategistViewer = viewerRole === 'strategist';
  const hidden = (c: string) => !!hideCols?.has(c);
  const colSpan = 8 - (['assignee', 'approval', 'priority', 'progress'] as const).filter(hidden).length;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [completeSel, setCompleteSel] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const toggleSel = (id: string) => setCompleteSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const sendForApproval = (routeTo: 'strategist' | 'admin') => {
    const ids = [...completeSel];
    if (!ids.length || !onSubmitApproval) return;
    setSubmitting(true);
    onSubmitApproval(ids, routeTo);
    setCompleteSel(new Set());
    setTimeout(() => setSubmitting(false), 800);
  };

  const groups = useMemo<ZGroup[]>(() => {
    if (flat || groupBy === 'tasklist') return [{ key: '__flat', label: '', tasks } as ZGroup];
    return buildGroups(groupBy, tasks, users);
  }, [flat, groupBy, tasks, users]);
  const showGroupChrome = groups.length > 1;
  const isOpen = (k: string) => openGroups[k] ?? true;

  const circleFor = (t: any) => {
    if (isDone(t)) {
      return (
        <button type="button" title="Reopen task" onClick={() => onStatus?.(t.id, t.startDate || Number(t.actualHours) > 0 ? 'in_progress' : 'todo')}
          className="flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-emerald-600 bg-emerald-600 text-white transition hover:ring-2 hover:ring-emerald-400/70">
          <Check className="h-2.5 w-2.5" strokeWidth={3} />
        </button>
      );
    }
    const selected = completeSel.has(t.id);
    return (
      <button
        type="button"
        title={isManagerViewer ? 'Mark completed' : 'Select for approval'}
        onClick={() => { if (isManagerViewer) onStatus?.(t.id, 'completed'); else toggleSel(t.id); }}
        className={cn('h-[18px] w-[18px] rounded-full border-2 transition', selected ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300 bg-white hover:border-emerald-500 dark:border-zinc-600 dark:bg-zinc-900', selected && 'ring-2 ring-emerald-400/60')}
      />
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
      <tr key={t.id} className="group/row transition-colors hover:bg-slate-50/70 dark:hover:bg-zinc-900/40">
        <td className={cn(tdCls, 'w-[150px] min-w-[150px]')}>
          <div className="flex items-center gap-2">
            {circleFor(t)}
            <div className="min-w-0">
              <Link href={`/tasks/${t.id}`} className="block truncate text-[13px] font-semibold text-slate-900 hover:text-emerald-700 dark:text-zinc-100 dark:hover:text-emerald-400">{t.title}</Link>
              <div className="mt-0.5">
                {t.isIndividual ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-px text-[10px] font-bold text-violet-600 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30"><Lock className="h-2.5 w-2.5" /> Private Task</span>
                ) : t.project?.name ? (
                  <span className="block truncate text-[11px] text-slate-400 dark:text-zinc-500">{t.project.name}</span>
                ) : null}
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
        <td className={cn(tdCls, 'w-[130px] min-w-[130px]')}>
          <StatusBadgePopover task={t} isManagerViewer={isManagerViewer} viewerRole={viewerRole} viewerId={viewerId} onStatus={onStatus} onReview={onReview} />
        </td>
        {!hidden('approval') && <td className={cn(tdCls, 'w-[130px] min-w-[130px]')}>
          <span className={cn('inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset', appr.cls)}>{appr.label}</span>
        </td>}
        {!hidden('priority') && <td className={cn(tdCls, 'w-[100px] min-w-[100px]')}>
          <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-bold', pri.cls)}>
            <span className="flex items-end gap-px"><span className="h-1.5 w-0.5 rounded bg-current" /><span className="h-2.5 w-0.5 rounded bg-current" /><span className="h-3.5 w-0.5 rounded bg-current" /></span>
            {pri.label}
          </span>
        </td>}
        <td className={cn(tdCls, 'w-[130px] min-w-[130px] whitespace-nowrap')}>
          <span className="text-[12px] font-medium text-slate-600 dark:text-zinc-300">{due.date}</span>
          {due.sub && <span className={cn('block text-[10px]', due.subCls)}>{due.sub}</span>}
        </td>
        {!hidden('progress') && <td className={cn(tdCls, 'w-[130px] min-w-[130px]')}>
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-700">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
            </div>
            <span className="text-[11px] font-bold tabular-nums text-slate-600 dark:text-zinc-300">{pct}%</span>
          </div>
        </td>}
        <td className={cn(tdCls, 'w-[44px] min-w-[44px] text-right')}>
          <RowMenu task={t} canEdit={canEdit} onEdit={onEdit} onDelete={onDelete} onRetrieve={onRetrieve} />
        </td>
      </tr>
    );
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {(completeSel.size > 0 && (isStrategistViewer || !isManagerViewer)) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-500/25 dark:bg-amber-500/10">
          <span className="text-[11px] font-bold tabular-nums text-amber-800 dark:text-amber-300">{completeSel.size} task{completeSel.size === 1 ? '' : 's'} selected · Send for Approval</span>
          {viewerRole !== 'admin' && viewerRole !== 'manager' && (
            <>
              {!isStrategistViewer && (
                <button type="button" disabled={submitting} onClick={() => sendForApproval('strategist')} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50">
                  {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserCheck className="h-3 w-3" />} Send to Strategist
                </button>
              )}
              <button type="button" disabled={submitting} onClick={() => sendForApproval('admin')} className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-slate-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white">
                {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />} Send to Admin
              </button>
            </>
          )}
          <button type="button" onClick={() => setCompleteSel(new Set())} className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold text-slate-500 hover:bg-white/70 dark:text-zinc-400"><X className="h-3 w-3" /> Cancel</button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-[12px]">
          <thead>
            <tr>
              <th className={cn(thCls, 'w-[150px] min-w-[150px]')}><span className="flex items-center gap-1">Task <ChevronDown className="h-3 w-3 rotate-180" /></span></th>
              {!hidden('assignee') && <th className={cn(thCls, 'w-[150px] min-w-[150px]')}>Assignee</th>}
              <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Status</th>
              {!hidden('approval') && <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Approval</th>}
              {!hidden('priority') && <th className={cn(thCls, 'w-[100px] min-w-[100px]')}>Priority</th>}
              <th className={cn(thCls, 'w-[130px] min-w-[130px]')}>Due Date</th>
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
