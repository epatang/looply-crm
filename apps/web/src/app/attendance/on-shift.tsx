'use client';

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ProtectedThumb } from './photo-thumb';

export type OnShiftUser = {
  id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  avatar?: string | null;
  department?: { name: string } | null;
};

export type OnShiftRow = {
  user: OnShiftUser;
  firstCheckIn: string | null;
  isOngoing: boolean;
  workingMinutes: number;
  status: string;
  sessions: {
    checkIn: string;
    checkOut: string | null;
    checkInPhotoUrl: string | null;
    checkOutPhotoUrl: string | null;
  }[];
};

function formatTime(value: string | null, timeZone: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value));
}

function formatDuration(minutes: number) {
  const safe = Math.max(0, Math.floor(minutes || 0));
  return `${Math.floor(safe / 60)}h ${String(safe % 60).padStart(2, '0')}m`;
}

/** Overlapping circular employee avatars with a "+N" overflow chip. */
export function FacePile({ users, max = 5, muted = false }: { users: OnShiftUser[]; max?: number; muted?: boolean }) {
  const shown = users.slice(0, max);
  const extra = users.length - shown.length;
  if (!users.length) {
    return <div className="flex h-7 items-center"><span className="text-[11px] font-medium text-slate-300 dark:text-zinc-600">—</span></div>;
  }
  return (
    <div className="flex items-center -space-x-2">
      {shown.map((u) => (
        <UserAvatar
          key={u.id}
          user={u}
          size="sm"
          textClassName="text-[8px]"
          className={cn('ring-2 ring-white dark:ring-[#111827]', muted && 'opacity-50 saturate-50')}
        />
      ))}
      {extra > 0 && (
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-[9px] font-extrabold text-slate-600 ring-2 ring-white dark:bg-zinc-700 dark:text-zinc-300 dark:ring-[#111827]">
          +{extra}
        </span>
      )}
    </div>
  );
}

function liveMinutes(row: OnShiftRow, tick: number) {
  void tick; // re-render driver for the 30s elapsed refresh
  if (!row.firstCheckIn) return row.workingMinutes;
  return Math.max(row.workingMinutes, Math.floor((Date.now() - new Date(row.firstCheckIn).getTime()) / 60000));
}

export function OnShiftSlider({
  rows,
  timeZone,
  onSelectPhoto,
}: {
  rows: OnShiftRow[];
  timeZone: string;
  onSelectPhoto: (url: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState({ left: 0, max: 0, page: 1, pages: 1 });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((v) => v + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const measure = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    const pages = Math.max(1, Math.ceil(el.scrollWidth / el.clientWidth));
    const page = Math.min(pages, Math.floor(el.scrollLeft / el.clientWidth) + 1);
    setMetrics({ left: el.scrollLeft, max, page, pages });
  };

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.length]);

  const nudge = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(280, el.clientWidth * 0.85), behavior: 'smooth' });
  };

  const progress = metrics.max > 0 ? metrics.left / metrics.max : 0;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          <div>
            <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">Currently On Shift ({rows.length} {rows.length === 1 ? 'Employee' : 'Employees'})</h3>
            <p className="text-[12px] text-slate-500 dark:text-slate-400">Swipe/scroll to view all active team members</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden h-1 w-28 overflow-hidden rounded-full bg-slate-200 sm:block dark:bg-zinc-800">
            <div className="h-full rounded-full bg-emerald-500 transition-all duration-300" style={{ width: `${Math.max(6, progress * 100)}%` }} />
          </div>
          <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
            Page {metrics.page} of {metrics.pages} • {rows.length} active
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => nudge(-1)}
              disabled={metrics.left <= 1}
              aria-label="Scroll employees left"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => nudge(1)}
              disabled={metrics.left >= metrics.max - 1}
              aria-label="Scroll employees right"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={trackRef}
        onScroll={measure}
        className="no-scrollbar mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2"
      >
        {rows.map((row) => {
          const photo = [...row.sessions].reverse().find((s) => s.checkInPhotoUrl)?.checkInPhotoUrl
            ?? [...row.sessions].reverse().find((s) => s.checkOutPhotoUrl)?.checkOutPhotoUrl
            ?? null;
          const verified = !!photo;
          return (
            <div
              key={row.user.id}
              className="w-[260px] max-w-[280px] shrink-0 snap-start rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="flex items-center gap-2.5">
                <UserAvatar user={row.user} size="md" textClassName="text-[10px]" />
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold text-slate-900 dark:text-zinc-100">{fullName(row.user) !== '—' ? fullName(row.user) : row.user.email}</p>
                  <p className="truncate text-[11px] text-slate-400 dark:text-zinc-500">{row.user.department?.name ?? 'No department'}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                  Punched in {formatTime(row.firstCheckIn, timeZone)} {timeZone === 'Asia/Kolkata' ? 'IST' : timeZone}
                </p>
                <ProtectedThumb
                  url={photo}
                  onSelect={onSelectPhoto}
                  className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-700"
                />
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-zinc-800/70">
                <span className="flex items-center gap-1.5 text-[12px] font-bold tabular-nums text-slate-700 dark:text-zinc-200">
                  <Clock3 className="h-3.5 w-3.5 text-emerald-500" />
                  {formatDuration(liveMinutes(row, tick))}
                </span>
                <span className="flex items-center gap-1">
                  {row.status === 'half_day' && (
                    <span className="inline-flex items-center rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-600 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/10 dark:text-orange-400 dark:ring-orange-500/30">
                      Half Day
                    </span>
                  )}
                  {row.status === 'late' && (
                    <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30">
                      Late
                    </span>
                  )}
                  {verified ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">
                      <BadgeCheck className="h-3 w-3" /> Verified
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-inset ring-slate-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700">
                      Unverified
                    </span>
                  )}
                </span>
              </div>
            </div>
          );
        })}
        {!rows.length && (
          <p className="w-full rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400 dark:border-zinc-700 dark:text-zinc-500">
            No employees are currently on shift.
          </p>
        )}
      </div>
    </div>
  );
}
