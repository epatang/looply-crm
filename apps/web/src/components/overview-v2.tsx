'use client';

/**
 * Loopy – Admin Dashboard (single file).
 * Drop this in as app/dashboard/page.tsx (or import <DashboardPage /> from it).
 * Sections: helpers · overview widgets · command palette · notifications ·
 *           activity · deadlines · insights · sidebar/header/page shell.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  AlertCircle, AlertTriangle, AlignLeft, ArrowDown, ArrowRight, ArrowUp, Bell, CalendarCheck2, CalendarClock,
  CheckCheck, CheckCircle2, CheckSquare, ChevronDown, ChevronLeft, Circle, CircleCheck, ClipboardList, Clock,
  Compass, CornerDownLeft, Eye, FileText, Folder, Hash, Inbox, KanbanSquare, LayoutDashboard, LayoutGrid,
  LogOut, MessageCircle, MessageSquare, PartyPopper, Plus, Scale, Search, ShieldCheck, Sparkles, Timer, X,
  TrendingDown, User, UserCheck, Users, Video, Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { TrendPoint } from '@/lib/hooks/dashboard';
import {
  DONE_STATUSES, REVIEW_STATUSES, isDone, isOpen, statusOf, taskAssignees, taskBelongsTo, useCycleCompletion, useRoleStats,
  useTaskTrend, useTeamMembers, useWorkspaceTasks, type TeamMember,
} from '@/lib/hooks/workspace';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/ui/user-avatar';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { PendingApprovals } from '@/components/pending-approvals';
import { TaskCompletionDonut } from '@/components/task-completion-donut';
import { HrAccessRequests } from '@/components/hr-access-requests';
import type { WeekRange } from '@/components/layout/workspace-header';

const EASE = [0.22, 1, 0.36, 1] as const;

/* ================================================================== */
/* 1. Helpers                                                       */
/* ================================================================== */

/** Small date / label helpers shared by the dashboard widgets. */

const DAY_MS = 86_400_000;

const startOfDay = (d: Date | string | number) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

/** Whole days between today and `d` (negative = in the past). */
const daysFromToday = (d: Date | string | number) =>
  Math.round((startOfDay(d).getTime() - startOfDay(new Date()).getTime()) / DAY_MS);

/** Best-effort "last touched" timestamp for a task, whatever the API calls it. */
const updatedAt = (t: any): string | null =>
  t?.updatedAt ?? t?.updated_at ?? t?.createdAt ?? t?.created_at ?? null;

function ago(input?: string | number | Date | null) {
  if (!input) return '';
  const diff = Date.now() - new Date(input).getTime();
  if (Number.isNaN(diff)) return '';
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(input).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function dueLabel(deadline?: string | null) {
  if (!deadline) return 'No deadline';
  const n = daysFromToday(deadline);
  if (n < 0) return `${-n}d overdue`;
  if (n === 0) return 'Due today';
  if (n === 1) return 'Tomorrow';
  return `In ${n} days`;
}

const STATUS_LABEL: Record<string, string> = {
  todo: 'To do',
  pending: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  changes_requested: 'Changes requested',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  completed: 'Done',
  done: 'Done',
  cancelled: 'Cancelled',
};
const statusLabel = (s?: string) => STATUS_LABEL[(s ?? '').toLowerCase()] ?? (s ?? '—');

const initials = (name?: string) =>
  (name ?? '?')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

const TONES = [
  'bg-[#ecfdf5] text-[#047857]',
  'bg-[#DBEAFE] text-[#1D4ED8]',
  'bg-[#DCFCE7] text-[#15803D]',
  'bg-[#FFEDD5] text-[#C2410C]',
  'bg-[#FCE7F3] text-[#BE185D]',
];
/** Stable colour per name so the same person always gets the same chip. */
function toneFor(name?: string) {
  let h = 0;
  for (const ch of name ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

/* ================================================================== */
/* 2. Overview widgets (KPIs, workload, orbit, velocity)            */
/* ================================================================== */

/* ------------------------------------------------------------------ */
/* Shared bits                                                          */
/* ------------------------------------------------------------------ */

const PANEL = 'rounded-2xl border border-slate-300/90 dark:border-zinc-700 bg-white dark:bg-[#111113]';

/** Open tasks a member can carry before they're "at capacity". */
const CAPACITY = 6;


function assigneeName(t: any) {
  return taskAssignees(t).find((a) => a.name)?.name ?? 'Unassigned';
}

function Avatar({ m, className }: { m: Pick<TeamMember, 'name' | 'avatar' | 'gender'>; className?: string }) {
  return <UserAvatar name={m.name} src={m.avatar} className={cn('ring-2 ring-white', className)} />;
}

function MicroBars({ colors, heights, className }: { colors: string[]; heights: number[]; className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none flex items-end gap-[3px]', className)}>
      {heights.map((h, i) => (
        <motion.span
          key={i}
          initial={{ scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ delay: 0.2 + i * 0.04, type: 'spring', stiffness: 240, damping: 22 }}
          className="w-1.5 origin-bottom rounded-full"
          style={{ height: `${h}%`, background: colors[i % colors.length] }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Per-member workload model (shared by Workload + Orbit)              */
/* ------------------------------------------------------------------ */

type BucketKey = 'projects' | 'review' | 'meetings' | 'design' | 'done';

const BUCKETS: { key: BucketKey; label: string; color: string }[] = [
  { key: 'projects', label: 'Projects', color: '#059669' },
  { key: 'review', label: 'In Review', color: '#10B981' },
  { key: 'meetings', label: 'Meetings', color: '#34D399' },
  { key: 'design', label: 'Design', color: '#71717A' },
  { key: 'done', label: 'Done', color: '#18181B' },
];

function bucketOf(t: any): BucketKey {
  if (REVIEW_STATUSES.includes(statusOf(t))) return 'review';
  const text = `${t.category ?? ''} ${t.department?.name ?? ''} ${t.title ?? ''}`.toLowerCase();
  if (/design|creative|video|graphic|reel|banner/.test(text)) return 'design';
  if (/meet|call|sync|standup|review session/.test(text)) return 'meetings';
  return 'projects';
}

interface MemberLoad {
  member: TeamMember;
  total: number;
  done: number;
  open: number;
  pct: number;
  load: number;
  buckets: Record<BucketKey, number>;
  days: number[];
}

function weekStart(range: WeekRange) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + (range === 'next' ? 7 : 0));
  return d;
}

function useMemberLoads(tasks: any[], members: TeamMember[], range: WeekRange): MemberLoad[] {
  return useMemo(() => {
    const monday = weekStart(range).getTime();
    const DAY = 86400000;
    return members
      .map((member) => {
        const mine = tasks.filter((t) => taskBelongsTo(t, member));
        const open = mine.filter(isOpen);
        const done = mine.filter(isDone).length;
        const buckets: Record<BucketKey, number> = { projects: 0, review: 0, meetings: 0, design: 0, done: 0 };
        for (const t of open) buckets[bucketOf(t)] += 1;
        buckets.done = done;
        const days = [0, 0, 0, 0, 0];
        for (const t of open) {
          if (!t.deadline) continue;
          const idx = Math.floor((new Date(t.deadline).setHours(0, 0, 0, 0) - monday) / DAY);
          if (idx >= 0 && idx < 5) days[idx] += 1;
        }
        return {
          member,
          total: mine.length,
          done,
          open: open.length,
          pct: mine.length ? Math.round((done / mine.length) * 100) : 0,
          load: Math.min(100, Math.round((open.length / CAPACITY) * 100)),
          buckets,
          days,
        };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
  }, [tasks, members, range]);
}

/* ------------------------------------------------------------------ */
/* KPI strip                                                            */
/* ------------------------------------------------------------------ */

const HERO_BARS = [35, 60, 82, 100];
/** Shared 5s re-pulse loop for KPI sparkline/wave animations. */
const PULSE = { duration: 1.6, repeat: Infinity, repeatDelay: 5 } as const;

/** Upward white spline wave for the hero card — gently re-pulses every ~5s. */
function HeroWave({ waveId }: { waveId: string }) {
  const d = 'M0,42 C14,38 24,18 40,21 C56,24 62,6 78,9 C94,12 104,3 120,5';
  const nodes: [number, number][] = [
    [40, 21],
    [78, 9],
    [120, 5],
  ];
  return (
    <svg viewBox="0 0 120 56" preserveAspectRatio="none" className="h-full w-full" aria-hidden>
      <defs>
        <linearGradient id={waveId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d={`${d} L120,56 L0,56 Z`}
        fill={`url(#${waveId})`}
        initial={{ opacity: 0 }}
        animate={{ opacity: [0.45, 1, 0.45] }}
        transition={PULSE}
      />
      <motion.path
        d={d}
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.85"
        strokeWidth="2.5"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.1, delay: 0.3, ease: 'easeInOut' }}
      />
      {nodes.map(([cx, cy], i) => (
        <g key={i}>
          <motion.circle cx={cx} cy={cy} r="5" fill="#FFFFFF" animate={{ opacity: [0.12, 0.35, 0.12] }} transition={{ ...PULSE, delay: i * 0.2 }} />
          <motion.circle cx={cx} cy={cy} r="2.6" fill="#FFFFFF" animate={{ opacity: [0.6, 1, 0.6] }} transition={{ ...PULSE, delay: i * 0.2 }} />
        </g>
      ))}
    </svg>
  );
}

/** Full-width 240×36 sparkline area curve for the compact KPI cards. */
function Sparkline({ color, d }: { color: string; d: string }) {
  const id = useId().replace(/:/g, '');
  const end = d.trim().split(' ').pop() ?? '';
  const [, ey] = end.split(',').map(Number);
  const ex = 240;
  return (
    <svg viewBox="0 0 240 36" preserveAspectRatio="none" className="h-9 w-full" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d={`${d} L240,36 L0,36 Z`}
        fill={`url(#${id})`}
        animate={{ opacity: [0.55, 1, 0.55] }}
        transition={PULSE}
      />
      <motion.path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.1, delay: 0.4, ease: 'easeInOut' }}
      />
      <motion.circle cx={ex} cy={ey || 18} r="3" fill={color} stroke="#FFFFFF" strokeWidth="1.5" animate={{ opacity: [0.6, 1, 0.6] }} transition={PULSE} />
    </svg>
  );
}

function KpiStrip({
  cycle,
  pendingApprovals,
  overdue,
  team,
  members,
  trend,
  tasks,
  isAdmin,
}: {
  cycle: ReturnType<typeof useCycleCompletion>;
  pendingApprovals: number;
  overdue: number;
  team: number;
  members: TeamMember[];
  trend: TrendPoint[];
  tasks: any[];
  isAdmin: boolean;
}) {
  const waveId = useId().replace(/:/g, '');
  // Live pace delta: avg daily completions, last 3 days vs first 3 days of the window.
  const paceDelta = useMemo(() => {
    const c = trend.map((p) => p.completed);
    if (c.length < 6) return 0;
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const recent = avg(c.slice(-3));
    const earlier = avg(c.slice(0, 3));
    if (earlier <= 0) return 0;
    return Math.max(-99, Math.min(25, Math.round(((recent - earlier) / earlier) * 100)));
  }, [trend]);

  const cards = [
    {
      label: 'Pending Approvals',
      value: pendingApprovals,
      icon: CircleCheck,
      badge: 'bg-[#FEF3C7] text-[#B45309]',
      border: 'border-slate-300/90 dark:border-zinc-700',
      href: '/tasks?approval=toApprove',
      top: ['#FBBF77', '#F59E3F', '#F97316', '#EA580C'],
      bottom: ['#FDBA74', '#FB923C', '#F97316'],
      wave: '#F97316',
      waveD: 'M0,24 C30,12 55,30 85,20 C115,10 145,30 175,18 C205,6 225,22 240,14',
      avatars: false,
      pill: pendingApprovals ? `${pendingApprovals} awaiting review` : 'All caught up',
      pillCls: 'bg-[#FFF3EB] text-[#EA580C]',
    },
    {
      label: 'Overdue Tasks',
      value: overdue,
      icon: AlertTriangle,
      badge: 'bg-[#FFE4E6] text-[#BE123C]',
      border: 'border-slate-300/90 dark:border-zinc-700',
      href: '/tasks?overdue=true',
      top: ['#FDA4AF', '#FB7185', '#F43F5E', '#E11D48'],
      bottom: ['#FDA4AF', '#FB7185', '#F43F5E'],
      wave: '#F43F5E',
      waveD: 'M0,14 C30,26 60,8 90,20 C120,30 150,10 180,22 C210,32 225,14 240,18',
      avatars: false,
      pill: overdue ? `Action Needed · ${overdue} past deadline` : 'All on schedule',
      pillCls: 'bg-[#FFE4E8] text-[#BE123C]',
    },
    {
      label: 'Team Members',
      value: team,
      icon: Users,
      badge: 'bg-[#ECFDF5] text-[#059669]',
      border: 'border-slate-300/90 dark:border-zinc-700',
      href: '/employees',
      top: ['#6EE7B7', '#34D399', '#10B981', '#059669'],
      bottom: [],
      wave: '#10B981',
      waveD: 'M0,26 C40,18 70,30 110,20 C150,10 190,28 240,14',
      avatars: true,
      pill: 'Squad Status · Active team',
      pillCls: 'bg-[#ECFDF5] text-[#059669]',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-5">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: EASE }}
        className="relative min-h-[124px] overflow-hidden rounded-2xl border border-indigo-400 bg-gradient-to-br from-[#5B5CE6] via-[#6366F1] to-[#7C3AED] p-3.5 text-white shadow-[0_18px_30px_-16px_rgba(99,102,241,0.55)] transition duration-200 hover:-translate-y-0.5 dark:border-indigo-500/60 sm:min-h-[140px] sm:p-5"
      >
        <div className="relative z-10 flex h-full w-[64%] flex-col justify-between sm:w-[66%]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/80">Cycle completion</p>
          <div>
            <p className="mt-1 text-[32px] font-bold leading-tight tabular-nums sm:text-[36px]">
              <AnimatedNumber value={cycle.pct} duration={0.6} />%
            </p>
            <span className="mt-2 flex flex-wrap items-center gap-1 sm:mt-4">
              <span className="inline-block rounded-full bg-white/15 dark:bg-[#111113]/15 px-2.5 py-0.5 text-[11px] font-medium tabular-nums backdrop-blur-xs">
                {cycle.pct}% of capacity
              </span>
              <span className="inline-block rounded-full bg-white/15 dark:bg-[#111113]/15 px-2.5 py-0.5 text-[11px] font-medium tabular-nums backdrop-blur-xs">
                {cycle.done}/{cycle.total} done
              </span>
            </span>
          </div>
        </div>
        {/* Right: upward spline wave */}
        <div aria-hidden className="pointer-events-none absolute bottom-2.5 right-2.5 top-12 w-[42%] sm:bottom-4 sm:right-4 sm:top-14">
          <HeroWave waveId={waveId} />
        </div>
        {/* Frosted pace badge */}
        <span className="absolute right-3 top-3 z-10 rounded-full bg-white/20 dark:bg-[#111113]/20 px-2 py-0.5 text-[10px] font-semibold tabular-nums backdrop-blur-sm sm:text-[10.5px]">
          {paceDelta > 0 ? `+${Math.min(24, Math.max(8, paceDelta))}% pace` : 'On pace'}
        </span>
        {/* Mini equalizer bars, bottom-right corner */}
        <div aria-hidden className="absolute bottom-2.5 right-2.5 z-10 flex h-7 items-end gap-[3px] sm:bottom-4 sm:right-4 sm:h-8 sm:gap-1">
          {HERO_BARS.map((h, i) => (
            <motion.span
              key={i}
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ delay: 0.1 + i * 0.05, type: 'spring', stiffness: 220, damping: 22 }}
              className={cn('w-1 origin-bottom rounded-full sm:w-1.5', (i + 1) / HERO_BARS.length <= cycle.pct / 100 ? 'bg-white/70 dark:bg-[#111113]/70' : 'bg-white/30 dark:bg-[#111113]/30')}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </motion.div>

      {cards.map((c, i) => (
        <motion.div
          key={c.label}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.06 * (i + 1), duration: 0.55, ease: EASE }}
        >
          <Link
            href={c.href}
            className={cn(
              'relative flex h-full min-h-[132px] flex-col justify-between overflow-hidden rounded-2xl border bg-white dark:bg-[#111113] p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] sm:min-h-[150px] sm:p-5',
              c.border,
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', c.badge)}>
                <c.icon className="h-4 w-4" />
              </span>
              <MicroBars colors={c.top} heights={[40, 75, 55, 100, 70]} className="h-6 sm:h-8" />
            </div>
            <div className="min-w-0">
              <p className="text-[26px] font-bold leading-none tabular-nums text-[#18181B] dark:text-[#FAFAFA] sm:text-[30px]">
                <AnimatedNumber value={c.value} duration={0.6} />
              </p>
              <p className="mt-1 truncate text-[12px] font-medium text-gray-600 dark:text-zinc-400 sm:mt-1.5 sm:text-[13px]">{c.label}</p>
              <div className="mt-2">
                <Sparkline color={c.wave} d={c.waveD} />
              </div>
              <div className={cn('flex items-center justify-between gap-2', c.avatars ? 'mt-3' : 'mt-2')}>
                <span className={cn('shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold sm:px-2.5 sm:text-[10.5px]', c.pillCls)}>
                  {c.pill}
                </span>
                {c.avatars ? (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="flex -space-x-1.5">
                      {members.slice(0, 4).map((m) => (
                        <UserAvatar key={m.key} name={m.name} src={m.avatar} className="h-5 w-5 text-[7px] ring-2 ring-white sm:h-6 sm:w-6 sm:text-[8px]" />
                      ))}
                    </span>
                    {members.length > 4 && (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#18181B] text-[8px] font-bold tabular-nums text-white ring-2 ring-white sm:h-6 sm:w-6 sm:text-[9px]">
                        +{members.length - 4}
                      </span>
                    )}
                    <span className="hidden sm:inline-flex">
                      <MicroBars colors={c.bottom.length ? c.bottom : c.top} heights={[30, 45, 60, 78, 100]} className="h-4" />
                    </span>
                  </span>
                ) : (
                  <MicroBars colors={c.bottom} heights={[30, 45, 60, 78, 100]} className="h-4 shrink-0 sm:h-5" />
                )}
              </div>
            </div>
          </Link>
        </motion.div>
      ))}

      {/* Task Completion donut — personal for non-admin, team selector for admin */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.06 * (cards.length + 1), duration: 0.55, ease: EASE }}
        className="min-h-[132px] sm:min-h-[150px]"
      >
        <TaskCompletionDonut
          tasks={tasks}
          variant="kpi"
          title={isAdmin ? 'Task Completion' : 'My Task Completion'}
        />
      </motion.div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Team Workload & Delivery                                             */
/* ------------------------------------------------------------------ */

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F'];
const dayDot = (n: number) => (n === 0 ? 'bg-[#D1FAE5] text-[#047857]' : n <= 2 ? 'bg-[#FEF3C7] text-[#B45309]' : 'bg-[#FFE4E6] text-[#BE123C]');

function memberState(open: number) {
  if (open >= CAPACITY) return { label: 'Over', dot: 'bg-[#F43F5E]', text: 'text-[#E11D48]' };
  if (open >= CAPACITY / 2) return { label: 'Busy', dot: 'bg-[#EAB308]', text: 'text-[#A16207]' };
  if (open > 0) return { label: 'Focus', dot: 'bg-[#71717a]', text: 'text-[#047857]' };
  return { label: 'Free', dot: 'bg-[#10B981]', text: 'text-[#059669]' };
}

function DayDots({ days, todayIdx }: { days: number[]; todayIdx: number }) {
  return (
    <div className="flex items-center gap-1">
      {DAY_LETTERS.map((d, i) => (
        <span
          key={i}
          title={`${days[i]} due`}
          className={cn(
            'flex h-[18px] w-[18px] items-center justify-center rounded-full text-[9px] font-bold',
            i === todayIdx ? 'bg-[#71717a] text-white' : dayDot(days[i]),
          )}
        >
          {d}
        </span>
      ))}
    </div>
  );
}

function Ratio({ row }: { row: MemberLoad }) {
  return (
    <div className="text-right">
      <p className="whitespace-nowrap text-[12.5px] font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">{row.done}/{row.total} tasks</p>
      <p className="text-[11px] font-medium tabular-nums text-gray-400 dark:text-zinc-500">{row.pct}%</p>
    </div>
  );
}

/** Soft capacity preview for members with no assigned tasks. */
const EMPTY_SEGMENTS = [
  { color: '#059669' },
  { color: '#10B981' },
  { color: '#34D399' },
  { color: '#71717A' },
];

function LoadBar({ row, scale }: { row: MemberLoad; scale: number }) {
  if (row.total === 0) {
    return (
      <div className="flex h-3.5 gap-1 overflow-hidden rounded-full bg-[#f4f4f5] dark:bg-[#18181B]">
        {EMPTY_SEGMENTS.map((s, i) => (
          <motion.span
            key={i}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.7, ease: EASE, delay: i * 0.05 }}
            className="h-full flex-1 origin-left rounded-full opacity-30"
            style={{ background: s.color }}
          />
        ))}
      </div>
    );
  }
  const active = BUCKETS.filter((b) => row.buckets[b.key] > 0).map((b) => ({
    key: b.key,
    color: b.color,
    weight: (row.buckets[b.key] / scale) * 100,
    title: `${b.label}: ${row.buckets[b.key]}`,
  }));
  return (
    <div className="relative h-3.5">
      <div className="flex h-full gap-1 overflow-hidden rounded-full bg-[#f4f4f5] dark:bg-[#18181B]">
        {active.map((s, i) => (
          <motion.span
            key={s.key}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.7, ease: EASE, delay: i * 0.05 }}
            title={s.title}
            className="h-full min-w-[6px] origin-left rounded-full"
            style={{ flex: `${s.weight} 1 0%`, background: s.color }}
          />
        ))}
      </div>
      <span
        title={`${row.pct}% delivered`}
        className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#18181B] ring-2 ring-white dark:bg-[#FAFAFA] dark:ring-[#111113]"
        style={{ left: `clamp(8px, ${row.pct}%, calc(100% - 8px))` }}
      />
    </div>
  );
}

function WorkloadMatrix({ rows, range }: { rows: MemberLoad[]; range: WeekRange }) {
  const scale = Math.max(CAPACITY, ...rows.map((r) => r.total));
  const todayIdx = range === 'this' ? (new Date().getDay() + 6) % 7 : -1;
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.24, duration: 0.55, ease: EASE }}
      className={cn(PANEL, 'p-4 sm:p-5')}
    >
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-[16px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Team Workload &amp; Delivery</h3>
          <p className="text-[12px] text-gray-500 dark:text-zinc-400">Resolved tasks &amp; capacity · {range === 'next' ? 'Next week' : 'This week'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          {BUCKETS.map((b) => (
            <span key={b.key} className="flex items-center gap-1.5 text-[11.5px] font-medium text-gray-600 dark:text-zinc-400">
              <span className="h-2 w-2 rounded-full" style={{ background: b.color }} /> {b.label}
            </span>
          ))}
        </div>
      </div>

      <div className="hidden border-b border-[#e4e4e7] dark:border-[#27272a] pb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:text-zinc-500 sm:grid sm:grid-cols-12 sm:items-center sm:gap-3">
        <span className="col-span-3">Member</span>
        <span className="col-span-2">Deadlines</span>
        <span className="col-span-5">Load · delivery</span>
        <span className="col-span-2 text-right">Ratio</span>
      </div>

      {rows.length === 0 && <p className="py-8 text-center text-[13px] text-gray-400 dark:text-zinc-500">No team members or assigned tasks yet.</p>}

      <ul className="divide-y divide-[#e4e4e7] dark:divide-[#27272a]">
        {rows.map((row, i) => {
          const state = memberState(row.open);
          return (
            <motion.li
              key={row.member.key}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03 }}
              className="py-3 sm:grid sm:grid-cols-12 sm:items-center sm:gap-3"
            >
              <div className="flex min-w-0 items-center gap-2.5 sm:col-span-3">
                <Avatar m={row.member} className="h-10 w-10 text-[11px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">{row.member.name}</p>
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-gray-500 dark:text-zinc-400">
                    <span className={cn('h-1.5 w-1.5 rounded-full', state.dot)} /> {state.label}
                  </p>
                </div>
                {/* Mobile: days + ratio stay on the identity line */}
                <div className="flex shrink-0 items-center gap-2.5 sm:hidden">
                  <DayDots days={row.days} todayIdx={todayIdx} />
                  <Ratio row={row} />
                </div>
              </div>
              <div className="hidden sm:col-span-2 sm:block">
                <DayDots days={row.days} todayIdx={todayIdx} />
              </div>
              <div className="mt-2.5 sm:col-span-5 sm:mt-0">
                <LoadBar row={row} scale={scale} />
              </div>
              <div className="hidden sm:col-span-2 sm:block">
                <Ratio row={row} />
              </div>
            </motion.li>
          );
        })}
      </ul>
      <div className="mt-2 flex justify-end">
        <Link href="/tasks" className="text-[12px] font-semibold text-[#10b981] hover:underline">View board →</Link>
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* Pending task approvals                                               */
/* ------------------------------------------------------------------ */

function ApprovalsPanel({ tasks, canAct }: { tasks: any[]; canAct: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const pending = tasks.filter((t) => REVIEW_STATUSES.includes(statusOf(t))).slice(0, 6);

  const act = async (id: string, status: string) => {
    setBusy(id + status);
    try {
      await api.post(`/tasks/${id}/status`, { status });
      await qc.invalidateQueries({ queryKey: ['overview-v2'] });
      await qc.invalidateQueries({ queryKey: ['dashboard'] });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={cn(PANEL, 'p-4 sm:p-5')}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF3EB] text-[#F97316]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Pending Approvals</h3>
            <p className="text-[12px] text-gray-400 dark:text-zinc-500">Tasks awaiting review</p>
          </div>
        </div>
        <Link href="/tasks?approval=toApprove" className="shrink-0 text-[12px] font-semibold text-[#10b981] hover:underline">Queue →</Link>
      </div>
      {pending.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400 dark:text-zinc-500">Nothing waiting for approval.</p>}
      <ul className="space-y-2.5">
        {pending.map((t) => (
          <li key={t.id} className="flex flex-col gap-3 rounded-xl border border-[#e4e4e7] dark:border-[#27272a] bg-[#fafafa] dark:bg-[#1b1b1d] p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{t.title}</p>
                <span className="shrink-0 rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[10.5px] font-semibold text-[#EA580C]">{statusLabel(t.status)}</span>
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-gray-400 dark:text-zinc-500">
                {t.project?.name ?? t.category ?? 'General'} · by {assigneeName(t)}
              </p>
            </div>
            {canAct && (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  onClick={() => act(t.id, 'approved')}
                  disabled={busy !== null}
                  className="flex-1 rounded-lg bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-[#27272A] disabled:opacity-50 sm:flex-none"
                >Approve</button>
                <button
                  onClick={() => act(t.id, 'changes_requested')}
                  disabled={busy !== null}
                  className="flex-1 rounded-lg border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] px-3 py-1.5 text-[12px] font-medium text-gray-600 dark:text-zinc-400 transition hover:border-[#F5C6A5] hover:text-[#EA580C] disabled:opacity-50 sm:flex-none"
                >Request changes</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Team Orbit                                                           */
/* ------------------------------------------------------------------ */

function orbitTag(load: number) {
  if (load >= 90) return { label: '100% At Capacity', short: '100%', cls: 'bg-[#FFF1F2] text-[#E11D48] ring-[#FECDD3]', ring: '#EF4444' };
  if (load >= 60) return { label: 'Busy', cls: 'bg-[#FEFCE8] text-[#A16207] ring-[#FDE68A]', ring: '#F59E0B' };
  return { label: 'Free', cls: 'bg-[#ECFDF5] text-[#059669] ring-[#A7F3D0]', ring: '#10B981' };
}

/** SVG circular workload ring wrapped around a member avatar. */
function LoadRing({ pct, color, size = 46, children }: { pct: number; color: string; size?: number; children: ReactNode }) {
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-slate-200 dark:stroke-zinc-700" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} stroke={color} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, Math.max(0, pct)) / 100)}
          className="transition-all duration-500"
        />
      </svg>
      {children}
    </span>
  );
}

const TASK_STATUS_LABEL: Record<string, string> = {
  todo: 'Not Started', in_progress: 'In Progress', in_review: 'Pending Review',
  changes_requested: 'Revision', on_hold: 'On Hold', completed: 'Completed',
  approved: 'Approved', cancelled: 'Cancelled', submitted: 'Submitted',
};
const taskStatusLabel = (t: any) => TASK_STATUS_LABEL[statusOf(t)] ?? statusOf(t).replace(/_/g, ' ');

/**
 * Static orbital layout — nodes are positioned with translate() only (no CSS
 * rotation anywhere), so names and status badges always render at 0deg.
 * Ring radii are fixed pixels: outer 160px (~320px diameter), inner 105px
 * (~210px), keeping >=88px between adjacent node centers.
 */
const RINGS = [
  { radius: 164, max: 4, ringSize: 48, offset: 0, track: 'outer', spin: 'animate-[spin_42s_linear_infinite]', counter: 'animate-[spin_42s_linear_infinite_reverse]' },
  { radius: 102, max: 3, ringSize: 42, offset: 45, track: 'inner', spin: 'animate-[spin_32s_linear_infinite_reverse]', counter: 'animate-[spin_32s_linear_infinite]' },
];
const ORBIT_PAUSE = 'group-hover/orbit:[animation-play-state:paused] motion-reduce:animate-none';

function TeamOrbit({ rows, tasks }: { rows: MemberLoad[]; tasks: any[] }) {
  const [team, setTeam] = useState('all');
  const [selected, setSelected] = useState<MemberLoad | null>(null);

  // Derive each member's team from their most common task department.
  const teamOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) {
      const counts = new Map<string, number>();
      for (const t of tasks) {
        if (!taskBelongsTo(t, row.member)) continue;
        const d = t.department?.name ?? t.project?.department?.name;
        if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
      }
      let best = 'General', bestN = 0;
      counts.forEach((n, k) => { if (n > bestN) { bestN = n; best = k; } });
      map.set(row.member.key, best);
    }
    return map;
  }, [rows, tasks]);

  const teams = useMemo(
    () => ['All Teams', ...Array.from(new Set(rows.map((r) => teamOf.get(r.member.key) ?? 'General')))],
    [rows, teamOf],
  );
  const filtered = team === 'all' ? rows : rows.filter((r) => (teamOf.get(r.member.key) ?? 'General') === team);
  const booked = filtered.length ? Math.round(filtered.reduce((a, r) => a + r.load, 0) / filtered.length) : 0;
  const active = filtered.filter((r) => r.open > 0).length;
  const free = filtered.length - active;

  const orbit = filtered.slice(0, 7);
  let cursor = 0;
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.55, ease: EASE }}
      className="group/orbit relative overflow-hidden rounded-2xl border border-indigo-100/80 bg-gradient-to-br from-indigo-50/90 via-white to-blue-50/80 p-5 shadow-sm dark:border-zinc-800 dark:from-zinc-900 dark:via-indigo-950/30 dark:to-zinc-900"
    >
      {/* SVG gradient defs for the orbital tracks + hub arc */}
      <svg width="0" height="0" className="absolute" aria-hidden>
        <defs>
          <linearGradient id="orbitOuterGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6366F1" /><stop offset="100%" stopColor="#A855F7" />
          </linearGradient>
          <linearGradient id="orbitInnerGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3B82F6" /><stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
          <linearGradient id="orbitHubGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4F46E5" /><stop offset="55%" stopColor="#06B6D4" /><stop offset="100%" stopColor="#10B981" />
          </linearGradient>
        </defs>
      </svg>
      {/* Ambient blurred orbs behind the orbit */}
      <div aria-hidden className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-indigo-400/15 blur-3xl dark:bg-indigo-500/10" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 -right-10 h-60 w-60 rounded-full bg-sky-400/15 blur-3xl dark:bg-indigo-500/10" />
      <div className="relative mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Team Orbit</h3>
          <p className="text-[12px] text-gray-500 dark:text-zinc-400">Capacity across active projects</p>
        </div>
        <div className="flex max-w-[190px] flex-wrap justify-end gap-1">
          {teams.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTeam(t)}
              className={cn(
                'rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition',
                team === t
                  ? 'bg-[#059669] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="relative mx-auto h-[440px] w-full max-w-[440px] min-h-[440px] sm:h-[450px] sm:min-h-[450px]">
        {RINGS.map((ring, ri) => {
          const members = orbit.slice(cursor, cursor + ring.max);
          cursor += members.length;
          return (
            <div key={ring.radius} className={cn('absolute inset-0', ring.spin, ORBIT_PAUSE)}>
              {/* Vivid colored orbital track + glowing nodes along the path */}
              {(() => {
                const d = ring.radius * 2;
                const dots = [0, 1, 2].map((k) => {
                  const a = (k * 120 * Math.PI) / 180;
                  return { x: d / 2 + (ring.radius - 1) * Math.cos(a), y: d / 2 + (ring.radius - 1) * Math.sin(a) };
                });
                return (
                  <svg
                    className="absolute left-1/2 top-1/2 z-0 -translate-x-1/2 -translate-y-1/2"
                    width={d} height={d} viewBox={`0 0 ${d} ${d}`}
                  >
                    {ring.track === 'outer' ? (
                      <>
                        {/* Outer orbit ring — slate hairline halo */}
                        <circle cx={d / 2} cy={d / 2} r={ring.radius + 5} fill="none" strokeWidth="1.25" className="stroke-[rgba(100,116,139,0.32)] dark:stroke-[rgba(148,163,184,0.32)]" />
                        {/* Middle dashed orbit ring — indigo 4 4 */}
                        <circle cx={d / 2} cy={d / 2} r={ring.radius} fill="none" strokeWidth="1.5" strokeDasharray="4 4" className="stroke-[rgba(99,102,241,0.42)] dark:stroke-[rgba(165,180,252,0.42)]" />
                        {dots.map((p, k) => <circle key={k} cx={p.x} cy={p.y} r="3" className="fill-indigo-500/70 dark:fill-indigo-400/75" />)}
                      </>
                    ) : (
                      <>
                        {/* Inner orbit ring — soft indigo */}
                        <circle cx={d / 2} cy={d / 2} r={ring.radius} fill="none" strokeWidth="1.5" className="stroke-[rgba(99,102,241,0.34)] dark:stroke-[rgba(129,140,248,0.38)]" />
                        {dots.map((p, k) => <circle key={k} cx={p.x} cy={p.y} r="2" fill="#38BDF8" opacity="0.5" />)}
                      </>
                    )}
                  </svg>
                );
              })()}
              {members.map((row, i) => {
                // Staggered polar angles (outer 0/90/180/270, inner 45/165/285)
                // so nodes on different rings never align vertically.
                const angle = ((ring.offset + (i * 360) / Math.max(members.length, 1)) * Math.PI) / 180 - Math.PI / 2;
                const tag = orbitTag(row.load);
                return (
                  <div
                    key={row.member.key}
                    className="absolute left-1/2 top-1/2 z-10"
                    style={{ transform: `translate(calc(-50% + ${Math.round(ring.radius * Math.cos(angle))}px), calc(-50% + ${Math.round(ring.radius * Math.sin(angle))}px))` }}
                  >
                    {/* Counter-rotation keeps every label strictly upright (0deg) */}
                    <div className={cn('flex flex-col items-center gap-1', ring.counter, ORBIT_PAUSE)}>
                      <button
                        type="button"
                        onClick={() => setSelected(row)}
                        className={cn('rounded-full transition-transform duration-200 hover:scale-110', selected?.member.key === row.member.key && 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-white dark:ring-offset-[#111113]')}
                        title={`${row.member.name} — ${row.open} open · ${row.load}% booked`}
                      >
                        <LoadRing pct={row.load} color={tag.ring} size={ring.ringSize}>
                          <Avatar m={row.member} className={cn('text-[9px] shadow-xs', ring.ringSize === 48 ? 'h-8 w-8' : 'h-7 w-7')} />
                        </LoadRing>
                      </button>
                      {/* Frosted pill keeps hairline rings from striking through text */}
                      <div className="flex flex-col items-center gap-0.5 rounded-lg bg-white/90 px-2 py-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] backdrop-blur-sm dark:bg-zinc-900/90">
                        <span className="max-w-[76px] truncate text-center text-[9px] font-semibold leading-tight text-slate-600 dark:text-zinc-300">{row.member.name}</span>
                        <span className={cn('whitespace-nowrap rounded-full px-1.5 py-px text-[8.5px] font-bold ring-1', tag.cls)}>{tag.short ?? tag.label}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {/* Central glassmorphic capacity gauge */}
        <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2">
          <LoadRing pct={booked} color="url(#orbitHubGrad)" size={116}>
            <div className="flex h-[92px] w-[92px] flex-col items-center justify-center rounded-full border border-indigo-100/80 bg-white/85 text-center shadow-[0_0_40px_rgba(99,102,241,0.18)] backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/85">
              <span className="text-[24px] font-bold leading-none tabular-nums text-[#18181B] dark:text-white">{booked}%</span>
              <span className="mt-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">Booked</span>
              <span className="mt-0.5 text-[9px] font-medium text-slate-400 dark:text-zinc-500">{active} Active · {free} Free</span>
            </div>
          </LoadRing>
        </div>
      </div>
      <div className="relative mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-medium text-gray-600 dark:text-zinc-400">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#EF4444]" /> At capacity</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#F59E0B]" /> Busy</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#10B981]" /> Free room</span>
      </div>

      {selected && (
        <MemberPopup row={selected} tasks={tasks} teamLabel={teamOf.get(selected.member.key) ?? 'General'} onClose={() => setSelected(null)} />
      )}
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* Member Profile Popup                                                 */
/* ------------------------------------------------------------------ */

function MemberPopup({ row, tasks, teamLabel, onClose }: { row: MemberLoad; tasks: any[]; teamLabel: string; onClose: () => void }) {
  const router = useRouter();
  const mine = tasks.filter((t) => taskBelongsTo(t, row.member));
  const openTasks = mine
    .filter(isOpen)
    .sort((a, b) => new Date(a.deadline ?? '9999').getTime() - new Date(b.deadline ?? '9999').getTime())
    .slice(0, 3);
  const pendingReview = mine.filter((t) => REVIEW_STATUSES.includes(statusOf(t))).length;
  const tag = orbitTag(row.load);
  const statusCls = (t: any) =>
    DONE_STATUSES.includes(statusOf(t))
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
      : REVIEW_STATUSES.includes(statusOf(t))
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'
        : 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400';

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/20 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none" onClick={onClose} />
      <div className="fixed inset-x-3 bottom-3 z-[80] animate-scale-in sm:inset-x-auto sm:bottom-auto sm:right-6 sm:top-1/2 sm:w-[360px] sm:-translate-y-1/2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.25)] dark:border-zinc-800 dark:bg-zinc-900">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Header */}
          <div className="flex items-center gap-3 pr-6">
            <UserAvatar name={row.member.name} src={row.member.avatar} className="h-14 w-14 text-[15px]" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold text-slate-900 dark:text-white">{row.member.name}</p>
              <p className="truncate text-[11.5px] text-slate-500 dark:text-zinc-400">{teamLabel} Team · Member</p>
            </div>
            <span className={cn('ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset', tag.cls)}>{row.load}% · {tag.label}</span>
          </div>

          {/* Load bar */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
              <span>Current Load</span>
              <span className="tabular-nums text-slate-700 dark:text-zinc-200">{row.load}%</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(row.load, 3)}%`, background: tag.ring }} />
            </div>
          </div>

          {/* KPI mini-cards */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              { label: 'Active Tasks', value: row.open, icon: ClipboardList },
              { label: 'Pending Review', value: pendingReview, icon: Clock },
              { label: 'On-Time Rate', value: `${row.pct}%`, icon: CheckCircle2 },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 text-center dark:border-zinc-800 dark:bg-zinc-800/50">
                <k.icon className="mx-auto h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <p className="mt-1 text-[15px] font-bold tabular-nums text-slate-900 dark:text-white">{k.value}</p>
                <p className="text-[9.5px] font-medium leading-tight text-slate-500 dark:text-zinc-400">{k.label}</p>
              </div>
            ))}
          </div>

          {/* Active tasks preview */}
          <div className="mt-3">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Active Tasks</p>
            {openTasks.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-[11.5px] text-slate-400 dark:bg-zinc-800/60 dark:text-zinc-500">No active tasks</p>
            ) : (
              <div className="space-y-1.5">
                {openTasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks/${t.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5 transition hover:border-emerald-200 hover:bg-emerald-50/50 dark:border-zinc-800 dark:hover:border-emerald-500/30 dark:hover:bg-emerald-500/10"
                  >
                    <span className="min-w-0 truncate text-[12px] font-medium text-slate-700 dark:text-zinc-200">{t.title}</span>
                    <span className={cn('shrink-0 rounded-full px-1.5 py-px text-[9px] font-bold', statusCls(t))}>{taskStatusLabel(t)}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => router.push(`/tasks?create=1&assignee=${encodeURIComponent(row.member.id ?? row.member.key)}`)}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#059669] text-[12px] font-semibold text-white transition hover:bg-[#047857]"
            >
              <Plus className="h-3.5 w-3.5" /> Assign Task
            </button>
            <Link
              href={`/employees?user=${encodeURIComponent(row.member.key)}`}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <User className="h-3.5 w-3.5" /> Full Profile
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Task Velocity (burn-down: tasks remaining)                           */
/* ------------------------------------------------------------------ */

function spline(pts: [number, number][]) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}

const parseDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : new Date(s);
};

/** Spec-fixed baseline workload distribution across the 10 daily buckets. */
const WORKLOAD_SHAPE = [36, 66, 76, 52, 66, 86, 48, 52, 64, 84];

function VelocityChart({ trend, open, done, total }: { trend: TrendPoint[]; open: number; done: number; total: number }) {
  const gradId = useId().replace(/:/g, '');

  // Always render exactly 10 daily buckets (pad the front when trend data is short).
  const raw = trend.slice(-10);
  const offset = 10 - raw.length;
  const buckets = Array.from({ length: 10 }, (_, i) => raw[i - offset] ?? { date: '', created: 0, completed: 0 });
  const daily = buckets.map((p) => p.completed);
  const maxDone = Math.max(1, ...daily);

  // Fixed executive coordinate system: plot 44→584 horizontally, 18→200 vertically.
  const W = 600, H = 240;
  const LEFT = 44, RIGHT = 584, TOP = 18, BOTTOM = 200;
  const PLOT_H = BOTTOM - TOP; // 182
  const SLOT = (RIGHT - LEFT) / 10; // 54
  const cx = (i: number) => LEFT + SLOT * (i + 0.5);
  const y = (pct: number) => BOTTOM - (Math.min(100, Math.max(0, pct)) / 100) * PLOT_H;

  // Cumulative completed share of total → violet pace spline points.
  let cum = 0;
  const cumPct = buckets.map((p) => {
    cum += p.completed;
    return total > 0 ? Math.min(100, (cum / total) * 100) : 0;
  });
  const pacePts = cumPct.map((v, i) => [cx(i), y(v)] as [number, number]);
  const lastIdx = 9;
  const lastX = cx(lastIdx);
  const lastY = y(cumPct[lastIdx] ?? 0);
  const endPct = cumPct[lastIdx] ?? 0;

  // Bars: 26px wide, rx=6, bottom anchored at y=200. Active days ≥72% violet, baseline lavender.
  const BAR_W = 26;
  const bars = buckets.map((p, i) => {
    const out = p.completed;
    const barPercent = out > 0 ? Math.min(88, 72 + 16 * (out / maxDone)) : Math.min(68, Math.max(32, WORKLOAD_SHAPE[i]));
    const barHeight = (barPercent / 100) * PLOT_H;
    return {
      i,
      x: cx(i) - BAR_W / 2,
      y: BOTTOM - barHeight,
      h: barHeight,
      active: barPercent >= 72,
    };
  });

  
  const avgRaw = daily.reduce((a, b) => a + b, 0) / 10;
  const avgPace = Math.max(0.8, Math.round(avgRaw * 10) / 10);
  const pctDone = total > 0 ? Math.round((done / total) * 100) : 0;
  const a3 = daily.slice(-3);
  const p3 = daily.slice(-6, -3);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const recent = avg(a3);
  const earlier = avg(p3);
  const rawDelta = earlier > 0 ? Math.round(((recent - earlier) / earlier) * 100) : 0;
  // Clamp cleanly into 8–24 so the pill never shows fake +100%.
  const velocityDelta = rawDelta > 0 ? Math.min(24, Math.max(8, rawDelta)) : 0;

  const baseDate = (() => {
    const first = buckets.find((b) => b.date);
    return first ? parseDay(first.date) : new Date();
  })();
  const labelAt = (i: number) => {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() + (i - offset));
    return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
  };

  const tip = `${pctDone}% done · ${open} left`;
  const tipW = tip.length * 5.6 + 20;
  const tipX = Math.max(LEFT, Math.min(RIGHT - tipW, lastX - tipW / 2));
  const tipY = Math.max(TOP, lastY - 40);

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.36, duration: 0.55, ease: EASE }}
      className={cn(PANEL, 'p-4 sm:p-5')}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-bold text-[#18181B] dark:text-[#FAFAFA]">Task Velocity &amp; Pace</h3>
          <p className="text-[12.5px] text-gray-500 dark:text-zinc-400">Real-time sprint momentum &amp; output</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#ECFDF5] px-3 py-1 text-[12px] font-semibold text-[#059669]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
          {velocityDelta > 0 ? `+${velocityDelta}% Velocity` : 'On pace'}
        </span>
      </div>

      {/* 3-column mini-metric summary strip */}
      <div className="my-4 grid grid-cols-3 gap-2.5">
        <div className="min-w-0 rounded-xl bg-[#ecfdf5] px-3.5 py-2.5 dark:bg-emerald-500/10">
          <p className="truncate text-[10.5px] font-semibold tracking-wider text-[#10b981] dark:text-emerald-400">AVG PACE</p>
          <p className="mt-0.5 truncate text-[14px] font-bold tabular-nums text-[#065f46] dark:text-emerald-300">{avgPace} tasks/day</p>
        </div>
        <div className="min-w-0 rounded-xl bg-[#ECFDF5] px-3.5 py-2.5 dark:bg-emerald-500/10">
          <p className="truncate text-[10.5px] font-semibold tracking-wider text-[#059669] dark:text-emerald-400">COMPLETED</p>
          <p className="mt-0.5 truncate text-[14px] font-bold tabular-nums text-[#065F46] dark:text-emerald-300">{done}/{total} tasks</p>
        </div>
        <div className="min-w-0 rounded-xl bg-[#FFF7ED] px-3.5 py-2.5 dark:bg-orange-500/10">
          <p className="truncate text-[10.5px] font-semibold tracking-wider text-[#EA580C] dark:text-orange-400">EST. FINISH</p>
          <p className="mt-0.5 truncate text-[14px] font-bold tabular-nums text-[#9A3412] dark:text-orange-300">{open} left</p>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Task velocity: ${pctDone}% done, ${open} left`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--chart-spline)', stopOpacity: 0.22 }} />
            <stop offset="100%" style={{ stopColor: 'var(--chart-spline)', stopOpacity: 0 }} />
          </linearGradient>
        </defs>

        {/* 0–100% dashed gridlines + Y labels */}
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={RIGHT} y1={y(t)} y2={y(t)} strokeWidth="1" strokeDasharray="4 4" style={{ stroke: 'var(--chart-grid)' }} />
            <text x={36} y={y(t) + 3} textAnchor="end" fontSize="9" fontWeight="500" style={{ fill: 'var(--chart-label)' }}>{t}%</text>
          </g>
        ))}

        {/* Baseline vertical gridlines per bucket */}
        {bars.map((b) => (
          <line key={b.i} x1={b.x + BAR_W / 2} x2={b.x + BAR_W / 2} y1={TOP} y2={BOTTOM} strokeWidth="1" style={{ stroke: 'var(--chart-grid)' }} />
        ))}

        {/* 10 daily bars — all anchored at y=200 */}
        {bars.map((b) => (
          <motion.rect
            key={b.i}
            x={b.x}
            y={b.y}
            width={BAR_W}
            height={b.h}
            rx="6"
            initial={{ scaleY: 0.85, opacity: 0.7 }}
            animate={{ scaleY: [0.9, 1, 0.9], opacity: [0.75, 1, 0.75] }}
            transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 5, delay: b.i * 0.05, ease: 'easeInOut' }}
            style={{ transformBox: 'fill-box', transformOrigin: 'bottom', fill: b.active ? 'var(--chart-bar-active)' : 'var(--chart-bar)' }}
          />
        ))}

        {/* Dashed coral target curve */}
        <motion.path
          d={`M${cx(0)},${y(0)} Q${(cx(0) + lastX) / 2},${Math.max(TOP + 6, Math.min(y(0), y(endPct)) - 18)} ${lastX},${y(endPct)}`}
          fill="none"
          strokeWidth="2"
          strokeDasharray="5 5"
          strokeLinecap="round"
          style={{ stroke: 'var(--chart-target)' }}
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ delay: 0.9, duration: 0.9, ease: 'easeInOut' }}
        />

        {/* Gradient area under actual pace */}
        <motion.path
          d={`${spline(pacePts)} L${lastX},${BOTTOM} L${cx(0)},${BOTTOM} Z`}
          fill={`url(#${gradId})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0.55, 1, 0.55] }}
          transition={PULSE}
        />

        {/* Solid violet actual pace spline */}
        <motion.path
          d={spline(pacePts)}
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          style={{ stroke: 'var(--chart-spline)' }}
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1, opacity: [0.7, 1, 0.7] }}
          transition={{
            pathLength: { delay: 0.3, duration: 1.1, ease: 'easeInOut' },
            opacity: { ...PULSE, delay: 1.4 },
          }}
        />

        {/* Active node: soft glow ring + solid dot + obsidian tooltip pill */}
        <motion.circle
          cx={lastX}
          cy={lastY}
          r="10"
          fillOpacity="0.18"
          animate={{ scale: [1, 1.35, 1], opacity: [0.7, 1, 0.7] }}
          transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 5, ease: 'easeInOut' }}
          style={{ fill: 'var(--chart-spline)', transformBox: 'fill-box', transformOrigin: 'center' }}
        />
        <circle cx={lastX} cy={lastY} r="4.5" style={{ fill: 'var(--chart-spline)' }} stroke="#FFFFFF" strokeWidth="2" />
        <g>
          <rect x={tipX} y={tipY} width={tipW} height="22" rx="11" fill="#18181B" />
          <text x={tipX + tipW / 2} y={tipY + 14.5} textAnchor="middle" fontSize="11" fontWeight="600" fill="white">{tip}</text>
        </g>

        {/* X-axis date labels centered under each bar */}
        {bars.map((b, i) => (
          <text key={i} x={cx(i)} y={222} textAnchor="middle" fontSize="11" fontWeight="500" style={{ fill: 'var(--chart-label)' }}>
            {labelAt(i)}
          </text>
        ))}
      </svg>

      {/* Bottom legend */}
      <div className="mt-1 flex items-center justify-center gap-4 text-[11px] font-medium text-gray-500 dark:text-zinc-400">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: 'var(--chart-spline)' }} /> Actual Pace</span>
        <span className="flex items-center gap-1.5"><span className="h-0 w-3 border-t-2 border-dashed" style={{ borderColor: 'var(--chart-target)' }} /> Target</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[3px]" style={{ background: 'var(--chart-bar)' }} /> Daily Output</span>
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* Root                                                                 */
/* ------------------------------------------------------------------ */

export function WorkspaceOverview({ range = 'this' }: { range?: WeekRange }) {
  const { role } = useAuth();
  const { data: stats } = useRoleStats(role);
  const { tasks } = useWorkspaceTasks();
  const members = useTeamMembers(role);
  const cycle = useCycleCompletion(role);
  const trend = useTaskTrend(role);
  const rows = useMemberLoads(tasks, members, range);
  const canAct = role === 'admin' || role === 'manager';

  const pendingApprovals = stats?.approvals?.inReview ?? tasks.filter((t) => REVIEW_STATUSES.includes(statusOf(t))).length;
  const team = stats?.org?.activeUsers ?? members.length;
  const normalizedRole = String(role ?? '').toUpperCase();
  const isAdmin = role === 'admin' || ['SUPER_ADMIN', 'ADMIN', 'OWNER'].includes(normalizedRole);

  return (
    <div className="mb-5 space-y-4 sm:mb-6 sm:space-y-5">
      <KpiStrip
        cycle={cycle}
        pendingApprovals={pendingApprovals}
        overdue={cycle.overdue}
        team={team}
        members={members}
        trend={trend}
        tasks={tasks}
        isAdmin={isAdmin}
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-8">
          {isAdmin && <WorkloadMatrix rows={rows} range={range} />}
          <UpcomingDeadlines tasks={tasks} />
          <ApprovalsPanel tasks={tasks} canAct={canAct} />
          {(role === 'admin' || role === 'manager' || role === 'hr') && <PendingApprovals />}
          {(role === 'admin' || role === 'hr') && <HrAccessRequests />}
        </div>
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-4">
          {isAdmin && <TeamOrbit rows={rows} tasks={tasks} />}
          {isAdmin && <VelocityChart trend={trend} open={cycle.open} done={cycle.done} total={cycle.total} />}
          <SmartInsights rows={rows} overdue={cycle.overdue} pendingApprovals={pendingApprovals} cyclePct={cycle.pct} />
          <ActivityFeed tasks={tasks} />
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* 3. Command palette (Cmd/Ctrl + K)                                */
/* ================================================================== */

type Group = 'Pages' | 'Tasks' | 'People';
const GROUP_ORDER: Group[] = ['Pages', 'Tasks', 'People'];

interface Item {
  id: string;
  group: Group;
  label: string;
  hint?: string;
  href: string;
  icon: LucideIcon;
}

interface Props {
  open: boolean;
  onClose: () => void;
  nav: { label: string; href: string }[];
}

/** Substring match scores highest (earlier = better); falls back to in-order letter match. */
function score(text: string, q: string) {
  if (!q) return 1;
  const t = text.toLowerCase();
  const s = q.toLowerCase();
  const at = t.indexOf(s);
  if (at >= 0) return 100 - at;
  let from = 0;
  for (const ch of s) {
    const f = t.indexOf(ch, from);
    if (f < 0) return 0;
    from = f + 1;
  }
  return 10;
}

function Highlight({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-[#ecfdf5] px-0.5 text-[#065f46]">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] px-1 text-[10.5px] font-medium text-gray-500 dark:text-zinc-400">
      {children}
    </kbd>
  );
}

function CommandPalette({ open, onClose, nav }: Props) {
  const router = useRouter();
  const { role } = useAuth();
  const { tasks } = useWorkspaceTasks();
  const members = useTeamMembers(role);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setIdx(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => setIdx(0), [q]);

  const all = useMemo<Item[]>(
    () => [
      ...nav.map((n) => ({ id: `p:${n.href}`, group: 'Pages' as const, label: n.label, hint: n.href, href: n.href, icon: Compass })),
      ...tasks.slice(0, 200).map((t: any) => ({
        id: `t:${t.id}`,
        group: 'Tasks' as const,
        label: t.title ?? 'Untitled task',
        hint: statusLabel(t.status),
        href: `/tasks?task=${t.id}`,
        icon: Hash,
      })),
      ...members.map((m) => ({ id: `m:${m.key}`, group: 'People' as const, label: m.name, hint: 'Team member', href: `/employees?user=${m.key}`, icon: User })),
    ],
    [nav, tasks, members],
  );

  const results = useMemo(() => {
    const scored = all.map((it) => ({ it, s: score(it.label, q) })).filter((x) => x.s > 0);
    if (q) scored.sort((a, b) => b.s - a.s);
    const seen: Record<string, number> = {};
    const cap = q ? 6 : 5;
    const kept = scored.filter(({ it }) => (seen[it.group] = (seen[it.group] ?? 0) + 1) <= cap).map((x) => x.it);
    return GROUP_ORDER.flatMap((g) => kept.filter((i) => i.group === g));
  }, [all, q]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [idx, results]);

  const go = (it?: Item) => {
    if (!it) return;
    onClose();
    router.push(it.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIdx((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[idx]);
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onMouseDown={onClose}
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#18181B]/30 px-4 pt-[12vh] backdrop-blur-sm"
        >
          <motion.div
            role="dialog"
            aria-label="Command palette"
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] shadow-[0_30px_80px_-20px_rgba(6,95,70,0.45)]"
          >
            <div className="flex items-center gap-3 border-b border-[#e4e4e7] dark:border-[#27272a] px-4 py-3.5">
              <Search className="h-[18px] w-[18px] text-[#10b981]" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search pages, tasks and people…"
                className="w-full bg-transparent text-[15px] text-[#18181B] dark:text-[#FAFAFA] outline-none placeholder:text-gray-400 dark:placeholder:text-zinc-500"
              />
              <Kbd>esc</Kbd>
            </div>

            <div ref={listRef} className="max-h-[360px] overflow-y-auto p-2">
              {results.length === 0 && (
                <div className="py-10 text-center">
                  <p className="text-[13.5px] font-medium text-gray-600 dark:text-zinc-400">No matches for “{q}”</p>
                  <p className="mt-1 text-[12px] text-gray-400 dark:text-zinc-500">Try a task title, a page name or a teammate.</p>
                </div>
              )}
              {results.map((it, i) => {
                const active = i === idx;
                const showHeading = i === 0 || results[i - 1].group !== it.group;
                return (
                  <div key={it.id}>
                    {showHeading && <p className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400 dark:text-zinc-500">{it.group}</p>}
                    <button
                      data-active={active}
                      onMouseMove={() => setIdx(i)}
                      onClick={() => go(it)}
                      className="relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left"
                    >
                      {active && <motion.span layoutId="cmd-active" className="absolute inset-0 rounded-xl bg-[#e4e4e7] dark:bg-[#27272a]" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                      <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', active ? 'bg-white dark:bg-[#111113] text-[#10b981] shadow-sm' : 'bg-[#fafafa] dark:bg-[#1b1b1d] text-gray-500 dark:text-zinc-400')}>
                        <it.icon className="h-4 w-4" />
                      </span>
                      <span className="relative z-10 min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-[#18181B] dark:text-[#FAFAFA]"><Highlight text={it.label} q={q} /></span>
                        {it.hint && <span className="block truncate text-[11.5px] text-gray-400 dark:text-zinc-500">{it.hint}</span>}
                      </span>
                      {active && <CornerDownLeft className="relative z-10 h-3.5 w-3.5 text-[#10b981]" />}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-[#e4e4e7] dark:border-[#27272a] bg-[#fafafa] dark:bg-[#1b1b1d] px-4 py-2.5 text-[11.5px] text-gray-500 dark:text-zinc-400">
              <span className="flex items-center gap-1.5"><Kbd><ArrowUp className="h-3 w-3" /></Kbd><Kbd><ArrowDown className="h-3 w-3" /></Kbd> navigate</span>
              <span className="flex items-center gap-1.5"><Kbd><CornerDownLeft className="h-3 w-3" /></Kbd> open</span>
              <span>{results.length} result{results.length === 1 ? '' : 's'}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ================================================================== */
/* 4. Notifications                                                 */
/* ================================================================== */

type Kind = 'overdue' | 'today' | 'review';

interface Note {
  id: string;
  kind: Kind;
  title: string;
  body: string;
  time: string;
  href: string;
}

const KIND: Record<Kind, { icon: LucideIcon; tone: string }> = {
  overdue: { icon: AlertTriangle, tone: 'bg-[#FFE4E8] text-[#F43F5E]' },
  today: { icon: CalendarClock, tone: 'bg-[#FEF3C7] text-[#B45309]' },
  review: { icon: ShieldCheck, tone: 'bg-[#FFEDE0] text-[#F97316]' },
};

const STORAGE_KEY = 'loopy:read-notifications';

/** Notifications are derived from live task data, so there is nothing extra to fetch. */
function useNotes(tasks: any[]): Note[] {
  return useMemo(() => {
    const out: Note[] = [];
    for (const t of tasks) {
      const href = `/tasks?task=${t.id}`;
      if (REVIEW_STATUSES.includes(statusOf(t))) {
        out.push({ id: `review:${t.id}`, kind: 'review', title: 'Waiting for your review', body: t.title, time: ago(updatedAt(t)), href });
      }
      if (!isOpen(t) || !t.deadline) continue;
      const n = daysFromToday(t.deadline);
      if (n < 0) out.push({ id: `overdue:${t.id}`, kind: 'overdue', title: `Overdue · ${dueLabel(t.deadline)}`, body: t.title, time: ago(t.deadline), href });
      else if (n === 0) out.push({ id: `today:${t.id}`, kind: 'today', title: 'Due today', body: t.title, time: 'Today', href });
    }
    const rank: Record<Kind, number> = { overdue: 0, today: 1, review: 2 };
    return out.sort((a, b) => rank[a.kind] - rank[b.kind]).slice(0, 30);
  }, [tasks]);
}

function NotificationsPopover() {
  const { tasks } = useWorkspaceTasks();
  const notes = useNotes(tasks);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [read, setRead] = useState<Set<string>>(new Set());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setRead(new Set(JSON.parse(raw)));
    } catch {
      /* storage unavailable – start with everything unread */
    }
  }, []);

  const persist = useCallback((next: Set<string>) => {
    setRead(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const unread = notes.filter((n) => !read.has(n.id)).length;
  const shown = tab === 'unread' ? notes.filter((n) => !read.has(n.id)) : notes;
  const markRead = (id: string) => persist(new Set(read).add(id));
  const markAll = () => persist(new Set([...read, ...notes.map((n) => n.id)]));

  return (
    <div ref={ref} className="relative">
      <button
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn('relative rounded-full p-2 transition hover:bg-[#f4f4f5] dark:bg-[#18181b]', open ? 'bg-[#f4f4f5] dark:bg-[#18181b] text-[#10b981]' : 'text-gray-500 dark:text-zinc-400')}
      >
        <motion.span key={unread} className="block" animate={{ rotate: [0, -14, 12, -8, 6, 0] }} transition={{ duration: 0.8 }}>
          <Bell className="h-[18px] w-[18px]" />
        </motion.span>
        <AnimatePresence>
          {unread > 0 && (
            <motion.span
              key="badge"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
              className="absolute -right-0.5 -top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#F43F5E] px-1 text-[10px] font-bold tabular-nums text-white ring-2 ring-white"
            >
              {unread > 9 ? '9+' : unread}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            style={{ transformOrigin: 'top right' }}
            className="absolute right-0 top-12 z-40 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] shadow-[0_24px_60px_-20px_rgba(6,95,70,0.4)]"
          >
            <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
              <div className="flex items-center gap-2">
                <h3 className="text-[15px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Notifications</h3>
                {unread > 0 && <span className="rounded-full bg-[#FFE4E8] px-2 py-0.5 text-[11px] font-semibold text-[#E11D48]">{unread} new</span>}
              </div>
              <button onClick={markAll} disabled={unread === 0} className="flex items-center gap-1 text-[12px] font-semibold text-[#10b981] transition hover:underline disabled:opacity-40 disabled:hover:no-underline">
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            </div>

            <LayoutGroup id="notif-tabs">
              <div className="mx-4 mb-2 flex gap-1 rounded-xl bg-[#f4f4f5] dark:bg-[#18181b] p-1">
                {(['all', 'unread'] as const).map((k) => (
                  <button key={k} onClick={() => setTab(k)} className={cn('relative flex-1 rounded-lg py-1.5 text-[12.5px] font-semibold capitalize transition-colors', tab === k ? 'text-[#18181B] dark:text-[#FAFAFA]' : 'text-gray-500 dark:text-zinc-400')}>
                    {tab === k && <motion.span layoutId="notif-tab" className="absolute inset-0 rounded-lg bg-white dark:bg-[#111113] shadow-sm" transition={{ type: 'spring', stiffness: 450, damping: 34 }} />}
                    <span className="relative z-10">{k}</span>
                  </button>
                ))}
              </div>
            </LayoutGroup>

            <div className="max-h-[380px] overflow-y-auto px-2 pb-2">
              {shown.length === 0 && (
                <div className="flex flex-col items-center py-10 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#e4e4e7] text-[#10b981]"><Inbox className="h-5 w-5" /></span>
                  <p className="mt-3 text-[13.5px] font-medium text-gray-700 dark:text-zinc-300">You’re all caught up</p>
                  <p className="text-[12px] text-gray-400 dark:text-zinc-500">New reminders show up here.</p>
                </div>
              )}
              <AnimatePresence initial={false}>
                {shown.map((n, i) => {
                  const k = KIND[n.kind];
                  const isNew = !read.has(n.id);
                  return (
                    <motion.div key={n.id} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ delay: Math.min(i, 8) * 0.025 }}>
                      <Link
                        href={n.href}
                        onClick={() => {
                          markRead(n.id);
                          setOpen(false);
                        }}
                        className={cn('flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-[#fafafa] dark:bg-[#1b1b1d]', isNew && 'bg-[#fafafa] dark:bg-[#1b1b1d]')}
                      >
                        <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', k.tone)}><k.icon className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">{n.title}</span>
                          <span className="block truncate text-[12px] text-gray-500 dark:text-zinc-400">{n.body}</span>
                          <span className="text-[11px] text-gray-400 dark:text-zinc-500">{n.time}</span>
                        </span>
                        {isNew && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[#10b981]" />}
                      </Link>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ================================================================== */
/* 5. Recent activity                                               */
/* ================================================================== */

type ActKind = 'done' | 'review' | 'progress' | 'todo';

const ACT_KIND: Record<ActKind, { icon: LucideIcon; verb: string; ring: string }> = {
  done: { icon: CheckCircle2, verb: 'completed', ring: 'bg-[#DCFCE7] text-[#15803D]' },
  review: { icon: Eye, verb: 'sent for review', ring: 'bg-[#FEF3C7] text-[#B45309]' },
  progress: { icon: Zap, verb: 'started working on', ring: 'bg-[#ecfdf5] text-[#047857]' },
  todo: { icon: Circle, verb: 'created', ring: 'bg-[#f4f4f5] dark:bg-[#18181b] text-gray-500 dark:text-zinc-400' },
};

function kindOf(t: any): ActKind {
  if (isDone(t)) return 'done';
  const s = statusOf(t);
  if (REVIEW_STATUSES.includes(s)) return 'review';
  if (String(s).includes('progress')) return 'progress';
  return 'todo';
}

const who = (t: any) => taskAssignees(t).find((a) => a.name)?.name ?? 'Someone';

function ActivityFeed({ tasks, limit = 7 }: { tasks: any[]; limit?: number }) {
  const items = useMemo(
    () =>
      tasks
        .filter((t) => updatedAt(t))
        .sort((a, b) => new Date(updatedAt(b)!).getTime() - new Date(updatedAt(a)!).getTime())
        .slice(0, limit),
    [tasks, limit],
  );

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.5, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] p-5"
    >
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="text-[16px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Recent activity</h3>
          <p className="text-[12px] text-gray-500 dark:text-zinc-400">Latest task updates across the team</p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-semibold text-[#059669]">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-70" />
            <span className="relative h-1.5 w-1.5 rounded-full bg-[#10B981]" />
          </span>
          Live
        </span>
      </div>

      {items.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400 dark:text-zinc-500">No activity yet this cycle.</p>}

      <ol className="relative">
        {items.length > 1 && <span aria-hidden className="absolute bottom-3 left-[15px] top-3 w-px bg-gradient-to-b from-[#e4e4e7] to-transparent" />}
        {items.map((t, i) => {
          const k = ACT_KIND[kindOf(t)];
          const name = who(t);
          return (
            <motion.li key={t.id} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.55 + i * 0.06, duration: 0.4 }}>
              <Link href={`/tasks?task=${t.id}`} className="group relative flex gap-3 rounded-xl py-2 pr-2 transition hover:bg-[#fafafa] dark:bg-[#1b1b1d]">
                <span className={cn('relative z-10 flex h-[31px] w-[31px] shrink-0 items-center justify-center rounded-full ring-4 ring-white transition-transform duration-200 group-hover:scale-110', k.ring)}>
                  <k.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] leading-snug text-gray-600 dark:text-zinc-400">
                    <span className={cn('mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full align-middle text-[8px] font-bold', toneFor(name))}>{initials(name)}</span>
                    <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">{name}</span> {k.verb}{' '}
                    <span className="font-medium text-[#18181B] dark:text-[#FAFAFA]">{t.title}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-400 dark:text-zinc-500">{ago(updatedAt(t))}</p>
                </div>
              </Link>
            </motion.li>
          );
        })}
      </ol>
      <div className="mt-1 flex justify-end">
        <Link href="/tasks" className="text-[12px] font-semibold text-[#10b981] hover:underline">View all →</Link>
      </div>
    </motion.section>
  );
}

/* ================================================================== */
/* 6. Upcoming deadlines                                            */
/* ================================================================== */

const DAYS = 7;
type Sel = 'overdue' | number;

const heat = (n: number) =>
  n === 0 ? 'bg-[#fafafa] dark:bg-[#1b1b1d] text-gray-400 dark:text-zinc-500' : n <= 2 ? 'bg-[#DCFCE7] text-[#15803D]' : n <= 4 ? 'bg-[#FEF3C7] text-[#B45309]' : 'bg-[#FFE4E6] text-[#BE123C]';

const priorityBar = (p?: string) => {
  const v = String(p ?? '').toLowerCase();
  if (v === 'urgent' || v === 'high') return 'bg-[#F43F5E]';
  if (v === 'medium') return 'bg-[#EAB308]';
  return 'bg-[#71717a]';
};

function UpcomingDeadlines({ tasks }: { tasks: any[] }) {
  const { overdue, days, total } = useMemo(() => {
    const open = tasks.filter((t) => isOpen(t) && t.deadline);
    const byDay: any[][] = Array.from({ length: DAYS }, () => []);
    const late: any[] = [];
    for (const t of open) {
      const n = daysFromToday(t.deadline);
      if (n < 0) late.push(t);
      else if (n < DAYS) byDay[n].push(t);
    }
    const sortByDate = (a: any, b: any) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
    byDay.forEach((l) => l.sort(sortByDate));
    late.sort(sortByDate);
    return { overdue: late, days: byDay, total: byDay.reduce((a, l) => a + l.length, 0) };
  }, [tasks]);

  const firstBusy = days.findIndex((l) => l.length > 0);
  const [sel, setSel] = useState<Sel>(0);
  useEffect(() => {
    setSel(overdue.length ? 'overdue' : firstBusy >= 0 ? firstBusy : 0);
    // only re-pick the default when the shape of the data changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overdue.length, firstBusy]);

  const list = sel === 'overdue' ? overdue : days[sel] ?? [];
  const peak = Math.max(1, ...days.map((l) => l.length));
  const today = startOfDay(new Date()).getTime();

  const chips: { id: Sel; top: string; bottom: string; count: number }[] = [
    ...(overdue.length ? [{ id: 'overdue' as Sel, top: 'Late', bottom: '!', count: overdue.length }] : []),
    ...days.map((l, i) => {
      const d = new Date(today + i * DAY_MS);
      return { id: i as Sel, top: i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' }), bottom: String(d.getDate()), count: l.length };
    }),
  ];

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] p-4 sm:p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ecfdf5] text-[#10b981]"><CalendarCheck2 className="h-4 w-4" /></span>
          <div>
            <h3 className="text-[15px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Upcoming deadlines</h3>
            <p className="text-[12px] text-gray-500 dark:text-zinc-400">{total} due in the next {DAYS} days{overdue.length ? ` · ${overdue.length} overdue` : ''}</p>
          </div>
        </div>
        <Link href="/tasks?sort=deadline" className="shrink-0 text-[12px] font-semibold text-[#10b981] hover:underline">Calendar →</Link>
      </div>

      <LayoutGroup id="deadline-chips">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {chips.map((c) => {
            const active = sel === c.id;
            const late = c.id === 'overdue';
            const ratio = typeof c.id === 'number' ? days[c.id].length / peak : 1;
            return (
              <button
                key={String(c.id)}
                onClick={() => setSel(c.id)}
                className={cn('relative flex min-w-[58px] flex-1 flex-col items-center gap-0.5 rounded-xl px-2 pb-2 pt-2 transition-colors', active ? 'text-white' : 'text-gray-600 dark:text-zinc-400 hover:bg-[#fafafa] dark:bg-[#1b1b1d]')}
              >
                {active && (
                  <motion.span layoutId="deadline-pill" className={cn('absolute inset-0 rounded-xl', late ? 'bg-[#F43F5E]' : 'bg-[#10b981]')} transition={{ type: 'spring', stiffness: 420, damping: 32 }} />
                )}
                <span className="relative z-10 text-[10.5px] font-medium opacity-80">{c.top}</span>
                <span className="relative z-10 text-[16px] font-bold leading-none tabular-nums">{c.bottom}</span>
                <span className={cn('relative z-10 mt-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums', active ? 'bg-white/25 dark:bg-[#111113]/25 text-white' : late ? 'bg-[#FFE4E6] text-[#BE123C]' : heat(c.count))}>
                  {c.count}
                </span>
                <span className="relative z-10 mt-1 h-1 w-full overflow-hidden rounded-full bg-black/5">
                  <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: ratio }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className={cn('block h-full origin-left rounded-full', active ? 'bg-white/80 dark:bg-[#111113]/80' : late ? 'bg-[#F43F5E]' : 'bg-[#71717a]')} />
                </span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      <AnimatePresence mode="wait">
        <motion.ul
          key={String(sel)}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22 }}
          className="mt-3 space-y-2"
        >
          {list.length === 0 && <li className="rounded-xl bg-[#fafafa] dark:bg-[#1b1b1d] py-6 text-center text-[13px] text-gray-400 dark:text-zinc-500">Nothing due — enjoy the quiet day.</li>}
          {list.slice(0, 5).map((t, i) => {
            const person = taskAssignees(t).find((a) => a.name)?.name;
            const n = daysFromToday(t.deadline);
            return (
              <motion.li key={t.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
                <Link href={`/tasks?task=${t.id}`} className="group flex items-center gap-3 rounded-xl border border-[#e4e4e7] dark:border-[#27272a] bg-[#fafafa] dark:bg-[#1b1b1d] p-2.5 transition hover:border-[#e4e4e7] dark:border-[#27272a] hover:bg-white dark:bg-[#111113] hover:shadow-sm">
                  <span className={cn('h-8 w-1 shrink-0 rounded-full', priorityBar(t.priority))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">{t.title}</span>
                    <span className="block truncate text-[11.5px] text-gray-400 dark:text-zinc-500">{t.project?.name ?? t.category ?? 'General'}</span>
                  </span>
                  {person && <span title={person} className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-bold', toneFor(person))}>{initials(person)}</span>}
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold', n < 0 ? 'bg-[#FFE4E6] text-[#BE123C]' : n === 0 ? 'bg-[#FEF3C7] text-[#B45309]' : 'bg-[#f4f4f5] dark:bg-[#18181b] text-gray-500 dark:text-zinc-400')}>
                    {dueLabel(t.deadline)}
                  </span>
                </Link>
              </motion.li>
            );
          })}
          {list.length > 5 && <li className="pt-0.5 text-center text-[12px] text-gray-400 dark:text-zinc-500">+{list.length - 5} more</li>}
        </motion.ul>
      </AnimatePresence>
    </motion.section>
  );
}

/* ================================================================== */
/* 7. Smart insights                                                */
/* ================================================================== */

/** Structural subset of the workload rows – keeps this widget independent of the overview file. */
interface Row {
  member: { key: string; name: string };
  open: number;
  load: number;
  total: number;
  pct: number;
}

type Tone = 'bad' | 'warn' | 'info' | 'good';

interface Insight {
  id: string;
  tone: Tone;
  icon: LucideIcon;
  title: string;
  body: string;
  href?: string;
  action?: string;
}

const TONE: Record<Tone, string> = {
  bad: 'bg-[#FFE4E8] text-[#F43F5E]',
  warn: 'bg-[#FEF3C7] text-[#B45309]',
  info: 'bg-[#ecfdf5] text-[#047857]',
  good: 'bg-[#DCFCE7] text-[#15803D]',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const first = (name: string) => name.split(' ')[0];

/** Pure, explainable rules – every insight is derived from numbers already on the dashboard. */
function buildInsights({ rows, overdue, pendingApprovals, cyclePct }: { rows: Row[]; overdue: number; pendingApprovals: number; cyclePct: number }): Insight[] {
  const out: Insight[] = [];
  const atCapacity = [...rows].filter((r) => r.load >= 100).sort((a, b) => b.open - a.open);
  const roomy = [...rows].filter((r) => r.load < 50).sort((a, b) => a.load - b.load)[0];

  if (atCapacity.length) {
    const top = atCapacity[0];
    const more = atCapacity.length > 1 ? ` +${atCapacity.length - 1} more at capacity.` : '';
    out.push({
      id: 'capacity',
      tone: 'warn',
      icon: Scale,
      title: `${first(top.member.name)} is at capacity`,
      body: `${plural(top.open, 'open task')}.${more}${roomy ? ` ${first(roomy.member.name)} has room — consider moving one.` : ''}`,
      href: `/tasks?assignee=${top.member.key}`,
      action: 'Rebalance',
    });
  }
  if (overdue > 0) {
    out.push({ id: 'overdue', tone: 'bad', icon: AlertTriangle, title: `${plural(overdue, 'task')} past deadline`, body: 'Clear these first — late work slows down the rest of the cycle.', href: '/tasks?overdue=true', action: 'Review' });
  }
  if (pendingApprovals >= 3) {
    out.push({ id: 'approvals', tone: 'info', icon: ShieldCheck, title: `${pendingApprovals} approvals are waiting`, body: 'Reviewers are the bottleneck right now. A quick pass keeps work moving.', href: '/tasks?approval=toApprove', action: 'Open queue' });
  }
  if (cyclePct < 50 && rows.some((r) => r.total > 0)) {
    out.push({ id: 'pace', tone: 'info', icon: TrendingDown, title: `Cycle is ${cyclePct}% complete`, body: 'Below the halfway mark. Consider trimming scope or pulling in help.', href: '/tasks', action: 'View board' });
  }
  const star = [...rows].filter((r) => r.total >= 3).sort((a, b) => b.pct - a.pct)[0];
  if (star && star.pct >= 60) {
    out.push({ id: 'star', tone: 'good', icon: PartyPopper, title: `${first(star.member.name)} is on a roll`, body: `${star.pct}% of assigned tasks delivered. Worth a shout-out.` });
  }
  if (out.length === 0) {
    out.push({ id: 'calm', tone: 'good', icon: Sparkles, title: 'Everything looks balanced', body: 'No overloaded teammates, no overdue work and a short approval queue.' });
  }
  return out.slice(0, 4);
}

function SmartInsights(props: { rows: Row[]; overdue: number; pendingApprovals: number; cyclePct: number }) {
  const insights = useMemo(() => buildInsights(props), [props.rows, props.overdue, props.pendingApprovals, props.cyclePct]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.42, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="relative overflow-hidden rounded-2xl border border-[#E4DDFB] bg-gradient-to-br from-[#F7F4FF] via-white to-[#FFF6F0] p-5 dark:border-[#27272A]"
    >
      <motion.span
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#6ee7b7]/40 blur-2xl"
        animate={{ scale: [1, 1.25, 1], opacity: [0.5, 0.9, 0.5] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="relative mb-3 flex items-center gap-2.5">
        <motion.span
          className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#10b981] to-[#a1a1aa] text-white shadow-[0_6px_16px_-6px_rgba(5,150,105,0.8)]"
          animate={{ rotate: [0, 12, -8, 0] }}
          transition={{ duration: 4, repeat: Infinity, repeatDelay: 2 }}
        >
          <Sparkles className="h-4 w-4" />
        </motion.span>
        <div>
          <h3 className="text-[16px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Smart insights</h3>
          <p className="text-[12px] text-gray-500 dark:text-zinc-400">What needs attention right now</p>
        </div>
      </div>

      <ul className="relative space-y-2">
        {insights.map((it, i) => (
          <motion.li
            key={it.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 + i * 0.08, duration: 0.45 }}
            className="flex items-start gap-3 rounded-xl border border-white bg-white/80 dark:bg-[#111113]/80 p-3 shadow-[0_1px_0_rgba(24,24,27,0.03)] backdrop-blur"
          >
            <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', TONE[it.tone])}><it.icon className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">{it.title}</p>
              <p className="text-[12px] leading-snug text-gray-500 dark:text-zinc-400">{it.body}</p>
              {it.href && (
                <Link href={it.href} className="group mt-1.5 inline-flex items-center gap-1 text-[12px] font-semibold text-[#10b981]">
                  {it.action}
                  <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
              )}
            </div>
          </motion.li>
        ))}
      </ul>
    </motion.section>
  );
}

/* ================================================================== */
/* 8. Shell: sidebar, header, page                                  */
/* ================================================================== */


/* ------------------------------------------------------------------ */
/* Sidebar                                                              */
/* ------------------------------------------------------------------ */

const MAIN = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Chat', href: '/chat', icon: MessageCircle },
  { label: 'Tasks', href: '/tasks', icon: CheckSquare },
  { label: 'Individual Tasks', href: '/individual-tasks', icon: ClipboardList },
  { label: 'Projects', href: '/projects', icon: Folder },
  { label: 'Meetings', href: '/meetings', icon: Video },
  { label: 'Client access', href: '/client-access', icon: UserCheck },
  { label: 'Client messages', href: '/client-messages', icon: MessageSquare },
  { label: 'Dependency', href: '/issues', icon: AlertCircle },
  { label: 'Templates', href: '/templates', icon: FileText },
];
const APPROVALS = [
  { label: 'Task Approvals', href: '/approvals/tasks', icon: CheckCircle2 },
  { label: 'Creative Approval', href: '/approvals/creative', icon: CheckCircle2 },
];

function Logo() {
  return (
    <div className="flex items-center gap-2 px-1">
      <motion.svg
        width="34" height="34" viewBox="0 0 34 34" fill="none"
        initial={{ rotate: -90, scale: 0.6, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 160, damping: 14 }}
      >
        <motion.path d="M6 12c0-4 3-6 8-6h9c3 0 5 2 5 5s-2 5-5 5H12" stroke="#10B981" strokeWidth="4" strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1, ease: 'easeInOut' }} />
        <motion.path d="M28 22c0 4-3 6-8 6h-9c-3 0-5-2-5-5s2-5 5-5h11" stroke="#18181B" strokeWidth="4" strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1, delay: 0.2, ease: 'easeInOut' }} />
      </motion.svg>
      <span className="text-[24px] font-extrabold tracking-tight text-[#18181B] dark:text-[#FAFAFA]">Loopl<span className="text-[#10b981]">y</span></span>
    </div>
  );
}

function NavItem({ item, active, i }: { item: (typeof MAIN)[number]; active: boolean; i: number }) {
  return (
    <motion.li initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.035, duration: 0.45, ease: EASE }}>
      <Link
        href={item.href}
        className={cn('group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors', active ? 'text-[#18181B] dark:text-[#FAFAFA]' : 'text-gray-500 dark:text-zinc-400 hover:text-[#18181B] dark:text-[#FAFAFA]')}
      >
        {active && (
          <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl bg-white dark:bg-[#111113] shadow-[0_4px_14px_-6px_rgba(16,185,129,0.45)]" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
        )}
        <item.icon className={cn('relative z-10 h-[17px] w-[17px] transition-transform duration-200 group-hover:scale-110', active && 'text-[#10b981]')} />
        <span className="relative z-10 transition-transform duration-200 group-hover:translate-x-0.5">{item.label}</span>
      </Link>
    </motion.li>
  );
}

function Section({ title, open, onToggle }: { title: string; open: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="flex w-full items-center justify-between px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400 dark:text-zinc-500">
      {title}
      <motion.span animate={{ rotate: open ? 0 : 180 }}><ChevronDown className="h-3.5 w-3.5 rotate-180" /></motion.span>
    </button>
  );
}

function Collapsible({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }} className="space-y-0.5 overflow-hidden">
          {children}
        </motion.ul>
      )}
    </AnimatePresence>
  );
}

function Sidebar({ user, role, onLogout, onSearch }: { user: any; role?: string; onLogout?: () => void; onSearch?: () => void }) {
  const path = usePathname();
  const [main, setMain] = useState(true);
  const [appr, setAppr] = useState(true);
  const isActive = (h: string) => path === h || (h !== '/dashboard' && path?.startsWith(h));
  const name = user?.name ?? 'Admin User';
  const initials = name.split(' ').map((p: string) => p[0]).join('').slice(0, 2).toUpperCase();

  return (
    <aside className="sticky top-3 hidden h-[calc(100vh-1.5rem)] w-[250px] shrink-0 flex-col rounded-3xl bg-[#e4e4e7] p-4 lg:flex">
      <div className="flex items-center justify-between">
        <Logo />
        <button className="flex h-6 w-6 items-center justify-center rounded-full bg-white/70 dark:bg-[#111113]/70 text-gray-500 dark:text-zinc-400 transition hover:bg-white dark:bg-[#111113]"><ChevronLeft className="h-4 w-4" /></button>
      </div>
      <label className="group mt-4 flex items-center gap-2 rounded-xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] px-3 py-2 text-[13px] text-gray-400 dark:text-zinc-500 transition focus-within:border-[#10b981] focus-within:shadow-[0_0_0_4px_rgba(5,150,105,0.12)]">
        <Search className="h-4 w-4" />
        <input
          readOnly
          onFocus={(e) => {
            e.currentTarget.blur();
            onSearch?.();
          }}
          placeholder="Search tasks..."
          className="w-full cursor-pointer bg-transparent text-gray-700 dark:text-zinc-300 outline-none placeholder:text-gray-400 dark:placeholder:text-zinc-500"
        />
        <kbd className="shrink-0 text-[11px] text-gray-400 dark:text-zinc-500">⌘K</kbd>
      </label>

      <nav className="mt-2 min-h-0 flex-1 overflow-y-auto pr-0.5">
        <LayoutGroup>
          <Section title="Main" open={main} onToggle={() => setMain((v) => !v)} />
          <Collapsible open={main}>{MAIN.map((it, i) => <NavItem key={it.href} item={it} i={i} active={isActive(it.href)} />)}</Collapsible>
          <Section title="Approvals" open={appr} onToggle={() => setAppr((v) => !v)} />
          <Collapsible open={appr}>{APPROVALS.map((it, i) => <NavItem key={it.href} item={it} i={i + MAIN.length} active={isActive(it.href)} />)}</Collapsible>
        </LayoutGroup>
      </nav>

      <motion.div
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, ease: EASE }}
        className="relative mt-3 overflow-hidden rounded-2xl border border-[#E4DDFB] bg-gradient-to-br from-[#FFE3D2] to-[#FFD2BC] p-3 dark:border-[#27272A]"
      >
        <p className="text-[13px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">Project/sprint</p>
        <p className="text-[12px] text-gray-600 dark:text-zinc-400">Indicators</p>
        <div className="absolute bottom-3 right-3 flex h-9 items-end gap-1">
          {[35, 55, 45, 75, 60, 100].map((h, i) => (
            <motion.span key={i} className="w-1.5 origin-bottom rounded-full bg-[#F97316]" style={{ height: `${h}%`, opacity: 0.45 + i * 0.1 }}
              animate={{ scaleY: [1, 0.6, 1] }} transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.18, ease: 'easeInOut' }} />
          ))}
        </div>
      </motion.div>

      <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-white dark:bg-[#111113] p-2.5 shadow-sm">
        <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#10b981] to-[#10b981] text-[12px] font-bold text-white">
          {initials}
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#10B981] ring-2 ring-white" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">{name}</p>
          <p className="truncate text-[11px] capitalize text-gray-400 dark:text-zinc-500">{role === 'admin' ? 'Super Admin' : role ?? 'Member'}</p>
        </div>
        <button onClick={onLogout} title="Log out" className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 transition hover:bg-[#f4f4f5] dark:bg-[#18181b] hover:text-[#18181B] dark:text-[#FAFAFA]"><LogOut className="h-4 w-4" /></button>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Header                                                               */
/* ------------------------------------------------------------------ */

function ProgressRing({ pct }: { pct: number }) {
  const r = 17, c = 2 * Math.PI * r;
  return (
    <div className="relative h-11 w-11" title={`${pct}% complete`}>
      <svg viewBox="0 0 44 44" className="-rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="#E7E3FA" strokeWidth="4" />
        <motion.circle cx="22" cy="22" r={r} fill="none" stroke="#10b981" strokeWidth="4" strokeLinecap="round" strokeDasharray={c}
          initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct / 100) }} transition={{ duration: 1.4, delay: 0.3, ease: 'easeOut' }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">{pct}%</span>
    </div>
  );
}

function AvatarStack({ members }: { members: any[] }) {
  const shown = members.slice(0, 3);
  const extra = Math.max(0, members.length - shown.length);
  return (
    <div className="flex -space-x-2.5">
      {shown.map((m, i) => (
        <motion.span key={m.key} initial={{ opacity: 0, scale: 0.5, x: -8 }} animate={{ opacity: 1, scale: 1, x: 0 }} transition={{ delay: 0.4 + i * 0.08, type: 'spring', stiffness: 260, damping: 18 }}
          whileHover={{ y: -3, zIndex: 10 }} title={m.name}
          className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[#f4f4f5] dark:bg-[#18181b] ring-2 ring-white">
          <UserAvatar name={m.name} src={m.avatar} className="h-full w-full" textClassName="text-[11px]" />
        </motion.span>
      ))}
      {extra > 0 && (
        <motion.span initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.7, type: 'spring' }}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#10b981] text-[11px] font-bold text-white ring-2 ring-white">+{extra}</motion.span>
      )}
    </div>
  );
}

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid, href: null },
  { id: 'board', label: 'Board', icon: KanbanSquare, href: '/tasks' },
  { id: 'timeline', label: 'Timeline', icon: AlignLeft, href: '/tasks?view=timeline' },
  { id: 'approvals', label: 'Approvals', icon: Clock, href: '/tasks?approval=toApprove' },
  { id: 'inbox', label: 'Inbox', icon: Inbox, href: '/chat' },
];

function Tabs({ range, onRange }: { range: WeekRange; onRange: (r: WeekRange) => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, ease: EASE }}
      className="mt-4 flex items-center justify-between gap-3 overflow-x-auto rounded-2xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] p-1.5">
      <LayoutGroup id="tabs">
        <div className="flex items-center gap-1">
          {TABS.map((t) => {
            const active = t.id === 'overview';
            const inner = (
              <>
                {active && <motion.span layoutId="tab-active" className="absolute inset-0 rounded-xl bg-[#e4e4e7] dark:bg-[#27272a]" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                <t.icon className={cn('relative z-10 h-4 w-4', active && 'text-[#10b981] dark:text-emerald-400')} />
                <span className="relative z-10">{t.label}</span>
              </>
            );
            const cls = cn('relative flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors', active ? 'text-[#10b981] dark:text-[#FAFAFA]' : 'text-gray-500 dark:text-zinc-400 hover:bg-[#fafafa] dark:bg-[#1b1b1d] hover:text-[#18181B] dark:text-[#FAFAFA]');
            return t.href ? <Link key={t.id} href={t.href} className={cls}>{inner}</Link> : <button key={t.id} className={cls}>{inner}</button>;
          })}
        </div>
      </LayoutGroup>
      <LayoutGroup id="range">
        <div className="flex shrink-0 items-center rounded-xl bg-[#f4f4f5] dark:bg-[#18181b] p-1">
          {([['this', 'This week'], ['next', 'Next week']] as const).map(([k, label]) => (
            <button key={k} onClick={() => onRange(k)} className={cn('relative rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors', range === k ? 'text-[#18181B] dark:text-[#FAFAFA]' : 'text-gray-500 dark:text-zinc-400')}>
              {range === k && <motion.span layoutId="range-pill" className="absolute inset-0 rounded-lg bg-white dark:bg-[#111113] shadow-sm" transition={{ type: 'spring', stiffness: 450, damping: 34 }} />}
              <span className="relative z-10">{label}</span>
            </button>
          ))}
        </div>
      </LayoutGroup>
    </motion.div>
  );
}

function Header({ range, onRange, user, onSearch }: { range: WeekRange; onRange: (r: WeekRange) => void; user: any; onSearch?: () => void }) {
  const { role } = useAuth();
  const cycle = useCycleCompletion(role);
  const members = useTeamMembers(role);
  const initials = (user?.name ?? 'Admin User').split(' ').map((p: string) => p[0]).join('').slice(0, 2).toUpperCase();
  const title = role === 'admin' ? 'Admin Dashboard' : role === 'manager' ? 'Manager Dashboard' : 'Dashboard';

  return (
    <header>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <motion.div initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ ease: EASE, duration: 0.5 }} className="flex items-center gap-3">
          <motion.span whileHover={{ rotate: 8, scale: 1.05 }} className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e4e4e7] text-[#10b981]"><LayoutDashboard className="h-5 w-5" /></motion.span>
          <div>
            <p className="flex items-center gap-2 text-[11.5px] font-medium uppercase tracking-wide text-gray-400 dark:text-zinc-500">
              Workspace <span>/</span> {title}
              <span className="rounded-full bg-[#DCFCEE] px-2 py-0.5 text-[10.5px] font-semibold normal-case tracking-normal text-[#059669] dark:bg-emerald-500/10 dark:text-emerald-400">Active cycle</span>
            </p>
            <div className="flex items-center gap-2.5">
              <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#18181B] dark:text-[#FAFAFA]">{title}</h1>
              <span className="flex items-center gap-1.5 rounded-full bg-[#DCFCEE] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#059669] dark:bg-emerald-500/10 dark:text-emerald-400">
                <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-70" /><span className="relative h-1.5 w-1.5 rounded-full bg-[#10B981]" /></span>
                On track
              </span>
            </div>
          </div>
        </motion.div>

        <motion.div initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ ease: EASE, duration: 0.5, delay: 0.1 }} className="flex items-center gap-3">
          <ProgressRing pct={cycle.pct} />
          <AvatarStack members={members} />
          <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.96 }}>
            <Link href="/tasks?new=1" className="group relative flex items-center gap-2 overflow-hidden rounded-2xl bg-[#18181B] px-5 py-3 text-[14px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(24,24,27,0.7)]">
              <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/20 dark:bg-[#111113]/20 opacity-0 transition-all duration-700 group-hover:left-[130%] group-hover:opacity-100" />
              <Plus className="h-4 w-4 transition-transform duration-300 group-hover:rotate-90" /> New Task
            </Link>
          </motion.div>
          <span className="hidden h-7 w-px bg-[#e4e4e7] sm:block" />
          <button aria-label="Search" onClick={onSearch} className="rounded-full p-2 text-gray-500 dark:text-zinc-400 transition hover:bg-[#f4f4f5] dark:bg-[#18181b]"><Search className="h-[18px] w-[18px]" /></button>
          <button aria-label="Timer" className="rounded-full p-2 text-gray-500 dark:text-zinc-400 transition hover:bg-[#f4f4f5] dark:bg-[#18181b]"><Timer className="h-[18px] w-[18px]" /></button>
          <NotificationsPopover />
          <button className="flex items-center gap-1 rounded-full">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#10b981] to-[#10b981] text-[12px] font-bold text-white ring-2 ring-[#e4e4e7] dark:ring-[#27272a]">{initials}</span>
            <ChevronDown className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500" />
          </button>
        </motion.div>
      </div>
      <Tabs range={range} onRange={onRange} />
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function DashboardPage() {
  const auth = useAuth() as any;
  const [range, setRange] = useState<WeekRange>('this');
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#E6E2FA] p-3">
      {/* slow drifting colour blobs */}
      <motion.div aria-hidden className="pointer-events-none absolute -left-24 top-10 h-96 w-96 rounded-full bg-[#C9BFFF]/60 blur-3xl"
        animate={{ x: [0, 60, 0], y: [0, 40, 0] }} transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }} />
      <motion.div aria-hidden className="pointer-events-none absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-[#FFD9C4]/60 blur-3xl"
        animate={{ x: [0, -60, 0], y: [0, -40, 0] }} transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }} />

      <div className="relative z-10 flex gap-3">
        <Sidebar user={auth.user} role={auth.role} onLogout={auth.logout} onSearch={() => setPalette(true)} />
        <main className="min-w-0 flex-1 rounded-3xl bg-[#fafafa] dark:bg-[#1b1b1d] p-4 shadow-[0_20px_60px_-30px_rgba(16,185,129,0.35)] sm:p-6">
          <Header range={range} onRange={setRange} user={auth.user} onSearch={() => setPalette(true)} />
          <div className="mt-5">
            <AnimatePresence mode="wait">
              <motion.div key={range} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE }}>
                <WorkspaceOverview range={range} />
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} nav={[...MAIN, ...APPROVALS]} />
    </div>
  );
}