'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  CalendarDays, ChevronLeft, ChevronRight, Plus, Search, X, Maximize2, Minimize2,
  Trash2, Pencil, CheckCircle2, Eye, CalendarClock, Clock, Copy, Link2, Send, Settings2,
} from 'lucide-react';
import { getTaskDeliverableCategory } from '@/components/deliverable-zone';
import { fullName, fmtDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DateTimePicker } from '@/components/ui/date-time-picker';

const STORE_KEY = 'looply_content_posts_v5';
const NUELINK_KEY = 'looply_nuelink_v1';

const CHANNELS = ['Instagram', 'Facebook', 'LinkedIn', 'X', 'YouTube', 'TikTok', 'Google My Business'];
const POST_TYPES = ['Reel', 'Carousel', 'Static', 'Story', 'Short', 'Video', 'Post'];
const STATUSES = ['Scheduled', 'Published', 'Draft', 'Pending Approval', 'Failed'] as const;
type PostStatus = (typeof STATUSES)[number];

const STATUS_CLS: Record<PostStatus, string> = {
  Scheduled: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400 ring-sky-200',
  Published: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200',
  Draft: 'bg-slate-100 text-slate-600 ring-slate-200',
  'Pending Approval': 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-200',
  Failed: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-200',
};

const TYPE_CLS: Record<string, string> = {
  Reel: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200',
  Carousel: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400 ring-sky-200',
  Static: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200',
  Story: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-200',
  Short: 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 ring-red-200',
  Video: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200',
  Post: 'bg-slate-100 text-slate-600 ring-slate-200',
};

const CHANNEL_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  Instagram: { bg: 'bg-gradient-to-br from-amber-400 via-pink-500 to-emerald-600', fg: 'text-white', label: 'IG' },
  Facebook: { bg: 'bg-blue-600', fg: 'text-white', label: 'f' },
  LinkedIn: { bg: 'bg-sky-700', fg: 'text-white', label: 'in' },
  X: { bg: 'bg-slate-900', fg: 'text-white', label: '𝕏' },
  YouTube: { bg: 'bg-red-600', fg: 'text-white', label: '▶' },
  TikTok: { bg: 'bg-slate-800', fg: 'text-white', label: '♪' },
  'Google My Business': { bg: 'bg-blue-500', fg: 'text-white', label: 'G' },
};

function ChannelIcon({ channel, className }: { channel: string; className?: string }) {
  const s = CHANNEL_STYLE[channel] ?? { bg: 'bg-slate-500', fg: 'text-white', label: channel.slice(0, 2).toUpperCase() };
  return (
    <span className={cn('flex items-center justify-center rounded-md font-black leading-none', s.bg, s.fg, className ?? 'h-3.5 w-3.5 text-[8px]')}>
      {s.label}
    </span>
  );
}

interface CalendarEntry {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string;
  type: string;
  channel: string;
  client?: string;
  project?: string;
  assignee?: string;
  status: PostStatus;
  source: 'post' | 'task';
  projectId?: string;
  taskId?: string;
  notes?: string;
  hashtags?: string;
  mediaUrl?: string;
  videoUrl?: string;
  imageUrl?: string;
  caption?: string;
  likes?: number;
  views?: number;
  approval?: 'approved' | 'pending' | 'changes';
  nuelink?: boolean;
  postUrl?: string;
}

const VIDEO_TYPES = ['Reel', 'Short', 'Video'];
const isVideoPost = (e: CalendarEntry) => !!e.videoUrl && VIDEO_TYPES.includes(e.type);

interface NuelinkConfig { apiKey: string; collectionId: string; autoSync: boolean; connected: boolean }

function toDateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseKey(k: string) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function tzBadge() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const abs = Math.abs(offsetMin);
    return `GMT${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')} ${tz}`;
  } catch {
    return '';
  }
}

/** Derive calendar entries from real tasks that have deadlines. */
function taskEntries(tasks: any[]): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  for (const t of tasks ?? []) {
    if (!t.deadline) continue;
    const kind = getTaskDeliverableCategory(t);
    const type = kind === 'video' ? 'Short' : kind === 'creative' ? 'Carousel' : 'Post';
    const text = `${t.title} ${t.category ?? ''} ${t.project?.name ?? ''}`.toLowerCase();
    const channel = /youtube/.test(text) ? 'YouTube' : /linkedin/.test(text) ? 'LinkedIn' : /facebook/.test(text) ? 'Facebook' : /twitter|\bx\b/.test(text) ? 'X' : /tiktok/.test(text) ? 'TikTok' : /google|gmb|maps/.test(text) ? 'Google My Business' : 'Instagram';
    const done = ['completed', 'approved'].includes(t.status) || (t.creativeStage ?? 0) >= 4;
    const pending = ['in_review', 'client_review'].includes(t.status) || (t.creativeStage ?? 0) >= 2;
    const status: PostStatus = done ? 'Published' : pending ? 'Pending Approval' : t.status === 'changes_requested' ? 'Failed' : 'Scheduled';
    const approval = done || ['approved', 'completed'].includes(t.status) ? 'approved' : pending ? 'pending' : t.status === 'changes_requested' ? 'changes' : 'approved';
    out.push({
      id: `task-${t.id}`,
      title: t.title,
      date: toDateKey(new Date(t.deadline)),
      type,
      channel,
      client: t.project?.client?.name,
      project: t.project?.name,
      assignee: t.assignees?.[0] ? fullName(t.assignees[0].user) : undefined,
      status,
      approval: approval as CalendarEntry['approval'],
      source: 'task',
      projectId: t.project?.id ?? t.projectId,
      taskId: t.id,
    });
  }
  return out;
}

function loadPosts(): CalendarEntry[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw === null) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function loadNuelink(): NuelinkConfig {
  try { return { apiKey: '', collectionId: '', autoSync: true, connected: false, ...JSON.parse(localStorage.getItem(NUELINK_KEY) || '{}') }; }
  catch { return { apiKey: '', collectionId: '', autoSync: true, connected: false }; }
}

const inputCls = 'h-9 w-full rounded-lg border border-slate-200 bg-white dark:bg-[#111113] px-2.5 text-xs outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100';
const labelCls = 'mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400';

/** Creative-approval state pill shown on every post card. */
function ApprovalBadge({ approval, done }: { approval?: CalendarEntry['approval']; done?: boolean }) {
  if (done) return <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/15 px-1.5 py-px text-[8px] font-extrabold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200">Done ✓</span>;
  if (approval === 'pending') return <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-amber-100 dark:bg-amber-500/15 px-1.5 py-px text-[8px] font-extrabold text-amber-700 dark:text-amber-400 ring-1 ring-amber-200">Needs Approval ⏳</span>;
  if (approval === 'changes') return <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-rose-100 dark:bg-rose-500/15 px-1.5 py-px text-[8px] font-extrabold text-rose-700 dark:text-rose-400 ring-1 ring-rose-200">Changes Req.</span>;
  return <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-px text-[8px] font-extrabold text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-200">Approved ✓</span>;
}

/** Auto-playing muted loop video thumb — no play icon overlay. */
function VideoThumb({ src, className }: { src: string; className?: string }) {
  return (
    <video
      src={src}
      autoPlay
      loop
      muted
      playsInline
      preload="metadata"
      className={cn('pointer-events-none h-full w-full object-cover', className)}
    />
  );
}

function ContentCalendarImpl({ projects, tasks }: { projects: any[]; tasks: any[] }) {
  const [tab, setTab] = useState<'queue' | 'calendar' | 'history' | 'drafts' | 'schedule'>('calendar');
  const [view, setView] = useState<'week' | 'month'>('week');
  const [cursor, setCursor] = useState(() => new Date()); // current week/month by default
  const [posts, setPosts] = useState<CalendarEntry[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fType, setFType] = useState('');
  const [fChannel, setFChannel] = useState('');
  const [fClient, setFClient] = useState('');
  const [fProject, setFProject] = useState('');
  const [fSearch, setFSearch] = useState('');
  const [modal, setModal] = useState<null | { date: string; entry?: CalendarEntry; readOnly?: boolean }>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const [preview, setPreview] = useState<CalendarEntry | null>(null);
  const [nuelink, setNuelink] = useState<NuelinkConfig>({ apiKey: '', collectionId: '', autoSync: true, connected: false });
  const [nlDraft, setNlDraft] = useState<NuelinkConfig>({ apiKey: '', collectionId: '', autoSync: true, connected: false });

  useEffect(() => { setPosts(loadPosts()); setNuelink(loadNuelink()); setNlDraft(loadNuelink()); setHydrated(true); }, []);
  useEffect(() => { if (hydrated) localStorage.setItem(STORE_KEY, JSON.stringify(posts.filter((p) => p.source === 'post'))); }, [posts, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(NUELINK_KEY, JSON.stringify(nuelink)); }, [nuelink, hydrated]);

  const clientOptions = useMemo(() => [...new Set(projects.map((p: any) => p.client?.name).filter(Boolean))] as string[], [projects]);
  const projectOptions = useMemo(() => [...new Set(projects.map((p: any) => p.name).filter(Boolean))] as string[], [projects]);
  const assigneeOptions = useMemo(() => {
    const s = new Set<string>();
    for (const t of tasks ?? []) for (const a of t.assignees ?? []) s.add(fullName(a.user));
    return [...s];
  }, [tasks]);

  const entries = useMemo(() => {
    const taskE = taskEntries(tasks);
    const postE = posts.filter((p) => p.source === 'post');
    return [...taskE, ...postE].filter((e) =>
      (!fType || e.type === fType) &&
      (!fChannel || e.channel === fChannel) &&
      (!fClient || e.client === fClient) &&
      (!fProject || e.project === fProject) &&
      (!fSearch || e.title.toLowerCase().includes(fSearch.toLowerCase())));
  }, [tasks, posts, fType, fChannel, fClient, fProject, fSearch]);

  const byDate = useMemo(() => {
    const m = new Map<string, CalendarEntry[]>();
    for (const e of entries) {
      if (!m.has(e.date)) m.set(e.date, []);
      m.get(e.date)!.push(e);
    }
    return m;
  }, [entries]);

  const todayKey = toDateKey(new Date());
  const queue = entries.filter((e) => e.status !== 'Published' && e.status !== 'Draft').sort((a, b) => a.date.localeCompare(b.date));
  const history = entries.filter((e) => e.status === 'Published').sort((a, b) => b.date.localeCompare(a.date));
  const drafts = entries.filter((e) => e.status === 'Draft');
  const schedule = [...entries].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));

  const tabList: { key: typeof tab; label: string; badge?: number }[] = [
    { key: 'queue', label: 'Queue', badge: queue.length },
    { key: 'calendar', label: 'Calendar' },
    { key: 'history', label: 'History', badge: history.length },
    { key: 'drafts', label: 'Drafts', badge: drafts.length },
    { key: 'schedule', label: 'Posting Schedule' },
  ];

  /* ---------- calendar grid math ---------- */
  const days = useMemo(() => {
    if (view === 'week') {
      const d = new Date(cursor);
      const day = d.getDay() === 0 ? 7 : d.getDay();
      const monday = new Date(d);
      monday.setDate(d.getDate() - day + 1);
      return Array.from({ length: 7 }, (_, i) => { const x = new Date(monday); x.setDate(monday.getDate() + i); return x; });
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const startDay = (first.getDay() + 6) % 7;
    const start = new Date(first); start.setDate(first.getDate() - startDay);
    return Array.from({ length: 42 }, (_, i) => { const x = new Date(start); x.setDate(start.getDate() + i); return x; });
  }, [cursor, view]);

  const rangeLabel = useMemo(() => {
    const f = days[0], l = days[days.length - 1];
    const fmt = (d: Date) => d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
    return `${fmt(f)} – ${fmt(l)}, ${l.getFullYear()}`;
  }, [days]);

  const shift = (dir: 1 | -1) => {
    const d = new Date(cursor);
    if (view === 'week') d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir);
    setCursor(d);
  };
  const goToday = () => setCursor(new Date());

  const savePost = (data: Partial<CalendarEntry> & { title: string }) => {
    setPosts((prev) => {
      const existing = modal?.entry && modal.entry.source === 'post' ? prev.find((p) => p.id === modal.entry!.id) : null;
      if (existing) return prev.map((p) => (p.id === existing.id ? { ...p, ...data } : p));
      return [...prev, { id: `post-${Date.now()}`, status: 'Scheduled', type: 'Static', channel: 'Instagram', source: 'post', ...data } as CalendarEntry];
    });
    setModal(null);
  };

  const deletePost = (id: string) => setPosts((prev) => prev.filter((p) => p.id !== id));
  const duplicatePost = (e: CalendarEntry) => {
    if (e.source !== 'post') return;
    setPosts((prev) => [...prev, { ...e, id: `post-${Date.now()}`, title: `${e.title} (copy)`, status: 'Draft', postUrl: undefined }]);
  };
  const markDone = (e: CalendarEntry) => {
    if (e.source !== 'post') return;
    setPosts((prev) => prev.map((p) => (p.id === e.id ? { ...p, status: 'Published' as PostStatus } : p)));
    setModal(null);
  };
  const setApproval = (e: CalendarEntry, approval: CalendarEntry['approval']) => {
    if (e.source !== 'post') return;
    setPosts((prev) => prev.map((p) => (p.id === e.id ? { ...p, approval, status: approval === 'approved' && p.status === 'Pending Approval' ? 'Scheduled' : p.status } : p)));
  };

  /* ---------- auto-generate a full content calendar ---------- */
  const THEMES: Record<string, { types: string[]; titles: string[]; channels: string[] }> = {
    default: {
      types: ['Post', 'Reel', 'Carousel', 'Story'],
      titles: ['Brand story post', 'Behind-the-scenes reel', 'Product spotlight carousel', 'Customer love story', 'Offer announcement', 'Team culture post', 'Tips & tricks carousel', 'Weekend vibe story'],
      channels: ['Instagram', 'Facebook', 'LinkedIn', 'YouTube', 'X'],
    },
  };
  const generateCalendar = (cfg: { project: string; client: string; days: number; freq: number; channels: string[]; startDate: string }) => {
    const t = THEMES.default;
    const out: CalendarEntry[] = [];
    const start = new Date(`${cfg.startDate}T09:00:00`);
    let i = 0;
    for (let day = 0; day < cfg.days; day += cfg.freq) {
      const dt = new Date(start.getTime() + day * 86400000);
      const title = t.titles[i % t.titles.length];
      const type = t.types[i % t.types.length];
      const channel = cfg.channels[i % cfg.channels.length] ?? 'Instagram';
      const time = ['09:30 AM', '12:00 PM', '04:00 PM', '07:00 PM'][i % 4];
      const isVideo = ['Reel', 'Short', 'Video'].includes(type);
      const status: PostStatus = i % 5 === 4 ? 'Pending Approval' : 'Scheduled';
      out.push({
        id: `auto-${Date.now()}-${i}`,
        title: `${cfg.project ? cfg.project + ' — ' : ''}${title}`,
        type, channel, project: cfg.project || undefined, client: cfg.client || undefined,
        date: toDateKey(dt), time, status,
        approval: status === 'Pending Approval' ? 'pending' : 'approved',
        nuelink: nuelink.connected && nuelink.autoSync ? true : undefined,
        videoUrl: isVideo ? 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4' : undefined,
        hashtags: '#brand #campaign',
        source: 'post',
      });
      i++;
    }
    setPosts((prev) => [...prev, ...out]);
    setAutoOpen(false);
    setTab('calendar');
  };

  const EntryRow = ({ e, showActions }: { e: CalendarEntry; showActions?: boolean }) => (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white dark:bg-[#111113] px-3 py-2.5 shadow-sm transition hover:border-emerald-200 dark:border-emerald-500/30 hover:shadow-md"
    >
      {isVideoPost(e) ? (
        <button
          type="button"
          onClick={() => setPreview(e)}
          className="relative h-11 w-16 shrink-0 overflow-hidden rounded-lg bg-slate-900 ring-1 ring-slate-200"
          title="Preview"
        >
          {isVideoPost(e) ? <VideoThumb src={e.videoUrl!} /> : e.imageUrl ? <img src={e.imageUrl} alt={e.title} className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center"><ChannelIcon channel={e.channel} className="h-4 w-4" /></span>}
        </button>
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 ring-1 ring-slate-100 dark:ring-zinc-700">
          <ChannelIcon channel={e.channel} className="h-4 w-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-zinc-100">{e.title}</p>
        <p className="truncate text-[11px] text-slate-400">
          {e.project ?? e.client ?? 'No project'}{e.client && e.project ? ` · ${e.client}` : ''} · {fmtDate(e.date)}{e.time ? ` · ${e.time}` : ''}{e.assignee ? ` · ${e.assignee}` : ''}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          <ApprovalBadge approval={e.approval} done={e.status === 'Published'} />
          {e.nuelink && e.status === 'Scheduled' && <span className="rounded-full bg-sky-50 dark:bg-sky-500/10 px-1.5 py-px text-[8px] font-extrabold text-sky-600 dark:text-sky-400 ring-1 ring-sky-200">Nuelink</span>}
        </div>
      </div>
      <span className={cn('hidden shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 sm:inline', TYPE_CLS[e.type] ?? TYPE_CLS.Post)}>{e.type}</span>
      <span className={cn('flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ring-1', STATUS_CLS[e.status])}>
        {e.status === 'Published' && <CheckCircle2 className="h-2.5 w-2.5" />}
        {e.status === 'Scheduled' && <Clock className="h-2.5 w-2.5" />}
        {e.nuelink && <Link2 className="h-2.5 w-2.5" />}
        {e.status}
      </span>
      {showActions && e.source === 'post' && e.approval === 'pending' && (
        <span className="flex shrink-0 items-center gap-0.5">
          <button onClick={() => setApproval(e, 'approved')} title="Approve" className="rounded-lg bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-1 text-[9px] font-extrabold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/15">Approve</button>
          <button onClick={() => setApproval(e, 'changes')} title="Request changes" className="rounded-lg bg-rose-50 dark:bg-rose-500/10 px-1.5 py-1 text-[9px] font-extrabold text-rose-700 dark:text-rose-400 ring-1 ring-rose-200 hover:bg-rose-100 dark:bg-rose-500/15">Changes</button>
        </span>
      )}
      {showActions && (
        <span className="flex shrink-0 items-center gap-0.5">
          <button
            onClick={() => setPreview(e)}
            title="Preview"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-sky-50 dark:bg-sky-500/10 hover:text-sky-600 dark:text-sky-400"
          ><Eye className="h-3.5 w-3.5" /></button>
          {e.source === 'post' && (<>
            <button
              onClick={() => setModal({ date: e.date, entry: e })}
              title="Edit"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-600 dark:text-emerald-400"
            ><Pencil className="h-3.5 w-3.5" /></button>
            <button
              onClick={() => duplicatePost(e)}
              title="Duplicate"
              className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-600 dark:text-emerald-400 sm:block"
            ><Copy className="h-3.5 w-3.5" /></button>
            {e.status !== 'Published' && (
              <button
                onClick={() => markDone(e)}
                title="Mark as Done"
                className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-600 dark:text-emerald-400 sm:block"
              ><CheckCircle2 className="h-3.5 w-3.5" /></button>
            )}
            <button
              onClick={() => setModal({ date: todayKey, entry: e })}
              title="Reschedule"
              className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-amber-50 dark:bg-amber-500/10 hover:text-amber-600 dark:text-amber-400 sm:block"
            ><CalendarClock className="h-3.5 w-3.5" /></button>
            <button
              onClick={() => deletePost(e.id)}
              title="Delete"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
            ><Trash2 className="h-3.5 w-3.5" /></button>
          </>)}
        </span>
      )}
    </motion.div>
  );

  /* ---------- compact Nuelink-style day-cell post card ---------- */
  const DayCard = ({ e }: { e: CalendarEntry }) => {
    const isVid = isVideoPost(e);
    const multi = (byDate.get(e.date) ?? []).filter((x) => x.channel === e.channel).length;
    return (
      <div
        className="group/card relative w-full cursor-pointer overflow-visible text-left"
        onClick={() => setPreview(e)}
        role="button" tabIndex={0}
        onKeyDown={(ev) => { if (ev.key === 'Enter') setPreview(e); }}
      >
        {/* hover caption tooltip */}
        <div className="pointer-events-none absolute left-0 top-full z-40 hidden w-52 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 p-3 text-[10px] leading-relaxed text-slate-600 dark:text-zinc-300 shadow-xl group-hover/card:block">
          <p className="mb-1 font-bold text-slate-800 dark:text-zinc-100">{e.caption ?? e.title}</p>
          {e.hashtags && <p className="text-emerald-600 dark:text-emerald-400">{e.hashtags}</p>}
          <p className="mt-1 text-slate-400">{e.project ?? e.client ?? 'Post'} · {e.channel} · {e.type}</p>
        </div>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:bg-[#111113] shadow-sm transition group-hover/card:border-emerald-300 dark:border-emerald-500/30 group-hover/card:shadow-md">
          {/* top row: time + collection pill + multi badge */}
          <div className="flex items-center gap-1 px-1.5 py-1">
            <Clock className="h-2.5 w-2.5 shrink-0 text-slate-400" />
            <span className="shrink-0 text-[8.5px] font-extrabold text-slate-500">{e.time ?? '—'}</span>
            <span className="min-w-0 flex-1 truncate rounded-full bg-slate-100 px-1.5 py-px text-[8px] font-bold text-slate-500">
              {e.project ?? e.client ?? 'Global Queue'}
            </span>
            {multi > 1 && <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[7px] font-extrabold text-white">+{multi - 1}</span>}
          </div>
          {/* media thumb */}
          <div className="relative mx-1 mb-1 aspect-[16/9] overflow-hidden rounded-md bg-slate-900">
            {isVid ? (
              <VideoThumb src={e.videoUrl!} />
            ) : e.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={e.imageUrl} alt={e.title} loading="lazy" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-700 to-slate-900">
                <ChannelIcon channel={e.channel} className="h-5 w-5" />
              </div>
            )}
            {/* status pill overlay */}
            <span className={cn(
              'absolute left-1 top-1 rounded-full px-1.5 py-px text-[7px] font-extrabold tracking-wide text-white shadow',
              e.status === 'Published' ? 'bg-emerald-600' : e.status === 'Scheduled' ? 'bg-sky-600' : e.status === 'Draft' ? 'bg-slate-500' : 'bg-amber-500',
            )}>
              {e.status === 'Published' ? 'PUBLISHED' : e.status === 'Scheduled' ? 'SCHEDULED' : e.status === 'Draft' ? 'DRAFT' : 'APPROVED'}
            </span>
            {/* type icon bottom-left */}
            <span className="absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded bg-black/50 text-[8px] font-black text-white">
              {e.type === 'Reel' || e.type === 'Short' || e.type === 'Video' ? '▶' : e.type === 'Carousel' ? '▦' : e.type === 'Story' ? '◧' : '▤'}
            </span>
            {/* overlapping channel icons bottom-right */}
            <span className="absolute bottom-1 right-1 flex -space-x-1">
              {[e.channel, ...(byDate.get(e.date) ?? []).filter((x) => x.id !== e.id).slice(0, 1).map((x) => x.channel)].slice(0, 2).map((c, i) => (
                <ChannelIcon key={i} channel={c} className="h-3.5 w-3.5 rounded-full ring-1 ring-white" />
              ))}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const calendarBody = (
    <div className="flex h-full flex-col">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="relative flex items-center rounded-lg bg-slate-100 p-0.5">
          {(['week', 'month'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={cn('relative rounded-md px-3 py-1 text-[11px] font-bold capitalize transition-colors', view === v ? 'text-slate-800 dark:text-zinc-100' : 'text-slate-400 hover:text-slate-600 dark:text-zinc-400 dark:hover:text-zinc-200')}>
              {view === v && (
                <motion.span layoutId="cc-view-pill" transition={{ type: 'spring', damping: 30, stiffness: 400 }} className="absolute inset-0 rounded-md bg-white dark:bg-[#111113] shadow-sm" />
              )}
              <span className="relative">{v === 'week' ? 'Weekly' : 'Monthly'}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => shift(-1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800"><ChevronLeft className="h-4 w-4" /></button>
          <button onClick={goToday} className="h-8 rounded-lg border border-slate-200 dark:border-zinc-700 px-3 text-[11px] font-bold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800">Today</button>
          <button onClick={() => shift(1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-sm font-bold text-slate-900 dark:text-zinc-100">{rangeLabel}</p>
          <p className="text-[10px] font-medium text-slate-400">{tzBadge()}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={fProject} onChange={(e) => setFProject(e.target.value)} className={cn(inputCls, 'w-auto')}><option value="">All Projects</option>{projectOptions.map((p) => <option key={p}>{p}</option>)}</select>
          <select value={fType} onChange={(e) => setFType(e.target.value)} className={cn(inputCls, 'w-auto')}><option value="">All Types</option>{POST_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <select value={fChannel} onChange={(e) => setFChannel(e.target.value)} className={cn(inputCls, 'w-auto')}><option value="">All Channels</option>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
          <select value={fClient} onChange={(e) => setFClient(e.target.value)} className={cn(inputCls, 'w-auto')}><option value="">All Clients</option>{clientOptions.map((c) => <option key={c}>{c}</option>)}</select>
          <div className="relative">
            <Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
            <input value={fSearch} onChange={(e) => setFSearch(e.target.value)} placeholder="Search" className={cn(inputCls, 'w-28 pl-7')} />
          </div>
          <button onClick={() => setExpanded((v) => !v)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800" title="Fullscreen">
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Global queue strip */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-100 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 px-4 py-2">
        <span className="shrink-0 rounded-full bg-slate-800 px-2.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">Global Queue</span>
        {queue.slice(0, 12).map((e) => (
          <button key={e.id} onClick={() => setPreview(e)} className="flex shrink-0 items-center gap-1.5 rounded-full bg-white dark:bg-[#111113] px-2.5 py-1 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200 hover:ring-emerald-300">
            <ChannelIcon channel={e.channel} className="h-3 w-3" />{e.title.length > 22 ? e.title.slice(0, 22) + '…' : e.title}
          </button>
        ))}
        {!queue.length && <span className="text-[11px] text-slate-400">Queue is empty</span>}
      </div>

      {/* Day grid — desktop only; mobile gets stacked agenda below */}
      <div className="hidden flex-1 grid-cols-7 overflow-hidden md:grid">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="border-b border-slate-100 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-800/60 px-2 py-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400">{d}</div>
        ))}
        {days.map((d) => {
          const key = toDateKey(d);
          const dayEntries = byDate.get(key) ?? [];
          const isToday = key === todayKey;
          const inMonth = view === 'week' || d.getMonth() === cursor.getMonth();
          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              onClick={() => setModal({ date: key })}
              onKeyDown={(e) => { if (e.key === 'Enter') setModal({ date: key }); }}
              className={cn(
                'flex min-h-[86px] cursor-pointer flex-col items-stretch gap-1 border-b border-r border-slate-100 p-1.5 text-left transition hover:bg-emerald-50/40 dark:bg-emerald-500/10/40 sm:min-h-[110px]',
                isToday && 'bg-amber-50/70 dark:bg-amber-500/10/70',
                !inMonth && 'opacity-40',
              )}
            >
              <span className={cn('flex items-center justify-between self-start rounded-md px-1.5 py-0.5 text-[10px] font-bold', isToday ? 'bg-amber-200/80 text-amber-900' : 'text-slate-500')}>
                {d.getDate()} {d.toLocaleDateString('en-US', { month: 'short' })}
                {isToday && <span className="ml-1 rounded-full bg-amber-500 px-1 text-[7px] font-extrabold text-white">TODAY</span>}
              </span>
              <div className="flex flex-col gap-1 overflow-visible">
                {dayEntries.slice(0, view === 'week' ? 4 : 3).map((e) => (
                  <DayCard key={e.id} e={e} />
                ))}
                {dayEntries.length > (view === 'week' ? 4 : 3) && (
                  <span className="px-1 text-[9px] font-bold text-slate-400">+{dayEntries.length - (view === 'week' ? 4 : 3)} more</span>
                )}
                <span className="mt-auto px-1 text-[9px] font-bold text-slate-300 transition group-hover:text-emerald-500">+ add</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Mobile agenda — stacked day columns, no cramped 7-col squeeze */}
      <div className="flex-1 overflow-y-auto md:hidden">
        {(view === 'week' ? days : days.filter((d) => (byDate.get(toDateKey(d)) ?? []).length > 0 || toDateKey(d) === todayKey)).map((d) => {
          const key = toDateKey(d);
          const dayEntries = byDate.get(key) ?? [];
          const isToday = key === todayKey;
          return (
            <div key={key} className={cn('border-b border-slate-100 px-3 py-2.5', isToday && 'bg-amber-50/60 dark:bg-amber-500/10/60')}>
              <p className={cn('mb-1.5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide', isToday ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500')}>
                {d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })}
                {isToday && <span className="rounded-full bg-amber-500 px-1.5 py-px text-[8px] font-extrabold text-white">TODAY</span>}
                <span className="ml-auto text-[9px] font-bold text-slate-300">{dayEntries.length || ''}</span>
              </p>
              <div className="flex flex-col gap-1">
                {dayEntries.map((e) => <DayCard key={e.id} e={e} />)}
                {!dayEntries.length && <button onClick={() => setModal({ date: key })} className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-left text-[10px] font-bold text-slate-400 hover:border-emerald-300 dark:border-emerald-500/30 hover:text-emerald-600 dark:text-emerald-400">+ Schedule a post</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const listBody = (items: CalendarEntry[], showActions = true) => (
    <div className="grid gap-2 p-4 sm:grid-cols-2">
      {items.map((e) => <EntryRow key={e.id} e={e} showActions={showActions} />)}
      {!items.length && <p className="col-span-full py-10 text-center text-sm text-slate-400">Nothing here yet</p>}
    </div>
  );

  return (
    <div className="w-full min-w-0">
      {/* Top nav tabs */}
      <div className="mb-4 flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:bg-[#111113] p-1 shadow-sm">
        {tabList.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'relative flex shrink-0 items-center gap-1.5 overflow-hidden rounded-lg px-3.5 py-2 text-xs font-bold transition-colors',
              tab === t.key ? 'text-white' : 'text-slate-500 hover:text-slate-700',
            )}
          >
            {tab === t.key && (
              <motion.span
                layoutId="cc-tab-pill"
                transition={{ type: 'spring', damping: 30, stiffness: 400 }}
                className="absolute inset-0 rounded-lg bg-emerald-600 shadow-sm"
              />
            )}
            <span className="relative">{t.label}</span>
            {t.badge ? (
              <span className={cn('relative rounded-full px-1.5 py-px text-[9px] font-extrabold', tab === t.key ? 'bg-white/25 dark:bg-[#111113]/25 text-white' : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400')}>{t.badge}</span>
            ) : null}
          </button>
        ))}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => setAutoOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 transition hover:bg-emerald-100 dark:bg-emerald-500/15"
          >
            ✨ Auto Calendar
          </button>
          <button
            onClick={() => setModal({ date: todayKey })}
            className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" /> New Post
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-sm">
        {tab === 'queue' && listBody(queue)}
        {tab === 'history' && listBody(history, false)}
        {tab === 'drafts' && listBody(drafts)}
        {tab === 'schedule' && (
          <div>
            {/* Nuelink integration panel */}
            <div className="border-b border-slate-100 bg-gradient-to-r from-sky-50/60 to-emerald-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm"><Send className="h-4 w-4" /></span>
                  <div>
                    <p className="flex items-center gap-2 text-[13px] font-bold text-slate-800 dark:text-zinc-100">
                      Nuelink Direct Scheduling
                      {nuelink.connected ? (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-500/15 px-2 py-0.5 text-[9px] font-extrabold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Nuelink Connected</span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-extrabold text-slate-500 ring-1 ring-slate-200">Demo mode</span>
                      )}
                    </p>
                    <p className="text-[10.5px] text-slate-400">Auto-push scheduled posts to Nuelink collections · {nuelink.collectionId || 'no collection mapped'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 text-[10px] font-bold text-slate-500">
                    <input type="checkbox" checked={nuelink.autoSync} onChange={(e) => setNuelink({ ...nuelink, autoSync: e.target.checked })} className="h-3.5 w-3.5 accent-emerald-600" />
                    Auto-sync scheduled posts
                  </label>
                  <button
                    onClick={() => setNlDraft(nuelink)}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white dark:bg-[#111113] px-2.5 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                  ><Settings2 className="h-3 w-3" /> Configure</button>
                </div>
              </div>
              {/* inline config row */}
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input type="password" value={nlDraft.apiKey} onChange={(e) => setNlDraft({ ...nlDraft, apiKey: e.target.value })} placeholder="Nuelink API key" className={inputCls} />
                <input value={nlDraft.collectionId} onChange={(e) => setNlDraft({ ...nlDraft, collectionId: e.target.value })} placeholder="Collection ID / name" className={inputCls} />
                <button
                  onClick={() => setNuelink({ ...nlDraft, connected: !!nlDraft.apiKey.trim() })}
                  className="h-9 rounded-lg bg-slate-900 px-4 text-[11px] font-bold text-white hover:bg-slate-700"
                >{nuelink.connected ? 'Update' : 'Connect'}</button>
              </div>
            </div>
            {listBody(schedule)}
          </div>
        )}
        {tab === 'calendar' && <div className="h-[560px]">{calendarBody}</div>}
      </div>

      {/* Fullscreen calendar overlay — portaled to body so fixed positioning is never clipped */}
      {expanded && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10">
          <div className="flex h-[85vh] w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl md:h-[72vh] md:w-[70vw] md:max-w-5xl">
          <div className="mb-3 flex shrink-0 items-center justify-between border-b border-slate-200 bg-white dark:bg-[#111113] px-6 py-4">
            <p className="text-sm font-bold text-slate-800 dark:text-zinc-100">Content Calendar — Fullscreen</p>
            <button onClick={() => setExpanded(false)} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-100"><Minimize2 className="h-4 w-4" /></button>
          </div>
          <div className="flex-1 overflow-hidden bg-white dark:bg-[#111113] p-4">{calendarBody}</div>
          </div>
        </div>,
        document.body,
      )}

      {/* Quick create / edit modal */}
      {modal && (
        <PostModal
          date={modal.date}
          entry={modal.entry}
          readOnly={modal.readOnly}
          clientOptions={clientOptions}
          projectOptions={projectOptions}
          assigneeOptions={assigneeOptions}
          nuelinkConnected={nuelink.connected}
          onClose={() => setModal(null)}
          onSave={savePost}
          onMarkDone={() => modal.entry && markDone(modal.entry)}
        />
      )}

      {/* Auto-generate content calendar */}
      {autoOpen && (
        <AutoCalendarModal
          projectOptions={projectOptions}
          clientOptions={clientOptions}
          channels={CHANNELS}
          onClose={() => setAutoOpen(false)}
          onGenerate={generateCalendar}
        />
      )}

      {/* Centered Post Preview modal (History / Preview tabs) */}
      {preview && (
        <PostPreviewModal
          entry={preview}
          onClose={() => setPreview(null)}
          onEdit={() => { const e = preview; setPreview(null); setModal({ date: e.date, entry: e.source === 'post' ? e : undefined, readOnly: e.source !== 'post' }); }}
          onDelete={() => { deletePost(preview.id); setPreview(null); }}
          onApprove={() => setApproval(preview, 'approved')}
          onChanges={() => setApproval(preview, 'changes')}
          onMarkDone={() => markDone(preview)}
        />
      )}
    </div>
  );
}

function PostModal({ date, entry, readOnly, clientOptions, projectOptions, assigneeOptions, nuelinkConnected, onClose, onSave, onMarkDone }: any) {
  const [form, setForm] = useState({
    title: entry?.title ?? '',
    type: entry?.type ?? 'Static',
    channel: entry?.channel ?? 'Instagram',
    client: entry?.client ?? '',
    project: entry?.project ?? '',
    assignee: entry?.assignee ?? '',
    date: entry?.date ?? date,
    time: entry?.time ?? '',
    status: entry?.status ?? 'Scheduled',
    notes: entry?.notes ?? '',
    hashtags: entry?.hashtags ?? '',
    mediaUrl: entry?.mediaUrl ?? '',
    videoUrl: entry?.videoUrl ?? '',
  });
  const [viaNuelink, setViaNuelink] = useState(false);
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (typeof document === 'undefined') return null;

  const submit = (status?: string) => {
    if (!form.title.trim()) return;
    onSave({
      ...form,
      title: form.title.trim(),
      client: form.client || undefined,
      project: form.project || undefined,
      assignee: form.assignee || undefined,
      time: form.time || undefined,
      notes: form.notes || undefined,
      hashtags: form.hashtags || undefined,
      mediaUrl: form.mediaUrl || undefined,
      videoUrl: form.videoUrl || undefined,
      status: (status as PostStatus) ?? form.status,
      nuelink: viaNuelink || (status === 'Scheduled' && nuelinkConnected ? true : entry?.nuelink),
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10" onClick={onClose}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">{readOnly ? 'Post Preview' : entry ? 'Edit Post' : 'Schedule Post'}</h3>
            <p className="text-[10px] text-slate-400">{entry?.project ?? entry?.client ?? 'Social post'} · {entry?.channel ?? form.channel}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <fieldset disabled={!!readOnly} className={cn('grid grid-cols-2 gap-3 border-0 p-0 m-0 min-w-0', readOnly && 'opacity-80')}>
            <div className="col-span-2"><label className={labelCls}>Title / caption</label><input value={form.title} onChange={set('title')} placeholder="e.g. Diwali offer Reel" className={inputCls} /></div>
            <div><label className={labelCls}>Channel</label><select value={form.channel} onChange={set('channel')} className={inputCls}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div><label className={labelCls}>Post type</label><select value={form.type} onChange={set('type')} className={inputCls}>{POST_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className={labelCls}>Project</label><select value={form.project} onChange={set('project')} className={inputCls}><option value="">No project</option>{projectOptions.map((p: string) => <option key={p}>{p}</option>)}</select></div>
            <div><label className={labelCls}>Client</label><input list="cc-clients" value={form.client} onChange={set('client')} placeholder="Client name" className={inputCls} /><datalist id="cc-clients">{clientOptions.map((c: string) => <option key={c} value={c} />)}</datalist></div>
            <div><label className={labelCls}>Date</label><DateTimePicker mode="date" value={form.date} onChange={set('date')} className={inputCls} /></div>
            <div><label className={labelCls}>Time</label><DateTimePicker mode="time" value={form.time} onChange={set('time')} className={inputCls} /></div>
            <div className="col-span-2"><label className={labelCls}>Caption &amp; hashtags</label><input value={form.hashtags} onChange={set('hashtags')} placeholder="#solar #offer #diwali" className={inputCls} /></div>
            <div className="col-span-2"><label className={labelCls}>Media / creative link</label><input value={form.mediaUrl} onChange={set('mediaUrl')} placeholder="https://… (drive, frame.io, asset)" className={inputCls} /></div>
            <div className="col-span-2"><label className={labelCls}>Video URL <span className="normal-case text-slate-300">(Reel/Short/Video → auto-plays)</span></label><input value={form.videoUrl} onChange={set('videoUrl')} placeholder="https://… .mp4" className={inputCls} /></div>
            {!readOnly && VIDEO_TYPES.includes(form.type) && form.videoUrl && (
              <div className="col-span-2 overflow-hidden rounded-xl ring-1 ring-slate-200">
                <VideoThumb src={form.videoUrl} className="h-32 w-full" />
              </div>
            )}
            <div><label className={labelCls}>Status</label><select value={form.status} onChange={set('status')} className={inputCls}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
            <div><label className={labelCls}>Assignee</label><input list="cc-assignees" value={form.assignee} onChange={set('assignee')} placeholder="Team member" className={inputCls} /><datalist id="cc-assignees">{assigneeOptions.map((a: string) => <option key={a} value={a} />)}</datalist></div>
            <div className="col-span-2"><label className={labelCls}>Notes</label><input value={form.notes} onChange={set('notes')} placeholder="Brief, link, approval notes…" className={inputCls} /></div>
          </fieldset>

          {/* Nuelink integration strip */}
          {!readOnly && nuelinkConnected && (
            <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10/70 px-3.5 py-2.5">
              <input type="checkbox" checked={viaNuelink} onChange={(e) => setViaNuelink(e.target.checked)} className="h-4 w-4 accent-sky-600" />
              <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300">Schedule via Nuelink <span className="font-medium text-sky-500">— pushes to your connected collection on save</span></span>
            </label>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2 border-t border-slate-100 p-4">
          <button onClick={onClose} className="h-10 flex-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-sm font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800">{readOnly ? 'Close' : 'Cancel'}</button>
          {entry && !readOnly && entry.status !== 'Published' && (
            <button onClick={onMarkDone} className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Mark Done
            </button>
          )}
          {!readOnly && (
            <>
              <button
                onClick={() => submit('Draft')}
                disabled={!form.title.trim()}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-zinc-700 px-4 text-sm font-bold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40"
              >Save as Draft</button>
              <button
                onClick={() => submit(viaNuelink ? 'Scheduled' : form.status)}
                disabled={!form.title.trim()}
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
              >
                {viaNuelink ? <Send className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                {entry ? 'Save Changes' : viaNuelink ? 'Schedule to Nuelink & Calendar' : 'Schedule Post'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ================= Auto Calendar generator ================= */
function AutoCalendarModal({ projectOptions, clientOptions, channels, onClose, onGenerate }: any) {
  const [form, setForm] = useState({
    project: '', client: '', days: 15, freq: 2,
    channels: ['Instagram', 'Facebook', 'LinkedIn'] as string[],
    startDate: toDateKey(new Date()),
  });
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleChannel = (c: string) => setForm((f) => ({
    ...f,
    channels: f.channels.includes(c) ? f.channels.filter((x) => x !== c) : [...f.channels, c],
  }));

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] p-4 shadow-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">✨ Auto-Generate Content Calendar</h3>
            <p className="text-[10px] text-slate-400">Fills the calendar with a full multi-day posting schedule in one click</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className={labelCls}>Project</label>
            <select value={form.project} onChange={set('project')} className={inputCls}><option value="">All / no project</option>{projectOptions.map((p: string) => <option key={p}>{p}</option>)}</select></div>
          <div className="col-span-2"><label className={labelCls}>Client</label>
            <input list="ac-clients" value={form.client} onChange={set('client')} placeholder="Client name" className={inputCls} /><datalist id="ac-clients">{clientOptions.map((c: string) => <option key={c} value={c} />)}</datalist></div>
          <div><label className={labelCls}>Duration</label>
            <select value={form.days} onChange={(e) => setForm((f) => ({ ...f, days: Number(e.target.value) }))} className={inputCls}>
              <option value={7}>7 Days</option><option value={15}>15 Days</option><option value={24}>24-Day SMM</option><option value={30}>30 Days</option>
            </select></div>
          <div><label className={labelCls}>Post every</label>
            <select value={form.freq} onChange={(e) => setForm((f) => ({ ...f, freq: Number(e.target.value) }))} className={inputCls}>
              <option value={1}>Daily</option><option value={2}>Every 2 days</option><option value={3}>Every 3 days</option>
            </select></div>
          <div className="col-span-2"><label className={labelCls}>Start date</label>
            <DateTimePicker mode="date" value={form.startDate} onChange={set('startDate')} className={inputCls} /></div>
          <div className="col-span-2"><label className={labelCls}>Platforms</label>
            <div className="flex flex-wrap gap-1.5">
              {channels.map((c: string) => (
                <button key={c} type="button" onClick={() => toggleChannel(c)}
                  className={cn('flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ring-1 transition',
                    form.channels.includes(c) ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-300' : 'bg-slate-50 text-slate-400 ring-slate-200 hover:bg-slate-100')}>
                  <ChannelIcon channel={c} className="h-3 w-3" />{c}
                </button>
              ))}
            </div></div>
        </div>
        <div className="mt-5 flex gap-2">
          <button onClick={onClose} className="h-10 flex-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-sm font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800">Cancel</button>
          <button
            onClick={() => form.channels.length && onGenerate({ ...form, freq: Math.max(1, form.freq) })}
            disabled={!form.channels.length}
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
          >
            <CalendarDays className="h-4 w-4" /> Generate
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ================= Sound-enabled video lightbox ================= */
/* ================= Post Preview modal — History / Preview tabs ================= */
function PostPreviewModal({ entry, onClose, onEdit, onDelete, onApprove, onChanges, onMarkDone }: any) {
  const [tab, setTab] = useState<'history' | 'preview'>('history');
  const isVid = isVideoPost(entry);
  const tz = tzBadge();

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm md:p-10" onClick={onClose}>
      <div className="flex h-[85vh] w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-[#111113] shadow-2xl md:h-[72vh] md:w-[70vw] md:max-w-5xl" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <ChannelIcon channel={entry.channel} className="h-7 w-7" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900 dark:text-zinc-100">Post Preview</p>
              <p className="truncate text-[10px] text-slate-400">{entry.project ?? entry.client ?? 'Post'} · {entry.channel} · {entry.type}</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {/* two full-width tabs */}
        <div className="flex shrink-0 border-b border-slate-100">
          {(['history', 'preview'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                'relative flex-1 py-3 text-center text-xs font-extrabold uppercase tracking-wide transition-colors',
                tab === t ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700',
              )}
            >
              {t === 'history' ? 'History' : 'Preview'}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-auto">
          {tab === 'history' ? (
            <table className="w-full min-w-[560px] text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-100 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-2.5">Post</th>
                  <th className="px-4 py-2.5">Published</th>
                  <th className="px-4 py-2.5">Channel</th>
                  <th className="px-5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-50 align-top">
                  <td className="max-w-[280px] px-5 py-3">
                    <p className="truncate font-semibold text-slate-800 dark:text-zinc-100">{entry.caption ?? entry.title}</p>
                    <p className="mt-1 flex items-center gap-1.5">
                      <span className={cn('rounded-full px-1.5 py-px text-[8px] font-extrabold ring-1', TYPE_CLS[entry.type] ?? TYPE_CLS.Post)}>{entry.type}</span>
                      <span className="text-[10px] text-slate-400">❤️ {entry.likes ?? '—'} · 🌐 {entry.views ?? '—'} · 👁 {entry.views ?? '—'}</span>
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-700">{entry.status === 'Published' ? fmtDate(entry.date) : 'Scheduled'}</p>
                    <p className="text-[9px] text-slate-400">{entry.time ?? '—'} {tz}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-1.5">
                      <ChannelIcon channel={entry.channel} className="h-5 w-5" />
                      <span className="font-semibold text-slate-600">{entry.channel}</span>
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ring-1', STATUS_CLS[entry.status as PostStatus] ?? STATUS_CLS.Scheduled)}>
                      {entry.status === 'Published' && <CheckCircle2 className="h-2.5 w-2.5" />}
                      {entry.status}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          ) : (
            <div className="p-6">
              {isVid ? (
                <video src={entry.videoUrl} controls autoPlay playsInline className="max-h-[46dvh] w-full rounded-xl bg-black object-contain" />
              ) : entry.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={entry.imageUrl} alt={entry.title} className="max-h-[46dvh] w-full rounded-xl object-contain" />
              ) : (
                <div className="flex h-48 items-center justify-center rounded-xl bg-gradient-to-br from-slate-100 to-slate-200">
                  <ChannelIcon channel={entry.channel} className="h-10 w-10" />
                </div>
              )}
              <div className="mt-4 space-y-3">
                <p className="text-[12px] font-semibold text-slate-800 dark:text-zinc-100">{entry.caption ?? entry.title}</p>
                {entry.hashtags && <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">{entry.hashtags}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <ApprovalBadge approval={entry.approval} done={entry.status === 'Published'} />
                  <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold ring-1', STATUS_CLS[entry.status as PostStatus] ?? STATUS_CLS.Scheduled)}>{entry.status}{entry.nuelink ? ' • Nuelink' : ''}</span>
                  {entry.approval === 'pending' && entry.source === 'post' && (<>
                    <button onClick={onApprove} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[10px] font-extrabold text-white hover:bg-emerald-700">Approve</button>
                    <button onClick={onChanges} className="rounded-lg bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-[10px] font-extrabold text-rose-700 dark:text-rose-400 ring-1 ring-rose-200 hover:bg-rose-100 dark:bg-rose-500/15">Reject</button>
                  </>)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* footer: Edit / Delete / Mark Done */}
        <div className="flex shrink-0 items-center gap-2 border-t border-slate-100 px-6 py-3.5">
          {entry.source === 'post' && entry.status !== 'Published' && (
            <button onClick={onMarkDone} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-2 text-[11px] font-extrabold text-white hover:bg-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark Done
            </button>
          )}
          <span className="flex-1" />
          {entry.source === 'post' && (
            <button onClick={onEdit} className="rounded-lg border border-slate-200 dark:border-zinc-700 px-4 py-2 text-[11px] font-bold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800">Edit</button>
          )}
          {entry.source === 'post' && (
            <button onClick={onDelete} className="rounded-lg border border-rose-200 dark:border-rose-500/30 px-4 py-2 text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:bg-rose-500/10">Delete</button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export const ContentCalendar = memo(ContentCalendarImpl);
