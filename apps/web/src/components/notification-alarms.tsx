'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'motion/react';
import api from '@/lib/api-client';
import { playNotificationChime, isNotifyMuted } from '@/lib/sound';
import { connectSocket, getSocket, isSocketReady } from '@/lib/socket';
import { speakHindiAlert, unlockHindiVoice } from '@/lib/hindi-voice';
import { useAuth } from '@/lib/auth-context';
import { BellRing, Volume2, VolumeX, X } from 'lucide-react';

interface AlarmToast {
  id: string;
  title: string;
  message: string;
  link?: string;
}

const MAX_TOASTS = 3;

/**
 * Real-time-ish notification alarms: polls the notifications endpoint and,
 * for every newly arrived unread notification, rings a Web-Audio chime and
 * shows a floating toast. Old notifications never alert on page load.
 */
export function NotificationAlarms() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user } = useAuth();
  const genderRef = useRef(user?.gender);
  genderRef.current = user?.gender;
  const [toasts, setToasts] = useState<AlarmToast[]>([]);
  const [muted, setMuted] = useState(false);
  const seenRef = useRef<Set<string> | null>(null);
  const mutedRef = useRef(false);

  useEffect(() => {
    setMuted(isNotifyMuted());
    mutedRef.current = isNotifyMuted();
    const sync = () => { const m = isNotifyMuted(); setMuted(m); mutedRef.current = m; };
    window.addEventListener('looply:sound-toggle', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('looply:sound-toggle', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Service-worker push → chime in any open tab
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'PLAY_SOUND' && !mutedRef.current) playNotificationChime(0.45);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

  // Unlock Web Audio on the first user interaction anywhere in the app
  useEffect(() => {
    const unlock = () => {
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (Ctx) { const ctx = new Ctx(); void ctx.resume().catch(() => {}); void ctx.close().catch(() => {}); }
      } catch { /* ignore */ }
      unlockHindiVoice();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Real-time push: server emits notification:new over socket.io → refresh instantly
  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    if (!token) return;
    const socket = connectSocket(token);
    const onNew = (payload: any) => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      if (payload?.title) {
        if (!mutedRef.current) playNotificationChime(0.45);
        if (payload?.type === 'task_assigned' || /assign/i.test(payload?.title ?? '')) {
          speakHindiAlert('task_assigned', { id: `task_assigned:${payload?.id ?? payload?.notificationId ?? Date.now()}`, gender: genderRef.current });
        }
        setToasts((prev) => [{
          id: `rt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: payload.title,
          message: payload.message ?? '',
          link: payload.link,
        }, ...prev].slice(0, MAX_TOASTS));
      }
    };
    socket.on('notification:new', onNew);
    return () => { socket.off('notification:new', onNew); };
  }, [queryClient]);

  const { data } = useQuery({
    queryKey: ['notifications', 'alarms'],
    queryFn: () => api.get('/notifications').then((r) => (r.data?.items ?? r.data) as any[]),
    refetchInterval: () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible' ? 5000 : false,
  });

  useEffect(() => {
    if (!data) return;
    const fresh = data.filter((n) => !n.read);
    if (seenRef.current === null) {
      // First load — remember everything, never alert for history
      seenRef.current = new Set(data.map((n) => n.id));
      return;
    }
    const arrivals = fresh.filter((n) => !seenRef.current!.has(n.id));
    if (!arrivals.length) return;
    for (const n of data) seenRef.current.add(n.id);

    // Keep bell badge + task lists in sync instantly
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });

    // Toast every new arrival (task, message, project, approval, etc.)
    if (!mutedRef.current) playNotificationChime(0.45);
    // Hindi voice alert when a task is newly assigned to this user
    for (const n of arrivals) {
      if (n.type === 'task_assigned' || /assign/i.test(n.title ?? '')) {
        speakHindiAlert('task_assigned', { id: `task_assigned:${n.id}`, gender: genderRef.current });
      }
    }
    setToasts((prev) => [
      ...arrivals.slice(0, MAX_TOASTS).map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        link: n.data?.link ?? (n.data?.taskId ? `/tasks/${n.data.taskId}` : undefined),
      })),
      ...prev,
    ].slice(0, MAX_TOASTS));
  }, [data, queryClient]);

  // Auto-dismiss toasts
  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => setToasts((prev) => prev.slice(1)), 8000);
    return () => clearTimeout(t);
  }, [toasts]);

  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[9999] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 60, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 60, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="pointer-events-auto overflow-hidden rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-white/95 dark:bg-[#111113]/95 shadow-[0_20px_50px_-15px_rgba(16,185,129,0.45)] ring-1 ring-emerald-100 backdrop-blur-xl"
          >
            <div className="flex items-start gap-3 p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-md shadow-emerald-500/30">
                <BellRing className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-gray-900 dark:text-zinc-100">{t.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-gray-500 dark:text-zinc-400">{t.message}</p>
                {t.link && (
                  <button
                    onClick={() => { setToasts((prev) => prev.filter((x) => x.id !== t.id)); router.push(t.link!); }}
                    className="mt-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 transition hover:text-emerald-700 dark:text-emerald-400"
                  >
                    View Task →
                  </button>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-center gap-1">
                <button
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                  className="rounded-md p-1 text-gray-300 transition hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-500 dark:text-zinc-400"
                  aria-label="Dismiss"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => { const m = !mutedRef.current; mutedRef.current = m; localStorage.setItem('looply_notify_muted', m ? '1' : '0'); setMuted(m); window.dispatchEvent(new Event('looply:sound-toggle')); }}
                  className="rounded-md p-1 text-gray-300 transition hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-500 dark:text-zinc-400"
                  title={muted ? 'Unmute alerts' : 'Mute alerts'}
                  aria-label={muted ? 'Unmute alerts' : 'Mute alerts'}
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
