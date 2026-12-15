'use client';

import { memo, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronDown, ChevronRight, ArrowUpDown, Clock, Briefcase, Tag, Play, Pause,
  ListChecks, Trash2, X, CheckCircle2, XCircle,
  Check, Send, UserCheck, ShieldCheck, Loader2, RotateCcw, Lock,
} from 'lucide-react';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { EmployeeTaskProgressWidget } from '@/components/employee-task-progress';
import { fmtDate, fullName } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';
import { speakHindiAlert } from '@/lib/hindi-voice';
import { useToast } from '@/components/ui/toast';

const DONE = ['completed', 'approved'];

/** Pre-colored circular completion control per task status. */
function CompletionCircle({ status, selected, onClick }: { status: string; selected?: boolean; onClick?: () => void }) {
  const base = 'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-150';
  if (DONE.includes(status)) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Click to untick / reopen task"
        className={cn(base, 'border-[#059669] bg-[#059669] text-white shadow-sm hover:ring-2 hover:ring-emerald-400/70', selected && 'ring-2 ring-emerald-400/60')}
      >
        <Check className="h-3 w-3" strokeWidth={3} />
      </button>
    );
  }
  if (status === 'in_review') {
    return (
      <button type="button" onClick={onClick} className={cn(base, 'border-amber-400 bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400', selected && 'ring-2 ring-amber-400/60')} title="Pending approval">
        <Clock className="h-3 w-3" />
      </button>
    );
  }
  if (status === 'changes_requested') {
    return <button type="button" onClick={onClick} className={cn(base, 'border-orange-400 bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-400', selected && 'ring-2 ring-orange-400/60')} title="Changes requested" />;
  }
  if (status === 'in_progress') {
    return <button type="button" onClick={onClick} className={cn(base, 'border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400', selected && 'ring-2 ring-blue-400/60')} title="In progress — click to send for approval" />;
  }
  if (status === 'on_hold' || status === 'cancelled') {
    return <button type="button" onClick={onClick} className={cn(base, 'border-slate-300 bg-slate-50 text-slate-400 dark:border-zinc-600 dark:bg-zinc-800', selected && 'ring-2 ring-slate-400/60')} title={status === 'on_hold' ? 'On hold' : 'Cancelled'} />;
  }
  return <button type="button" onClick={onClick} className={cn(base, 'border-indigo-400 bg-indigo-50 text-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300', selected && 'ring-2 ring-indigo-400/60')} title="Not started — click to send for approval" />;
}

/* ---------- solid full-cell status colors (Zoho style) ---------- */
const STATUS_STYLE: Record<string, { bg: string; label: string }> = {
  todo: { bg: 'bg-slate-500', label: 'Not Started' },
  in_progress: { bg: 'bg-blue-500', label: 'In Progress' },
  in_review: { bg: 'bg-amber-500', label: 'Internal Review' },
  changes_requested: { bg: 'bg-orange-500', label: 'Revisions Required' },
  client_review: { bg: 'bg-emerald-500', label: 'Awaiting Client Approval' },
  on_hold: { bg: 'bg-slate-400', label: 'On Hold' },
  completed: { bg: 'bg-emerald-600', label: 'Completed' },
  approved: { bg: 'bg-emerald-600', label: 'Completed' },
  cancelled: { bg: 'bg-slate-700', label: 'Cancelled' },
};

// STATUS_CYCLE removed — the STATUS pill is display-only; status changes go through the task detail/edit drawer.

function statusStyle(s: string) {
  return STATUS_STYLE[s] ?? { bg: 'bg-slate-500', label: s };
}

/* ---------- clickable status badge → Approve/Reject + quick status popover ---------- */
const QUICK_STATUSES: { key: string; label: string; dot: string }[] = [
  { key: 'todo', label: 'Not Started', dot: 'bg-slate-500' },
  { key: 'in_progress', label: 'In Progress', dot: 'bg-blue-600' },
  { key: 'in_review', label: 'Internal Review', dot: 'bg-amber-500' },
  { key: 'changes_requested', label: 'Revisions Required', dot: 'bg-orange-500' },
  { key: 'completed', label: 'Completed', dot: 'bg-emerald-600' },
];

function StatusBadgePopover({
  task: t, isManagerViewer, viewerRole, viewerId, onStatus, onReview,
}: {
  task: any;
  isManagerViewer: boolean;
  viewerRole?: string;
  viewerId?: string;
  onStatus?: (id: string, status: string) => void;
  onReview?: (id: string, action: 'approve' | 'changes', feedback?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const { user } = useAuth();
  const toast = useToast();
  const st = statusStyle(t.status);
  const isStrategistViewer = viewerRole === 'strategist';
  const canReview = !!onReview && t.status === 'in_review' && (isManagerViewer || t.approverId === viewerId);
  const canApprove = isManagerViewer || isStrategistViewer || t.approverId === viewerId || viewerRole === 'admin';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Node;
      if (btnRef.current?.contains(el)) return;
      if ((el as HTMLElement).closest?.('[data-status-popover]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: Math.min(Math.max(8, r.left + r.width / 2 - 105), Math.max(8, window.innerWidth - 224)) });
    }
    setOpen((o) => !o);
  };
  const close = () => { setOpen(false); setRejecting(false); setNote(''); };

  const approve = () => {
    if (canReview) onReview!(t.id, 'approve');
    else onStatus?.(t.id, 'completed');
    speakHindiAlert('task_completed', { id: `task_completed:${t.id}`, gender: user?.gender });
    toast.success('Task approved');
    close();
  };
  const reject = () => {
    if (canReview) onReview!(t.id, 'changes', note.trim() || undefined);
    else onStatus?.(t.id, 'changes_requested');
    toast.success('Sent back for revisions');
    close();
  };
  const pick = (s: string) => { onStatus?.(t.id, s); close(); };

  return (
    <div className="relative w-full">
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => { e.stopPropagation(); toggle(); }}
        className={cn('flex w-full cursor-pointer items-center justify-center rounded-md px-2 py-1 text-[9.5px] font-extrabold uppercase tracking-wide text-white shadow-sm transition hover:opacity-90', st.bg)}
      >
        {st.label}
      </button>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          data-status-popover
          className="fixed z-[9999] w-[210px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
          style={{ top: pos.top, left: pos.left }}
          onClick={(e) => e.stopPropagation()}
        >
          {canApprove && (
            <>
              <button
                type="button"
                onClick={approve}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-emerald-600 transition hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
              >
                <CheckCircle2 className="h-4 w-4" /> Approve
              </button>
              {rejecting ? (
                <div className="px-1 pb-1">
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Reason (optional)…"
                    rows={2}
                    className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:ring-2 focus:ring-rose-400/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  />
                  <div className="flex gap-1.5">
                    <button type="button" onClick={reject} className="flex-1 rounded-lg bg-rose-600 px-2 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700">Send</button>
                    <button type="button" onClick={() => setRejecting(false)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-500 dark:border-zinc-700 dark:text-zinc-400">Back</button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRejecting(true)}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <XCircle className="h-4 w-4" /> Reject / Request Revisions
                </button>
              )}
            </>
          )}
          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <p className="px-3 pb-1 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Move to</p>
          {QUICK_STATUSES.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => pick(s.key)}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-medium transition',
                t.status === s.key ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800',
              )}
            >
              <span className={cn('h-2 w-2 rounded-full', s.dot)} /> {s.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

function roleNamesOf(u: any): string[] {
  const raw = u?.roles ?? u?.roleNames;
  if (Array.isArray(raw)) return raw.map((r: any) => (typeof r === 'string' ? r : r?.role?.name ?? r?.name ?? '')).filter(Boolean);
  return u?.role ? [u.role] : [];
}
const hasRole = (u: any, re: RegExp) => roleNamesOf(u).some((r) => re.test(r)) || re.test(u?.primaryRole ?? '');

function pctOf(t: any): number {
  if (typeof t.progress === 'number') return Math.max(0, Math.min(100, Math.round(t.progress)));
  return DONE.includes(t.status) ? 100 : ['in_review', 'client_review'].includes(t.status) ? 80 : t.status === 'in_progress' ? 50 : 0;
}
const isDoneT = (t: any) => DONE.includes(t.status);
const isOverdueT = (t: any) => !isDoneT(t) && t.deadline && new Date(t.deadline).getTime() < Date.now();

function dueLabel(t: any): string {
  if (!t.deadline) return '—';
  const d = new Date(t.deadline);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}
function countdown(t: any): { text: string; cls: string } | null {
  if (!t.deadline || isDoneT(t)) return null;
  const diff = Math.ceil((new Date(t.deadline).getTime() - Date.now()) / 86400000);
  if (diff < 0) return { text: `(${Math.abs(diff)} day(s) overdue)`, cls: 'text-rose-600 dark:text-rose-400 font-semibold' };
  if (diff === 0) return { text: '(Due today)', cls: 'text-amber-600 dark:text-amber-400 font-semibold' };
  return { text: `(${diff} day(s) to go)`, cls: 'text-emerald-600 dark:text-emerald-400' };
}
function durationLabel(t: any): string {
  const h = Number(t.estimatedHours);
  if (h > 0) {
    const d = h / 8;
    return d >= 1 ? `${Math.round(d * 10) / 10} days` : `${h} hrs`;
  }
  if (t.deadline && (t.startDate ?? t.createdAt)) {
    const days = Math.max(1, Math.round((new Date(t.deadline).getTime() - new Date(t.startDate ?? t.createdAt).getTime()) / 86400000));
    return `${days} day${days > 1 ? 's' : ''}`;
  }
  return '—';
}

interface ZGroup { key: string; label: string; sub?: string; projectId?: string; user?: any; tasks: any[] }

function buildGroups(mode: string, tasks: any[], users: any[]): ZGroup[] {
  const map = new Map<string, ZGroup>();
  const ensure = (key: string, label: string, sub?: string, projectId?: string, user?: any) => {
    if (!map.has(key)) map.set(key, { key, label, sub, projectId, user, tasks: [] });
    return map.get(key)!;
  };
  const userById = new Map((users ?? []).map((u: any) => [u.id, u]));

  for (const t of tasks) {
    if (mode === 'project' || mode === 'tasklist') {
      const pid = t.projectId ?? t.project?.id;
      const g = ensure(pid ?? '__none', t.project?.name ?? 'General', t.project?.client?.name ? `Client: ${t.project.client.name}` : undefined, pid);
      g.tasks.push(t);
    } else if (mode === 'employee') {
      const assignees = t.assignees ?? [];
      if (!assignees.length) { ensure('__none', 'Unassigned').tasks.push(t); continue; }
      for (const a of assignees) {
        const u = a.user ?? userById.get(a.userId);
        ensure(u?.id ?? a.userId ?? '__u', fullName(u) || 'Unknown', roleNamesOf(u)[0] ?? 'Employee', undefined, u).tasks.push(t);
      }
    } else if (mode === 'strategist') {
      const strs = (t.assignees ?? []).filter((a: any) => hasRole(a.user ?? userById.get(a.userId), /strateg/i));
      if (strs.length) {
        for (const a of strs) {
          const u = a.user ?? userById.get(a.userId);
          ensure(u?.id ?? a.userId, fullName(u) || 'Strategist', 'Strategist', undefined, u).tasks.push(t);
        }
      } else if (['in_review', 'client_review'].includes(t.status)) {
        ensure('__queue', 'Review Queue', 'Pending strategist review').tasks.push(t);
      } else {
        ensure('__other', 'Other Tasks').tasks.push(t);
      }
    } else if (mode === 'manager') {
      const mid = t.project?.managerId ?? t.project?.leadId;
      const mu = mid ? userById.get(mid) : null;
      ensure(mid ?? '__none', mu ? fullName(mu) : 'No Manager', t.project?.name ? `Manages: ${t.project.name}` : undefined, undefined, mu ?? undefined).tasks.push(t);
    }
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const thCls = 'border-b border-r border-[#E4E4E7] bg-[#FAFAFA] px-2 py-2 text-left text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 whitespace-nowrap dark:border-[#27272A] dark:bg-[#18181B] dark:text-zinc-400';
const thPrimaryCls = 'border-b-2 border-r border-[#E4E4E7] bg-[#FAFAFA] px-2 py-2 text-left text-[11px] font-bold uppercase tracking-wider text-[#09090B] whitespace-nowrap dark:border-[#27272A] dark:border-b-emerald-500/30 dark:bg-[#18181B] dark:text-[#FAFAFA]';
const tdCls = 'border-b border-r border-[#E4E4E7] px-2 py-1.5 align-middle dark:border-[#27272A]';

function TimelogCell({ taskId }: { taskId: string }) {
  const [sec, setSec] = useState(0);
  const [running, setRunning] = useState(false);
  // local demo timer — not persisted
  const label = `${String(Math.floor(sec / 3600)).padStart(1, '0')}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  return (
    <span className="flex items-center gap-1">
      <span className="font-mono text-[10px] tabular-nums text-slate-500">{label}</span>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setRunning((r) => !r); }}
        className={cn('rounded p-0.5', running ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:bg-emerald-500/10')}
        title={running ? 'Pause timer' : 'Start timer'}
      >
        {running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
      </button>
    </span>
  );
}

function ZohoTaskGridImpl({
  tasks, groupBy, users, onEdit, onStatus, canEdit, onDelete,
  viewerRole, viewerId, onSubmitApproval, onReview, flat, onRetrieve,
}: {
  tasks: any[];
  groupBy: string;
  flat?: boolean;
  users?: any[];
  onEdit?: (t: any) => void;
  onStatus?: (id: string, status: string) => void;
  onCreate?: (title: string, projectId?: string) => void;
  canEdit: boolean;
  onDelete?: (t: any) => void;
  onBulkDelete?: (ids: string[]) => void;
  viewerRole?: string;
  viewerId?: string;
  onSubmitApproval?: (ids: string[], routeTo: 'strategist' | 'admin') => void;
  onReview?: (id: string, action: 'approve' | 'changes', feedback?: string) => void;
  onRetrieve?: (t: any) => void;
}) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [sortAsc, setSortAsc] = useState(true);
  const [completeSel, setCompleteSel] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const isManagerViewer = viewerRole === 'admin' || viewerRole === 'manager';
  const isStrategistViewer = viewerRole === 'strategist';
  const isEmployeeViewer = !isManagerViewer && !isStrategistViewer;

  const toggleCompleteSel = (id: string) =>
    setCompleteSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const sendForApproval = (routeTo: 'strategist' | 'admin') => {
    const ids = [...completeSel];
    if (!ids.length || !onSubmitApproval) return;
    setSubmitting(true);
    onSubmitApproval(ids, routeTo);
    setCompleteSel(new Set());
    setTimeout(() => setSubmitting(false), 800);
  };

  // Flat mode (default view): merge every group into one so no subheader dividers render
  const groups = useMemo<ReturnType<typeof buildGroups>>(
    () => (flat
      ? [{ key: '__flat', label: '', tasks } as ReturnType<typeof buildGroups>[number]]
      : buildGroups(groupBy, tasks, users ?? [])),
    [flat, groupBy, tasks, users],
  );
  const showGroupChrome = groups.length > 1;
  const isOpen = (k: string) => openGroups[k] ?? true; // expanded by default
  const toggleGroup = (k: string) => setOpenGroups((m) => ({ ...m, [k]: !isOpen(k) }));

  const sortedTasks = (arr: any[]) => [...arr].sort((a, b) => sortAsc ? a.title.localeCompare(b.title) : b.title.localeCompare(a.title));

  return (
    <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-white dark:border-[#27272A] dark:bg-[#111113] shadow-sm">
      {/* Role-based completion action bar — employees pick Strategist or Admin; strategist → Admin */}
      {completeSel.size > 0 && (isEmployeeViewer || isStrategistViewer) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-500/25 dark:bg-amber-500/10">
          <span className="text-[11px] font-bold tabular-nums text-amber-800 dark:text-amber-300">
            {completeSel.size} task{completeSel.size === 1 ? '' : 's'} selected · Send for Approval
          </span>
          <span className="mx-1 hidden h-4 w-px bg-amber-200 sm:block dark:bg-amber-500/30" />
          {isEmployeeViewer && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => sendForApproval('strategist')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#059669] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserCheck className="h-3 w-3" />}
                Send to Strategist
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => sendForApproval('admin')}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-slate-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              >
                {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
                Send to Admin
              </button>
            </>
          )}
          {isStrategistViewer && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => sendForApproval('admin')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#059669] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
              Send to Admin for Approval
            </button>
          )}
          <button
            type="button"
            onClick={() => setCompleteSel(new Set())}
            className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold text-slate-500 transition hover:bg-white/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <X className="h-3 w-3" /> Cancel
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1180px] border-collapse text-[11.5px]">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className={cn(thCls, 'w-[44px] min-w-[44px] max-w-[44px] md:sticky md:left-0 md:z-30')}></th>
              <th className={cn(thPrimaryCls, 'min-w-[230px] max-w-[260px] md:sticky md:left-[44px] md:z-30 md:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.08)]')}>
                <button type="button" onClick={() => setSortAsc((v) => !v)} className="flex items-center gap-1 hover:text-emerald-700 dark:hover:text-emerald-400">
                  Task Name <ArrowUpDown className="h-3 w-3" /> <Clock className="h-3 w-3 text-slate-300" />
                </button>
              </th>
              <th className={thPrimaryCls}><span className="flex items-center gap-1"><Briefcase className="h-3 w-3" /> Project</span></th>
              <th className={thPrimaryCls}>Owner</th>
              <th className={thPrimaryCls}>Status</th>
              <th className={thPrimaryCls}><span className="flex items-center gap-1"><Tag className="h-3 w-3" /> Tags</span></th>
              <th className={thPrimaryCls}>Priority</th>
              <th className={thPrimaryCls}>% Completion</th>
              <th className={thCls}>ID</th>
              <th className={thCls}>Start Date</th>
              <th className={thCls}>Due Date</th>
              <th className={thCls}>Duration</th>
              <th className={thCls}>Timelog Total</th>
              {(canEdit || onDelete) && <th className={thCls}></th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const open = isOpen(g.key);
              const done = g.tasks.filter(isDoneT).length;
              const avgPct = g.tasks.length ? Math.round(g.tasks.reduce((s, t) => s + pctOf(t), 0) / g.tasks.length) : 0;
              const deadlines = g.tasks.map((t) => t.deadline).filter(Boolean).map((d: string) => new Date(d).getTime());
              const range = deadlines.length ? `${dueLabel({ deadline: new Date(Math.min(...deadlines)).toISOString() })} to ${dueLabel({ deadline: new Date(Math.max(...deadlines)).toISOString() })}` : '—';
              return (
                <Fragment key={g.key}>
                  {/* group header row */}
                  {showGroupChrome && (
                  <tr key={`g-${g.key}`} className="bg-[#F4F4F5]/80 dark:bg-zinc-900/60">
                    <td className={cn(tdCls, 'bg-[#F4F4F5]/95 dark:bg-zinc-900/95 md:sticky md:left-0 md:z-20')} colSpan={1}>
                      <button type="button" onClick={() => toggleGroup(g.key)} className="flex items-center gap-1 text-slate-500 hover:text-slate-700">
                        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </button>
                    </td>
                    <td className={cn(tdCls, 'bg-[#F4F4F5]/95 dark:bg-zinc-900/95 md:sticky md:left-[44px] md:z-20 md:border-r md:border-slate-200 dark:md:border-zinc-800 md:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.08)]')} colSpan={13}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-0.5">
                        <span className="text-[12px] font-extrabold text-slate-900 dark:text-white">{g.label} <span className="font-semibold text-slate-600 dark:text-zinc-300">({g.tasks.length})</span></span>
                        {g.sub && <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400">{g.sub}</span>}
                        <span className="text-[10px] text-slate-500 dark:text-zinc-400">{range}</span>
                        <span className="ml-auto flex items-center gap-2">
                          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-700">
                            <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${avgPct}%` }} />
                          </span>
                          <span className="text-[9.5px] font-bold tabular-nums text-slate-500 dark:text-zinc-400">{avgPct}%</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                  )}

                  {/* Manager/Strategist striped progress banner intentionally hidden — tasks render directly under the group header */}

                  {/* Employee-Wise: workload timeline widget under group header */}
                  {showGroupChrome && groupBy === 'employee' && open && g.user && (
                    <tr className="bg-[#F4F4F5]/60 dark:bg-zinc-900/40">
                      <td className={tdCls} colSpan={1}></td>
                      <td className={tdCls} colSpan={13}>
                        <div className="max-w-md py-1">
                          <EmployeeTaskProgressWidget
                            task={{
                              title: `${g.label} workload`,
                              status: done === g.tasks.length ? 'completed' : 'in_progress',
                              progress: avgPct,
                              deadline: g.tasks.map((t) => t.deadline).filter(Boolean).sort().pop(),
                              createdAt: g.tasks.map((t) => t.createdAt).filter(Boolean).sort()[0],
                              assignees: [{ user: g.user }],
                            }}
                            label={`${g.label} · ${done}/${g.tasks.length} done`}
                          />
                        </div>
                      </td>
                    </tr>
                  )}

                  <AnimatePresence initial={false}>
                    {(!showGroupChrome || open) && sortedTasks(g.tasks).map((t) => {
                      const st = statusStyle(t.status);
                      const cd = countdown(t);
                      const owner = t.assignees?.[0]?.user ?? t.assignees?.[0];
                      const pct = pctOf(t);
                      return (
                        <motion.tr
                          key={t.id}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="group/row h-[42px] transition-colors hover:bg-[#ECFDF5]/40 dark:hover:bg-emerald-500/5"
                        >
                          <td className={cn(tdCls, 'w-[44px] min-w-[44px] max-w-[44px] bg-white dark:bg-[#111113] md:sticky md:left-0 md:z-20')}>
                            <CompletionCircle
                              status={t.status}
                              selected={completeSel.has(t.id)}
                              onClick={() => {
                                if (DONE.includes(t.status)) {
                                  // Untick a completed task → reopen to In Progress (or Not Started if never started)
                                  onStatus?.(t.id, t.startDate || Number(t.actualHours) > 0 ? 'in_progress' : 'todo');
                                  return;
                                }
                                if (isManagerViewer) onStatus?.(t.id, 'completed');
                                else toggleCompleteSel(t.id);
                              }}
                            />
                          </td>
                          <td className={cn(tdCls, 'min-w-[230px] max-w-[260px] bg-white dark:bg-[#111113] shadow-[inset_0_0_0_0_transparent] transition-shadow group-hover/row:shadow-[inset_3px_0_0_#059669] md:sticky md:left-[44px] md:z-20 md:border-r md:border-slate-200 dark:md:border-zinc-800 md:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.08)]')}>
                            <div className="min-w-0">
                            <span className="flex items-center gap-1.5">
                              <Link href={`/tasks/${t.id}`} className="block max-w-[200px] truncate text-[13.5px] font-semibold text-[#09090B] hover:text-emerald-700 dark:text-[#FAFAFA] dark:hover:text-emerald-400">{t.title}</Link>
                              {(t.checklists?.length ?? 0) > 0 && (() => {
                                const cl = t.checklists ?? [];
                                const doneCl = cl.filter((c: any) => c.completed).length;
                                return (
                                  <Link href={`/tasks/${t.id}`} className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[9.5px] font-bold tabular-nums', doneCl === cl.length ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400')} title={`${doneCl}/${cl.length} subtasks done`}>
                                    <ListChecks className="h-2.5 w-2.5" />{doneCl}/{cl.length}
                                  </Link>
                                );
                              })()}
                            </span>
                            {(t.isSelfTask || (t.createdById === viewerId && (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === viewerId))) && (
                              <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-1.5 py-px text-[9px] font-bold text-[#047857] ring-1 ring-inset ring-[#A7F3D0] dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">Self Assigned</span>
                            )}
                            </div>
                          </td>
                          <td className={cn(tdCls, 'min-w-[140px]')}>
                            {t.project?.name ? (
                              <span className="inline-block max-w-[150px] truncate rounded-md border border-[#E4E4E7] bg-[#F4F4F5] px-2.5 py-0.5 text-[12px] font-medium text-[#18181B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-zinc-200">{t.project.name}</span>
                            ) : t.isIndividual ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-violet-600 dark:text-violet-400"><Lock className="h-3 w-3" /> None (Individual Task)</span>
                            ) : <span className="text-zinc-400 dark:text-zinc-500">—</span>}
                          </td>
                          <td className={cn(tdCls, 'min-w-[155px]')}>
                            {owner ? (
                              <span className="flex items-center gap-1.5">
                                <UserAvatar name={fullName(owner)} src={owner.avatar ?? owner.avatarUrl ?? owner.image ?? owner.profilePicture} className="h-5 w-5 text-[7px]" />
                                <span className="max-w-[100px] truncate text-[12px] font-medium text-[#09090B] dark:text-white">{fullName(owner)}</span>
                              </span>
                            ) : <span className="text-zinc-400 dark:text-zinc-500">—</span>}
                          </td>
                          <td className={cn(tdCls, 'min-w-[140px]')}>
                            <StatusBadgePopover
                              task={t}
                              isManagerViewer={isManagerViewer}
                              viewerRole={viewerRole}
                              viewerId={viewerId}
                              onStatus={onStatus}
                              onReview={onReview}
                            />
                          </td>
                          <td className={cn(tdCls, 'min-w-[130px]')}>
                            {t.tags?.[0] || t.category ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[11.5px] font-medium text-[#065F46] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"><Tag className="h-2.5 w-2.5" />{t.tags?.[0] ?? t.category}</span>
                            ) : <span className="text-zinc-400 dark:text-zinc-500">—</span>}
                          </td>
                          <td className={cn(tdCls, 'min-w-[125px]')}><PriorityBadge priority={t.priority} /></td>
                          <td className={cn(tdCls, 'min-w-[125px] max-w-[160px]')}>
                            <div className="flex items-center gap-3">
                              <div className="relative h-[6px] w-[76px] rounded-full bg-[#E4E4E7] dark:bg-[#27272A]">
                                <div className="h-full rounded-full bg-[#059669] transition-all duration-500 dark:bg-[#10B981]" style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} />
                                {owner && (
                                  <span
                                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white shadow-xs dark:ring-[#111113]"
                                    style={{ left: `${Math.min(Math.max(pct, 12), 100)}%` }}
                                  >
                                    <UserAvatar name={fullName(owner)} src={owner.avatar ?? owner.avatarUrl ?? owner.image ?? owner.profilePicture} className="h-[18px] w-[18px] text-[7px]" />
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 text-[12px] font-semibold tabular-nums text-[#09090B] dark:text-[#FAFAFA]">{pct}%</span>
                            </div>
                          </td>
                          <td className={cn(tdCls, 'whitespace-nowrap font-mono text-[12px] font-medium text-zinc-500 dark:text-zinc-400')}>{t.taskNumber ?? '—'}</td>
                          <td className={cn(tdCls, 'whitespace-nowrap text-[12.5px] text-zinc-600 dark:text-zinc-400')}>{t.startDate ? dueLabel(t.startDate) : '—'}</td>
                          <td className={cn(tdCls, 'whitespace-nowrap text-[12.5px] text-zinc-600 dark:text-zinc-400')}>
                            <span className="font-mono text-[12px]">{dueLabel(t)}</span>
                            {cd && <span className={cn('ml-1 text-[10px]', cd.cls)}>{cd.text}</span>}
                          </td>
                          <td className={cn(tdCls, 'whitespace-nowrap text-[12.5px] text-zinc-600 dark:text-zinc-400')}>{durationLabel(t)}</td>
                          <td className={cn(tdCls, 'whitespace-nowrap')}><TimelogCell taskId={t.id} /></td>
                          {(canEdit || onDelete || onRetrieve || ((isManagerViewer || t.approverId === viewerId) && t.status === 'in_review' && onReview)) && (
                            <td className={cn(tdCls, 'w-8 whitespace-nowrap')}>
                              <span className="flex items-center gap-0.5">
                                {DONE.includes(t.status) && onRetrieve && (
                                  <button
                                    type="button"
                                    onClick={() => onRetrieve(t)}
                                    title="Retrieve — reopen this completed task"
                                    className="inline-flex items-center gap-0.5 rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-extrabold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20"
                                  >
                                    <RotateCcw className="h-2.5 w-2.5" /> Retrieve
                                  </button>
                                )}
                                {t.status === 'in_review' && onReview && (isManagerViewer || t.approverId === viewerId) && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onReview(t.id, 'approve')}
                                      title="Approve → mark completed"
                                      className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white transition hover:bg-emerald-700"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onReview(t.id, 'changes')}
                                      title="Reject / send back"
                                      className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-700 transition hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400"
                                    >
                                      Reject
                                    </button>
                                  </>
                                )}
                                {canEdit && onEdit && <button onClick={() => onEdit(t)} className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline">Edit</button>}
                                {onDelete && (
                                  <button
                                    type="button"
                                    onClick={() => onDelete(t)}
                                    title="Delete task"
                                    aria-label={`Delete ${t.title}`}
                                    className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-500 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </span>
                            </td>
                          )}
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>

                </Fragment>
              );
            })}
            {!groups.length && (
              <tr><td colSpan={14} className="py-12 text-center text-sm text-slate-400">No tasks match your filters</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const ZohoTaskGrid = memo(ZohoTaskGridImpl);
