'use client';

import {
  Layers, PlayCircle, Activity, ClipboardCheck, AlertCircle, CheckCircle2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TaskKpi } from './utils';

/** Deterministic pseudo-random sparkline points (stable per card). */
function sparkPoints(seed: number): string {
  const pts: string[] = [];
  for (let i = 0; i <= 24; i++) {
    const x = (i / 24) * 100;
    const y =
      62 -
      18 * Math.sin(seed * 1.7 + i * 0.55) -
      10 * Math.cos(seed * 0.9 + i * 0.31) -
      ((i * 13 + seed * 7) % 11);
    pts.push(`${x.toFixed(1)},${Math.max(8, Math.min(70, y)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function Sparkline({ seed }: { seed: number }) {
  const pts = sparkPoints(seed);
  const first = pts.split(' ')[0].split(',');
  const last = pts.split(' ').at(-1)!.split(',');
  return (
    <svg viewBox="0 0 100 80" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full opacity-90" aria-hidden>
      <defs>
        <linearGradient id={`spark-fill-${seed}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon
        points={`0,80 ${pts} 100,80`}
        fill={`url(#spark-fill-${seed})`}
      />
      <polyline points={pts} fill="none" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill="#ffffff" />
      <circle cx={first[0]} cy={first[1]} r="1.6" fill="#ffffff" fillOpacity="0.7" />
    </svg>
  );
}

const CARDS: {
  key: keyof TaskKpi;
  title: string;
  label: string;
  icon: LucideIcon;
  cls: string;
  seed: number;
}[] = [
  { key: 'total', title: 'Total Individual Tasks', label: 'All private scope', icon: Layers, cls: 'from-[#059669] to-[#10B981]', seed: 3 },
  { key: 'todo', title: 'To Do', label: 'Not started', icon: PlayCircle, cls: 'from-[#4F46E5] to-[#6366F1]', seed: 7 },
  { key: 'inProgress', title: 'In Progress', label: 'Being worked on', icon: Activity, cls: 'from-[#2563EB] to-[#3B82F6]', seed: 11 },
  { key: 'pending', title: 'Pending Review', label: 'Awaiting approval', icon: ClipboardCheck, cls: 'from-[#7C3AED] to-[#9333EA]', seed: 17 },
  { key: 'overdue', title: 'Overdue', label: 'Past deadline', icon: AlertCircle, cls: 'from-[#DC2626] to-[#F43F5E]', seed: 23 },
  { key: 'completed', title: 'Completed', label: 'Delivered', icon: CheckCircle2, cls: 'from-[#0D9468] to-[#059669]', seed: 29 },
];

export function KpiCards({ stats }: { stats: TaskKpi }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {CARDS.map((c) => {
        const Icon = c.icon;
        const value = stats[c.key];
        return (
          <div
            key={c.key}
            className={cn(
              'relative flex min-h-[132px] flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br p-4 text-white shadow-md',
              c.cls,
            )}
          >
            <Sparkline seed={c.seed} />
            <div className="relative flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-white/85">{c.title}</p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/20 backdrop-blur-sm">
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <div className="relative mt-2">
              <p className="text-[26px] font-extrabold leading-none tabular-nums drop-shadow-sm">
                {String(value).padStart(2, '0')}
              </p>
              <p className="mt-1 text-[10.5px] font-medium text-white/80">{c.label}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
