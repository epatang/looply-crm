'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, Briefcase, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Clock, Code2, Compass, Download, FolderKanban, GitBranch, Handshake, Kanban, Layers, LayoutGrid, List, Megaphone, Network, Palette, Plus, Search, Sparkles, Target, UserCheck, Users, UsersRound, X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { fullName, fmtDate } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';

const DONE = ['completed', 'approved', 'cancelled'];
const OPEN_TASK = (t: any) => !DONE.includes(t.status);

const TINTS = [
  { badge: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400', soft: 'text-emerald-600' },
  { badge: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400', soft: 'text-sky-600' },
  { badge: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400', soft: 'text-indigo-600' },
  { badge: 'bg-pink-50 text-pink-600 dark:bg-pink-500/10 dark:text-pink-400', soft: 'text-pink-600' },
  { badge: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400', soft: 'text-amber-600' },
  { badge: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400', soft: 'text-violet-600' },
  { badge: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400', soft: 'text-rose-600' },
  { badge: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-400', soft: 'text-cyan-600' },
] as const;

const ICONS: [RegExp, any][] = [
  [/account|client|business|sales|bd\b/i, Handshake],
  [/creative|design|content|brand|video|photo|studio/i, Palette],
  [/social|media|influencer|community/i, Megaphone],
  [/market|seo|growth|performance|campaign/i, Target],
  [/web|tech|develop|software|it\b|engineering|product/i, Code2],
  [/seo|content|copy|blog|editorial/i, Search],
  [/strategy|plan|research|insight|intel/i, Compass],
  [/operation|project|pm\b|delivery|prod/i, Kanban],
  [/finance|account|admin|hr|people|legal/i, Briefcase],
  [/support|service|success|servicing/i, UsersRound],
];

/** Explicit icon choices stored on the department (`icon` column). */
const DEPT_ICONS: { key: string; Icon: any; label: string }[] = [
  { key: 'handshake', Icon: Handshake, label: 'Business' },
  { key: 'users', Icon: UsersRound, label: 'Team' },
  { key: 'compass', Icon: Compass, label: 'Strategy' },
  { key: 'palette', Icon: Palette, label: 'Creative' },
  { key: 'megaphone', Icon: Megaphone, label: 'Marketing' },
  { key: 'target', Icon: Target, label: 'Performance' },
  { key: 'code', Icon: Code2, label: 'Technology' },
  { key: 'search', Icon: Search, label: 'SEO' },
  { key: 'sparkles', Icon: Sparkles, label: 'Influencer' },
  { key: 'kanban', Icon: Kanban, label: 'Operations' },
  { key: 'briefcase', Icon: Briefcase, label: 'Finance' },
  { key: 'network', Icon: Network, label: 'General' },
];

function deptMeta(d: any) {
  const name = d?.name ?? '';
  const stored = DEPT_ICONS.find((i) => i.key === d?.icon)?.Icon;
  const hit = ICONS.find(([re]) => re.test(name));
  const Icon = stored ?? hit?.[1] ?? Network;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const tint = TINTS[h % TINTS.length];
  // Custom accent color accents the glyph itself (badge keeps its pastel tint).
  const accent = d?.color && d.color.toLowerCase() !== '#10b981' ? d.color : undefined;
  return { Icon, ...tint, accent };
}

const EMPTY_FORM = { name: '', description: '', color: '#10b981', icon: '', headId: '', parentId: '', memberIds: [] as string[] };

export default function DepartmentsPage() {
  const { user, role } = useAuth();
  const canEdit = ['admin', 'super admin', 'owner'].includes(String(role ?? '').toLowerCase());
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'all' | 'mine' | 'heads'>('all');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [showInactive, setShowInactive] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modal, setModal] = useState<null | 'create' | 'edit' | 'reorganize'>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [editing, setEditing] = useState<any>(null);
  const [error, setError] = useState('');
  const [confirmArchive, setConfirmArchive] = useState<any>(null);

  const { data: departments, isLoading } = useQuery({
    queryKey: ['departments', showInactive],
    queryFn: () => api.get('/departments', { params: { includeArchived: showInactive ? 'true' : 'false' } }).then((r) => r.data),
  });
  const { data: usersData } = useQuery({ queryKey: ['users'], queryFn: () => api.get('/users').then((r) => r.data) });
  const { data: projectsData } = useQuery({ queryKey: ['projects-kpi'], queryFn: () => api.get('/projects', { params: { limit: 200 } }).then((r) => r.data) });
  const { data: tasksData } = useQuery({ queryKey: ['dept-kpi-tasks'], queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data) });

  const users: any[] = usersData?.users ?? usersData ?? [];
  const projects: any[] = projectsData?.projects ?? projectsData ?? [];
  const allTasks: any[] = tasksData?.tasks ?? tasksData ?? [];
  const deps: any[] = departments ?? [];

  const { data: deptDetail } = useQuery({
    queryKey: ['department', selectedId],
    queryFn: () => api.get(`/departments/${selectedId}`).then((r) => r.data),
    enabled: !!selectedId,
  });
  const { data: deptTasksData } = useQuery({
    queryKey: ['dept-tasks', selectedId],
    queryFn: () => api.get('/tasks', { params: { departmentId: selectedId, limit: 200 } }).then((r) => r.data),
    enabled: !!selectedId,
  });
  const deptTasks: any[] = deptTasksData?.tasks ?? deptTasksData ?? [];

  // Seed the standard company departments once per session (idempotent server-side).
  const seededRef = useRef(false);
  useEffect(() => {
    if (!canEdit || seededRef.current) return;
    seededRef.current = true;
    api.post('/departments/seed-defaults')
      .then(() => queryClient.invalidateQueries({ queryKey: ['departments'] }))
      .catch(() => {});
  }, [canEdit, queryClient]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['departments'] });
    queryClient.invalidateQueries({ queryKey: ['department'] });
    queryClient.invalidateQueries({ queryKey: ['users'] });
    queryClient.invalidateQueries({ queryKey: ['dept-tasks'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['projects-kpi'] });
  };

  // ---- KPI counts ----
  const kpis = useMemo(() => ({
    departments: deps.filter((d) => !d.isArchived).length,
    employees: deps.reduce((s, d) => s + (d._count?.members ?? 0), 0),
    projects: projects.filter((p) => !['completed', 'cancelled', 'archived'].includes(p.status)).length,
    tasks: allTasks.filter(OPEN_TASK).length,
  }), [deps, projects, allTasks]);

  // ---- Filtering ----
  const myDeptId = user?.departmentId ?? null;
  const q = search.trim().toLowerCase();
  const filtered = useMemo(() => deps.filter((d) => {
    if (tab === 'mine' && d.id !== myDeptId) return false;
    if (tab === 'heads' && !d.head) return false;
    if (q && !`${d.name} ${d.description ?? ''} ${d.head ? fullName(d.head) : ''}`.toLowerCase().includes(q)) return false;
    return true;
  }), [deps, tab, myDeptId, q]);

  const parentName = (d: any) => d.parent?.name ?? null;

  // ---- Mutations ----
  const saveDept = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        description: form.description || undefined,
        color: form.color,
        icon: form.icon || undefined,
        headId: form.headId || null,
        parentId: form.parentId || null,
      };
      if (editing) {
        return api.put(`/departments/${editing.id}`, payload).then((r) => r.data);
      }
      const created = await api.post('/departments', payload).then((r) => r.data);
      // Initial team members → assign via users endpoint
      for (const uid of form.memberIds) {
        await api.put(`/users/${uid}`, { departmentId: created.id }).catch(() => {});
      }
      return created;
    },
    onSuccess: () => { invalidate(); closeForm(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Failed to save department'),
  });

  const archiveDept = useMutation({
    mutationFn: (id: string) => api.post(`/departments/${id}/archive`).then((r) => r.data),
    onSuccess: () => { invalidate(); setConfirmArchive(null); if (selectedId === confirmArchive?.id) setSelectedId(null); },
  });

  const reorganize = useMutation({
    mutationFn: (items: { id: string; parentId: string | null; sortOrder: number }[]) =>
      api.post('/departments/reorganize', { items }).then((r) => r.data),
    onSuccess: () => { invalidate(); setModal(null); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Reorganize failed'),
  });

  const [reorgMap, setReorgMap] = useState<Record<string, string>>({});
  const openReorganize = () => {
    setReorgMap(Object.fromEntries(deps.map((d) => [d.id, d.parentId ?? ''])));
    setError('');
    setModal('reorganize');
  };

  const patchDept = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.put(`/departments/${id}`, data).then((r) => r.data),
    onSuccess: invalidate,
  });

  const assignMember = useMutation({
    mutationFn: ({ userId, departmentId }: { userId: string; departmentId: string | null }) =>
      api.put(`/users/${userId}`, { departmentId }).then((r) => r.data),
    onSuccess: invalidate,
  });

  const updateDesignation = useMutation({
    mutationFn: ({ userId, designation }: { userId: string; designation: string }) =>
      api.put(`/users/${userId}`, { profile: { designation } }).then((r) => r.data),
    onSuccess: invalidate,
  });

  const closeForm = () => { setModal(null); setEditing(null); setForm({ ...EMPTY_FORM }); setError(''); };

  const openCreate = (parentId = '') => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, parentId, memberIds: [] });
    setError('');
    setModal('create');
  };

  const openEdit = (d: any) => {
    setEditing(d);
    setForm({
      name: d.name, description: d.description ?? '', color: d.color ?? '#10b981',
      icon: d.icon ?? '', headId: d.headId ?? '', parentId: d.parentId ?? '', memberIds: [],
    });
    setError('');
    setModal('edit');
  };

  const deptName = (id: string | null | undefined) => deps.find((d) => d.id === id)?.name ?? '—';

  const exportStructure = () => {
    const blob = new Blob([JSON.stringify(deps.map((d) => ({ name: d.name, parent: parentName(d), head: d.head ? fullName(d.head) : null, members: d._count?.members ?? 0 })), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'department-structure.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Per-member open-task counts inside the open department
  const memberLoad = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of deptTasks) {
      if (!OPEN_TASK(t)) continue;
      for (const a of t.assignees ?? []) {
        const uid = a.userId ?? a.user?.id;
        if (uid) map.set(uid, (map.get(uid) ?? 0) + 1);
      }
    }
    return map;
  }, [deptTasks]);

  const pendingTasks = deptTasks.filter(OPEN_TASK).slice(0, 12);
  const activeProjects = (deptDetail?.projects ?? deps.find((d) => d.id === selectedId)?.projects ?? []).filter((p: any) => !['completed', 'cancelled', 'archived'].includes(p.status));
  const detail = deptDetail ?? deps.find((d) => d.id === selectedId);

  const kpiCards = [
    { label: 'Total Departments', count: kpis.departments, icon: Network, cls: 'bg-emerald-50/75 dark:bg-emerald-950/25 border-emerald-100 dark:border-emerald-500/20', iconCls: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400' },
    { label: 'Total Employees', count: kpis.employees, icon: Users, cls: 'bg-sky-50/75 dark:bg-sky-950/25 border-sky-100 dark:border-sky-500/20', iconCls: 'bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400' },
    { label: 'Active Projects', count: kpis.projects, icon: Layers, cls: 'bg-amber-50/75 dark:bg-amber-950/25 border-amber-100 dark:border-amber-500/20', iconCls: 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400' },
    { label: 'Open Tasks', count: kpis.tasks, icon: CheckCircle2, cls: 'bg-indigo-50/75 dark:bg-indigo-950/25 border-indigo-100 dark:border-indigo-500/20', iconCls: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400' },
  ];

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-gray-900 dark:text-zinc-100">Departments</h1>
          <p className="mt-0.5 text-[13px] text-slate-500 dark:text-zinc-400">Manage your company departments, teams and team members.</p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => openCreate()}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-[#1E5641] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-[#174333] active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" /> Add Department
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              aria-label="More actions"
            >
              <ChevronDown className="h-4 w-4 rotate-90" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 z-50 mt-1 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                  {canEdit && (
                    <button type="button" onClick={() => { setMenuOpen(false); openReorganize(); }} className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12.5px] font-medium text-slate-600 transition hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                      <GitBranch className="h-3.5 w-3.5 text-slate-400" /> Reorganize Hierarchy
                    </button>
                  )}
                  <button type="button" onClick={() => { setShowInactive((v) => !v); setMenuOpen(false); }} className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12.5px] font-medium text-slate-600 transition hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                    {showInactive ? <ArchiveRestore className="h-3.5 w-3.5 text-slate-400" /> : <Archive className="h-3.5 w-3.5 text-slate-400" />}
                    {showInactive ? 'Hide Inactive Departments' : 'Show Inactive Departments'}
                  </button>
                  <button type="button" onClick={() => { exportStructure(); setMenuOpen(false); }} className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12.5px] font-medium text-slate-600 transition hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                    <Download className="h-3.5 w-3.5 text-slate-400" /> Export Department Structure
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {kpiCards.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className={cn('flex items-center gap-3 rounded-2xl border p-3.5', k.cls)}>
              <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', k.iconCls)}><Icon className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-[22px] font-bold leading-none tabular-nums text-gray-900 dark:text-zinc-100">{k.count}</span>
                <span className="mt-1 block truncate text-[11.5px] font-medium text-slate-500 dark:text-zinc-400">{k.label}</span>
              </span>
            </div>
          );
        })}
      </div>

      {/* Tabs + controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 no-scrollbar dark:border-zinc-800">
          {([
            { key: 'all', label: `All Departments (${deps.filter((d) => !d.isArchived).length})` },
            { key: 'mine', label: 'My Department' },
            { key: 'heads', label: 'Department Heads' },
          ] as const).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'relative shrink-0 px-3.5 pb-2.5 text-[13px] transition-colors',
                tab === t.key ? 'border-b-2 border-[#1E5641] font-semibold text-[#1E5641] dark:border-emerald-400 dark:text-emerald-400' : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search departments..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-[12.5px] outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 sm:w-56"
            />
          </label>
          <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-700">
            <button type="button" onClick={() => setView('grid')} className={cn('flex h-9 w-9 items-center justify-center transition', view === 'grid' ? 'bg-[#1E5641] text-white' : 'bg-white text-slate-500 hover:bg-slate-50 dark:bg-zinc-900 dark:text-zinc-400')} aria-label="Grid view"><LayoutGrid className="h-4 w-4" /></button>
            <button type="button" onClick={() => setView('list')} className={cn('flex h-9 w-9 items-center justify-center border-l border-slate-200 transition dark:border-zinc-700', view === 'list' ? 'bg-[#1E5641] text-white' : 'bg-white text-slate-500 hover:bg-slate-50 dark:bg-zinc-900 dark:text-zinc-400')} aria-label="List view"><List className="h-4 w-4" /></button>
          </div>
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex h-56 items-center justify-center"><div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-emerald-600" /></div>
      ) : tab === 'heads' ? (
        <HeadsDirectory deps={filtered} onOpen={setSelectedId} />
      ) : view === 'list' ? (
        <DeptTree deps={filtered} onOpen={setSelectedId} depth={0} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((d) => {
            const meta = deptMeta(d);
            const Icon = meta.Icon;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedId(d.id)}
                className="group flex items-center gap-3.5 rounded-2xl border-[1.5px] border-emerald-500/60 bg-emerald-50/15 p-4 text-left transition-all duration-200 hover:border-emerald-600 hover:bg-emerald-50/35 hover:shadow-sm dark:border-emerald-500/40 dark:bg-emerald-950/15 dark:hover:border-emerald-400 dark:hover:bg-emerald-950/30"
              >
                <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', meta.badge)}><Icon className="h-5 w-5" style={meta.accent ? { color: meta.accent } : undefined} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[14px] font-bold text-gray-900 dark:text-zinc-100">{d.name}</span>
                    {d.isArchived && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-px text-[9px] font-bold uppercase text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">Inactive</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-slate-500 dark:text-zinc-400">{d.description || 'No description'}</span>
                  {parentName(d) && <span className="mt-0.5 block truncate text-[10.5px] font-medium text-slate-400 dark:text-zinc-500">↳ {parentName(d)}</span>}
                  <span className="mt-1.5 flex items-center gap-3 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                    <span className="flex items-center gap-1"><Users className="h-3 w-3" />{d._count?.members ?? 0} Members</span>
                    <span className="flex items-center gap-1"><FolderKanban className="h-3 w-3" />{d._count?.projects ?? 0} Projects</span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-emerald-500 dark:text-zinc-600" />
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full rounded-2xl border border-dashed border-slate-200 p-12 text-center text-[13px] text-slate-400 dark:border-zinc-800 dark:text-zinc-500">
              No departments match this view.
            </div>
          )}
        </div>
      )}

      {/* Department profile drawer */}
      {selectedId && detail && (
        <DeptDrawer
          dept={detail}
          memberLoad={memberLoad}
          users={users}
          allDepts={deps}
          canEdit={canEdit}
          onClose={() => setSelectedId(null)}
          onOpen={setSelectedId}
          onEdit={() => openEdit(detail)}
          onAddSub={() => openCreate(detail.id)}
          onArchive={() => setConfirmArchive(detail)}
          patchDept={patchDept.mutate}
          assignMember={assignMember.mutate}
          updateDesignation={updateDesignation.mutate}
          pendingTasks={pendingTasks}
          activeProjects={activeProjects}
          onReorganize={openReorganize}
        />
      )}

      {/* Add / Edit modal */}
      {modal === 'create' || modal === 'edit' ? (
        <DeptFormModal
          editing={editing}
          form={form}
          setForm={setForm}
          users={users}
          deps={deps}
          error={error}
          pending={saveDept.isPending}
          onClose={closeForm}
          onSubmit={() => { setError(''); saveDept.mutate(); }}
        />
      ) : null}

      {/* Reorganize modal */}
      {modal === 'reorganize' && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" onClick={() => setModal(null)}>
          <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-zinc-800">
              <div>
                <h2 className="text-[15px] font-bold text-gray-900 dark:text-zinc-100">Reorganize Hierarchy</h2>
                <p className="text-[11.5px] text-slate-500 dark:text-zinc-400">Choose a parent department for each entry.</p>
              </div>
              <button type="button" onClick={() => setModal(null)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" aria-label="Close"><X className="h-4.5 w-4.5" /></button>
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
              {deps.filter((d) => !d.isArchived).map((d) => (
                <div key={d.id} className="flex items-center gap-2">
                  <span className="w-36 truncate text-[12.5px] font-semibold text-gray-700 dark:text-zinc-200">{d.name}</span>
                  <select
                    value={reorgMap[d.id] ?? ''}
                    onChange={(e) => setReorgMap((m) => ({ ...m, [d.id]: e.target.value }))}
                    className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <option value="">— Top level —</option>
                    {deps.filter((o) => o.id !== d.id && !o.isArchived).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </div>
              ))}
              {error && <p className="text-[12px] font-medium text-rose-600 dark:text-rose-400">{error}</p>}
            </div>
            <div className="flex gap-2 border-t border-slate-100 p-4 dark:border-zinc-800">
              <button type="button" onClick={() => setModal(null)} className="h-9 flex-1 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">Cancel</button>
              <button
                type="button"
                disabled={reorganize.isPending}
                onClick={() => reorganize.mutate(deps.map((d, i) => ({ id: d.id, parentId: reorgMap[d.id] || null, sortOrder: i })))}
                className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1E5641] text-[12.5px] font-semibold text-white transition hover:bg-[#174333] disabled:opacity-50"
              >
                {reorganize.isPending ? 'Saving…' : 'Save Structure'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Deactivate confirm */}
      {confirmArchive && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" onClick={() => setConfirmArchive(null)}>
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[14px] font-bold text-gray-900 dark:text-zinc-100">{confirmArchive.isArchived ? 'Reactivate' : 'Deactivate'} “{confirmArchive.name}”?</h3>
            <p className="mt-1.5 text-[12px] text-slate-500 dark:text-zinc-400">
              {confirmArchive.isArchived ? 'It will reappear in the active department lists.' : 'It will be hidden from active lists; members, projects and history are preserved.'}
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setConfirmArchive(null)} className="h-9 flex-1 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 dark:border-zinc-700 dark:text-zinc-300">Cancel</button>
              <button
                type="button"
                disabled={archiveDept.isPending}
                onClick={() => archiveDept.mutate(confirmArchive.id)}
                className={cn('h-9 flex-1 rounded-lg text-[12.5px] font-semibold text-white transition disabled:opacity-50', confirmArchive.isArchived ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700')}
              >
                {confirmArchive.isArchived ? 'Reactivate' : 'Deactivate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Department Heads directory tab ---------- */
function HeadsDirectory({ deps, onOpen }: { deps: any[]; onOpen: (id: string) => void }) {
  const withHeads = deps.filter((d) => d.head);
  if (!withHeads.length) {
    return <div className="rounded-2xl border border-dashed border-slate-200 p-12 text-center text-[13px] text-slate-400 dark:border-zinc-800 dark:text-zinc-500">No department heads assigned yet.</div>;
  }
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {withHeads.map((d) => {
        const meta = deptMeta(d);
        const Icon = meta.Icon;
        const chain: string[] = [];
        let cur = d;
        const seen = new Set<string>();
        while (cur?.parent && !seen.has(cur.parent.id)) { seen.add(cur.parent.id); chain.unshift(cur.parent.name); cur = deps.find((x) => x.id === cur.parent.id); }
        return (
          <button key={d.id} type="button" onClick={() => onOpen(d.id)} className="flex items-center gap-3 rounded-2xl border-[1.5px] border-emerald-500/60 bg-emerald-50/15 p-4 text-left transition-all duration-200 hover:border-emerald-600 hover:bg-emerald-50/35 hover:shadow-sm dark:border-emerald-500/40 dark:bg-emerald-950/15 dark:hover:border-emerald-400 dark:hover:bg-emerald-950/30">
            <UserAvatar user={d.head} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-bold text-gray-900 dark:text-zinc-100">{fullName(d.head)}</span>
              <span className="block truncate text-[11.5px] text-slate-500 dark:text-zinc-400">{d.head.employeeProfile?.designation ?? 'Department Head'}</span>
              <span className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <span className={cn('flex h-5 w-5 items-center justify-center rounded-md', meta.badge)}><Icon className="h-3 w-3" style={meta.accent ? { color: meta.accent } : undefined} /></span>
                {d.name}{chain.length ? ` · reports to ${chain.join(' → ')}` : ''}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-zinc-600" />
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Hierarchy list view ---------- */
function DeptTree({ deps, onOpen, depth }: { deps: any[]; onOpen: (id: string) => void; depth: number }) {
  const roots = deps.filter((d) => !d.parentId || !deps.some((p) => p.id === d.parentId));
  const render = (list: any[], lvl: number) => list.map((d) => {
    const children = deps.filter((c) => c.parentId === d.id);
    const meta = deptMeta(d);
    const Icon = meta.Icon;
    return (
      <div key={d.id}>
        <button
          type="button"
          onClick={() => onOpen(d.id)}
          style={{ paddingLeft: `${12 + lvl * 22}px` }}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-zinc-800/60"
        >
          {children.length > 0 && <GitBranch className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
          <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-md', meta.badge)}><Icon className="h-3.5 w-3.5" style={meta.accent ? { color: meta.accent } : undefined} /></span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{d.name}</span>
          <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">{d._count?.members ?? 0} members</span>
          <ChevronRight className="h-3.5 w-3.5 text-slate-300 dark:text-zinc-600" />
        </button>
        {children.length > 0 && render(children, lvl + 1)}
      </div>
    );
  });
  return <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900">{render(roots, depth)}</div>;
}

/* ---------- Department profile drawer ---------- */
function DeptDrawer({
  dept, memberLoad, users, allDepts, canEdit, onClose, onOpen, onEdit, onAddSub, onArchive, onReorganize,
  patchDept, assignMember, updateDesignation, pendingTasks, activeProjects,
}: {
  dept: any; memberLoad: Map<string, number>; users: any[]; allDepts: any[];
  canEdit: boolean; onClose: () => void; onOpen: (id: string) => void;
  onEdit: () => void; onAddSub: () => void; onArchive: () => void; onReorganize: () => void;
  patchDept: (v: { id: string; data: any }) => void;
  assignMember: (v: { userId: string; departmentId: string | null }) => void;
  updateDesignation: (v: { userId: string; designation: string }) => void;
  pendingTasks: any[]; activeProjects: any[];
}) {
  const [headDraft, setHeadDraft] = useState('');
  const [assignDraft, setAssignDraft] = useState('');
  const [editingDesig, setEditingDesig] = useState<string | null>(null);
  const [desigDraft, setDesigDraft] = useState('');
  const meta = deptMeta(dept);
  const Icon = meta.Icon;
  const members: any[] = dept.members ?? [];
  const children: any[] = dept.children ?? allDepts.filter((d) => d.parentId === dept.id && !d.isArchived);
  const assigneeName = (t: any) => {
    const a = t.assignees?.[0]?.user ?? t.assignees?.[0];
    return a ? fullName(a) : 'Unassigned';
  };

  return (
    <div className="fixed inset-0 z-[75]">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-full max-w-[460px] flex-col border-l border-slate-200 bg-white shadow-2xl animate-slide-in-right dark:border-zinc-800 dark:bg-zinc-900 sm:w-[460px]">
        {/* Header */}
        <div className="border-b border-slate-100 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-start gap-3">
            <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', meta.badge)}><Icon className="h-5 w-5" style={meta.accent ? { color: meta.accent } : undefined} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[16px] font-bold text-gray-900 dark:text-zinc-100">{dept.name}</h2>
                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', dept.isArchived ? 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400')}>{dept.isArchived ? 'Inactive' : 'Active'}</span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[12px] text-slate-500 dark:text-zinc-400">{dept.description || 'No description'}</p>
            </div>
            <button type="button" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" aria-label="Close"><X className="h-4.5 w-4.5" /></button>
          </div>
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={onEdit} className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"><ClipboardList className="h-3.5 w-3.5" /> Edit Department</button>
              <button type="button" onClick={onReorganize} className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"><GitBranch className="h-3.5 w-3.5" /> Move</button>
              <button type="button" onClick={onAddSub} className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"><Plus className="h-3.5 w-3.5" /> Add Sub-Department</button>
              <button type="button" onClick={onArchive} className={cn('flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-semibold transition', dept.isArchived ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-400' : 'border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400')}>
                {dept.isArchived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />} {dept.isArchived ? 'Reactivate' : 'Deactivate'}
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {/* Head + reports-to */}
          <div className="rounded-xl border border-slate-100 p-3.5 dark:border-zinc-800">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Department Head</p>
            {dept.head ? (
              <div className="flex items-center gap-2.5">
                <UserAvatar user={dept.head} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-gray-900 dark:text-zinc-100">{fullName(dept.head)}</p>
                  <p className="truncate text-[11px] text-slate-500 dark:text-zinc-400">{dept.head.employeeProfile?.designation ?? dept.head.email ?? '—'}</p>
                </div>
              </div>
            ) : <p className="text-[12px] text-slate-400 dark:text-zinc-500">No head assigned</p>}
            {canEdit && (
              <div className="mt-2.5 flex gap-2">
                <select
                  value={headDraft || dept.headId || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setHeadDraft(v);
                    patchDept({ id: dept.id, data: { headId: v || null } });
                  }}
                  className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <option value="">— No head —</option>
                  {users.map((u: any) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
                </select>
              </div>
            )}
            {dept.parent && (
              <button type="button" onClick={() => onOpen(dept.parent.id)} className="mt-2.5 flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-700 transition hover:underline dark:text-emerald-400">
                <GitBranch className="h-3 w-3" /> Reports to {dept.parent.name}
              </button>
            )}
          </div>

          {/* Sub-departments */}
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Sub-Departments ({children.length})</p>
            {children.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-[11.5px] text-slate-400 dark:border-zinc-700 dark:text-zinc-500">No sub-departments</p>
            ) : (
              <div className="space-y-1.5">
                {children.map((c: any) => {
                  const cm = deptMeta(c);
                  const CI = cm.Icon;
                  return (
                    <div key={c.id} className="flex items-center gap-1">
                      <button type="button" onClick={() => onOpen(c.id)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 text-left transition hover:border-emerald-200 hover:bg-emerald-50/40 dark:border-zinc-800 dark:hover:border-emerald-500/30 dark:hover:bg-emerald-500/5">
                        <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg', cm.badge)}><CI className="h-3.5 w-3.5" style={cm.accent ? { color: cm.accent } : undefined} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{c.name}</span>
                          <span className="block text-[10.5px] text-slate-400 dark:text-zinc-500">{c._count?.members ?? 0} members · {c._count?.projects ?? 0} projects</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-zinc-600" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          title="Reassign parent"
                          onClick={onReorganize}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800"
                        >
                          <GitBranch className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Employees & designations */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Employees &amp; Designations ({members.length})</p>
            </div>
            <div className="space-y-1.5">
              {members.map((u: any) => {
                const desig = u.employeeProfile?.designation ?? u.roles?.[0]?.role?.name ?? '—';
                const load = memberLoad.get(u.id) ?? 0;
                return (
                  <div key={u.id} className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 dark:border-zinc-800">
                    <UserAvatar user={u} size="sm" />
                    <div className="min-w-0 flex-1">
                      {editingDesig === u.id ? (
                        <input
                          autoFocus
                          value={desigDraft}
                          onChange={(e) => setDesigDraft(e.target.value)}
                          onBlur={() => { updateDesignation({ userId: u.id, designation: desigDraft.trim() || desig }); setEditingDesig(null); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditingDesig(null); }}
                          className="h-6 w-full rounded border border-emerald-300 px-1.5 text-[11.5px] outline-none dark:border-emerald-500/40 dark:bg-zinc-900"
                        />
                      ) : (
                        <>
                          <p className="truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(u)}</p>
                          <p className="truncate text-[10.5px] text-slate-400 dark:text-zinc-500">{desig}</p>
                        </>
                      )}
                    </div>
                    {load > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">{load} open</span>}
                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" title="Edit designation" onClick={() => { setEditingDesig(u.id); setDesigDraft(desig === '—' ? '' : desig); }} className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800"><ClipboardList className="h-3 w-3" /></button>
                        <select
                          value=""
                          onChange={(e) => {
                            const v = e.target.value;
                            if (!v) return;
                            if (v === '__remove') assignMember({ userId: u.id, departmentId: null });
                            else assignMember({ userId: u.id, departmentId: v });
                          }}
                          className="h-6 rounded border border-slate-200 bg-white px-1 text-[10.5px] text-slate-500 outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                          title="Transfer / remove member"
                        >
                          <option value="">Move…</option>
                          {allDepts.filter((d) => d.id !== dept.id && !d.isArchived).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                          <option value="__remove">Remove from dept</option>
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
              {members.length === 0 && <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-[11.5px] text-slate-400 dark:border-zinc-700 dark:text-zinc-500">No members in this department</p>}
            </div>
            {canEdit && (
              <div className="mt-2 flex gap-2">
                <select value={assignDraft} onChange={(e) => setAssignDraft(e.target.value)} className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                  <option value="">+ Assign member…</option>
                  {users.filter((u: any) => u.isActive && !(dept.members ?? []).some((m: any) => m.id === u.id)).map((u: any) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
                </select>
                <button
                  type="button"
                  disabled={!assignDraft}
                  onClick={() => { assignMember({ userId: assignDraft, departmentId: dept.id }); setAssignDraft(''); }}
                  className="flex h-8 items-center gap-1 rounded-lg bg-[#1E5641] px-3 text-[12px] font-semibold text-white transition hover:bg-[#174333] disabled:opacity-40"
                >
                  <UserCheck className="h-3.5 w-3.5" /> Assign
                </button>
              </div>
            )}
          </div>

          {/* Active projects */}
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Active Projects ({activeProjects.length})</p>
            {activeProjects.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-[11.5px] text-slate-400 dark:border-zinc-700 dark:text-zinc-500">No active projects</p>
            ) : (
              <div className="space-y-1.5">
                {activeProjects.slice(0, 8).map((p: any) => (
                  <Link key={p.id} href="/projects" className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 transition hover:border-emerald-200 hover:bg-emerald-50/40 dark:border-zinc-800 dark:hover:border-emerald-500/30 dark:hover:bg-emerald-500/5">
                    <FolderKanban className="h-4 w-4 shrink-0 text-emerald-500" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{p.name}</span>
                      <span className="block truncate text-[10.5px] text-slate-400 dark:text-zinc-500">{p.client?.name ?? p.clientName ?? '—'} · {p.status}</span>
                    </span>
                    <span className="shrink-0 text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{p.progress ?? 0}%</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Pending tasks */}
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Pending Tasks ({pendingTasks.length})</p>
            {pendingTasks.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-[11.5px] text-slate-400 dark:border-zinc-700 dark:text-zinc-500">No pending tasks</p>
            ) : (
              <div className="space-y-1.5">
                {pendingTasks.map((t: any) => (
                  <Link key={t.id} href={`/tasks/${t.id}`} className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 transition hover:border-emerald-200 hover:bg-emerald-50/40 dark:border-zinc-800 dark:hover:border-emerald-500/30 dark:hover:bg-emerald-500/5">
                    <Clock className="h-4 w-4 shrink-0 text-amber-500" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{t.title}</span>
                      <span className="block truncate text-[10.5px] text-slate-400 dark:text-zinc-500">{assigneeName(t)}{t.deadline ? ` · due ${fmtDate(t.deadline)}` : ''}</span>
                    </span>
                    <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold capitalize', (t.priority === 'high' || t.priority === 'urgent') ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : t.priority === 'low' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300')}>{t.priority ?? 'medium'}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Add / Edit department modal ---------- */
function DeptFormModal({
  editing, form, setForm, users, deps, error, pending, onClose, onSubmit,
}: {
  editing: any; form: any; setForm: (f: any) => void; users: any[]; deps: any[];
  error: string; pending: boolean; onClose: () => void; onSubmit: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" onClick={onClose}>
      <form
        onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
        className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-gray-900 dark:text-zinc-100">{editing ? 'Edit' : 'Add'} Department</h2>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" aria-label="Close"><X className="h-4.5 w-4.5" /></button>
        </div>
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Creative & Production" className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] outline-none focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Description</label>
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What does this department do?" className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Accent Color</label>
              <div className="flex items-center gap-2">
                <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-9 w-12 cursor-pointer rounded-lg border border-slate-200 dark:border-zinc-700" />
                <span className="font-mono text-[11px] text-slate-400">{form.color}</span>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Department Head</label>
              <select value={form.headId} onChange={(e) => setForm({ ...form, headId: e.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] outline-none focus:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                <option value="">— None —</option>
                {users.map((u: any) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Icon</label>
            <div className="grid grid-cols-6 gap-1.5">
              {DEPT_ICONS.map((opt) => {
                const OI = opt.Icon;
                const active = form.icon === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    title={opt.label}
                    onClick={() => setForm({ ...form, icon: active ? '' : opt.key })}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-lg border transition',
                      active
                        ? 'border-[#1E5641] bg-emerald-50 text-[#1E5641] dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-400'
                        : 'border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600 dark:border-zinc-700 dark:text-zinc-500 dark:hover:border-zinc-600',
                    )}
                  >
                    <OI className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Parent Department <span className="normal-case text-slate-400">(optional — creates a sub-department)</span></label>
            <select value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] outline-none focus:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              <option value="">— Top level —</option>
              {deps.filter((d) => d.id !== editing?.id && !d.isArchived).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          {!editing && (
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Initial Team Members</label>
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-zinc-700">
                {users.filter((u: any) => u.isActive).map((u: any) => (
                  <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[12px] text-gray-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                    <input
                      type="checkbox"
                      checked={form.memberIds.includes(u.id)}
                      onChange={(e) => setForm({ ...form, memberIds: e.target.checked ? [...form.memberIds, u.id] : form.memberIds.filter((id: string) => id !== u.id) })}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    {fullName(u)}
                  </label>
                ))}
              </div>
            </div>
          )}
          {error && <p className="text-[12px] font-medium text-rose-600 dark:text-rose-400">{error}</p>}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="h-9 flex-1 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">Cancel</button>
            <button type="submit" disabled={pending} className="flex h-9 flex-1 items-center justify-center rounded-lg bg-[#1E5641] text-[12.5px] font-semibold text-white transition hover:bg-[#174333] disabled:opacity-50">
              {pending ? 'Saving…' : editing ? 'Save Changes' : 'Create Department'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
