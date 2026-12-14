'use client';

import { memo, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clapperboard, Globe, Palette, Search } from 'lucide-react';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { AnimatedEmptyState } from '@/components/animated-empty-state';
import { cn } from '@/lib/utils';

const DONE = ['completed', 'approved'];

export type DeliverableKind = 'creative' | 'video' | 'website';

/** Classify a task into Creative / Video / Website deliverable buckets. */
export function getTaskDeliverableCategory(t: any): DeliverableKind | null {
  const text = `${t.title ?? ''} ${t.category ?? ''} ${t.project?.name ?? ''} ${t.description ?? ''}`.toLowerCase();
  if (/website|landing|shopify|web\s?app|web\s?build|webpage|storefront|e-?commerce|frontend|ui\/ux|portal|web site/.test(text)) return 'website';
  if (/reel|video|reels|motion|edit|youtube|short|clip|promo video|shoot/.test(text)) return 'video';
  if (/static|post|carousel|banner|graphic|design|creative|thumbnail|story|brochure|poster|brand|social|ad\b|banner|flyer|logo/.test(text)) return 'creative';
  return null;
}

const KINDS: { key: DeliverableKind; label: string; plural: string; icon: any; cls: string; ring: string }[] = [
  { key: 'creative', label: 'Creatives', plural: 'Creative Count', icon: Palette, cls: 'from-emerald-500/10 to-white dark:to-[#111113]', ring: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 ring-emerald-200' },
  { key: 'video', label: 'Videos', plural: 'Video Count', icon: Clapperboard, cls: 'from-sky-500/10 to-white dark:to-[#111113]', ring: 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-500/10 ring-sky-200' },
  { key: 'website', label: 'Websites', plural: 'Website Count', icon: Globe, cls: 'from-emerald-500/10 to-white dark:to-[#111113]', ring: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 ring-emerald-200' },
];

/** Per-kind animated micro-illustration floated in the card corner. */
function KindArt({ kind }: { kind: DeliverableKind }) {
  if (kind === 'video') {
    return (
      <svg viewBox="0 0 72 48" className="h-14 w-20 opacity-80" fill="none" aria-hidden>
        <rect x="4" y="8" width="64" height="34" rx="7" fill="#E0F2FE" stroke="#38BDF8" strokeWidth="1.5" />
        <circle cx="36" cy="25" r="9" fill="#0EA5E9">
          <animate attributeName="r" values="9;10;9" dur="2s" repeatCount="indefinite" />
        </circle>
        <path d="M34 20.5v9l7-4.5z" fill="white" />
        <path d="M14 14 h10 M14 18 h14" stroke="#7DD3FC" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
      </svg>
    );
  }
  if (kind === 'website') {
    return (
      <svg viewBox="0 0 72 48" className="h-14 w-20 opacity-80" fill="none" aria-hidden>
        <rect x="6" y="8" width="60" height="34" rx="6" fill="#ecfdf5" stroke="#71717a" strokeWidth="1.5" />
        <path d="M6 15 h60" stroke="#71717a" strokeWidth="1.5" />
        <circle cx="12" cy="11.5" r="1.6" fill="#F43F5E" /><circle cx="17" cy="11.5" r="1.6" fill="#F59E0B" /><circle cx="22" cy="11.5" r="1.6" fill="#10B981" />
        <rect x="11" y="20" width="22" height="4" rx="2" fill="#6ee7b7" />
        <rect x="11" y="27" width="34" height="3" rx="1.5" fill="#e4e4e7" />
        <rect x="11" y="33" width="18" height="4" rx="2" fill="#71717a" opacity="0.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 72 48" className="h-14 w-20 opacity-80" fill="none" aria-hidden>
      <motion.g animate={{ rotate: [0, 4, 0, -3, 0] }} transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }} style={{ transformOrigin: '36px 24px' }}>
        <rect x="8" y="10" width="30" height="26" rx="5" fill="#FDF4FF" stroke="#10b981" strokeWidth="1.5" transform="rotate(-6 23 23)" />
        <rect x="30" y="12" width="32" height="26" rx="5" fill="#FAE8FF" stroke="#C026D3" strokeWidth="1.5" transform="rotate(5 46 25)" />
        <circle cx="46" cy="22" r="5" fill="#E879F9" opacity="0.9" />
        <path d="M38 30 h18 M40 34 h14" stroke="#F0ABFC" strokeWidth="2" strokeLinecap="round" />
      </motion.g>
    </svg>
  );
}

/** Compact circular progress ring (% done). */
function ProgressRing({ pct, size = 38, stroke = 4, color = '#10B981' }: { pct: number; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="#E2E8F0" strokeWidth={stroke} fill="none" />
      <motion.circle
        cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
        strokeLinecap="round" strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c - (c * Math.min(100, Math.max(0, pct))) / 100 }}
        transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
      />
    </svg>
  );
}

function isDone(t: any) {
  return DONE.includes(t.status) || (t.creativeStage ?? 0) >= 4;
}

function progressOf(t: any) {
  return isDone(t) ? 100 : ['in_review', 'client_review'].includes(t.status) ? 80 : ['in_progress', 'changes_requested'].includes(t.status) ? 50 : 0;
}

/** Role-aware Production & Deliverable Zone — overall counts + optional project-wise breakdown. */
function DeliverableZoneImpl({
  tasks,
  title = 'Production & Deliverable Zone',
  projectWise = false,
  personal = false,
}: {
  tasks: any[];
  title?: string;
  projectWise?: boolean;
  personal?: boolean;
}) {
  const [search, setSearch] = useState('');

  const { overall, byProject } = useMemo(() => {
    const overall: Record<DeliverableKind, { total: number; done: number }> = {
      creative: { total: 0, done: 0 }, video: { total: 0, done: 0 }, website: { total: 0, done: 0 },
    };
    const map = new Map<string, { name: string; tasks: any[] }>();
    for (const t of tasks) {
      const kind = getTaskDeliverableCategory(t);
      if (!kind) continue;
      overall[kind].total++;
      if (isDone(t)) overall[kind].done++;
      if (projectWise) {
        const key = t.project?.id ?? t.project?.name ?? '__general';
        const name = t.project?.name ?? 'General / Standalone';
        if (!map.has(key)) map.set(key, { name, tasks: [] });
        map.get(key)!.tasks.push(t);
      }
    }
    const rows = [...map.entries()].map(([id, g]) => {
      const counts: Record<DeliverableKind, { total: number; done: number }> = {
        creative: { total: 0, done: 0 }, video: { total: 0, done: 0 }, website: { total: 0, done: 0 },
      };
      let progSum = 0;
      for (const t of g.tasks) {
        const kind = getTaskDeliverableCategory(t);
        if (kind) { counts[kind].total++; if (isDone(t)) counts[kind].done++; }
        progSum += progressOf(t);
      }
      return {
        id, name: g.name, counts,
        progress: g.tasks.length ? Math.round(progSum / g.tasks.length) : 0,
        total: g.tasks.length,
      };
    }).sort((a, b) => b.total - a.total);
    return { overall, byProject: rows };
  }, [tasks, projectWise]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return byProject;
    return byProject.filter((p) => p.name.toLowerCase().includes(q));
  }, [byProject, search]);

  return (
    <div className="w-full min-w-0 space-y-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{title}</p>
      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-3">
        {KINDS.map((k, i) => {
          const n = overall[k.key];
          const pct = n.total ? Math.round((n.done / n.total) * 100) : 0;
          return (
            <motion.div
              key={k.key}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: i * 0.07, ease: [0.16, 1, 0.3, 1] }}
              whileHover={{ y: -3 }}
              className={cn('group relative overflow-hidden rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-gradient-to-br p-4 shadow-sm backdrop-blur-sm transition-shadow hover:shadow-lg sm:p-5', k.cls)}
            >
              {/* ambient glow */}
              <div className={cn('pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gradient-to-br to-transparent opacity-70 blur-2xl transition-opacity group-hover:opacity-100', k.ring.split(' ')[0].replace('text-', 'from-').replace('bg-', '').replace('ring-', '') + '/20')} />
              <div className="relative flex items-start justify-between">
                <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl bg-white/80 dark:bg-[#111113]/80 ring-1 shadow-sm backdrop-blur', k.ring)}>
                  <k.icon className="h-[18px] w-[18px]" />
                </span>
                <KindArt kind={k.key} />
              </div>
              <p className="relative mt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">{personal ? `My ${k.label.toLowerCase()}` : k.plural}</p>
              <div className="relative flex items-baseline gap-2">
                <p className="text-3xl font-extrabold tabular-nums tracking-tight text-slate-900 dark:text-zinc-100"><AnimatedNumber value={n.total} /></p>
                <span className="text-[11px] font-semibold text-slate-400">{n.done}/{n.total} done</span>
              </div>
              {/* animated progress + ring */}
              <div className="relative mt-3 flex items-center gap-2.5">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-900/5">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600"
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 1, delay: 0.3 + i * 0.1, ease: [0.16, 1, 0.3, 1] }}
                  />
                </div>
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center" title={`${pct}% done`}>
                  <ProgressRing pct={pct} size={40} stroke={4} />
                  <span className="absolute text-[8px] font-extrabold tabular-nums text-slate-700 dark:text-zinc-300">{pct}%</span>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {projectWise && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-sm">
          <div className="flex flex-col gap-2 border-b border-slate-100 dark:border-zinc-800 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <p className="text-[12px] font-bold text-slate-800 dark:text-zinc-100">Project-Wise Deliverable Breakdown</p>
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects..."
                className="h-9 w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#111113] pl-8 pr-3 text-xs text-slate-800 dark:text-zinc-100 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
              />
            </div>
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-2.5">Project</th>
                  {KINDS.map((k) => (
                    <th key={k.key} className="px-3 py-2.5 text-center">{k.label}</th>
                  ))}
                  <th className="px-4 py-2.5 text-right">Progress</th>
                </tr>
              </thead>
              <tbody>
                {filteredProjects.map((p) => (
                  <tr key={p.id} className="border-b border-slate-50 dark:border-zinc-800/60 last:border-0 hover:bg-slate-50/50 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-semibold text-slate-800 dark:text-zinc-100">{p.name}</p>
                      <p className="text-[10px] text-slate-400">{p.total} task{p.total === 1 ? '' : 's'}</p>
                    </td>
                    {KINDS.map((k) => {
                      const c = p.counts[k.key];
                      return (
                        <td key={k.key} className="px-3 py-3 text-center">
                          <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1',
                            c.done === c.total && c.total > 0 ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200' : 'bg-slate-50 text-slate-600 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700')}>
                            <CheckCircle2 className="h-3 w-3" />{c.done}/{c.total}
                          </span>
                        </td>
                      );
                    })}
                    <td className="px-4 py-3 text-right">
                      <span className="text-[12px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{p.progress}%</span>
                    </td>
                  </tr>
                ))}
                {!filteredProjects.length && (
                  <tr><td colSpan={6} className="p-0"><AnimatedEmptyState title="No deliverable tasks found" hint="Tasks classified as Creative, Video or Website will appear here." /></td></tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked cards */}
          <div className="space-y-2 p-3 md:hidden">
            {filteredProjects.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-800/50 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-semibold text-slate-800 dark:text-zinc-100">{p.name}</p>
                  <span className="text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{p.progress}%</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {KINDS.map((k) => {
                    const c = p.counts[k.key];
                    return (
                      <div key={k.key} className="rounded-lg bg-white dark:bg-[#111113] px-2 py-1.5 text-center ring-1 ring-slate-100 dark:ring-zinc-800">
                        <p className="text-[13px] font-bold tabular-nums text-slate-800 dark:text-zinc-100">{c.done}/{c.total}</p>
                        <p className="text-[9px] font-semibold uppercase text-slate-400">{k.label.replace('s', '')}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {!filteredProjects.length && <AnimatedEmptyState title="No deliverable tasks found" hint="Tasks classified as Creative, Video or Website will appear here." />}
          </div>
        </div>
      )}
    </div>
  );
}

export const DeliverableZone = memo(DeliverableZoneImpl);
