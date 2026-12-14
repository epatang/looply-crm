'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  X, Layers, UserPlus, CalendarSync, Plus, Trash2, Save, Zap, Users, Loader2,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useToast, errorMessage } from '@/components/ui/toast';
import { fullName, fmtDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DateTimePicker } from '@/components/ui/date-time-picker';

const TPL_KEY = 'looply_project_templates_v1';

interface TemplateTask { title: string; dayOffset: number }
interface ProjectTemplate {
  id: string;
  name: string;
  description?: string;
  durationDays: number;
  priority: string;
  tasks: TemplateTask[];
  createdAt: string;
}

const PRESET_TEMPLATES: Omit<ProjectTemplate, 'id' | 'createdAt'>[] = [
  {
    name: '24-Day SMM Package', description: 'Full monthly social media management cycle', durationDays: 24, priority: 'high',
    tasks: [
      { title: 'Strategy & content calendar', dayOffset: 1 },
      { title: 'Brand kit refresh', dayOffset: 2 },
      { title: 'Reels batch 1 (4 posts)', dayOffset: 5 },
      { title: 'Carousel set A', dayOffset: 7 },
      { title: 'Static posts week 1', dayOffset: 8 },
      { title: 'Stories & engagement', dayOffset: 10 },
      { title: 'Reels batch 2', dayOffset: 12 },
      { title: 'Carousel set B', dayOffset: 14 },
      { title: 'Static posts week 2', dayOffset: 15 },
      { title: 'Reels batch 3', dayOffset: 19 },
      { title: 'Monthly report & insights', dayOffset: 23 },
    ],
  },
  {
    name: 'Website Launch', description: 'Design → build → QA → go-live', durationDays: 15, priority: 'high',
    tasks: [
      { title: 'Discovery & sitemap', dayOffset: 1 },
      { title: 'UI wireframes', dayOffset: 3 },
      { title: 'Homepage design', dayOffset: 5 },
      { title: 'Inner pages design', dayOffset: 8 },
      { title: 'Frontend build', dayOffset: 10 },
      { title: 'Content population', dayOffset: 12 },
      { title: 'QA & cross-browser test', dayOffset: 14 },
      { title: 'Go-live & handover', dayOffset: 15 },
    ],
  },
  {
    name: 'Brand Shoot', description: 'Photo + video brand content day', durationDays: 7, priority: 'medium',
    tasks: [
      { title: 'Shot list & moodboard', dayOffset: 1 },
      { title: 'Location & model booking', dayOffset: 2 },
      { title: 'Photography day', dayOffset: 4 },
      { title: 'Video shoot', dayOffset: 4 },
      { title: 'Editing & retouching', dayOffset: 6 },
      { title: 'Asset delivery', dayOffset: 7 },
    ],
  },
];

function loadTemplates(): ProjectTemplate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TPL_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}

const inputCls = 'h-9 w-full rounded-lg border border-slate-200 bg-white dark:bg-[#111113] px-2.5 text-xs outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100';
const labelCls = 'mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400';

export function ProjectAllotment({
  open, onClose, users, projects, tasks, onChanged,
}: {
  open: boolean;
  onClose: () => void;
  users: any[];
  projects: any[];
  tasks: any[];
  onChanged?: () => void;
}) {
  const [tab, setTab] = useState<'templates' | 'assign' | 'calendar'>('templates');
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [showTplForm, setShowTplForm] = useState(false);
  const [allotTpl, setAllotTpl] = useState<ProjectTemplate | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  useEffect(() => { if (open) { setTemplates(loadTemplates()); setHydrated(true); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  useEffect(() => { if (hydrated) localStorage.setItem(TPL_KEY, JSON.stringify(templates)); }, [templates, hydrated]);

  // seed presets once
  useEffect(() => {
    if (!hydrated) return;
    setTemplates((prev) => {
      if (prev.length) return prev;
      const seeded = PRESET_TEMPLATES.map((t, i) => ({ ...t, id: `preset-${i}`, createdAt: new Date().toISOString() }));
      return seeded;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  const employeeOptions = useMemo(() => {
    const NON = ['Super Admin', 'Admin', 'Project Manager', 'HR Manager', 'Client'];
    const seen = new Set<string>();
    return (users ?? []).filter((u) => {
      if (u.isActive === false || (u.roleNames ?? []).some((r: string) => NON.includes(r))) return false;
      const key = u.id ?? u.email;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [users]);

  const clientOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) if (p.client?.id && p.client?.name) map.set(p.client.id, p.client.name);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [projects]);

  const tabs = [
    { key: 'templates' as const, label: 'Templates', icon: Layers },
    { key: 'assign' as const, label: 'Assign Team', icon: UserPlus },
    { key: 'calendar' as const, label: 'Calendar Sync', icon: CalendarSync },
  ];

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          >
          <motion.div
            className="flex h-[85vh] w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl md:h-[72vh] md:w-[70vw] md:max-w-5xl"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white dark:bg-[#111113] px-6 py-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={onClose}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 transition hover:bg-emerald-50 dark:bg-emerald-500/10"
                >
                  ← Back to Projects
                </button>
                <div className="hidden h-6 w-px bg-slate-200 sm:block" />
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">Project Allotment</h2>
                  <p className="text-[10px] text-slate-400">Templates · Team assignment · Calendar sync</p>
                </div>
              </div>
              <button onClick={onClose} className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 px-3 text-[11px] font-bold text-slate-500 dark:text-zinc-400 transition hover:bg-slate-50 dark:hover:bg-zinc-800">
                Close <kbd className="rounded bg-slate-100 dark:bg-zinc-800 px-1 text-[9px] dark:text-zinc-300">Esc</kbd>
              </button>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 border-b border-slate-100 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 px-4 py-2">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    'relative flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold transition-colors',
                    tab === t.key ? 'text-white' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200',
                  )}
                >
                  {tab === t.key && <motion.span layoutId="pa-tab-pill" className="absolute inset-0 rounded-lg bg-emerald-600" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
                  <t.icon className="relative h-3.5 w-3.5" />
                  <span className="relative hidden sm:inline">{t.label}</span>
                </button>
              ))}
            </div>

            <div className="mx-auto w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-6">
              {tab === 'templates' && (
                <TemplatesTab
                  templates={templates}
                  setTemplates={setTemplates}
                  showForm={showTplForm} setShowForm={setShowTplForm}
                  onAllot={setAllotTpl}
                />
              )}
              {tab === 'assign' && (
                <AssignTab
                  projects={projects} tasks={tasks} users={employeeOptions} allUsers={users}
                  onDone={() => { queryClient.invalidateQueries({ queryKey: ['projects'] }); queryClient.invalidateQueries({ queryKey: ['tasks'] }); onChanged?.(); }}
                  toast={toast}
                />
              )}
              {tab === 'calendar' && (
                <CalendarSyncTab tasks={tasks} />
              )}
            </div>
          </motion.div>
          </motion.div>

          {/* Allot modal */}
          <AnimatePresence>
            {allotTpl && (
              <AllotModal
                tpl={allotTpl}
                clients={clientOptions}
                employees={employeeOptions}
                onClose={() => setAllotTpl(null)}
                onDone={() => { setAllotTpl(null); queryClient.invalidateQueries({ queryKey: ['projects'] }); queryClient.invalidateQueries({ queryKey: ['tasks'] }); onChanged?.(); }}
                toast={toast}
              />
            )}
          </AnimatePresence>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ================= Templates tab ================= */
function TemplatesTab({
  templates, setTemplates, showForm, setShowForm, onAllot,
}: {
  templates: ProjectTemplate[];
  setTemplates: React.Dispatch<React.SetStateAction<ProjectTemplate[]>>;
  showForm: boolean;
  setShowForm: React.Dispatch<React.SetStateAction<boolean>>;
  onAllot: (t: ProjectTemplate) => void;
}) {
  const [form, setForm] = useState({ name: '', description: '', durationDays: 14, priority: 'medium', tasks: [{ title: '', dayOffset: 1 }] });
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = () => {
    const tasks = form.tasks.filter((t: any) => t.title.trim()).map((t: any, i: number) => ({ title: t.title.trim(), dayOffset: t.dayOffset || i + 1 }));
    if (!form.name.trim() || !tasks.length) return;
    setTemplates((prev: ProjectTemplate[]) => [{
      id: `tpl-${Date.now()}`, name: form.name.trim(), description: form.description || undefined,
      durationDays: Number(form.durationDays) || 14, priority: form.priority, tasks,
      createdAt: new Date().toISOString(),
    }, ...prev]);
    setForm({ name: '', description: '', durationDays: 14, priority: 'medium', tasks: [{ title: '', dayOffset: 1 }] });
    setShowForm(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{templates.length} template{templates.length === 1 ? '' : 's'}</p>
        <button onClick={() => setShowForm((v: boolean) => !v)} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700">
          <Plus className="h-3 w-3" /> New Template
        </button>
      </div>

      <AnimatePresence>
        {showForm && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-500/10/40 p-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2"><label className={labelCls}>Template name</label><input value={form.name} onChange={set('name')} placeholder="e.g. Diwali Campaign Pack" className={inputCls} /></div>
              <div className="col-span-2"><label className={labelCls}>Description</label><input value={form.description} onChange={set('description')} placeholder="What this package includes" className={inputCls} /></div>
              <div><label className={labelCls}>Duration (days)</label><input type="number" min={1} value={form.durationDays} onChange={set('durationDays')} className={inputCls} /></div>
              <div><label className={labelCls}>Priority</label>
                <select value={form.priority} onChange={set('priority')} className={inputCls}>
                  {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
            </div>
            <p className="mb-1 mt-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Deliverables / milestones</p>
            <div className="space-y-1.5">
              {form.tasks.map((t: any, i: number) => (
                <div key={i} className="flex items-center gap-1.5">
                  <input type="number" min={1} value={t.dayOffset} onChange={(e) => setForm((f: any) => ({ ...f, tasks: f.tasks.map((x: any, j: number) => j === i ? { ...x, dayOffset: Number(e.target.value) } : x) }))} className="h-8 w-16 rounded-lg border border-slate-200 px-2 text-[11px]" title="Day offset" />
                  <input value={t.title} onChange={(e) => setForm((f: any) => ({ ...f, tasks: f.tasks.map((x: any, j: number) => j === i ? { ...x, title: e.target.value } : x) }))} placeholder={`Deliverable ${i + 1}`} className={cn(inputCls, 'flex-1')} />
                  <button onClick={() => setForm((f: any) => ({ ...f, tasks: f.tasks.filter((_: any, j: number) => j !== i) }))} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              <button onClick={() => setForm((f: any) => ({ ...f, tasks: [...f.tasks, { title: '', dayOffset: f.tasks.length + 1 }] }))} className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:text-emerald-400"><Plus className="h-3 w-3" /> Add deliverable</button>
            </div>
            <button onClick={save} disabled={!form.name.trim()} className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40">
              <Save className="h-3.5 w-3.5" /> Save Template
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {templates.map((t) => (
        <motion.div key={t.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-slate-200 bg-white dark:bg-[#111113] p-3.5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold text-slate-800 dark:text-zinc-100">{t.name}</p>
              <p className="text-[10px] text-slate-400">{t.durationDays} days · {t.priority} priority · {t.tasks.length} deliverables</p>
            </div>
            <button onClick={() => setTemplates((prev: ProjectTemplate[]) => prev.filter((x) => x.id !== t.id))} className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {t.tasks.slice(0, 4).map((x, i) => (
              <span key={i} className="rounded-full bg-slate-50 dark:bg-zinc-800 px-2 py-0.5 text-[9px] font-semibold text-slate-500 dark:text-zinc-300 ring-1 ring-slate-100 dark:ring-zinc-700">D{x.dayOffset} · {x.title.length > 24 ? x.title.slice(0, 24) + '…' : x.title}</span>
            ))}
            {t.tasks.length > 4 && <span className="rounded-full bg-slate-50 dark:bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-slate-400 dark:text-zinc-400 ring-1 ring-slate-100 dark:ring-zinc-700">+{t.tasks.length - 4} more</span>}
          </div>
          <button onClick={() => onAllot(t)} className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-xs font-bold text-white transition hover:bg-emerald-600">
            <Zap className="h-3.5 w-3.5" /> Allot to Client / Project
          </button>
        </motion.div>
      ))}
      </div>
      {!templates.length && <p className="py-8 text-center text-xs text-slate-400">No templates yet — create one or use the presets.</p>}
    </div>
  );
}

/* ================= Allot modal ================= */
function AllotModal({ tpl, clients, employees, onClose, onDone, toast }: any) {
  const [form, setForm] = useState({
    name: tpl.name, clientId: '', startDate: new Date().toISOString().slice(0, 10),
    priority: tpl.priority, assignees: [] as string[], description: tpl.description ?? '',
  });
  const toggle = (id: string) => setForm((f) => ({ ...f, assignees: f.assignees.includes(id) ? f.assignees.filter((x) => x !== id) : [...f.assignees, id] }));

  const mutation = useMutation({
    mutationFn: () => {
      const start = new Date(form.startDate);
      const deadline = new Date(start.getTime() + tpl.durationDays * 86400000);
      return api.post('/projects', {
        name: form.name,
        description: form.description || undefined,
        clientId: form.clientId || undefined,
        priority: form.priority,
        projectType: 'one_time',
        status: 'active',
        startDate: start.toISOString(),
        deadline: deadline.toISOString(),
        assignedEmployeeIds: form.assignees.length ? form.assignees : undefined,
        taskTemplate: tpl.tasks.map((t: TemplateTask) => ({ title: t.title, dayOffset: t.dayOffset })),
      }).then((r) => r.data);
    },
    onSuccess: () => { toast.success('Project allotted', 'Template deliverables scheduled — check the Content Calendar below.'); onDone(); },
    onError: (e) => toast.error('Allotment failed', errorMessage(e, 'Could not create the project.')),
  });

  return (
    <motion.div className="fixed inset-0 z-[105] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white dark:bg-[#111113] shadow-2xl sm:rounded-2xl" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: 'spring', damping: 28, stiffness: 320 }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">Allot “{tpl.name}”</h3>
            <p className="text-[11px] text-slate-400">{tpl.tasks.length} deliverables · {tpl.durationDays} days</p>
          </div>
          <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><label className={labelCls}>Project name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Client</label>
              <select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} className={inputCls}>
                <option value="">No client</option>
                {clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div><label className={labelCls}>Start date</label><DateTimePicker mode="date" value={form.startDate} onChange={(v) => setForm({ ...form, startDate: v })} className={inputCls} /></div>
            <div><label className={labelCls}>Priority</label>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls}>
                {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <p className="mb-1.5 mt-4 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400"><Users className="h-3 w-3" /> Assign employees ({form.assignees.length} selected)</p>
          <div className="grid max-h-40 grid-cols-1 gap-1 overflow-y-auto rounded-xl border border-slate-100 dark:border-zinc-800 p-2">
            {employees.map((u: any) => (
              <button key={u.id} type="button" onClick={() => toggle(u.id)} className={cn('flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold transition', form.assignees.includes(u.id) ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200' : 'text-slate-600 hover:bg-slate-50')}>
                <span className="truncate">{fullName(u)}</span>
                <span className="text-[9px] font-medium text-slate-400">{u.employeeProfile?.designation ?? u.roleNames?.[0] ?? 'Employee'}</span>
              </button>
            ))}
            {!employees.length && <p className="px-2 py-3 text-center text-[11px] text-slate-400">No employees available</p>}
          </div>
          <p className="mt-3 rounded-lg bg-sky-50 dark:bg-sky-500/10 px-3 py-2 text-[10px] font-medium text-sky-700 dark:text-sky-400 ring-1 ring-sky-100">
            Tasks are auto-dated from the start date and will appear on the Content Calendar with assignee &amp; status tracking.
          </p>
        </div>
        <div className="flex gap-2 border-t border-slate-100 dark:border-zinc-800 p-4">
          <button onClick={onClose} className="h-10 flex-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-sm font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800">Cancel</button>
          <button onClick={() => mutation.mutate()} disabled={mutation.isPending || !form.name.trim()} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40">
            {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} Allot Project
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/* ================= Assign Team tab ================= */
function AssignTab({ projects, tasks, users, allUsers, onDone, toast }: any) {
  const [pid, setPid] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const project = projects.find((p: any) => p.id === pid);

  // workload per employee from live tasks
  const workload = useMemo(() => {
    const map = new Map<string, { name: string; open: number; total: number }>();
    for (const u of users) map.set(u.id, { name: fullName(u), open: 0, total: 0 });
    for (const t of tasks ?? []) {
      if (['completed', 'approved', 'cancelled'].includes(t.status)) continue;
      for (const a of t.assignees ?? []) {
        const e = map.get(a.user?.id);
        if (e) { e.open++; e.total++; }
      }
    }
    const max = Math.max(1, ...[...map.values()].map((v) => v.open));
    return [...map.entries()].map(([id, v]) => ({ id, ...v, pct: Math.round((v.open / max) * 100) }));
  }, [users, tasks]);

  const memberIds = useMemo(() => new Set<string>((project?.members ?? []).map((m: any) => (m.user?.id ?? m.userId ?? m.id) as string)), [project]);

  const addMut = useMutation({
    mutationFn: (userId: string) => api.post(`/projects/${pid}/members`, { userId }).then((r) => r.data),
    onSuccess: () => { toast.success('Member assigned'); onDone(); },
    onError: (e) => toast.error('Assignment failed', errorMessage(e)),
  });
  const remMut = useMutation({
    mutationFn: (userId: string) => api.delete(`/projects/${pid}/members/${userId}`).then((r) => r.data),
    onSuccess: () => { toast.success('Member removed'); onDone(); },
    onError: (e) => toast.error('Remove failed', errorMessage(e)),
  });

  return (
    <div className="space-y-4">
      <div>
        <label className={labelCls}>Project</label>
        <select value={pid} onChange={(e) => setPid(e.target.value)} className={inputCls}>
          <option value="">Select a project…</option>
          {projects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
      {project && (
        <div className="rounded-xl border border-slate-200 bg-white dark:bg-[#111113] p-3">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Team members</p>
          <div className="flex flex-wrap gap-1.5">
            {[...memberIds].map((id) => {
              const u = allUsers.find((x: any) => x.id === id) ?? users.find((x: any) => x.id === id);
              return (
                <span key={id} className="flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200">
                  {u ? fullName(u) : id.slice(0, 8)}
                  <button onClick={() => remMut.mutate(id)} className="text-emerald-400 hover:text-rose-500"><X className="h-3 w-3" /></button>
                </span>
              );
            })}
            {!memberIds.size && <p className="text-[11px] text-slate-400">No members yet</p>}
          </div>
          <div className="mt-2.5 grid max-h-44 grid-cols-1 gap-1 overflow-y-auto rounded-lg border border-slate-100 dark:border-zinc-800 p-1.5">
            {users.filter((u: any) => !memberIds.has(u.id)).map((u: any) => (
              <button key={u.id} onClick={() => addMut.mutate(u.id)} className="flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[11px] font-semibold text-slate-600 transition hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-700 dark:text-emerald-400">
                <span className="truncate">{fullName(u)}</span>
                <span className="text-[9px] font-medium text-slate-400">{u.employeeProfile?.designation ?? u.roleNames?.[0] ?? ''}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white dark:bg-[#111113] p-3">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"><Users className="h-3 w-3" /> Workload balance</p>
        <div className="space-y-2">
          {workload.sort((a, b) => b.open - a.open).map((w) => (
            <div key={w.id}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="truncate font-semibold text-slate-700 dark:text-zinc-200">{w.name}</span>
                <span className="font-bold tabular-nums text-slate-500 dark:text-zinc-400">{w.open} open</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                <motion.div
                  className={cn('h-full rounded-full', w.open > 8 ? 'bg-rose-500' : w.open > 4 ? 'bg-amber-500' : 'bg-emerald-500')}
                  initial={{ width: 0 }} animate={{ width: `${w.pct}%` }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>
            </div>
          ))}
          {!workload.length && <p className="text-[11px] text-slate-400">No assignable employees</p>}
        </div>
      </div>
      </div>
    </div>
  );
}

/* ================= Calendar Sync tab ================= */
const DONE_STATUSES = ['completed', 'approved'];
function CalendarSyncTab({ tasks }: { tasks: any[] }) {
  const upcoming = useMemo(() => {
    const now = Date.now();
    return (tasks ?? [])
      .filter((t) => t.deadline && !DONE_STATUSES.includes(t.status))
      .map((t) => ({ t, d: new Date(t.deadline).getTime() }))
      .filter((x) => x.d >= now - 86400000 && x.d <= now + 21 * 86400000)
      .sort((a, b) => a.d - b.d)
      .slice(0, 40)
      .map(({ t, d }) => ({
        id: t.id, title: t.title, project: t.project?.name ?? 'General',
        assignee: t.assignees?.[0] ? fullName(t.assignees[0].user) : 'Unassigned',
        status: t.status, date: new Date(d).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' }),
        overdue: d < now,
      }));
  }, [tasks]);

  const statusPill: Record<string, string> = {
    todo: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300', pending: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
    in_progress: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400', in_review: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    client_review: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400', changes_requested: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400',
    on_hold: 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/60 dark:bg-sky-500/10/60 p-3 text-[11px] font-medium text-sky-800 dark:text-sky-300">
        Everything allotted via Templates or Team Assignment is auto-scheduled — tasks with deadlines appear on the Content Calendar below, color-coded by status and filterable by assignee, client and channel.
      </div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Next 21 days · {upcoming.length} scheduled</p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {upcoming.map((e) => (
          <motion.div key={e.id} layout initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className={cn('flex items-center gap-2.5 rounded-xl border px-3 py-2', e.overdue ? 'border-rose-100 bg-rose-50/50 dark:border-rose-500/30 dark:bg-rose-500/10' : 'border-slate-100 bg-white dark:border-zinc-800 dark:bg-[#111113]')}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-slate-800 dark:text-zinc-100">{e.title}</p>
              <p className="truncate text-[10px] text-slate-400">{e.project} · {e.assignee}</p>
            </div>
            <span className="shrink-0 text-[10px] font-bold text-slate-500 dark:text-zinc-400">{e.date}</span>
            <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ring-slate-200', statusPill[e.status] ?? statusPill.todo)}>{e.status.replace(/_/g, ' ')}</span>
          </motion.div>
        ))}
        {!upcoming.length && <p className="py-8 text-center text-xs text-slate-400">Nothing scheduled in the next 21 days</p>}
      </div>
    </div>
  );
}
