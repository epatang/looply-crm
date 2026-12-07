'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus, Search, ChevronDown, ChevronRight, GitBranch, ZoomIn, ZoomOut, Maximize2,
  Calendar, X, Check, Loader2, Link2,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';

/* ------------------------------------------------------------------ */
/* Types & dependency metadata encoding                                */
/* ------------------------------------------------------------------ */

interface Issue {
  id: string;
  title: string;
  description?: string;
  status: string;
  priority?: string;
  dueDate?: string;
  createdAt: string;
  project?: { id: string; name: string };
  projectId?: string;
  assignedTo?: { id: string; firstName: string; lastName: string };
  assignedToId?: string;
}

interface DepMeta { start?: string; end?: string; blocker?: string }

const DEP_RE = /\[\[dep:([^\]]+)\]\]/;

function parseDepMeta(description?: string): DepMeta {
  const m = description?.match(DEP_RE);
  if (!m) return {};
  const meta: DepMeta = {};
  for (const pair of m[1].split(',')) {
    const [k, v] = pair.split('=');
    if (k === 'start') meta.start = v;
    if (k === 'end') meta.end = v;
    if (k === 'blocker') meta.blocker = v;
  }
  return meta;
}

function buildDescription(meta: DepMeta): string {
  const parts = [
    meta.start && `start=${meta.start}`,
    meta.end && `end=${meta.end}`,
    meta.blocker && `blocker=${meta.blocker}`,
  ].filter(Boolean);
  return parts.length ? `[[dep:${parts.join(',')}]]` : '';
}

function cleanDescription(description?: string): string {
  return (description ?? '').replace(DEP_RE, '').trim();
}

const DAY = 86400000;
const dstr = (t: number) => new Date(t).toISOString().slice(0, 10);
const tOf = (s?: string) => (s ? new Date(s).getTime() : NaN);

interface GanttItem {
  issue: Issue;
  start: number;
  end: number;
  blockerId?: string;
}

const ROW_H = 58;
const GROUP_H = 38;
const AXIS_H = 44; // matches left-pane h-11 header

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function DependenciesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [statusTab, setStatusTab] = useState<'all' | 'open' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [pxPerDay, setPxPerDay] = useState<number | null>(null); // null = fit
  const [modalOpen, setModalOpen] = useState(false);
  const [modalProject, setModalProject] = useState('');

  const params: any = {};
  if (debouncedSearch) params.search = debouncedSearch;
  if (priorityFilter !== 'all') params.priority = priorityFilter;
  if (projectFilter !== 'all') params.projectId = projectFilter;
  if (assigneeFilter !== 'all') params.assignedToId = assigneeFilter;
  params.limit = 500;

  const { data: issuesData, isLoading } = useQuery({
    queryKey: ['issues', params],
    queryFn: () => api.get('/issues', { params }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: projectsData } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
  });
  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    staleTime: 60_000,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['issues'] });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.put(`/issues/${id}`, { status }).then((r) => r.data),
    onSuccess: invalidate,
  });

  const projects: any[] = projectsData?.projects ?? projectsData ?? [];
  const users: any[] = usersData?.users ?? usersData ?? [];
  const issues: Issue[] = (issuesData?.issues ?? issuesData ?? []).filter(
    (i: Issue) => statusTab === 'all' || i.status === statusTab,
  );

  /* ---- Build gantt items + project groups ---- */
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; projectId?: string; items: GanttItem[] }>();
    for (const issue of issues) {
      const meta = parseDepMeta(issue.description);
      const created = tOf(issue.createdAt) || Date.now();
      const start = tOf(meta.start) || created;
      const end = tOf(meta.end) || tOf(issue.dueDate) || start + 4 * DAY;
      const pname = issue.project?.name ?? 'No Project';
      if (!map.has(pname)) map.set(pname, { name: pname, projectId: issue.project?.id ?? issue.projectId, items: [] });
      map.get(pname)!.items.push({ issue, start, end: Math.max(end, start + DAY), blockerId: meta.blocker });
    }
    const list = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const g of list) g.items.sort((a, b) => a.start - b.start);
    return list;
  }, [issues]);

  /* ---- Flattened rows shared by both panes ---- */
  const rows = useMemo(() => {
    const out: ({ kind: 'group'; name: string; projectId?: string; count: number } | { kind: 'item'; item: GanttItem; code: string })[] = [];
    for (const g of groups) {
      if (collapsed.has(g.name)) {
        out.push({ kind: 'group', name: g.name, projectId: g.projectId, count: g.items.length });
        continue;
      }
      out.push({ kind: 'group', name: g.name, projectId: g.projectId, count: g.items.length });
      const prefix = g.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase() || 'PRJ';
      g.items.forEach((item, i) => {
        out.push({ kind: 'item', item, code: `${prefix}-${String(i + 1).padStart(2, '0')}` });
      });
    }
    return out;
  }, [groups, collapsed]);

  /* ---- Timeline range & zoom ---- */
  const { minDay, maxDay, totalDays, ppd, totalW } = useMemo(() => {
    let min = Infinity, max = -Infinity;
    for (const g of groups) for (const it of g.items) { min = Math.min(min, it.start); max = Math.max(max, it.end); }
    if (!isFinite(min)) { min = Date.now(); max = min + 14 * DAY; }
    min = Math.floor(min / DAY) * DAY;
    max = Math.ceil(max / DAY) * DAY;
    const days = Math.max(7, Math.round((max - min) / DAY) + 1);
    // Fit: aim ~64px per day max, min 14px
    const fit = Math.min(64, Math.max(14, Math.floor(1100 / days)));
    const eff = pxPerDay ?? fit;
    return { minDay: min, maxDay: max, totalDays: days, ppd: eff, totalW: days * eff };
  }, [groups, pxPerDay]);

  const days = useMemo(() => Array.from({ length: totalDays }, (_, i) => minDay + i * DAY), [minDay, totalDays]);
  const axisLabels = useMemo(() => days.filter((_, i) => i % Math.max(1, Math.round(totalDays / 10)) === 0 || i === totalDays - 1), [days, totalDays]);

  /* ---- Row y-positions for connectors ---- */
  const { itemY, itemX, blockerOf } = useMemo(() => {
    const y = new Map<string, number>();
    const x = new Map<string, { startX: number; endX: number }>();
    const bl = new Map<string, string>();
    let acc = 0;
    for (const r of rows) {
      if (r.kind === 'group') { acc += GROUP_H; continue; }
      y.set(r.item.issue.id, acc);
      const sx = ((r.item.start - minDay) / DAY) * ppd;
      const ex = ((r.item.end - minDay) / DAY) * ppd;
      x.set(r.item.issue.id, { startX: Math.max(0, sx), endX: Math.max(8, ex) });
      if (r.item.blockerId) bl.set(r.item.issue.id, r.item.blockerId);
      acc += ROW_H;
    }
    return { itemY: y, itemX: x, blockerOf: bl };
  }, [rows, minDay, ppd]);

  const connectors = useMemo(() => {
    const paths: { d: string }[] = [];
    for (const [depId, blockerId] of blockerOf) {
      const a = itemX.get(blockerId), b = itemX.get(depId);
      const ya = itemY.get(blockerId), yb = itemY.get(depId);
      if (!a || !b || ya === undefined || yb === undefined) continue;
      const x1 = a.endX + 3, y1 = ya + 40, x2 = Math.max(4, b.startX - 3), y2 = yb + 40;
      const mid = (x1 + x2) / 2;
      paths.push({ d: `M ${x1} ${y1} H ${mid} V ${y2} H ${x2}` });
    }
    return paths;
  }, [blockerOf, itemX, itemY]);

  const assignees = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) for (const it of g.items) {
      const u = it.issue.assignedTo;
      if (u) map.set(u.id, fullName(u));
    }
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [groups]);

  const toggleGroup = (name: string) =>
    setCollapsed((prev) => { const n = new Set(prev); n.has(name) ? n.delete(name) : n.add(name); return n; });

  const openCreate = (projectId?: string) => { setModalProject(projectId ?? ''); setModalOpen(true); };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-lg font-bold text-slate-900 dark:text-white">Dependencies</h1>
        <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1 dark:bg-zinc-900">
          {(['all', 'open', 'closed'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusTab(s)}
              className={cn(
                'rounded-full px-3.5 py-1.5 text-xs font-bold capitalize transition',
                statusTab === s
                  ? s === 'open' ? 'bg-emerald-600 text-white shadow-sm'
                    : s === 'closed' ? 'bg-slate-800 text-white shadow-sm dark:bg-zinc-200 dark:text-zinc-900'
                    : 'bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400',
              )}
            >
              {s === 'all' ? 'All' : s === 'open' ? 'Open' : 'Closed'}
            </button>
          ))}
        </div>
        <div className="relative min-w-[160px] flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dependencies..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-800 dark:bg-[#111113]"
          />
        </div>
        <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-[#111113]">
          <option value="all">All Priorities</option>
          {['low', 'medium', 'high', 'critical'].map((p) => <option key={p} value={p} className="capitalize">{p}</option>)}
        </select>
        <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="h-9 max-w-[160px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-[#111113]">
          <option value="all">All Projects</option>
          {projects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} className="h-9 max-w-[150px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-[#111113]">
          <option value="all">All Assignees</option>
          {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button
          type="button"
          onClick={() => openCreate()}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#059669] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" /> New Dependency
        </button>
      </div>

      {/* Split-pane Gantt */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-[#111113] lg:flex-row">
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="flex min-w-max">
            {/* LEFT — TITLE tree (sticky on desktop) */}
            <div className="sticky left-0 z-10 w-[240px] shrink-0 border-r border-slate-100 bg-white dark:border-zinc-800/80 dark:bg-[#111113] sm:w-[280px] lg:w-[32vw] lg:min-w-[300px] lg:max-w-[460px]">
              <div className="sticky top-0 z-10 flex h-11 items-center border-b border-slate-100 bg-slate-50 px-4 text-[10px] font-extrabold uppercase tracking-widest text-slate-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500">
                Title
              </div>
              {rows.map((r, i) =>
                  r.kind === 'group' ? (
                    <button
                      key={`g-${r.name}-${i}`}
                      type="button"
                      onClick={() => toggleGroup(r.name)}
                      className="flex h-[38px] w-full items-center gap-1.5 border-b border-slate-100 px-4 text-left dark:border-zinc-800/80"
                    >
                      {collapsed.has(r.name) ? <ChevronRight className="h-3.5 w-3.5 text-slate-400" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-400" />}
                      <GitBranch className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="truncate text-[11px] font-extrabold uppercase tracking-wide text-slate-600 dark:text-zinc-300">{r.name}</span>
                      <span className="ml-auto rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold tabular-nums text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">{r.count}</span>
                    </button>
                  ) : (
                    <div key={r.item.issue.id} className="flex h-[58px] items-center justify-between gap-2 border-b border-slate-100 px-4 dark:border-zinc-800/80">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 text-[10px] font-extrabold tabular-nums text-slate-400 dark:text-zinc-500">{r.code}</span>
                        <span className="truncate text-xs font-semibold text-slate-800 dark:text-zinc-100" title={cleanDescription(r.item.issue.description) || r.item.issue.title}>
                          {r.item.issue.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={statusMutation.isPending}
                        onClick={() => statusMutation.mutate({ id: r.item.issue.id, status: r.item.issue.status === 'closed' ? 'open' : 'closed' })}
                        className={cn(
                          'flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold transition',
                          r.item.issue.status === 'closed'
                            ? 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30'
                            : 'bg-amber-50 text-amber-600 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30',
                        )}
                      >
                        <span className={cn('h-1.5 w-1.5 rounded-full', r.item.issue.status === 'closed' ? 'bg-emerald-500' : 'bg-amber-500')} />
                        {r.item.issue.status === 'closed' ? 'Closed' : 'Open'}
                      </button>
                    </div>
                  ),
                )}
                {rows.length === 0 && (
                  <div className="flex h-40 items-center justify-center px-6 text-center text-xs text-slate-400 dark:text-zinc-500">
                    {isLoading ? 'Loading dependencies…' : 'No dependencies match the current filters.'}
                  </div>
                )}
            </div>

            {/* RIGHT — Gantt timeline */}
            <div className="relative min-w-[560px] flex-1">
              {/* Zoom controls */}
              <div className="absolute right-3 top-2 z-20 flex items-center gap-1 rounded-full border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur dark:border-zinc-700 dark:bg-[#111113]/95">
                <button type="button" onClick={() => setPxPerDay((p) => Math.max(10, (p ?? ppd) * 0.75))} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800" title="Zoom out"><ZoomOut className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setPxPerDay((p) => Math.min(120, (p ?? ppd) * 1.33))} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800" title="Zoom in"><ZoomIn className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setPxPerDay(null)} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800" title="Fit all"><Maximize2 className="h-3.5 w-3.5" /></button>
              </div>

              <div className="w-max" style={{ width: totalW + 40 }}>
                {/* Date axis */}
                <div className="sticky top-0 z-10 flex h-11 items-end border-b border-slate-100 bg-slate-50/95 pl-10 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95" style={{ height: AXIS_H }}>
                  {days.map((d, i) => {
                    const isLabel = axisLabels.includes(d);
                    return (
                      <div key={i} className="absolute bottom-0 h-full border-l border-slate-100 dark:border-zinc-800/60" style={{ left: 40 + i * ppd, width: ppd }}>
                        {isLabel && (
                          <span className="absolute bottom-1 left-1 whitespace-nowrap text-[9px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                            {new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Rows + bars + connectors */}
                <div className="relative">
                  <div style={{ height: rows.reduce((h, r) => h + (r.kind === 'group' ? GROUP_H : ROW_H), 0) }}>
                    {/* connector SVG */}
                    <svg className="pointer-events-none absolute left-10 top-0" width={totalW} height={rows.reduce((h, r) => h + (r.kind === 'group' ? GROUP_H : ROW_H), 0)}>
                      {connectors.map((c, i) => (
                        <path key={i} d={c.d} fill="none" stroke="#94A3B8" strokeWidth="1.5" />
                      ))}
                    </svg>
                    {rows.map((r, i) => {
                      if (r.kind === 'group') {
                        return (
                          <div key={`g-${r.name}-${i}`} className="flex items-center border-b border-slate-100 bg-slate-50/60 px-4 dark:border-zinc-800/60 dark:bg-zinc-900/40" style={{ height: GROUP_H, marginLeft: 40 }}>
                            <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-300 dark:text-zinc-600">{r.name}</span>
                          </div>
                        );
                      }
                      const it = r.item;
                      const sx = ((it.start - minDay) / DAY) * ppd;
                      const ex = ((it.end - minDay) / DAY) * ppd;
                      const closed = it.issue.status === 'closed';
                      const owner = it.issue.assignedTo ? fullName(it.issue.assignedTo) : 'Unassigned';
                      const rangeLabel = `${new Date(it.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${new Date(it.end).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} | ${owner}`;
                      return (
                        <div key={it.issue.id} className="relative border-b border-slate-100/70 dark:border-zinc-800/50" style={{ height: ROW_H, marginLeft: 40 }}>
                          <div className="absolute left-1 top-1 whitespace-nowrap text-[9px] font-semibold text-slate-400 dark:text-zinc-500">{rangeLabel}</div>
                          <div
                            className={cn('absolute top-7 h-6 rounded-full transition-all', closed ? 'bg-emerald-500/85' : 'bg-amber-400/90')}
                            style={{ left: Math.max(0, sx), width: Math.max(20, ex - sx) }}
                            title={rangeLabel}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {modalOpen && (
        <CreateDependencyModal
          projects={projects}
          issues={issues}
          users={users}
          currentUserId={user?.id}
          initialProjectId={modalProject}
          onClose={() => setModalOpen(false)}
          onCreated={() => { setModalOpen(false); invalidate(); }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Create Dependency modal                                              */
/* ------------------------------------------------------------------ */

function CreateDependencyModal({ projects, issues, users, currentUserId, initialProjectId, onClose, onCreated }: any) {
  const [projectId, setProjectId] = useState(initialProjectId || '');
  const [title, setTitle] = useState('');
  const [blockerId, setBlockerId] = useState('');
  const [assigneeId, setAssigneeId] = useState(currentUserId || '');
  const [startDate, setStartDate] = useState(dstr(Date.now()));
  const [endDate, setEndDate] = useState(dstr(Date.now() + 5 * DAY));
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [error, setError] = useState('');

  const projectIssues = useMemo(
    () => issues.filter((i: Issue) => !projectId || i.project?.id === projectId || i.projectId === projectId),
    [issues, projectId],
  );

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.post('/issues', payload).then((r) => r.data),
    onSuccess: onCreated,
    onError: (e: any) => setError(e?.response?.data?.message || 'Failed to create dependency'),
  });

  const submit = () => {
    setError('');
    if (!projectId) return setError('Please select a project.');
    if (!title.trim()) return setError('Task / deliverable name is required.');
    if (!startDate || !endDate) return setError('Timeline range is required.');
    createMutation.mutate({
      title: title.trim(),
      status,
      priority: 'medium',
      projectId,
      assignedToId: assigneeId || undefined,
      dueDate: new Date(`${endDate}T23:59:59`).toISOString(),
      description: buildDescription({ start: startDate, end: endDate, blocker: blockerId || undefined }),
    });
  };

  const inputCls = 'h-10 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[90vh] w-[94vw] max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113] sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">New Dependency</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">Create a project dependency and link its blocker task.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Select Project *</label>
            <select value={projectId} onChange={(e) => { setProjectId(e.target.value); setBlockerId(''); }} className={inputCls}>
              <option value="">Choose a project…</option>
              {projects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Task / Deliverable Name *</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. SMM-03 Graphic Design" className={inputCls} />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-zinc-300">
              <Link2 className="h-3.5 w-3.5" /> Depends On / Blocked By *
            </label>
            <select value={blockerId} onChange={(e) => setBlockerId(e.target.value)} className={inputCls}>
              <option value="">No blocker — standalone</option>
              {projectIssues.map((i: Issue) => <option key={i.id} value={i.id}>{i.title}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Assignee *</label>
              <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={inputCls}>
                <option value="">Unassigned</option>
                {users.map((u: any) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Timeline Range</label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Calendar className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={cn(inputCls, 'pl-8')} />
                </div>
                <span className="text-slate-400">→</span>
                <div className="relative flex-1">
                  <Calendar className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={cn(inputCls, 'pl-8')} />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Initial Status</label>
            <div className="flex gap-2">
              {(['open', 'closed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold capitalize transition',
                    status === s
                      ? s === 'open'
                        ? 'border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-300'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-300'
                      : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-zinc-800 dark:text-zinc-400',
                  )}
                >
                  {status === s && <Check className="h-3.5 w-3.5" />}
                  {s}
                </button>
              ))}
            </div>
          </div>

          {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2.5 pt-1">
            <button type="button" onClick={onClose} className="rounded-full border border-slate-200 px-5 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900">
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#059669] px-6 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {createMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Dependency
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
