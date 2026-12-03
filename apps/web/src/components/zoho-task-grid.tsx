'use client';

import { memo, Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronDown, ChevronRight, ArrowUpDown, Clock, Briefcase, Tag, Play, Pause,
  Plus, Sparkles, ListPlus, CheckSquare,
} from 'lucide-react';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { EmployeeTaskProgressWidget } from '@/components/employee-task-progress';
import { ManagerProjectProgressWidget } from '@/components/manager-project-progress';
import { fmtDate, fullName, initials } from '@/lib/format';
import { cn } from '@/lib/utils';

const DONE = ['completed', 'approved'];

/* ---------- solid full-cell status colors (Zoho style) ---------- */
const STATUS_STYLE: Record<string, { bg: string; label: string }> = {
  todo: { bg: 'bg-slate-500', label: 'Open' },
  in_progress: { bg: 'bg-blue-500', label: 'In Progress' },
  in_review: { bg: 'bg-amber-500', label: 'In Review' },
  changes_requested: { bg: 'bg-orange-500', label: 'Changes' },
  client_review: { bg: 'bg-emerald-500', label: 'Client Review' },
  on_hold: { bg: 'bg-slate-400', label: 'On Hold' },
  completed: { bg: 'bg-[#5ec269]', label: 'Completed' },
  approved: { bg: 'bg-[#5ec269]', label: 'Completed' },
  cancelled: { bg: 'bg-slate-700', label: 'Cancelled' },
};

const STATUS_CYCLE = ['todo', 'in_progress', 'in_review', 'completed'];

function statusStyle(s: string) {
  return STATUS_STYLE[s] ?? { bg: 'bg-slate-500', label: s };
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

const thCls = 'border-b border-r border-slate-200 bg-slate-50 px-2 py-2 text-left text-[10px] font-extrabold uppercase tracking-wider text-slate-500 whitespace-nowrap';
const tdCls = 'border-b border-r border-slate-200 px-2 py-1.5 align-middle';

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
  tasks, groupBy, users, onEdit, onStatus, onCreate, canEdit,
}: {
  tasks: any[];
  groupBy: string;
  users?: any[];
  onEdit?: (t: any) => void;
  onStatus?: (id: string, status: string) => void;
  onCreate?: (title: string, projectId?: string) => void;
  canEdit: boolean;
}) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sortAsc, setSortAsc] = useState(true);
  const [quickAdd, setQuickAdd] = useState<Record<string, string>>({});

  const groups = useMemo(() => buildGroups(groupBy, tasks, users ?? []), [groupBy, tasks, users]);
  const isOpen = (k: string) => openGroups[k] ?? true; // expanded by default
  const toggleGroup = (k: string) => setOpenGroups((m) => ({ ...m, [k]: !isOpen(k) }));

  const sortedTasks = (arr: any[]) => [...arr].sort((a, b) => sortAsc ? a.title.localeCompare(b.title) : b.title.localeCompare(a.title));

  const toggleCheck = (id: string) => setChecked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const addQuick = (g: ZGroup) => {
    const title = (quickAdd[g.key] ?? '').trim();
    if (!title || !onCreate) return;
    onCreate(title, g.projectId);
    setQuickAdd((m) => ({ ...m, [g.key]: '' }));
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:bg-[#111113] shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1180px] border-collapse text-[11.5px]">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className={cn(thCls, 'w-8')}><CheckSquare className="h-3 w-3" /></th>
              <th className={cn(thCls, 'w-8')}></th>
              <th className={thCls}>ID</th>
              <th className={thCls}>
                <button type="button" onClick={() => setSortAsc((v) => !v)} className="flex items-center gap-1 hover:text-slate-700">
                  Task Name <ArrowUpDown className="h-3 w-3" /> <Clock className="h-3 w-3 text-slate-300" />
                </button>
              </th>
              <th className={thCls}><span className="flex items-center gap-1"><Briefcase className="h-3 w-3" /> Project</span></th>
              <th className={thCls}>Owner</th>
              <th className={thCls}>Status</th>
              <th className={thCls}><span className="flex items-center gap-1"><Tag className="h-3 w-3" /> Tags</span></th>
              <th className={thCls}>Start Date</th>
              <th className={thCls}>Due Date</th>
              <th className={thCls}>Duration</th>
              <th className={thCls}>Priority</th>
              <th className={thCls}>% Completion</th>
              <th className={thCls}>Timelog Total</th>
              {canEdit && <th className={thCls}></th>}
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
                  <tr key={`g-${g.key}`} className="bg-slate-100/80">
                    <td className={tdCls} colSpan={2}>
                      <button type="button" onClick={() => toggleGroup(g.key)} className="flex items-center gap-1 text-slate-500 hover:text-slate-700">
                        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </button>
                    </td>
                    <td className={tdCls} colSpan={13}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-0.5">
                        <span className="text-[12px] font-extrabold text-slate-800">{g.label} <span className="font-semibold text-slate-400">({g.tasks.length})</span></span>
                        {g.sub && <span className="text-[10px] font-semibold text-slate-400">{g.sub}</span>}
                        <span className="text-[10px] text-slate-400">{range}</span>
                        <span className="ml-auto flex items-center gap-2">
                          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                            <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${avgPct}%` }} />
                          </span>
                          <span className="text-[9.5px] font-bold tabular-nums text-slate-500">{avgPct}%</span>
                        </span>
                      </div>
                    </td>
                  </tr>

                  {/* Manager/Strategist-Wise: crowned team-status widget under group header */}
                  {(groupBy === 'manager' || groupBy === 'strategist') && open && g.user && (
                    <tr className="bg-emerald-50/50 dark:bg-emerald-500/10/50">
                      <td className={tdCls} colSpan={2}></td>
                      <td className={tdCls} colSpan={12}>
                        <div className="max-w-md py-1">
                          <ManagerProjectProgressWidget tasks={g.tasks} manager={g.user} label={g.label} />
                        </div>
                      </td>
                    </tr>
                  )}

                  {/* Employee-Wise: workload timeline widget under group header */}
                  {groupBy === 'employee' && open && g.user && (
                    <tr className="bg-slate-50/60">
                      <td className={tdCls} colSpan={2}></td>
                      <td className={tdCls} colSpan={12}>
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
                    {open && sortedTasks(g.tasks).map((t) => {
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
                          className="group/row h-[42px] transition-colors hover:bg-slate-50/80"
                        >
                          <td className={tdCls}>
                            <input type="checkbox" checked={checked.has(t.id)} onChange={() => toggleCheck(t.id)} className="h-3 w-3 accent-emerald-600" />
                          </td>
                          <td className={tdCls}></td>
                          <td className={cn(tdCls, 'whitespace-nowrap font-mono text-[10px] font-bold text-slate-500')}>{t.taskNumber ?? '—'}</td>
                          <td className={tdCls}>
                            <Link href={`/tasks/${t.id}`} className="block max-w-[220px] truncate font-semibold text-slate-800 hover:text-emerald-700 dark:text-emerald-400">{t.title}</Link>
                          </td>
                          <td className={cn(tdCls, 'max-w-[140px] truncate text-slate-500')}>{t.project?.name ?? '—'}</td>
                          <td className={tdCls}>
                            {owner ? (
                              <span className="flex items-center gap-1.5">
                                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-[7px] font-extrabold text-white">{initials(owner.firstName, owner.lastName)}</span>
                                <span className="max-w-[90px] truncate text-[10.5px] font-medium text-slate-600">{fullName(owner)}</span>
                              </span>
                            ) : <span className="text-[10px] text-slate-300">—</span>}
                          </td>
                          <td className={tdCls}>
                            <button
                              type="button"
                              disabled={!onStatus || !canEdit}
                              onClick={() => onStatus?.(t.id, STATUS_CYCLE[(STATUS_CYCLE.indexOf(t.status) + 1) % STATUS_CYCLE.length] ?? 'todo')}
                              className={cn('flex w-full items-center justify-center rounded-md px-2 py-1 text-[9.5px] font-extrabold uppercase tracking-wide text-white shadow-sm transition hover:brightness-110', st.bg, (!onStatus || !canEdit) && 'cursor-default')}
                              title="Click to advance status"
                            >
                              {st.label}
                            </button>
                          </td>
                          <td className={tdCls}>
                            {t.tags?.[0] || t.category ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-px text-[9px] font-bold text-slate-500"><Tag className="h-2.5 w-2.5" />{t.tags?.[0] ?? t.category}</span>
                            ) : <span className="text-slate-300">—</span>}
                          </td>
                          <td className={cn(tdCls, 'whitespace-nowrap font-mono text-[10px] text-slate-500')}>{t.startDate ? dueLabel(t.startDate) : '—'}</td>
                          <td className={cn(tdCls, 'whitespace-nowrap')}>
                            <span className="font-mono text-[10px] text-slate-600">{dueLabel(t)}</span>
                            {cd && <span className={cn('ml-1 text-[9px]', cd.cls)}>{cd.text}</span>}
                          </td>
                          <td className={cn(tdCls, 'whitespace-nowrap text-[10.5px] text-slate-500')}>{durationLabel(t)}</td>
                          <td className={tdCls}><PriorityBadge priority={t.priority} /></td>
                          <td className={cn(tdCls, 'min-w-[150px]')}>
                            <EmployeeTaskProgressWidget task={t} compact />
                          </td>
                          <td className={cn(tdCls, 'whitespace-nowrap')}><TimelogCell taskId={t.id} /></td>
                          {canEdit && (
                            <td className={cn(tdCls, 'w-8')}>
                              {onEdit && <button onClick={() => onEdit(t)} className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline">Edit</button>}
                            </td>
                          )}
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>

                  {/* inline quick-add footer */}
                  {open && canEdit && onCreate && (
                    <tr className="bg-slate-50/50">
                      <td className={tdCls} colSpan={14}>
                        <div className="flex items-center gap-3 py-1">
                          <input
                            value={quickAdd[g.key] ?? ''}
                            onChange={(e) => setQuickAdd((m) => ({ ...m, [g.key]: e.target.value }))}
                            onKeyDown={(e) => { if (e.key === 'Enter') addQuick(g); }}
                            placeholder={`Add task to ${g.label}…`}
                            className="h-7 w-64 rounded-md border border-slate-200 bg-white dark:bg-[#111113] px-2 text-[11px] outline-none focus:border-emerald-400"
                          />
                          <button type="button" onClick={() => addQuick(g)} className="flex items-center gap-1 text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:text-emerald-400"><Plus className="h-3 w-3" /> Add Task</button>
                          <button type="button" className="flex items-center gap-1 text-[10.5px] font-semibold text-slate-400 hover:text-slate-600"><ListPlus className="h-3 w-3" /> Add Task List</button>
                          <button type="button" className="flex items-center gap-1 text-[10.5px] font-semibold text-emerald-500 hover:text-emerald-600 dark:text-emerald-400"><Sparkles className="h-3 w-3" /> Suggestions</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!groups.length && (
              <tr><td colSpan={15} className="py-12 text-center text-sm text-slate-400">No tasks match your filters</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const ZohoTaskGrid = memo(ZohoTaskGridImpl);
