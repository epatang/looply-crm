'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Users } from 'lucide-react';

type PresenceRow = {
  status: string;
  firstCheckIn?: string | null;
  isOngoing?: boolean;
};

type Segment = {
  key: string;
  label: string;
  count: number;
  /** conic-gradient colour */
  color: string;
  textCls: string;
  dotCls: string;
};

/**
 * Live Team Presence donut — Office In / Yet to Check-in / On Leave / Off-day,
 * computed from today's manage rows. (No remote-work tracking exists in the
 * schema, so Remote is intentionally not shown rather than faked.)
 */
export default function PresenceDonut({ rows, dateLabel }: { rows: PresenceRow[]; dateLabel?: string }) {
  const officeIn = rows.filter((r) => r.status === 'working' || (!!r.firstCheckIn && !!r.isOngoing)).length;
  const onLeave = rows.filter((r) => r.status === 'on_leave').length;
  const off = rows.filter((r) => r.status === 'off').length;
  const yetToCheckIn = Math.max(0, rows.length - officeIn - onLeave - off);

  const segments: Segment[] = [
    { key: 'in', label: 'Office In', count: officeIn, color: '#059669', textCls: 'text-emerald-600 dark:text-emerald-400', dotCls: 'bg-emerald-500' },
    { key: 'yet', label: 'Yet to Check-in', count: yetToCheckIn, color: '#F59E0B', textCls: 'text-amber-600 dark:text-amber-400', dotCls: 'bg-amber-500' },
    { key: 'leave', label: 'On Leave', count: onLeave, color: '#8B5CF6', textCls: 'text-violet-600 dark:text-violet-400', dotCls: 'bg-violet-500' },
    { key: 'off', label: 'Off / Weekend', count: off, color: '#94A3B8', textCls: 'text-slate-500 dark:text-slate-400', dotCls: 'bg-slate-400' },
  ].filter((s) => s.count > 0);

  const total = Math.max(1, rows.length);
  let acc = 0;
  const stops = segments.map((s) => {
    const from = (acc / total) * 360;
    acc += s.count;
    const to = (acc / total) * 360;
    return `${s.color} ${from}deg ${to}deg`;
  });

  return (
    <Card className="card-premium min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
        <div>
          <CardTitle>Live Team Presence</CardTitle>
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{dateLabel ? `Today · ${dateLabel} · ` : ''}{rows.length} employees</p>
        </div>
        <Users className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
      </CardHeader>
      <CardContent>
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
          {/* Donut */}
          <div className="relative h-36 w-36 shrink-0">
            <div
              className="h-full w-full rounded-full"
              style={{ background: stops.length ? `conic-gradient(${stops.join(', ')})` : 'conic-gradient(#E2E8F0 0deg 360deg)' }}
            />
            <div className="absolute inset-[14px] flex flex-col items-center justify-center rounded-full bg-white dark:bg-[#111113]">
              <p className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-zinc-100">{officeIn}</p>
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Office In</p>
            </div>
          </div>
          {/* Legend */}
          <div className="w-full min-w-0 flex-1 space-y-2.5">
            {segments.map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.dotCls}`} />
                  <span className="truncate text-[12.5px] font-medium text-slate-600 dark:text-zinc-300">{s.label}</span>
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="text-[13px] font-extrabold tabular-nums text-slate-900 dark:text-zinc-100">{s.count}</span>
                  <span className={`text-[10.5px] font-semibold tabular-nums ${s.textCls}`}>{Math.round((s.count / total) * 100)}%</span>
                </span>
              </div>
            ))}
            {!segments.length && (
              <p className="py-4 text-center text-sm text-slate-400 dark:text-zinc-500">No team attendance data yet today.</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
