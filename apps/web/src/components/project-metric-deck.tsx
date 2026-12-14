'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, Search, ArrowRight } from 'lucide-react';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { fmtDate, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DateTimePicker } from '@/components/ui/date-time-picker';

const DONE = ['completed', 'approved'];
const OPEN = (t: any) => !DONE.includes(t.status) && t.status !== 'cancelled';

function isDueSoon(t: any) {
  if (!OPEN(t) || !t.deadline) return false;
  const d = new Date(t.deadline).getTime();
  return d <= Date.now() + 7 * 86400000;
}

const inputCls = 'h-9 rounded-lg border border-slate-200 bg-white dark:bg-[#111113] px-2.5 text-xs outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100';

/* ---------- custom multi-layer SVG icons with glow ---------- */
function MetricIcon({ kind, className }: { kind: string; className?: string }) {
  const common = { className: cn('h-6 w-6', className), viewBox: '0 0 24 24', fill: 'none' };
  switch (kind) {
    case 'clients':
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="16.5" cy="9" r="2.4" stroke="currentColor" strokeWidth="1.6" opacity="0.7" />
          <path d="M15.8 14.6c2.6.2 4.4 1.7 4.9 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
        </svg>
      );
    case 'projects':
      return (
        <svg {...common}>
          <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h4l2 2.5h6A2.5 2.5 0 0 1 20.5 10v7.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M3.5 10.5h17" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'active':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="7" height="7" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
          <rect x="13" y="4" width="7" height="7" rx="1.8" stroke="currentColor" strokeWidth="1.8" opacity="0.65" />
          <rect x="4" y="13" width="7" height="7" rx="1.8" stroke="currentColor" strokeWidth="1.8" opacity="0.65" />
          <path d="m13.5 13.5 2 2 3.5-3.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default: // due
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M3.5 9.5h17M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12" cy="14.5" r="2.2" fill="currentColor" opacity="0.9" />
        </svg>
      );
  }
}

const CARDS = [
  { key: 'clients' as const, label: 'Total Clients', icon: 'clients', glow: 'from-sky-400/25', text: 'text-sky-600 dark:text-sky-400', chip: 'bg-sky-50 dark:bg-sky-500/10 ring-sky-200', spark: '#0EA5E9', border: 'border-sky-300/90 dark:border-sky-500/40', hoverBorder: 'hover:border-sky-600 dark:hover:border-sky-400', hoverShadow: 'hover:shadow-[0_10px_25px_-10px_rgba(2,132,199,0.28)]' },
  { key: 'projects' as const, label: 'Total Projects', icon: 'projects', glow: 'from-emerald-400/25', text: 'text-emerald-600 dark:text-emerald-400', chip: 'bg-emerald-50 dark:bg-emerald-500/10 ring-emerald-200', spark: '#10B981', border: 'border-emerald-300/90 dark:border-emerald-500/40', hoverBorder: 'hover:border-emerald-600 dark:hover:border-emerald-400', hoverShadow: 'hover:shadow-[0_10px_25px_-10px_rgba(5,150,105,0.28)]' },
  { key: 'active' as const, label: 'Active Tasks', icon: 'active', glow: 'from-amber-400/25', text: 'text-amber-600 dark:text-amber-400', chip: 'bg-amber-50 dark:bg-amber-500/10 ring-amber-200', spark: '#F59E0B', border: 'border-amber-300/90 dark:border-amber-500/40', hoverBorder: 'hover:border-amber-600 dark:hover:border-amber-400', hoverShadow: 'hover:shadow-[0_10px_25px_-10px_rgba(217,119,6,0.28)]' },
  { key: 'due' as const, label: 'Due Tasks', icon: 'due', glow: 'from-rose-400/25', text: 'text-rose-600 dark:text-rose-400', chip: 'bg-rose-50 dark:bg-rose-500/10 ring-rose-200', spark: '#F43F5E', border: 'border-rose-300/90 dark:border-rose-500/40', hoverBorder: 'hover:border-rose-600 dark:hover:border-rose-400', hoverShadow: 'hover:shadow-[0_10px_25px_-10px_rgba(225,29,72,0.28)]' },
];

/** Tiny animated area sparkline for KPI cards. */
function Sparkline({ data, color }: { data: number[]; color: string }) {
  const w = 96, h = 30, pad = 2;
  const max = Math.max(1, ...data);
  const pts = data.map((v, i) => {
    const x = pad + (i / Math.max(1, data.length - 1)) * (w - pad * 2);
    const y = h - pad - (v / max) * (h - pad * 2);
    return [x, y] as const;
  });
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${h} L${pts[0][0].toFixed(1)},${h} Z`;
  const gid = `sp-${color.replace('#', '')}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-full min-w-0" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.35} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <motion.path d={area} fill={`url(#${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.4 }} />
      <motion.path d={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }} />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.2} fill={color} />
    </svg>
  );
}

function ProjectMetricDeckImpl({ projects, tasks }: { projects: any[]; tasks: any[] }) {
  const [open, setOpen] = useState<null | 'clients' | 'projects' | 'active' | 'due'>(null);

  const clients = useMemo(() => {
    const map = new Map<string, { name: string; projects: any[] }>();
    for (const p of projects) {
      const name = p.client?.name ?? 'No client';
      if (!map.has(name)) map.set(name, { name, projects: [] });
      map.get(name)!.projects.push(p);
    }
    return [...map.values()].sort((a, b) => b.projects.length - a.projects.length);
  }, [projects]);

  const activeTasks = useMemo(() => tasks.filter(OPEN), [tasks]);
  const dueTasks = useMemo(() => tasks.filter(isDueSoon).sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime()), [tasks]);

  const values: Record<string, number> = {
    clients: clients.length, projects: projects.length, active: activeTasks.length, due: dueTasks.length,
  };

  // 8-week sparkline series + delta badge per metric
  const { series, deltas } = useMemo(() => {
    const buckets: number[][] = [[], [], [], []]; // clients, projects, active, due
    const now = new Date();
    for (let i = 7; i >= 0; i--) {
      const ws = new Date(now.getTime() - i * 7 * 86400000);
      ws.setHours(0, 0, 0, 0);
      const we = ws.getTime() + 7 * 86400000;
      const inWeek = (d?: string) => { if (!d) return false; const t = new Date(d).getTime(); return t >= ws.getTime() && t < we; };
      buckets[0].push(projects.filter((p: any) => p.client?.name && inWeek(p.deadline ?? p.createdAt)).length);
      buckets[1].push(projects.filter((p: any) => inWeek(p.deadline ?? p.createdAt)).length);
      buckets[2].push(activeTasks.filter((t: any) => inWeek(t.deadline ?? t.createdAt)).length);
      buckets[3].push(dueTasks.filter((t: any) => inWeek(t.deadline)).length);
    }
    const order = ['clients', 'projects', 'active', 'due'] as const;
    const deltas: Record<string, { pct: number | null; label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }> = {};
    order.forEach((k, idx) => {
      const s = buckets[idx];
      const last = s[s.length - 1] ?? 0, prev = s[s.length - 2] ?? 0;
      const pct = prev ? Math.round(((last - prev) / prev) * 100) : last ? 100 : 0;
      deltas[k] = {
        pct: prev || last ? pct : null,
        label: k === 'due' ? (dueTasks.length ? 'Action Needed' : 'On Track') : `${pct >= 0 ? '+' : ''}${pct}% this week`,
        tone: k === 'due' ? (dueTasks.length ? 'bad' : 'good') : pct > 0 ? 'good' : pct < 0 ? 'bad' : 'neutral',
      };
    });
    return { series: { clients: buckets[0], projects: buckets[1], active: buckets[2], due: buckets[3] }, deltas };
  }, [projects, activeTasks, dueTasks]);

  return (
    <>
      <div className="grid w-full grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {CARDS.map((c, i) => (
          <motion.button
            key={c.key}
            type="button"
            onClick={() => setOpen(c.key)}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ y: -3 }}
            whileTap={{ scale: 0.98 }}
            className={cn('group relative overflow-hidden rounded-2xl border-[1.5px] bg-white/80 p-4 text-left shadow-[0_10px_30px_-12px_rgba(15,23,42,0.15)] backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 dark:bg-[#111113]/80 sm:p-5', c.border, c.hoverBorder, c.hoverShadow)}
          >
            {/* mesh glow */}
            <div className={cn('pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-gradient-to-br to-transparent blur-2xl transition-opacity opacity-60 group-hover:opacity-100', c.glow)} />
            <div className="relative flex w-full items-start justify-between gap-2">
              <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-white to-slate-50 ring-1 shadow-sm', c.chip, c.text)}>
                <MetricIcon kind={c.icon} />
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-slate-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-400 ring-1 ring-slate-100 transition group-hover:bg-emerald-50 dark:bg-emerald-500/10 group-hover:text-emerald-600 dark:text-emerald-400 group-hover:ring-emerald-200">
                View All <ArrowRight className="h-2.5 w-2.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
            <p className="relative mt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">{c.label}</p>
            <p className={cn('relative mt-0.5 text-3xl font-extrabold tabular-nums tracking-tight', c.text)}>
              <AnimatedNumber value={values[c.key]} />
            </p>
            <div className="relative mt-2 flex w-full items-end justify-between gap-2">
              <div className="min-w-0 flex-1">
                <Sparkline data={series[c.key]} color={c.spark} />
              </div>
              {(() => {
                const d = deltas[c.key];
                const toneCls = d.tone === 'good' ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-emerald-200'
                  : d.tone === 'bad' ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 ring-rose-200'
                  : d.tone === 'warn' ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-amber-200'
                  : 'bg-slate-50 text-slate-500 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700';
                return (
                  <span className={cn('shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[8.5px] font-extrabold ring-1', toneCls)}>
                    {d.label}
                  </span>
                );
              })()}
            </div>
          </motion.button>
        ))}
      </div>

      <AnimatePresence>
        {open && (
          <MetricFullscreen
            kind={open}
            clients={clients}
            projects={projects}
            activeTasks={activeTasks}
            dueTasks={dueTasks}
            onClose={() => setOpen(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

export function MetricFullscreen({ kind, clients, projects, activeTasks, dueTasks, doneTasks = [], onClose }: any) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const [q, setQ] = useState('');
  const [fClient, setFClient] = useState('');
  const [fProject, setFProject] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fAssignee, setFAssignee] = useState('');
  const [fPriority, setFPriority] = useState('');
  const [fFrom, setFFrom] = useState('');
  const [fTo, setFTo] = useState('');

  const clientNames = useMemo(() => [...new Set(projects.map((p: any) => p.client?.name).filter(Boolean))] as string[], [projects]);
  const projectNames = useMemo(() => projects.map((p: any) => p.name as string), [projects]);
  const assignees = useMemo(() => {
    const set = new Set<string>();
    for (const t of [...activeTasks, ...dueTasks]) for (const a of t.assignees ?? []) set.add(fullName(a.user));
    return [...set];
  }, [activeTasks, dueTasks]);
  const priorities = ['low', 'medium', 'high', 'urgent'];
  const statuses = ['todo', 'in_progress', 'in_review', 'client_review', 'changes_requested', 'on_hold', 'completed', 'approved'];

  const inRange = (d?: string) => {
    if (!d) return !fFrom && !fTo;
    const t = new Date(d).getTime();
    if (fFrom && t < new Date(fFrom).getTime()) return false;
    if (fTo && t > new Date(fTo).getTime() + 86400000) return false;
    return true;
  };

  const matchText = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
  const projectClientName = (t: any) => projects.find((p: any) => p.id === t.project?.id || p.id === t.projectId)?.client?.name;

  const taskFilters = (t: any) =>
    (!fClient || projectClientName(t) === fClient || t.project?.client?.name === fClient) &&
    (!fProject || t.project?.name === fProject || t.title?.toLowerCase().includes(fProject.toLowerCase())) &&
    (!fStatus || t.status === fStatus) &&
    (!fAssignee || (t.assignees ?? []).some((a: any) => fullName(a.user) === fAssignee)) &&
    (!fPriority || t.priority === fPriority) &&
    inRange(t.deadline ?? t.createdAt) &&
    matchText(`${t.title} ${t.project?.name ?? ''} ${t.taskNumber ?? ''}`);

  const titles: Record<string, string> = {
    clients: 'Total Clients', projects: 'Total Projects', active: 'Active Tasks', due: 'Due Tasks', done: 'Completed Tasks',
  };

  const filteredClients = clients.filter((c: any) =>
    matchText(c.name) && (!fClient || c.name === fClient) &&
    c.projects.some((p: any) =>
      (!fProject || p.name === fProject) && (!fStatus || p.status === fStatus) &&
      (!fPriority || p.priority === fPriority) && inRange(p.deadline ?? p.startDate)));

  const filteredProjects = projects.filter((p: any) =>
    matchText(p.name) && (!fClient || p.client?.name === fClient) &&
    (!fStatus || p.status === fStatus) && (!fPriority || p.priority === fPriority) &&
    (!fProject || p.name === fProject) && inRange(p.deadline ?? p.startDate));

  const filteredActive = activeTasks.filter(taskFilters);
  const filteredDue = dueTasks.filter(taskFilters);
  const filteredDone = doneTasks.filter(taskFilters);
  const taskList = kind === 'active' ? filteredActive : kind === 'due' ? filteredDue : kind === 'done' ? filteredDone : [];

  const dirty = q || fClient || fProject || fStatus || fAssignee || fPriority || fFrom || fTo;

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="flex h-[85vh] w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl md:h-[72vh] md:w-[70vw] md:max-w-5xl"
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 30 }}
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
            <div className="h-6 w-px bg-slate-200 dark:bg-zinc-700" />
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">{titles[kind]}</h2>
            <p className="text-xs text-slate-400">
              {kind === 'clients' && `${filteredClients.length} client${filteredClients.length === 1 ? '' : 's'}`}
              {kind === 'projects' && `${filteredProjects.length} project${filteredProjects.length === 1 ? '' : 's'}`}
              {kind === 'active' && `${filteredActive.length} open task${filteredActive.length === 1 ? '' : 's'}`}
              {kind === 'due' && `${filteredDue.length} due/overdue task${filteredDue.length === 1 ? '' : 's'}`}
              {kind === 'done' && `${filteredDone.length} completed task${filteredDone.length === 1 ? '' : 's'}`}
            </p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 transition hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-800 dark:hover:text-zinc-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/30 dark:bg-zinc-800/30 px-6 py-4">
          <div className="relative min-w-[160px] flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." className={cn(inputCls, 'w-full pl-8')} />
          </div>
          <select value={fClient} onChange={(e) => setFClient(e.target.value)} className={inputCls}>
            <option value="">All Clients</option>
            {clientNames.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={fProject} onChange={(e) => setFProject(e.target.value)} className={inputCls}>
            <option value="">All Projects</option>
            {projectNames.map((p: string) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className={inputCls}>
            <option value="">All Status</option>
            {statuses.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
          <select value={fAssignee} onChange={(e) => setFAssignee(e.target.value)} className={inputCls}>
            <option value="">All Assignees</option>
            {assignees.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select value={fPriority} onChange={(e) => setFPriority(e.target.value)} className={inputCls}>
            <option value="">All Priority</option>
            {priorities.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <DateTimePicker mode="date" value={fFrom} onChange={setFFrom} className={inputCls} title="From date" />
          <DateTimePicker mode="date" value={fTo} onChange={setFTo} className={inputCls} title="To date" />
          {dirty ? (
            <button
              onClick={() => { setQ(''); setFClient(''); setFProject(''); setFStatus(''); setFAssignee(''); setFPriority(''); setFFrom(''); setFTo(''); }}
              className="h-9 rounded-lg px-2 text-xs font-semibold text-rose-500 hover:bg-rose-50 dark:bg-rose-500/10"
            >
              Reset
            </button>
          ) : null}
        </div>

        {/* List */}
        <div className="mx-auto w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-6">
          {kind === 'clients' && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {filteredClients.map((c: any) => (
                <motion.div
                  key={c.name}
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-800/50 p-3"
                >
                  <p className="text-sm font-bold text-slate-800 dark:text-zinc-100">{c.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{c.projects.length} project{c.projects.length === 1 ? '' : 's'} · {c.projects.map((p: any) => p.name).slice(0, 2).join(', ')}{c.projects.length > 2 ? '…' : ''}</p>
                </motion.div>
              ))}
              {!filteredClients.length && <Empty />}
            </div>
          )}

          {kind === 'projects' && (
            <div className="space-y-2">
              {filteredProjects.map((p: any) => (
                <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-100 dark:border-zinc-800 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-zinc-100">{p.name}</p>
                    <p className="text-[11px] text-slate-400">{p.client?.name ?? 'No client'} · due {fmtDate(p.deadline)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={p.status} />
                    <PriorityBadge priority={p.priority} />
                  </div>
                </div>
              ))}
              {!filteredProjects.length && <Empty />}
            </div>
          )}

          {['active', 'due', 'done'].includes(kind) && (
            <div className="space-y-2">
              {taskList.map((t: any) => (
                <div key={t.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 dark:border-zinc-800 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-zinc-100">{t.title} <span className="font-normal text-slate-400">{t.taskNumber}</span></p>
                    <p className="text-[11px] text-slate-400">
                      {t.project?.name ?? 'General'} · {t.assignees?.map((a: any) => fullName(a.user)).join(', ') || 'Unassigned'} · due {fmtDate(t.deadline)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge status={t.status} />
                    <PriorityBadge priority={t.priority} />
                  </div>
                </div>
              ))}
              {!taskList.length && <Empty />}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

function Empty() {
  return <p className="col-span-full py-10 text-center text-sm text-slate-400">Nothing matches the current filters</p>;
}

export const ProjectMetricDeck = memo(ProjectMetricDeckImpl);
