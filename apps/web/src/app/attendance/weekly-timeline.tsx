'use client';

import { useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import api from '@/lib/api-client';
import { cn } from '@/lib/utils';

type PolicyBits = {
  weeklyOffDays?: string[];
  firstSaturdayOff?: boolean;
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

function fmtDayLabel(dateKey: string, timeZone: string) {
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

function isFirstSaturday(dateKey: string) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 6 && d <= 7;
}

function hoursLabel(totalHours: number | null, sessions: { checkIn: string; checkOut: string | null }[]) {
  let minutes = 0;
  if (typeof totalHours === 'number' && Number.isFinite(totalHours)) minutes = Math.round(totalHours * 60);
  else {
    for (const s of sessions) {
      if (!s.checkOut) continue;
      minutes += Math.max(0, Math.round((new Date(s.checkOut).getTime() - new Date(s.checkIn).getTime()) / 60000));
    }
  }
  if (!minutes) return '00:00 Hrs worked';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m worked` : `${m}m worked`;
}

type TrackStyle = { bar: string; text: string; label: string };

function dayTrack(day: {
  kind: 'off' | 'holiday' | 'leave' | 'absent' | 'scheduled' | 'record';
  record?: DayRecord | null;
  holidayName?: string;
}): TrackStyle {
  switch (day.kind) {
    case 'holiday':
      return { bar: 'bg-teal-400', text: 'text-white', label: `Holiday${day.holidayName ? ` · ${day.holidayName}` : ''}` };
    case 'off':
      return { bar: 'bg-amber-400', text: 'text-amber-950', label: 'Weekend (Off-day)' };
    case 'leave':
      return { bar: 'bg-violet-500', text: 'text-white', label: 'Paid Leave' };
    case 'scheduled':
      return { bar: 'bg-slate-300 dark:bg-zinc-700', text: 'text-slate-500 dark:text-zinc-400', label: 'Scheduled' };
    case 'absent':
      return { bar: 'bg-rose-500', text: 'text-white', label: 'Absent' };
    default: {
      const r = day.record!;
      const status = String(r.status ?? '').toLowerCase();
      if (status === 'half_day' || r.halfDay) {
        return { bar: 'bg-amber-500', text: 'text-white', label: 'Half-Day (Late)' };
      }
      if (status === 'on_leave') return { bar: 'bg-violet-500', text: 'text-white', label: 'On Leave' };
      if (status === 'cancelled') return { bar: 'bg-slate-400', text: 'text-white', label: 'Cancelled' };
      if (status === 'absent') return { bar: 'bg-rose-500', text: 'text-white', label: 'Absent' };
      const late = (r.lateMinutes ?? 0) > 0 || ['late', 'slightly_late'].includes(status);
      return { bar: 'bg-emerald-500', text: 'text-white', label: late ? 'Present • Late' : 'Present • On Time' };
    }
  }
}

export default function WeeklyTimeline({
  userId,
  timeZone,
  settings,
}: {
  userId: string;
  timeZone: string;
  settings?: PolicyBits | null;
}) {
  const [weekOffset, setWeekOffset] = useState(0);

  // Current org-local date → Sunday-start week containing it.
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
    const label = `${fmtDayLabel(list[0], timeZone).day} ${new Date(`${list[0]}T12:00:00Z`).getUTCFullYear()} – ${fmtDayLabel(list[6], timeZone).day} ${new Date(`${list[6]}T12:00:00Z`).getUTCFullYear()}`;
    return { days: list, rangeLabel: label, todayKey };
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
  }, [recordQueries, timeZone]);

  const todayKey = dateKeyInZone(new Date(), timeZone);
  const offDays = useMemo(() => settings?.weeklyOffDays ?? [], [settings?.weeklyOffDays]);
  const firstSatOff = !!settings?.firstSaturdayOff;

  const rows = useMemo(() => days.map((dateKey) => {
    const holidayName = holidayMap.get(dateKey);
    const isHoliday = !!holidayName;
    const isWeeklyOff = !isHoliday && offDays.includes(weekdayName(dateKey));
    const isFirstSat = firstSatOff && isFirstSaturday(dateKey);
    const isOff = isHoliday || isWeeklyOff || isFirstSat;
    const record = recordsByDay.get(dateKey) ?? null;
    let kind: 'off' | 'holiday' | 'leave' | 'absent' | 'scheduled' | 'record' = 'record';
    if (isHoliday) kind = 'holiday';
    else if (isOff) kind = 'off';
    else if (leaveKeys.has(dateKey)) kind = 'leave';
    else if (dateKey > todayKey) kind = 'scheduled';
    else if (!record) kind = 'absent';
    const track = dayTrack({ kind, record, holidayName });
    const sessions = record?.sessions ?? [];
    const checkIn = sessions[0]?.checkIn ?? record?.checkIn ?? null;
    const checkOut = sessions[sessions.length - 1]?.checkOut ?? record?.checkOut ?? null;
    return {
      dateKey,
      ...fmtDayLabel(dateKey, timeZone),
      kind,
      record,
      track,
      checkIn,
      checkOut,
      hours: kind === 'record' ? hoursLabel(record?.totalHours ?? null, sessions) : '00:00 Hrs worked',
      isToday: dateKey === todayKey,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [days, holidayMap, offDays, firstSatOff, recordsByDay, leaveKeys, todayKey, timeZone]);

  const footer = useMemo(() => {
    const c = { payable: 0, present: 0, half: 0, leave: 0, holiday: 0, weekend: 0 };
    for (const r of rows) {
      if (r.kind === 'holiday') c.holiday++;
      else if (r.kind === 'off') c.weekend++;
      else if (r.kind === 'leave') c.leave++;
      else if (r.kind === 'record' && r.record) {
        const status = String(r.record.statusOverride ?? r.record.status ?? '').toLowerCase();
        if (status === 'half_day' || r.record.halfDay) { c.half++; c.payable++; }
        else if (!['absent', 'on_leave', 'cancelled'].includes(status)) { c.present++; c.payable++; }
      }
    }
    return c;
  }, [rows]);

  const loading = recordQueries.some((q) => q.isPending);

  const segments = [
    { label: 'Payable Days', value: footer.payable, cls: 'text-blue-600 dark:text-blue-400' },
    { label: 'Present', value: footer.present, cls: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Half Day', value: footer.half, cls: 'text-amber-600 dark:text-amber-400' },
    { label: 'Paid Leave', value: footer.leave, cls: 'text-violet-600 dark:text-violet-400' },
    { label: 'Holidays', value: footer.holiday, cls: 'text-teal-600 dark:text-teal-400' },
    { label: 'Weekend', value: footer.weekend, cls: 'text-amber-600 dark:text-amber-500' },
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
        </div>
      </div>

      {/* Rows */}
      <div className="divide-y divide-slate-100 dark:divide-zinc-800/70">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Loading week…</div>
        )}
        {rows.map((r) => (
          <div
            key={r.dateKey}
            className={cn(
              'grid grid-cols-[64px_64px_1fr_64px_92px] items-center gap-2 px-4 py-3 sm:grid-cols-[92px_76px_1fr_76px_110px] sm:px-5',
              r.isToday && 'bg-emerald-50/50 dark:bg-emerald-500/5',
            )}
          >
            <div className="min-w-0">
              <p className={cn('text-[12px] font-bold', r.isToday ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-zinc-200')}>{r.dow}</p>
              <p className="text-[10.5px] text-slate-400 dark:text-zinc-500">{r.day}</p>
            </div>
            <p className="text-right text-[12px] font-semibold tabular-nums text-slate-600 dark:text-zinc-300">{r.kind === 'record' ? fmtTime(r.checkIn, timeZone) : '— —'}</p>
            <div className={cn('flex h-9 min-w-0 items-center justify-center rounded-lg px-3 text-center text-[11px] font-bold shadow-sm', r.track.bar, r.track.text)}>
              <span className="truncate">{r.track.label}</span>
            </div>
            <p className="text-right text-[12px] font-semibold tabular-nums text-slate-600 dark:text-zinc-300">{r.kind === 'record' ? fmtTime(r.checkOut, timeZone) : '— —'}</p>
            <p className="text-right text-[11px] font-semibold tabular-nums text-slate-500 dark:text-zinc-400">{r.hours}</p>
          </div>
        ))}
      </div>

      {/* Summary footer */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/50 sm:px-5">
        {segments.map((s) => (
          <p key={s.label} className="text-[11.5px] font-medium text-slate-500 dark:text-zinc-400">
            {s.label}: <span className={cn('font-bold tabular-nums', s.cls)}>{s.value} {s.value === 1 ? 'Day' : 'Days'}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
