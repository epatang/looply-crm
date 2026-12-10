'use client';

import { useEffect, useRef, useState } from 'react';
import { Siren, CheckCheck, X } from 'lucide-react';

const DONE_STATUSES = ['completed', 'cancelled', 'approved'];

/**
 * Pulsing urgent-task alarm. Shows a banner and plays a Web Audio chime loop
 * while the employee has Urgent or carried-over overdue tasks. The
 * "Acknowledge / Start Task" button silences the alarm for this session.
 */
export function UrgentAlarm({ tasks }: { tasks: any[] }) {
  const [acknowledged, setAcknowledged] = useState<Set<string>>(new Set());
  const audioRef = useRef<{ ctx: AudioContext | null; timer: number | null }>({ ctx: null, timer: null });

  const urgent = (tasks ?? []).filter(
    (t) => (t.priority === 'urgent' || t.isOverdue) && !DONE_STATUSES.includes(t.status) && !acknowledged.has(t.id),
  );
  const active = urgent.length > 0;

  const stopChime = () => {
    const a = audioRef.current;
    if (a.timer) { window.clearInterval(a.timer); a.timer = null; }
    if (a.ctx && a.ctx.state !== 'closed') void a.ctx.close().catch(() => {});
    a.ctx = null;
  };

  useEffect(() => {
    if (!active) {
      stopChime();
      return;
    }

    const chime = () => {
      try {
        const Ctx = window.AudioContext ?? (window as any).webkitAudioContext;
        if (!Ctx) return;
        if (!audioRef.current.ctx || audioRef.current.ctx.state === 'closed') {
          audioRef.current.ctx = new Ctx();
        }
        const ctx = audioRef.current.ctx;
        if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
        const now = ctx.currentTime;
        [880, 660].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const start = now + i * 0.18;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.22, start + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
          osc.connect(gain).connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.35);
        });
      } catch {
        // Audio blocked until a user gesture — retry on next interval tick
      }
    };

    chime();
    audioRef.current.timer = window.setInterval(chime, 2200);
    const resume = () => audioRef.current.ctx?.resume().catch(() => {});
    window.addEventListener('pointerdown', resume, { once: true });

    return () => {
      if (audioRef.current.timer) window.clearInterval(audioRef.current.timer);
      audioRef.current.timer = null;
      window.removeEventListener('pointerdown', resume);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => () => stopChime(), []);

  if (!active) return null;

  const acknowledge = () => {
    setAcknowledged((prev) => new Set([...prev, ...urgent.map((t) => t.id)]));
    stopChime();
  };

  return (
    <div className="fixed bottom-4 right-4 z-[80] w-[calc(100vw-2rem)] rounded-2xl border border-rose-200 border-l-4 border-l-rose-500 bg-white/95 p-4 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] backdrop-blur-md dark:border-zinc-800 dark:border-l-rose-500 dark:bg-zinc-900/95 dark:shadow-black/50 sm:w-[360px]">
      <button
        type="button"
        onClick={acknowledge}
        className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-400 dark:ring-rose-500/30">
          <Siren className="h-5 w-5 animate-pulse" />
        </span>
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white">Urgent Task Alert</p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-slate-600 dark:text-zinc-300">
            {urgent.length} task{urgent.length > 1 ? 's' : ''} require{urgent.length === 1 ? 's' : ''} immediate attention
            <span className="text-slate-400 dark:text-zinc-500"> · {urgent.slice(0, 2).map((t) => t.title).join(' · ')}{urgent.length > 2 ? ` · +${urgent.length - 2} more` : ''}</span>
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={acknowledge}
        className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-[12.5px] font-medium text-white transition hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
      >
        <CheckCheck className="h-4 w-4" />
        Acknowledge &amp; Start Task
      </button>
    </div>
  );
}
