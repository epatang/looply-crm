'use client';

import { useMemo } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  PieChart, Pie, Cell,
} from 'recharts';
import { Info } from 'lucide-react';
import { PENDING, createdAtOf, isDone, isOverdueTask } from './utils';

const LINE_COLOR = '#10B981';

function completionSeries(tasks: any[]) {
  const days: { label: string; pct: number }[] = [];
  const now = new Date();
  for (let i = 14; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const created = tasks.filter((t) => {
      const ts = createdAtOf(t);
      return ts > 0 && ts < end;
    });
    const done = created.filter(isDone).length;
    days.push({
      label: d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
      pct: created.length ? Math.round((done / created.length) * 100) : 0,
    });
  }
  return days;
}

const SEGMENTS = [
  { key: 'completed', label: 'Completed', color: '#10B981' },
  { key: 'inProgress', label: 'In Progress', color: '#3B82F6' },
  { key: 'pending', label: 'Pending Review', color: '#8B5CF6' },
  { key: 'todo', label: 'To Do', color: '#64748B' },
  { key: 'overdue', label: 'Overdue', color: '#F43F5E' },
] as const;

function distribution(tasks: any[]) {
  const c: Record<string, number> = { completed: 0, inProgress: 0, pending: 0, todo: 0, overdue: 0 };
  const now = Date.now();
  for (const t of tasks) {
    if (isDone(t)) c.completed++;
    else if (isOverdueTask(t, now)) c.overdue++;
    else if (t.status === 'in_progress') c.inProgress++;
    else if (PENDING.includes(t.status)) c.pending++;
    else c.todo++;
  }
  return c;
}

function TrendTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
      <p className="font-semibold text-slate-500 dark:text-zinc-400">{label}</p>
      <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{payload[0].value}% complete</p>
    </div>
  );
}

export function AnalyticsRow({ tasks }: { tasks: any[] }) {
  const series = useMemo(() => completionSeries(tasks), [tasks]);
  const dist = useMemo(() => distribution(tasks), [tasks]);
  const total = tasks.length;
  const pieData = SEGMENTS.map((s) => ({ name: s.label, value: dist[s.key as keyof typeof dist], color: s.color }));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
      {/* Task Completion trend */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 lg:col-span-3">
        <div className="flex items-center gap-1.5">
          <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">Task Completion</h3>
          <Info className="h-3.5 w-3.5 text-slate-400" />
        </div>
        <p className="mt-0.5 text-[12px] text-slate-500 dark:text-zinc-400">Completion trend over time</p>
        <div className="mt-4 h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#E2E8F0" strokeDasharray="4 6" />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                interval="preserveStartEnd"
                minTickGap={28}
              />
              <YAxis
                domain={[0, 100]}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                tickFormatter={(v) => `${v}%`}
                width={44}
              />
              <Tooltip content={<TrendTooltip />} cursor={{ stroke: LINE_COLOR, strokeOpacity: 0.3, strokeDasharray: '4 4' }} />
              <Line
                type="monotone"
                dataKey="pct"
                stroke={LINE_COLOR}
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2.5, stroke: '#fff', fill: LINE_COLOR }}
                animationDuration={600}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Task Status Distribution */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 lg:col-span-2">
        <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">Task Status Distribution</h3>
        <div className="relative mx-auto mt-2 h-[190px] w-[190px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                innerRadius={62}
                outerRadius={88}
                paddingAngle={3}
                strokeWidth={0}
                animationDuration={600}
              >
                {pieData.map((s) => (
                  <Cell key={s.name} fill={s.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[22px] font-extrabold tabular-nums text-slate-900 dark:text-white">{total}</span>
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Tasks</span>
          </div>
        </div>
        <ul className="mt-3 space-y-1.5">
          {SEGMENTS.map((s) => {
            const n = dist[s.key as keyof typeof dist];
            const pct = total ? Math.round((n / total) * 100) : 0;
            return (
              <li key={s.key} className="flex items-center gap-2 text-[12px]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="font-medium text-slate-600 dark:text-zinc-300">{s.label}</span>
                <span className="ml-auto tabular-nums font-bold text-slate-900 dark:text-white">{String(n).padStart(2, '0')} ({pct}%)</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
