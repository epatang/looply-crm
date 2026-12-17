'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n: number) => String(n).padStart(2, '0');

function parseValue(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function displayValue(value: string): string {
  const d = parseValue(value);
  if (!d) return '';
  const date = `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
  let h = d.getHours() % 12;
  if (h === 0) h = 12;
  return `${date}, ${pad(h)}:${pad(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}

function displayTime(hours: number, minutes: number): string {
  let h = hours % 12;
  if (h === 0) h = 12;
  return `${pad(h)}:${pad(minutes)} ${hours >= 12 ? 'PM' : 'AM'}`;
}

function timeOptions(current?: string): string[] {
  const opts: string[] = [];
  for (let h = 9; h <= 23; h++) {
    for (const m of [0, 30]) opts.push(`${pad(h)}:${pad(m)}`);
  }
  if (current && !opts.includes(current)) opts.push(current);
  return opts.sort();
}

export function DeadlinePicker({
  value,
  onChange,
  disabled,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [date, setDate] = useState<Date>(() => parseValue(value) ?? new Date());
  const [time, setTime] = useState<string>(() => {
    const d = parseValue(value);
    return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '17:00';
  });
  const [view, setView] = useState(() => {
    const d = parseValue(value) ?? new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const wrapRef = useRef<HTMLDivElement>(null);
  const timeWrapRef = useRef<HTMLDivElement>(null);

  const shown = displayValue(value);
  const options = useMemo(() => timeOptions(time), [time]);

  const openPicker = () => {
    if (disabled) return;
    const parsed = parseValue(value);
    const d = parsed ?? new Date();
    setDate(d);
    setTime(parsed ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '17:00');
    setView({ y: d.getFullYear(), m: d.getMonth() });
    setTimeOpen(false);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!timeOpen) return;
    const onDown = (e: MouseEvent) => {
      if (timeWrapRef.current && !timeWrapRef.current.contains(e.target as Node)) setTimeOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [timeOpen]);

  const days = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(view.y, view.m + 1, 0).getDate();
    const cells: ({ day: number } | null)[] = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= count; d++) cells.push({ day: d });
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [view]);

  const sameDay = (d: Date, y: number, m: number, day: number) => d.getFullYear() === y && d.getMonth() === m && d.getDate() === day;
  const [th, tm] = time.split(':').map(Number);
  const selectedLabel = displayTime(th || 0, tm || 0);

  const setQuickDay = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    setDate(d);
    setView({ y: d.getFullYear(), m: d.getMonth() });
  };

  const done = () => {
    const d = new Date(date);
    d.setHours(th || 0, tm || 0, 0, 0);
    onChange(toValue(d));
    setOpen(false);
  };

  const clear = () => {
    onChange('');
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm whitespace-nowrap transition dark:border-zinc-700 dark:bg-zinc-900',
          shown ? 'text-slate-800 dark:text-zinc-100' : 'text-slate-400 dark:text-zinc-500',
          disabled && 'cursor-not-allowed opacity-60',
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <CalendarClock className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500" />
          <span className="whitespace-nowrap">{shown || 'Select deadline'}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500" />
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[1px]" onMouseDown={() => setOpen(false)}>
          <div
            className="w-[340px] rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:w-[380px]"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Set Deadline</h3>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800" aria-label="Close deadline picker">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-2xl border border-slate-200/80 p-4 dark:border-slate-700">
              <div className="mb-3 flex items-center justify-between">
                <button type="button" onClick={() => setView((v) => { const d = new Date(v.y, v.m - 1, 1); return { y: d.getFullYear(), m: d.getMonth() }; })} className="rounded-lg p-1.5 text-slate-500 transition hover:bg-emerald-50 dark:text-zinc-400 dark:hover:bg-emerald-950/40" aria-label="Previous month">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{MONTHS[view.m]} {view.y}</p>
                <button type="button" onClick={() => setView((v) => { const d = new Date(v.y, v.m + 1, 1); return { y: d.getFullYear(), m: d.getMonth() }; })} className="rounded-lg p-1.5 text-slate-500 transition hover:bg-emerald-50 dark:text-zinc-400 dark:hover:bg-emerald-950/40" aria-label="Next month">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="mb-2 grid grid-cols-7 text-center text-xs font-medium text-slate-500 dark:text-zinc-400">
                {DOW.map((d) => <span key={d}>{d}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-y-1 text-center">
                {days.map((cell, i) => {
                  if (!cell) return <span key={i} className="h-9 w-9 mx-auto" />;
                  const selected = sameDay(date, view.y, view.m, cell.day);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => { const d = new Date(date); d.setFullYear(view.y, view.m, cell.day); setDate(d); }}
                      className={cn(
                        'mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-medium transition-colors',
                        selected ? 'bg-[#0D9468] font-semibold text-white' : 'text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-950/40',
                      )}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">Time</span>
              <div ref={timeWrapRef} className="relative flex-1">
                <button
                  type="button"
                  onClick={() => setTimeOpen((o) => !o)}
                  className="flex h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-slate-400" />
                    {selectedLabel}
                  </span>
                  <ChevronDown className={cn('h-4 w-4 text-slate-400 transition-transform', timeOpen && 'rotate-180')} />
                </button>
                {timeOpen && (
                  <div className="absolute right-0 top-full z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    {options.map((opt) => {
                      const [oh, om] = opt.split(':').map(Number);
                      const active = opt === time;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => { setTime(opt); setTimeOpen(false); }}
                          className={cn('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition hover:bg-emerald-50 dark:hover:bg-emerald-950/40', active ? 'font-semibold text-[#0D9468]' : 'text-slate-700 dark:text-slate-200')}
                        >
                          {displayTime(oh, om)}
                          {active && <Check className="h-4 w-4" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setQuickDay(0)} className="rounded-full border border-slate-200 px-4 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Today</button>
                <button type="button" onClick={() => setQuickDay(1)} className="rounded-full border border-slate-200 px-4 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Tomorrow</button>
              </div>
              <div className="flex items-center gap-3">
                <button type="button" onClick={clear} className="text-sm font-medium text-slate-500 transition hover:text-slate-800 dark:hover:text-slate-200">Clear</button>
                <button type="button" onClick={done} className="h-10 rounded-xl bg-[#0D9468] px-6 text-sm font-semibold text-white transition hover:bg-[#0A7A55]">Done</button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
