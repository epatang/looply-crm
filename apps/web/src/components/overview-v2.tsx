'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { TrendPoint } from '@/lib/hooks/dashboard';
import {
  REVIEW_STATUSES,
  isDone,
  isOpen,
  statusOf,
  taskAssignees,
  taskBelongsTo,
  useCycleCompletion,
  useRoleStats,
  useTaskTrend,
  useTeamMembers,
  useWorkspaceTasks,
  type TeamMember,
} from '@/lib/hooks/workspace';
import { cn } from '@/lib/utils';
import { CharacterAvatar } from '@/components/ui/character-avatar';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { ShieldCheck, Users, AlertTriangle } from 'lucide-react';
import { PendingApprovals } from '@/components/pending-approvals';
import { HrAccessRequests } from '@/components/hr-access-requests';
import type { WeekRange } from '@/components/layout/workspace-header';

/* ------------------------------------------------------------------ */
/* Shared bits                                                          */
/* ------------------------------------------------------------------ */

const PANEL = 'rounded-2xl border border-[#ECEAF4] bg-white';

/** Open tasks a member can carry before they're "at capacity". */
const CAPACITY = 6;

const STATUS_LABEL: Record<string, string> = {
  todo: 'To do',
  pending: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  changes_requested: 'Changes',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  completed: 'Done',
  done: 'Done',
  cancelled: 'Cancelled',
};
const statusLabel = (s?: string) => STATUS_LABEL[(s ?? '').toLowerCase()] ?? (s ?? '—');

function assigneeName(t: any) {
  return taskAssignees(t).find((a) => a.name)?.name ?? 'Unassigned';
}

function Avatar({ m, className }: { m: Pick<TeamMember, 'name' | 'avatar' | 'gender'>; className?: string }) {
  return (
    <span
      title={m.name}
      className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F3F1FA] ring-2 ring-white', className)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {m.avatar ? <img src={m.avatar} alt="" className="h-full w-full object-cover" /> : <CharacterAvatar name={m.name} gender={m.gender} />}
    </span>
  );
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
  { key: 'projects', label: 'Projects', color: '#F97316' },
  { key: 'review', label: 'In Review', color: '#3B82F6' },
  { key: 'meetings', label: 'Meetings', color: '#EAB308' },
  { key: 'design', label: 'Design', color: '#8B5CF6' },
  { key: 'done', label: 'Done', color: '#10B981' },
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
        const buckets = { projects: 0, review: 0, meetings: 0, design: 0, done } as Record<BucketKey, number>;
        for (const t of open) buckets[bucketOf(t)] += 1;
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

const HERO_BARS = [26, 34, 42, 50, 60, 70, 82, 94];

function KpiStrip({
  cycle,
  pendingApprovals,
  overdue,
  team,
  members,
}: {
  cycle: ReturnType<typeof useCycleCompletion>;
  pendingApprovals: number;
  overdue: number;
  team: number;
  members: TeamMember[];
}) {
  const cards = [
    {
      label: 'Pending Approvals',
      sub: 'Awaiting review',
      value: pendingApprovals,
      icon: ShieldCheck,
      badge: 'bg-[#FFF3EB] text-[#F97316]',
      border: 'border-[#F5C6A5]',
      href: '/tasks?approval=toApprove',
      colors: ['#FDBA74', '#FB923C', '#F97316'],
      avatars: false,
    },
    {
      label: 'Overdue Tasks',
      sub: 'Past their deadline',
      value: overdue,
      icon: AlertTriangle,
      badge: 'bg-[#FEF2F2] text-[#EF4444]',
      border: 'border-[#F4B8C4]',
      href: '/tasks?overdue=true',
      colors: ['#FDA4AF', '#FB7185', '#F43F5E'],
      avatars: false,
    },
    {
      label: 'Team Members',
      sub: 'Active team',
      value: team,
      icon: Users,
      badge: 'bg-[#ECFDF5] text-[#10B981]',
      border: 'border-[#AEE3CE]',
      href: '/employees',
      colors: ['#6EE7B7', '#34D399', '#10B981'],
      avatars: true,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#5B4DF5] via-[#6D5DF6] to-[#8475F8] p-5 text-white transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/75">Cycle completion</p>
        <p className="mt-2 text-[34px] font-bold leading-none tabular-nums">
          <AnimatedNumber value={cycle.pct} duration={0.6} />%
        </p>
        <div className="relative z-10 mt-4 flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium tabular-nums">{cycle.pct}% of capacity</span>
          <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium tabular-nums">{cycle.done}/{cycle.total} tasks done</span>
        </div>
        <div aria-hidden className="absolute bottom-5 right-5 top-5 flex items-end gap-1.5">
          {HERO_BARS.map((h, i) => (
            <motion.span
              key={i}
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ delay: 0.1 + i * 0.05, type: 'spring', stiffness: 220, damping: 22 }}
              className={cn('w-1.5 origin-bottom rounded-full sm:w-2', (i + 1) / HERO_BARS.length <= cycle.pct / 100 ? 'bg-white/60' : 'bg-white/25')}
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
          transition={{ delay: 0.06 * (i + 1), duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        >
          <Link
            href={c.href}
            className={cn('relative block h-full overflow-hidden rounded-2xl border bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98]', c.border)}
          >
            <MicroBars colors={c.colors} heights={[45, 70, 55, 85, 60, 100]} className="absolute right-5 top-5 h-8" />
            <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', c.badge)}>
              <c.icon className="h-5 w-5" />
            </span>
            <p className="mt-4 text-[28px] font-bold leading-none tabular-nums text-[#18181B]">
              <AnimatedNumber value={c.value} duration={0.6} />
            </p>
            <p className="mt-1.5 text-[13px] font-medium text-gray-600">{c.label}</p>
            <p className="text-[11.5px] text-gray-400">{c.sub}</p>
            <div className="absolute bottom-5 right-5">
              {c.avatars ? (
                <div className="flex -space-x-1.5">
                  {members.slice(0, 4).map((m) => (
                    <Avatar key={m.key} m={m} className="h-6 w-6 text-[8px]" />
                  ))}
                </div>
              ) : (
                <MicroBars colors={c.colors} heights={[30, 45, 60, 78, 100]} className="h-5" />
              )}
            </div>
          </Link>
        </motion.div>
      ))}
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
  if (open > 0) return { label: 'Focus', dot: 'bg-[#8B5CF6]', text: 'text-[#7C3AED]' };
  return { label: 'Available', dot: 'bg-[#10B981]', text: 'text-[#059669]' };
}

function DayDots({ days }: { days: number[] }) {
  return (
    <div className="flex items-center gap-1">
      {DAY_LETTERS.map((d, i) => (
        <span
          key={i}
          title={`${days[i]} due`}
          className={cn('flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-bold', dayDot(days[i]))}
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
      <p className="whitespace-nowrap text-[12.5px] font-semibold tabular-nums text-[#18181B]">{row.done}/{row.total} tasks</p>
      <p className="text-[11px] font-medium tabular-nums text-gray-400">{row.pct}%</p>
    </div>
  );
}

function LoadBar({ row, scale }: { row: MemberLoad; scale: number }) {
  const active = BUCKETS.filter((b) => row.buckets[b.key] > 0).map((b) => ({
    key: b.key,
    color: b.color,
    weight: (row.buckets[b.key] / scale) * 100,
    title: `${b.label}: ${row.buckets[b.key]}`,
  }));
  return (
    <div className="relative h-3.5">
      <div className="flex h-full gap-1 overflow-hidden rounded-full bg-[#F3F2F8]">
        {active.map((s, i) => (
          <motion.span
            key={s.key}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1], delay: i * 0.05 }}
            title={s.title}
            className="h-full min-w-[6px] origin-left rounded-full"
            style={{ flex: `${s.weight} 1 0%`, background: s.color }}
          />
        ))}
      </div>
      {row.total > 0 && (
        <span
          title={`${row.pct}% delivered`}
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#18181B] ring-2 ring-white"
          style={{ left: `clamp(8px, ${row.pct}%, calc(100% - 8px))` }}
        />
      )}
    </div>
  );
}

function WorkloadMatrix({ rows, range }: { rows: MemberLoad[]; range: WeekRange }) {
  const scale = Math.max(CAPACITY, ...rows.map((r) => r.total));
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.24, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className={cn(PANEL, 'p-4 sm:p-5')}
    >
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-[15px] font-semibold text-[#18181B]">Team Workload &amp; Delivery</h3>
          <p className="text-[12px] text-gray-400">Open work by type · {range === 'next' ? 'next week' : 'this week'} deadlines</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {BUCKETS.map((b) => (
            <span key={b.key} className="flex items-center gap-1.5 text-[11px] font-medium text-gray-500">
              <span className="h-2 w-2 rounded-full" style={{ background: b.color }} /> {b.label}
            </span>
          ))}
        </div>
      </div>

      <div className="hidden border-b border-[#F1EFF8] pb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-gray-400 sm:grid sm:grid-cols-12 sm:gap-3">
        <span className="col-span-3">Member</span>
        <span className="col-span-2">Deadlines</span>
        <span className="col-span-5">Load · delivery</span>
        <span className="col-span-2 text-right">Ratio</span>
      </div>

      {rows.length === 0 && <p className="py-8 text-center text-[13px] text-gray-400">No team members or assigned tasks yet.</p>}

      <ul className="divide-y divide-[#F1EFF8]">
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
                <Avatar m={row.member} className="h-9 w-9 text-[11px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-[#18181B]">{row.member.name}</p>
                  <p className={cn('flex items-center gap-1 text-[10.5px] font-medium', state.text)}>
                    <span className={cn('h-1.5 w-1.5 rounded-full', state.dot)} /> {state.label}
                  </p>
                </div>
                {/* Mobile: days + ratio stay on the identity line */}
                <div className="flex shrink-0 items-center gap-2.5 sm:hidden">
                  <DayDots days={row.days} />
                  <Ratio row={row} />
                </div>
              </div>
              <div className="hidden sm:col-span-2 sm:block">
                <DayDots days={row.days} />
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
        <Link href="/tasks" className="text-[12px] font-semibold text-[#6D5DF6] hover:underline">View board →</Link>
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
            <h3 className="text-[15px] font-semibold text-[#18181B]">Pending Approvals</h3>
            <p className="text-[12px] text-gray-400">Tasks awaiting review</p>
          </div>
        </div>
        <Link href="/tasks?approval=toApprove" className="shrink-0 text-[12px] font-semibold text-[#6D5DF6] hover:underline">Queue →</Link>
      </div>
      {pending.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400">Nothing waiting for approval.</p>}
      <ul className="space-y-2.5">
        {pending.map((t) => (
          <li key={t.id} className="flex flex-col gap-3 rounded-xl border border-[#F1EFF8] bg-[#FBFAFE] p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-[13px] font-semibold text-gray-800">{t.title}</p>
                <span className="shrink-0 rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[10.5px] font-semibold text-[#EA580C]">{statusLabel(t.status)}</span>
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-gray-400">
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
                  className="flex-1 rounded-lg border border-[#E6E2F3] bg-white px-3 py-1.5 text-[12px] font-medium text-gray-600 transition hover:border-[#F5C6A5] hover:text-[#EA580C] disabled:opacity-50 sm:flex-none"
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
  if (load >= 100) return { label: '100%', cls: 'bg-[#FFF1F2] text-[#E11D48] ring-[#FECDD3]' };
  if (load >= 50) return { label: 'Busy', cls: 'bg-[#FEFCE8] text-[#A16207] ring-[#FDE68A]' };
  return { label: 'Free', cls: 'bg-[#ECFDF5] text-[#059669] ring-[#A7F3D0]' };
}

/**
 * Each orbit is a full-size layer that spins; every avatar inside it spins the
 * opposite way at the same speed so characters and badges stay upright.
 * Hovering the card pauses both together so they never drift out of sync.
 */
const ORBITS = [
  {
    diameter: 94,
    spin: 'animate-[spin_32s_linear_infinite]',
    counter: 'animate-[spin_32s_linear_infinite_reverse]',
  },
  {
    diameter: 62,
    spin: 'animate-[spin_22s_linear_infinite_reverse]',
    counter: 'animate-[spin_22s_linear_infinite]',
  },
];
const PAUSE = 'group-hover/orbit:[animation-play-state:paused] motion-reduce:animate-none';

function TeamOrbit({ rows }: { rows: MemberLoad[] }) {
  const orbit = rows.slice(0, 6);
  const booked = rows.length ? Math.round(rows.reduce((a, r) => a + r.load, 0) / rows.length) : 0;
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="group/orbit overflow-hidden rounded-2xl border border-[#ECEAF4] bg-[radial-gradient(circle_at_50%_48%,#F5EAE2_0%,#EDE7FC_52%,#FFFFFF_100%)] p-5"
    >
      <div className="mb-3">
        <h3 className="text-[15px] font-semibold text-[#18181B]">Team Orbit</h3>
        <p className="text-[12px] text-gray-500">Capacity across active work · hover to pause</p>
      </div>
      <div className="relative mx-auto aspect-square w-full max-w-[260px]">
        <span
          aria-hidden
          className="absolute left-1/2 top-1/2 h-[34%] w-[34%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#EBE3FC]"
        />
        {ORBITS.map((o, oi) => {
          const members = orbit.filter((_, i) => i % 2 === oi);
          return (
            <div key={o.diameter} className={cn('absolute inset-0', o.spin, PAUSE)}>
              <span
                aria-hidden
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#C4B5FD]"
                style={{ width: `${o.diameter}%`, height: `${o.diameter}%` }}
              />
              {members.map((row, i) => {
                const angle = (i / members.length) * Math.PI * 2 - Math.PI / 2 + oi * (Math.PI / Math.max(members.length, 1));
                const r = o.diameter / 2;
                const tag = orbitTag(row.load);
                return (
                  <div
                    key={row.member.key}
                    className="absolute -translate-x-1/2 -translate-y-1/2"
                    style={{ left: `${50 + r * Math.cos(angle)}%`, top: `${50 + r * Math.sin(angle)}%` }}
                  >
                    <div
                      className={cn('flex flex-col items-center gap-0.5', o.counter, PAUSE)}
                      title={`${row.member.name} — ${row.open} open · ${row.load}% booked`}
                    >
                      <Avatar m={row.member} className="h-9 w-9 shadow-sm transition-transform duration-200 hover:scale-110" />
                      <span className={cn('rounded-full px-1.5 py-px text-[8.5px] font-bold ring-1', tag.cls)}>{tag.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        <div className="absolute left-1/2 top-1/2 z-10 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-[#C4B5FD] bg-gradient-to-br from-[#EDE9FE] to-[#DDD6FE] text-[#4C3FD1] shadow-xs">
          <span className="text-[22px] font-bold leading-none tabular-nums">{booked}%</span>
          <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#7C6BC4]">Booked</span>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-medium text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#F43F5E]" /> At capacity</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#EAB308]" /> Busy</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#10B981]" /> Free room</span>
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* Task Velocity                                                        */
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

function VelocityChart({ trend, open }: { trend: TrendPoint[]; open: number }) {
  const gradId = useId().replace(/:/g, '');
  const N = trend.length;
  const P = 4;
  const D = N + P;
  const W = 360, H = 200, PL = 28, PR = 12, PT = 16, PB = 24;
  const x = (i: number) => PL + (i / Math.max(1, D - 1)) * (W - PL - PR);
  const y = (v: number) => PT + (1 - v / 100) * (H - PT - PB);

  const completedInWindow = trend.reduce((a, p) => a + p.completed, 0);
  const scope = Math.max(1, open + completedInWindow);
  const actual = trend.reduce<number[]>((acc, p, i) => {
    const prev = i ? acc[i - 1] : 0;
    acc.push(Math.min(100, prev + (p.completed / scope) * 100));
    return acc;
  }, []);
  const last = actual[N - 1] ?? 0;
  const ideal = (i: number) => (i / Math.max(1, D - 1)) * 100;
  const back = Math.min(5, N - 1);
  const slope = back > 0 ? (last - actual[N - 1 - back]) / back : 0;
  const onTrack = N < 2 || last >= ideal(N - 1) * 0.75;

  const actualPts = actual.map((v, i) => [x(i), y(v)] as [number, number]);
  const projectedPts = Array.from({ length: P + 1 }, (_, k) => [x(N - 1 + k), y(Math.min(100, last + slope * k))] as [number, number]);
  const lastX = x(N - 1);
  const lastY = y(last);

  const baseDate = N ? parseDay(trend[0].date) : new Date();
  const labelAt = (i: number) => {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() + i);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };
  // Evenly spaced ticks that always include both ends — never two labels crammed together at the edge.
  const tickCount = Math.min(5, D);
  const xTicks = Array.from(new Set(Array.from({ length: tickCount }, (_, k) => Math.round((k * (D - 1)) / Math.max(1, tickCount - 1)))));

  const tip = `${Math.round(last)}% · ${open} left`;
  const tipW = tip.length * 5.6 + 18;
  const tipX = Math.max(PL, Math.min(W - PR - tipW, lastX - tipW / 2));
  const tipY = Math.max(2, lastY - 28);

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.36, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className={cn(PANEL, 'p-5')}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-[#18181B]">Task Velocity</h3>
          <p className="text-[12px] text-gray-400">Scope burned · last {N || 14} days</p>
        </div>
        <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold', onTrack ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF7ED] text-[#EA580C]')}>
          <span className="h-1.5 w-1.5 rounded-full bg-current" /> {onTrack ? 'On track' : 'Behind'}
        </span>
      </div>
      {N < 2 ? (
        <div className="flex h-[180px] items-center justify-center text-[12.5px] text-gray-400">Not enough trend data yet.</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Task velocity: ${Math.round(last)}% of scope completed`}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6D5DF6" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#6D5DF6" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((t) => (
            <g key={t}>
              <line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="#F1EFF8" strokeWidth="1" />
              <text x={PL - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="#A8A3B8" fontWeight="500">{t}</text>
            </g>
          ))}
          <motion.path
            d={`${spline(actualPts)} L${lastX},${y(0)} L${x(0)},${y(0)} Z`}
            fill={`url(#${gradId})`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.8 }}
          />
          <line x1={x(0)} y1={y(0)} x2={x(D - 1)} y2={y(100)} stroke="#A1A1AA" strokeWidth="1.5" strokeDasharray="5 4" />
          <motion.path
            d={spline(projectedPts)}
            fill="none"
            stroke="#F97316"
            strokeWidth="2"
            strokeDasharray="1 4"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: 0.9, duration: 0.8, ease: 'easeInOut' }}
          />
          <motion.path
            d={spline(actualPts)}
            fill="none"
            stroke="#6D5DF6"
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: 0.3, duration: 1.1, ease: 'easeInOut' }}
          />
          <motion.circle
            cx={lastX}
            cy={lastY}
            r="4.5"
            fill="#6D5DF6"
            initial={{ scale: 1, opacity: 0.55 }}
            animate={{ scale: [1, 3], opacity: [0.55, 0] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          />
          <circle cx={lastX} cy={lastY} r="4.5" fill="#6D5DF6" stroke="white" strokeWidth="2" />
          <g>
            <rect x={tipX} y={tipY} width={tipW} height="18" rx="9" fill="#18181B" />
            <text x={tipX + tipW / 2} y={tipY + 12.5} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="white">{tip}</text>
          </g>
          {xTicks.map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === D - 1 ? 'end' : 'middle'} fontSize="9" fill="#A8A3B8" fontWeight="500">
              {labelAt(i)}
            </text>
          ))}
        </svg>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-gray-500">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#6D5DF6]" /> Actual</span>
        <span className="flex items-center gap-1.5"><span className="w-4 border-t-[1.5px] border-dashed border-[#A1A1AA]" /> Ideal</span>
        <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dotted border-[#F97316]" /> Projected</span>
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

  return (
    <div className="mb-5 space-y-4 sm:mb-6 sm:space-y-5">
      <KpiStrip
        cycle={cycle}
        pendingApprovals={pendingApprovals}
        overdue={cycle.overdue}
        team={team}
        members={members}
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-8">
          <WorkloadMatrix rows={rows} range={range} />
          <ApprovalsPanel tasks={tasks} canAct={canAct} />
          {(role === 'admin' || role === 'manager' || role === 'hr') && <PendingApprovals />}
          {(role === 'admin' || role === 'hr') && <HrAccessRequests />}
        </div>
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-4">
          <TeamOrbit rows={rows} />
          <VelocityChart trend={trend} open={cycle.open} />
        </div>
      </div>
    </div>
  );
}
