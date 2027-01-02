'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import api from '@/lib/api-client';
import { cn } from '@/lib/utils';

type PolicyBits = {
  weeklyOffDays?: string[];
  firstSaturdayOff?: boolean;
  halfDayCutoffTime?: string;
};

export type WorkforceMetrics = {
  present: number;
  total: number;
  pct: number;
  onTime: number;
  late: number;
  onLeave: number;
};

type DayRecord = {
  id: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  totalHours: number | null;
  status: string;
  statusOverride?: string | null;
  halfDay: boolean;
  lateMinutes: number;
  sessions: { checkIn: string; checkOut: string | null }[];
};

function dateKeyInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function recordDateKey(date: string, timeZone: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? '' : dateKeyInZone(d, timeZone);
}

function fmtTime(iso: string | null | undefined, timeZone: string) {
  if (!iso) return '— —';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '— —';
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(d);
}

function fmtShiftTime(hhmm?: string | null) {
  if (!hhmm) return '—';
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function fmtDayLabel(dateKey: string) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  return {
    dow: new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(d),
    day: new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d),
  };
}

function weekdayName(dateKey: string) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
}

function isWeekend(dateKey: string) {
  const dow = weekdayName(dateKey);
  return dow === 'Saturday' || dow === 'Sunday';
}

function isFirstSaturday(dateKey: string) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 6 && d <= 7;
}

/** "08:38 Hrs worked" — HH:MM, matching the reference timeline. */
function hoursLabel(totalHours: number | null, sessions: { checkIn: string; checkOut: string | null }[], nowMs: number) {
  let minutes = 0;
  const open = sessions.find((s) => !s.checkOut);
  if (typeof totalHours === 'number' && Number.isFinite(totalHours) && totalHours > 0) {
    minutes = Math.round(totalHours * 60);
  } else if (open?.checkIn) {
    const start = new Date(open.checkIn).getTime();
    if (!Number.isNaN(start)) minutes = Math.max(0, Math.floor((nowMs - start) / 60000));
  } else {
    minutes = sessions.reduce((sum, s) => {
      if (!s.checkOut) return sum;
      return sum + Math.max(0, Math.round((new Date(s.checkOut).getTime() - new Date(s.checkIn).getTime()) / 60000));
    }, 0);
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} Hrs worked`;
}

type TrackStyle = {
  /** soft colour for the thin timeline line */
  line: string;
  /** solid pill classes */
  pill: string;
  label: string;
};

function dayTrack(day: {
  kind: 'off' | 'holiday' | 'leave' | 'absent' | 'scheduled' | 'pending' | 'record';
  record?: DayRecord | null;
  holidayName?: string;
  isToday?: boolean;
  isWeekendDay?: boolean;
  checkInLabel?: string;
  cutoffLabel?: string;
}): TrackStyle {
  switch (day.kind) {
    case 'holiday':
      return {
        line: 'bg-teal-300/70 dark:bg-teal-400/50',
        pill: 'bg-teal-500 text-white',
        label: `Holiday${day.holidayName ? ` · ${day.holidayName}` : ''}`,
      };
    case 'off':
      return {
        line: 'bg-amber-300/70 dark:bg-amber-400/40',
        pill: day.isWeekendDay ? 'bg-amber-300 text-amber-950' : 'bg-amber-400 text-white',
        label: day.isWeekendDay ? 'Weekend (Off-day)' : 'Weekly Off',
      };
    case 'leave':
      return { line: 'bg-violet-300/70 dark:bg-violet-400/50', pill: 'bg-violet-500 text-white', label: 'Paid Leave' };
    case 'scheduled':
      return { line: 'bg-slate-300/80 dark:bg-zinc-600/60', pill: 'bg-slate-200 text-slate-600 dark:bg-zinc-700 dark:text-zinc-300', label: 'Scheduled' };
    case 'absent':
      return { line: 'bg-rose-300/70 dark:bg-rose-400/40', pill: 'bg-rose-500 text-white', label: 'Absent' };
    case 'pending':
      return { line: 'bg-sky-300/70 dark:bg-sky-400/40', pill: 'bg-sky-500 text-white', label: 'Not Punched In' };
    default: {
      const r = day.record!;
      const status = String(r.statusOverride ?? r.status ?? '').toLowerCase();
      const inLabel = day.checkInLabel ? ` (${day.checkInLabel})` : '';
      const todayTag = day.isToday ? ' (Today)' : '';
      if (status === 'half_day' || r.halfDay) {
        return {
          line: 'bg-amber-400/70 dark:bg-amber-500/50',
          pill: 'bg-amber-500 text-white',
          label: `Half-Day (Late > ${day.cutoffLabel ?? 'cutoff'})${todayTag}`,
        };
      }
      if (status === 'on_leave') return { line: 'bg-violet-300/70 dark:bg-violet-400/50', pill: 'bg-violet-500 text-white', label: `On Leave${todayTag}` };
      if (status === 'cancelled') return { line: 'bg-slate-300/80 dark:bg-zinc-600/60', pill: 'bg-slate-300 text-slate-700 dark:bg-zinc-700 dark:text-zinc-300', label: `Cancelled${todayTag}` };
      if (status === 'absent') return { line: 'bg-rose-300/70 dark:bg-rose-400/40', pill: 'bg-rose-500 text-white', label: `Absent${todayTag}` };
      const late = (r.lateMinutes ?? 0) > 0 || ['late', 'slightly_late'].includes(status);
      return {
        line: 'bg-emerald-400/70 dark:bg-emerald-500/50',
        pill: 'bg-emerald-500 text-white',
        label: late ? `Present • Late${inLabel}${todayTag}` : `Present • On Time${inLabel}${todayTag}`,
      };
    }
  }
}

export default function WeeklyTimeline({
  userId,
  timeZone,
  settings,
  metrics,
  userOptions,
  selectedUserId,
  onSelectUser,
}: {
  userId: string;
  timeZone: string;
  settings?: PolicyBits | null;
  metrics?: WorkforceMetrics | null;
  userOptions?: { id: string; name: string }[];
  selectedUserId?: string;
  onSelectUser?: (id: string) => void;
}) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tick every 30s so an ongoing shift's "Hrs worked" stays live.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const { days, rangeLabel } = useMemo(() => {
    const todayKey = dateKeyInZone(new Date(), timeZone);
    const [y, m, d] = todayKey.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d));
    utc.setUTCDate(utc.getUTCDate() - utc.getUTCDay() + weekOffset * 7);
    const list = Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(utc);
      dt.setUTCDate(dt.getUTCDate() + i);
      return dt.toISOString().slice(0, 10);
    });
    const first = fmtDayLabel(list[0]);
    const last = fmtDayLabel(list[6]);
    const yr = new Date(`${list[6]}T12:00:00Z`).getUTCFullYear();
    return { days: list, rangeLabel: `${first.day} – ${last.day} ${yr}` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeZone, weekOffset]);

  const months = useMemo(() => [...new Set(days.map((k) => k.slice(0, 7)))], [days]);

  const recordQueries = useQueries({
    queries: months.map((month) => ({
      queryKey: ['attendance-week', userId, month],
      queryFn: () => api.get('/attendance', { params: { userId, month, limit: 100 } }).then((r) => r.data as DayRecord[]),
      staleTime: 30_000,
    })),
  });

  const { data: holidays } = useQuery({
    queryKey: ['attendance-holidays'],
    queryFn: () => api.get('/leave/holidays').then((r) => r.data as { id: string; name: string; date: string }[]),
  });

  const { data: leaves } = useQuery({
    queryKey: ['leave-approved', userId],
    queryFn: () => api.get('/leave', { params: { status: 'approved' } }).then((r) => r.data as any[]),
  });

  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidays ?? []) {
      const key = recordDateKey(h.date, timeZone);
      if (key) map.set(key, h.name);
    }
    return map;
  }, [holidays, timeZone]);

  const leaveKeys = useMemo(() => {
    const set = new Set<string>();
    for (const l of leaves ?? []) {
      const lid = l.userId ?? l.user?.id;
      if (lid !== userId) continue;
      const start = recordDateKey(String(l.startDate), timeZone);
      const end = recordDateKey(String(l.endDate), timeZone);
      if (!start || !end) continue;
      const cursor = new Date(`${start}T00:00:00Z`);
      const last = new Date(`${end}T00:00:00Z`);
      while (cursor <= last) {
        set.add(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    }
    return set;
  }, [leaves, userId, timeZone]);

  const recordsByDay = useMemo(() => {
    const map = new Map<string, DayRecord>();
    for (const q of recordQueries) {
      for (const r of (q.data ?? []) as DayRecord[]) {
        const key = recordDateKey(r.date, timeZone);
        if (key && !map.has(key)) map.set(key, r);
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordQueries, timeZone]);

  const todayKey = dateKeyInZone(new Date(), timeZone);
  const offDays = useMemo(() => settings?.weeklyOffDays ?? [], [settings?.weeklyOffDays]);
  const firstSatOff = !!settings?.firstSaturdayOff;
  const cutoffLabel = fmtShiftTime(settings?.halfDayCutoffTime ?? '11:00');

  const rows = useMemo(() => days.map((dateKey) => {
    const holidayName = holidayMap.get(dateKey);
    const isHoliday = !!holidayName;
    const isWeeklyOff = !isHoliday && offDays.includes(weekdayName(dateKey));
    const isFirstSat = firstSatOff && isFirstSaturday(dateKey);
    const isOff = isHoliday || isWeeklyOff || isFirstSat;
    const record = recordsByDay.get(dateKey) ?? null;
    let kind: 'off' | 'holiday' | 'leave' | 'absent' | 'scheduled' | 'pending' | 'record' = 'record';
    if (isHoliday) kind = 'holiday';
    else if (isOff) kind = 'off';
    else if (leaveKeys.has(dateKey)) kind = 'leave';
    else if (dateKey > todayKey) kind = 'scheduled';
    else if (!record) kind = dateKey === todayKey ? 'pending' : 'absent';
    const sessions = record?.sessions ?? [];
    const checkIn = sessions[0]?.checkIn ?? record?.checkIn ?? null;
    const checkOut = sessions[sessions.length - 1]?.checkOut ?? record?.checkOut ?? null;
    const isToday = dateKey === todayKey;
    const weekendDay = isWeekend(dateKey);
    const track = dayTrack({
      kind,
      record,
      holidayName,
      isToday,
      isWeekendDay: weekendDay,
      checkInLabel: checkIn ? fmtTime(checkIn, timeZone) : undefined,
      cutoffLabel,
    });
    return {
      dateKey,
      ...fmtDayLabel(dateKey),
      kind,
      isToday,
      track,
      checkIn,
      checkOut,
      hours: kind === 'record'
        ? hoursLabel(
          record?.totalHours ?? null,
          sessions.length ? sessions : (record?.checkIn ? [{ checkIn: record.checkIn, checkOut: record.checkOut }] : []),
          nowMs,
        )
        : '00:00 Hrs worked',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [days, holidayMap, offDays, firstSatOff, recordsByDay, leaveKeys, todayKey, cutoffLabel, nowMs, timeZone]);

  const footer = useMemo(() => {
    const c = { payable: 0, present: 0, half: 0, leave: 0, holiday: 0, weekend: 0 };
    for (const r of rows) {
      if (r.kind === 'holiday') c.holiday++;
      else if (r.kind === 'off') c.weekend++;
      else if (r.kind === 'leave') { c.leave++; c.payable++; }
      else if (r.kind === 'record') {
        const rec = recordsByDay.get(r.dateKey);
        if (!rec) continue;
        const status = String(rec.statusOverride ?? rec.status ?? '').toLowerCase();
        if (status === 'half_day' || rec.halfDay) { c.half++; c.payable++; }
        else if (!['absent', 'on_leave', 'cancelled'].includes(status)) { c.present++; c.payable++; }
      }
    }
    return c;
  }, [rows, recordsByDay]);

  const loading = recordQueries.some((q) => q.isPending);

  const segments = [
    { label: 'Payable Days', value: footer.payable, cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
    { label: 'Present', value: footer.present, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
    { label: 'Half Day', value: footer.half, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
    { label: 'Paid Leave', value: footer.leave, cls: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' },
    { label: 'Holidays', value: footer.holiday, cls: 'bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300' },
    { label: 'Weekend', value: footer.weekend, cls: 'bg-amber-200 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300' },
  ];

  const legend = [
    { label: 'On Time', dot: 'bg-emerald-500' },
    { label: 'Half-Day', dot: 'bg-amber-500' },
    { label: 'Absent', dot: 'bg-rose-400' },
    { label: 'Weekend', dot: 'bg-amber-300' },
    { label: 'Pending', dot: 'bg-sky-400' },
  ];

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-[#111113]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 dark:border-zinc-800 sm:px-5">
        <div>
          <h2 className="text-[15px] font-bold text-slate-900 dark:text-zinc-100">Weekly Attendance Timeline</h2>
          <p className="mt-0.5 text-[11px] text-slate-400 dark:text-zinc-500">{rangeLabel}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWeekOffset((w) => w - 1)}
            aria-label="Previous week"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
          ><ChevronLeft className="h-4 w-4" /></button>
          <button
            type="button"
            onClick={() => setWeekOffset(0)}
            disabled={weekOffset === 0}
            className="h-8 rounded-lg border border-slate-200 px-3 text-[11.5px] font-semibold text-slate-500 transition hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >This week</button>
          <button
            type="button"
            onClick={() => setWeekOffset((w) => w + 1)}
            disabled={weekOffset >= 0}
            aria-label="Next week"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
          ><ChevronRight className="h-4 w-4" /></button>
          {userOptions && userOptions.length > 1 && onSelectUser && (
            <select
              aria-label="View employee timeline"
              value={selectedUserId ?? userId}
              onChange={(e) => onSelectUser(e.target.value)}
              className="h-8 max-w-[150px] rounded-lg border border-slate-200 bg-white px-2 text-[11.5px] font-semibold text-slate-600 outline-none transition hover:border-slate-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            >
              {userOptions.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Top metrics row (workforce presence) */}
      {metrics && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-slate-100 px-4 py-2.5 dark:border-zinc-800 sm:px-5">
          <span className="text-[12px] font-semibold text-slate-700 dark:text-zinc-200">
            <span className="text-base font-extrabold tabular-nums text-slate-900 dark:text-zinc-100">{metrics.present} / {metrics.total}</span>
            {' '}<span className="text-slate-400 dark:text-zinc-500">({metrics.pct}% Present Today)</span>
          </span>
          <span className="text-[11.5px] font-medium text-slate-500 dark:text-zinc-400">
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{metrics.onTime} Employees</span> · On-time
          </span>
          <span className="text-[11.5px] font-medium text-slate-500 dark:text-zinc-400">
            <span className="font-bold text-amber-600 dark:text-amber-400">{metrics.late} Employees</span> · Late &gt; {cutoffLabel}
          </span>
          <span className="text-[11.5px] font-medium text-slate-500 dark:text-zinc-400">
            <span className="font-bold text-violet-600 dark:text-violet-400">{metrics.onLeave} Approved</span> · On Leave
          </span>
        </div>
      )}

      {/* Inline legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-2 dark:border-zinc-800 sm:px-5">
        {legend.map((l) => (
          <span key={l.label} className="flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-500 dark:text-zinc-400">
            <span className={cn('h-2 w-2 rounded-full', l.dot)} />{l.label}
          </span>
        ))}
      </div>

      {/* Day rows — thin timeline track + status pill */}
      <div className="divide-y divide-slate-100 dark:divide-zinc-800/70">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Loading week…</div>
        )}
        {rows.map((r) => (
          <div
            key={r.dateKey}
            className={cn(
              'grid grid-cols-[58px_60px_1fr_60px_86px] items-center gap-2 px-4 py-3.5 sm:grid-cols-[88px_72px_1fr_72px_104px] sm:px-5',
              r.isToday && 'bg-emerald-50/50 dark:bg-emerald-500/5',
            )}
          >
            <div className="min-w-0">
              <p className={cn('text-[12px] font-bold', r.isToday ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-zinc-200')}>{r.dow}</p>
              <p className="text-[10.5px] text-slate-400 dark:text-zinc-500">{r.day}</p>
            </div>
            <p className="text-right text-[12px] font-semibold tabular-nums text-slate-600 dark:text-zinc-300">{r.kind === 'record' ? fmtTime(r.checkIn, timeZone) : '— —'}</p>

            {/* Thin timeline track with centered status pill */}
            <div className="relative flex h-8 min-w-0 items-center">
              <div className={cn('absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full', r.track.line)} />
              <div className={cn('relative mx-auto flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-1 text-center text-[10px] font-bold shadow-sm', r.track.pill)}>
                {r.isToday && r.kind === 'record' && !r.checkOut && (
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
                  </span>
                )}
                <span className="truncate">{r.track.label}</span>
              </div>
            </div>

            <p className="text-right text-[12px] font-semibold tabular-nums text-slate-600 dark:text-zinc-300">{r.kind === 'record' ? fmtTime(r.checkOut, timeZone) : '— —'}</p>
            <p className="text-right text-[11px] font-semibold tabular-nums text-slate-500 dark:text-zinc-400">{r.hours}</p>
          </div>
        ))}
      </div>

      {/* Summary footer — colored pill badges */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/50 sm:px-5">
        {segments.map((s) => (
          <span key={s.label} className={cn('rounded-full px-2.5 py-1 text-[10.5px] font-bold tabular-nums', s.cls)}>
            {s.label}: {s.value} {s.value === 1 ? 'Day' : 'Days'}
          </span>
        ))}
      </div>
    </div>
  );
}
