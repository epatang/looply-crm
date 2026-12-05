'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

type Mode = 'datetime' | 'date' | 'time';

interface Draft {
  y: number; m: number; d: number; // month 0-11
  hh: number; mm: number; // 24h
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');

function parseValue(value: string, mode: Mode): Draft | null {
  if (!value) return null;
  const d = new Date();
  const dr: Draft = { y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), hh: d.getHours(), mm: d.getMinutes() };
  if (mode === 'time' || mode === 'datetime') {
    const t = value.match(/T(\d{2}):(\d{2})/) ?? value.match(/^(\d{2}):(\d{2})$/);
    if (t) { dr.hh = parseInt(t[1], 10); dr.mm = parseInt(t[2], 10); }
  }
  if (mode === 'date' || mode === 'datetime') {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) { dr.y = parseInt(m[1], 10); dr.m = parseInt(m[2], 10) - 1; dr.d = parseInt(m[3], 10); }
  }
  return dr;
}

function formatValue(dr: Draft, mode: Mode): string {
  const date = `${dr.y}-${pad(dr.m + 1)}-${pad(dr.d)}`;
  const time = `${pad(dr.hh)}:${pad(dr.mm)}`;
  if (mode === 'date') return date;
  if (mode === 'time') return time;
  return `${date}T${time}`;
}

function displayValue(value: string, mode: Mode): string {
  const dr = parseValue(value, mode);
  if (!dr) return '';
  const dateStr = `${pad(dr.d)} ${MONTHS[dr.m].slice(0, 3)} ${dr.y}`;
  let h = dr.hh % 12; if (h === 0) h = 12;
  const timeStr = `${pad(h)}:${pad(dr.mm)} ${dr.hh >= 12 ? 'PM' : 'AM'}`;
  if (mode === 'date') return dateStr;
  if (mode === 'time') return timeStr;
  return `${dateStr} · ${timeStr}`;
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

export function DateTimePicker({
  value,
  onChange,
  mode = 'datetime',
  placeholder,
  className,
  disabled,
  title,
}: {
  value: string;
  onChange: (v: string) => void;
  mode?: Mode;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [view, setView] = useState(() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; });
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const today = useMemo(() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth(), d: n.getDate() }; }, []);

  const openPicker = () => {
    if (disabled) return;
    const parsed = parseValue(value, mode) ?? { y: today.y, m: today.m, d: today.d, hh: 9, mm: 0 };
    setDraft(parsed);
    setView({ y: parsed.y, m: parsed.m });
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const w = 620;
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - w - 8);
      let top = rect.bottom + 6;
      if (top + 420 > window.innerHeight) top = Math.max(8, rect.top - 426);
      setPos({ top, left });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const days = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday-first
    const count = new Date(view.y, view.m + 1, 0).getDate();
    const cells: ({ day: number; inMonth: boolean } | null)[] = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= count; d++) cells.push({ day: d, inMonth: true });
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [view]);

  const isSameDay = (dr: Draft | null, y: number, m: number, d: number) =>
    !!dr && dr.y === y && dr.m === m && dr.d === d;

  const commit = () => {
    if (!draft) return;
    onChange(formatValue(draft, mode));
    setOpen(false);
  };

  const clear = () => { onChange(''); setOpen(false); };
  const goToday = () => setDraft((dr) => dr ? { ...dr, y: today.y, m: today.m, d: today.d } : dr);

  const shown = displayValue(value, mode);
  const ph = placeholder ?? (mode === 'time' ? '--:--' : mode === 'date' ? 'dd-mm-yyyy' : 'dd-mm-yyyy --:--');
  const hour12 = draft ? (draft.hh % 12 === 0 ? 12 : draft.hh % 12) : 12;
  const isPm = (draft?.hh ?? 0) >= 12;

  const setHour = (h12: number) => setDraft((dr) => {
    if (!dr) return dr;
    let hh = h12 % 12;
    if (isPm) hh += 12;
    return { ...dr, hh };
  });
  const setMinute = (m: number) => setDraft((dr) => dr ? { ...dr, mm: m } : dr);
  const setAmpm = (pm: boolean) => setDraft((dr) => {
    if (!dr) return dr;
    let hh = dr.hh % 12;
    if (pm) hh += 12;
    return { ...dr, hh };
  });

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        title={title}
        onClick={openPicker}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-left text-[13px] transition dark:border-zinc-800 dark:bg-[#111113]',
          'hover:border-emerald-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
          shown ? 'text-[#09090B] dark:text-[#FAFAFA]' : 'text-slate-400 dark:text-zinc-500',
          disabled && 'cursor-not-allowed opacity-50',
          className,
        )}
      >
        <span className="truncate">{shown || ph}</span>
        <CalendarClock className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500" />
      </button>

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={popRef}
          className="fixed z-[9999] w-[300px] overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl dark:border-zinc-700 dark:bg-[#111113] sm:w-[620px]"
          style={{ top: pos.top, left: pos.left }}
        >
          {/* Selected timestamp preview bar */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-2.5 text-xs font-semibold dark:border-zinc-800 dark:bg-zinc-900/80">
            <span className="text-[#09090B] dark:text-zinc-100">
              {mode === 'time' ? 'Selected time' : `Selected: ${draft ? `${pad(draft.d)} ${MONTHS[draft.m].slice(0, 3)} ${draft.y}` : '—'}`}
            </span>
            {mode !== 'date' && (
              <span className="rounded-md border border-emerald-200/70 bg-emerald-50 px-2 py-0.5 text-[#059669] dark:border-emerald-800/50 dark:bg-emerald-950/50">
                {draft ? `${pad(hour12)}:${pad(draft.mm)} ${isPm ? 'PM' : 'AM'}` : '—:—'}
              </span>
            )}
          </div>
          <div className="flex flex-col sm:flex-row">
            {/* Calendar pane */}
            {mode !== 'time' && (
              <div className="w-full p-3 sm:w-[300px]">
                <div className="mb-2 flex items-center justify-between">
                  <button type="button" onClick={() => setView((v) => { const d = new Date(v.y, v.m - 1, 1); return { y: d.getFullYear(), m: d.getMonth() }; })} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <p className="text-[13px] font-bold text-[#09090B] dark:text-[#FAFAFA]">{MONTHS[view.m]} {view.y}</p>
                  <button type="button" onClick={() => setView((v) => { const d = new Date(v.y, v.m + 1, 1); return { y: d.getFullYear(), m: d.getMonth() }; })} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {DOW.map((d) => (
                    <span key={d} className="py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">{d}</span>
                  ))}
                  {days.map((cell, i) => {
                    if (!cell) return <span key={i} />;
                    const selected = isSameDay(draft, view.y, view.m, cell.day);
                    const isTodayCell = today.y === view.y && today.m === view.m && today.d === cell.day;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setDraft((dr) => dr ? { ...dr, y: view.y, m: view.m, d: cell.day } : dr)}
                        className={cn(
                          'flex h-[34px] w-[34px] items-center justify-center justify-self-center rounded-lg border border-transparent text-[12px] font-medium transition hover:border-slate-300 dark:hover:border-zinc-600',
                          selected
                            ? 'bg-[#059669] font-semibold text-white shadow-sm'
                            : isTodayCell
                              ? 'font-semibold text-[#059669] ring-1 ring-[#059669] hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                              : 'text-slate-600 hover:bg-emerald-50 dark:text-zinc-300 dark:hover:bg-emerald-950/40',
                        )}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Time pane */}
            {mode !== 'date' && (
              <div className={cn('border-slate-200 p-3 dark:border-zinc-700', mode !== 'time' && 'w-full border-t sm:w-[220px] sm:border-l sm:border-t-0')}>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Hour</p>
                <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2 dark:border-zinc-700/80 dark:bg-zinc-900/60">
                  {HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHour(h)}
                      className={cn(
                        'flex h-8 items-center justify-center rounded-lg border border-transparent text-xs font-medium tabular-nums transition hover:border-slate-300 dark:hover:border-zinc-600',
                        hour12 === h ? 'bg-[#059669] font-semibold text-white shadow-sm' : 'text-slate-600 hover:bg-emerald-50 dark:text-zinc-300 dark:hover:bg-emerald-950/40',
                      )}
                    >
                      {pad(h)}
                    </button>
                  ))}
                </div>
                <div className="my-2.5 border-t border-slate-200 dark:border-zinc-700" />
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Minute</p>
                <div className="grid grid-cols-6 gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2 dark:border-zinc-700/80 dark:bg-zinc-900/60">
                  {MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMinute(m)}
                      className={cn(
                        'rounded-md border border-transparent py-1 text-[11px] font-medium tabular-nums transition hover:border-slate-300 dark:hover:border-zinc-600',
                        draft?.mm === m ? 'bg-[#09090B] font-semibold text-white dark:bg-white dark:text-[#09090B]' : 'text-slate-600 hover:bg-emerald-50 dark:text-zinc-300 dark:hover:bg-emerald-950/40',
                      )}
                    >
                      {pad(m)}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-zinc-700 dark:bg-zinc-800">
                  {(['AM', 'PM'] as const).map((p) => {
                    const pm = p === 'PM';
                    const active = isPm === pm;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setAmpm(pm)}
                        className={cn('flex-1 rounded-md py-1 text-[11px] font-bold transition', active ? 'bg-[#059669] text-white shadow-sm' : 'text-slate-500 dark:text-zinc-400')}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div className="flex items-center gap-3">
              <button type="button" onClick={clear} className="text-xs font-medium text-slate-500 hover:text-rose-600 dark:text-zinc-400">Clear</button>
              {mode !== 'time' && (
                <button type="button" onClick={goToday} className="text-xs font-semibold text-[#059669] hover:underline">Today</button>
              )}
            </div>
            <button type="button" onClick={commit} className="cursor-pointer rounded-lg bg-[#059669] px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#047857]">
              Done
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
