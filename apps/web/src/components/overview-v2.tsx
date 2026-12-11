'use client';

/**
 * Workspace overview band rendered above each role's home dashboard.
 * Clean matte-tactile studio layout: 4-card KPI strip + 65/35 operational grid
 * (Team Workload & Delivery + approval cards | Team Orbit + Task Velocity).
 */

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import {
  AlertTriangle, CheckCircle2, ClipboardList, Clock, Plus, ShieldCheck, User, Users, X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  DONE_STATUSES, REVIEW_STATUSES, isDone, isOpen, statusOf, taskAssignees, taskBelongsTo,
  useCycleCompletion, useRoleStats, useTeamMembers, useWorkspaceTasks, type TeamMember,
} from '@/lib/hooks/workspace';
import { cn } from '@/lib/utils';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { PendingApprovals } from '@/components/pending-approvals';
import { HrAccessRequests } from '@/components/hr-access-requests';
import type { WeekRange } from '@/components/layout/workspace-header';

const EASE = [0.22, 1, 0.36, 1] as const;
const DAY_MS = 86_400_000;

const startOfDay = (d: Date | string | number) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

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

/* ================================================================== */
/* Shared bits                                                          */
/* ================================================================== */

const PANEL = 'rounded-2xl border border-[#ECEAF4] bg-white dark:bg-[#111113] dark:border-[#27272a]';

/** Open tasks a member can carry before they're "at capacity". */
const CAPACITY = 6;

function assigneeName(t: any) {
  return taskAssignees(t).find((a) => a.name)?.name ?? 'Unassigned';
}

function Avatar({ m, className }: { m: Pick<TeamMember, 'name' | 'avatar' | 'gender'>; className?: string }) {
  return <PersonAvatar name={m.name} src={m.avatar} gender={m.gender} className={className} />;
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
/* KPI strip — 4 matte cards                                            */
/* ------------------------------------------------------------------ */

const HERO_EQUALIZER = [22, 34, 48, 60, 71, 82, 91, 100];

interface KpiCard {
  label: string;
  value: number;
  subtitle: string;
  href: string;
  border: string;
  icon: typeof ShieldCheck;
  iconCls: string;
  micro: string[];
  avatars?: boolean;
}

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
  const cards: KpiCard[] = [
    {
      label: 'Pending Approvals',
      value: pendingApprovals,
      subtitle: 'Awaiting review',
      href: '/tasks?approval=toApprove',
      border: 'border-[#F5C6A5]',
      icon: ShieldCheck,
      iconCls: 'bg-[#FFF3EB] text-[#F97316]',
      micro: ['#FDBA74', '#FB923C', '#F97316', '#EA580C', '#FB923C', '#FDBA74'],
    },
    {
      label: 'Overdue Tasks',
      value: overdue,
      subtitle: 'Past their deadline',
      href: '/tasks?overdue=true',
      border: 'border-[#F4B8C4]',
      icon: AlertTriangle,
      iconCls: 'bg-[#FEF2F2] text-[#EF4444]',
      micro: ['#FDA4AF', '#FB7185', '#F43F5E', '#E11D48', '#FB7185', '#FDA4AF'],
    },
    {
      label: 'Team Members',
      value: team,
      subtitle: 'Active team',
      href: '/employees',
      border: 'border-[#AEE3CE]',
      icon: Users,
      iconCls: 'bg-[#ECFDF5] text-[#10B981]',
      micro: ['#6EE7B7', '#34D399', '#10B981', '#059669', '#34D399', '#6EE7B7'],
      avatars: true,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
      {/* Card 1 — Cycle Completion hero */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: EASE }}
        className="relative min-h-[148px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#5B4DF5] via-[#6D5DF6] to-[#8475F8] p-5 text-white shadow-[0_18px_34px_-18px_rgba(109,93,246,0.55)] transition duration-200 hover:-translate-y-0.5"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/75">Cycle completion</p>
        <p className="mt-2 text-[34px] font-bold leading-none tabular-nums sm:text-[38px]">
          <AnimatedNumber value={cycle.pct} duration={0.6} />%
        </p>
        <div className="mt-3 flex max-w-[calc(100%-84px)] flex-wrap gap-1.5 sm:max-w-none">
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium tabular-nums backdrop-blur-xs">
            {cycle.pct}% of capacity
          </span>
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium tabular-nums backdrop-blur-xs">
            {cycle.done}/{cycle.total} tasks done
          </span>
        </div>
        {/* 8 ascending equalizer bars, right edge */}
        <div aria-hidden className="pointer-events-none absolute bottom-5 right-5 top-16 flex items-end gap-1">
          {HERO_EQUALIZER.map((h, i) => (
            <motion.span
              key={i}
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ delay: 0.15 + i * 0.05, type: 'spring', stiffness: 220, damping: 22 }}
              className="w-1.5 origin-bottom rounded-full bg-white/70"
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </motion.div>

      {/* Cards 2–4 */}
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
              'relative flex h-full min-h-[148px] flex-col rounded-2xl border bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md dark:bg-[#111113] dark:border-[#27272a]',
              c.border,
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', c.iconCls)}>
                <c.icon className="h-4 w-4" />
              </span>
              <MicroBars colors={c.micro} heights={[38, 62, 48, 88, 70, 100]} className="h-6" />
            </div>
            <div className="mt-4 min-w-0">
              <p className="text-[28px] font-bold leading-none tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                <AnimatedNumber value={c.value} duration={0.6} />
              </p>
              <p className="mt-1.5 text-[12.5px] font-semibold text-gray-600 dark:text-zinc-300">{c.label}</p>
              <p className="text-[11px] text-gray-400 dark:text-zinc-500">{c.subtitle}</p>
            </div>
            <div className="mt-auto flex justify-end pt-3">
              {c.avatars ? (
                <span className="flex -space-x-1.5">
                  {members.slice(0, 4).map((m) => (
                    <span key={m.key} className="block h-6 w-6 overflow-hidden rounded-full ring-2 ring-white">
                      <Avatar m={m} className="h-full w-full" />
                    </span>
                  ))}
                  {members.length > 4 && (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#18181B] text-[9px] font-bold tabular-nums text-white ring-2 ring-white">
                      +{members.length - 4}
                    </span>
                  )}
                </span>
              ) : (
                <MicroBars colors={c.micro} heights={[30, 48, 66, 82, 100]} className="h-4" />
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
const dayDot = (n: number) =>
  n === 0 ? 'bg-[#EDEAF8] text-[#5B4DF5]' : n <= 2 ? 'bg-[#FEF3C7] text-[#B45309]' : 'bg-[#FFE4E6] text-[#BE123C]';

function memberState(open: number) {
  if (open >= CAPACITY) return { label: 'Over', dot: 'bg-[#F43F5E]', text: 'text-[#E11D48]' };
  if (open >= CAPACITY / 2) return { label: 'Busy', dot: 'bg-[#EAB308]', text: 'text-[#A16207]' };
  if (open > 0) return { label: 'Focus', dot: 'bg-[#8B5CF6]', text: 'text-[#6D5DF6]' };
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
            i === todayIdx ? 'bg-[#6D5DF6] text-white' : dayDot(days[i]),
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
const EMPTY_SEGMENTS = ['#CFC9EC', '#BFB8E4', '#AEA5DB', '#9C90D2'];

function LoadBar({ row, scale }: { row: MemberLoad; scale: number }) {
  if (row.total === 0) {
    return (
      <div className="flex h-3.5 gap-1 overflow-hidden rounded-full bg-[#F3F2F8] dark:bg-[#1b1b1d]">
        {EMPTY_SEGMENTS.map((s, i) => (
          <motion.span
            key={i}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.7, ease: EASE, delay: i * 0.05 }}
            className="h-full flex-1 origin-left rounded-full opacity-40"
            style={{ background: s }}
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
      <div className="flex h-full gap-1 overflow-hidden rounded-full bg-[#F3F2F8] dark:bg-[#1b1b1d]">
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

      <div className="hidden border-b border-[#ECEAF4] dark:border-[#27272a] pb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:text-zinc-500 sm:grid sm:grid-cols-12 sm:items-center sm:gap-3">
        <span className="col-span-3">Member</span>
        <span className="col-span-2">Deadlines</span>
        <span className="col-span-5">Load · delivery</span>
        <span className="col-span-2 text-right">Ratio</span>
      </div>

      {rows.length === 0 && <p className="py-8 text-center text-[13px] text-gray-400 dark:text-zinc-500">No team members or assigned tasks yet.</p>}

      <ul className="divide-y divide-[#ECEAF4] dark:divide-[#27272a]">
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
                <Avatar m={row.member} className="h-10 w-10" />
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
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.55, ease: EASE }}
      className={cn(PANEL, 'p-4 sm:p-5')}
    >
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
        <Link href="/tasks?approval=toApprove" className="shrink-0 text-[12px] font-semibold text-[#6D5DF6] hover:underline">Queue →</Link>
      </div>
      {pending.length === 0 && <p className="py-6 text-center text-[13px] text-gray-400 dark:text-zinc-500">Nothing waiting for approval.</p>}
      <ul className="space-y-2.5">
        {pending.map((t) => (
          <li key={t.id} className="flex flex-col gap-3 rounded-xl border border-[#ECEAF4] dark:border-[#27272a] bg-[#F8F7FC] dark:bg-[#1b1b1d] p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{t.title}</p>
                <span className="shrink-0 rounded-full bg-[#FFF3EB] px-2 py-0.5 text-[10.5px] font-semibold text-[#EA580C]">{statusLabel(t.status)}</span>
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
                  className="flex-1 rounded-lg bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-[#27272A] active:scale-[0.98] disabled:opacity-50 sm:flex-none"
                >Approve</button>
                <button
                  onClick={() => act(t.id, 'changes_requested')}
                  disabled={busy !== null}
                  className="flex-1 rounded-lg border border-[#ECEAF4] dark:border-[#27272a] bg-white dark:bg-[#111113] px-3 py-1.5 text-[12px] font-medium text-gray-600 dark:text-zinc-400 transition hover:border-[#C9C2F0] hover:text-[#6D5DF6] active:scale-[0.98] disabled:opacity-50 sm:flex-none"
                >Request changes</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* Team Orbit                                                           */
/* ------------------------------------------------------------------ */

function orbitTag(load: number) {
  if (load >= 90) return { label: '100%', bar: '#EF4444', cls: 'bg-[#FFF1F2] text-[#E11D48] ring-[#FECDD3]' };
  if (load >= 60) return { label: 'Busy', bar: '#F59E0B', cls: 'bg-[#FEF3C7] text-[#A16207] ring-[#FDE68A]' };
  return { label: 'Free', bar: '#10B981', cls: 'bg-[#ECFDF5] text-[#059669] ring-[#A7F3D0]' };
}

/**
 * Dual-track orbit: outer ring clockwise 32s, inner counter-clockwise 22s.
 * Each avatar + status pill counter-rotates at matching speed so they stay
 * 100% upright. Hovering the card pauses all orbital motion.
 */
const ORBIT_RINGS = [
  { radius: 116, max: 3, offset: 0, spin: 'animate-[spin_32s_linear_infinite]', counter: 'animate-[spin_32s_linear_infinite_reverse]' },
  { radius: 72, max: 3, offset: 60, spin: 'animate-[spin_22s_linear_infinite_reverse]', counter: 'animate-[spin_22s_linear_infinite]' },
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

  const orbit = filtered.slice(0, 6);
  let cursor = 0;
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.55, ease: EASE }}
      className="group/orbit relative overflow-hidden rounded-2xl border border-[#ECEAF4] bg-[radial-gradient(circle_at_50%_48%,#F5EAE2_0%,#EDE7FC_52%,#FFFFFF_100%)] p-5 shadow-xs dark:border-[#27272a] dark:bg-none dark:bg-[#14121f]"
    >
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
                'rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition active:scale-[0.97]',
                team === t
                  ? 'bg-[#18181B] text-white shadow-xs'
                  : 'bg-white/85 text-gray-500 ring-1 ring-[#ECEAF4] hover:bg-white hover:text-gray-700 dark:bg-zinc-800/80 dark:text-zinc-300 dark:ring-zinc-700',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mx-auto h-[410px] w-full max-w-[410px]">
        {/* Static outer hairline ring */}
        <div
          aria-hidden
          className="absolute left-1/2 top-1/2 aspect-square w-[92%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#ECEAF4] dark:border-[#2c2947]"
        />
        {ORBIT_RINGS.map((ring) => {
          const members = orbit.slice(cursor, cursor + ring.max);
          cursor += members.length;
          const d = ring.radius * 2;
          return (
            <div key={ring.radius} className={cn('absolute inset-0', ring.spin, ORBIT_PAUSE)}>
              {/* Crisp thin orbital ring */}
              <div
                aria-hidden
                className={cn(
                  'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border',
                  ring.radius > 100 ? 'border-[#C4B5FD]/80' : 'border-[#C4B5FD]/60',
                )}
                style={{ width: d, height: d }}
              />
              {members.map((row, i) => {
                // Staggered polar angles so nodes on different rings never align.
                const angle = ((ring.offset + (i * 360) / Math.max(members.length, 1)) * Math.PI) / 180 - Math.PI / 2;
                const tag = orbitTag(row.load);
                return (
                  <div
                    key={row.member.key}
                    className="absolute left-1/2 top-1/2 z-10"
                    style={{ transform: `translate(calc(-50% + ${Math.round(ring.radius * Math.cos(angle))}px), calc(-50% + ${Math.round(ring.radius * Math.sin(angle))}px))` }}
                  >
                    {/* Counter-rotation keeps avatar + pill perfectly upright */}
                    <div className={cn('flex flex-col items-center gap-1', ring.counter, ORBIT_PAUSE)}>
                      <button
                        type="button"
                        onClick={() => setSelected(row)}
                        title={`${row.member.name} — ${row.open} open · ${row.load}% booked`}
                        className={cn(
                          'block rounded-full transition-transform duration-200 hover:scale-110',
                          selected?.member.key === row.member.key && 'ring-2 ring-[#6D5DF6] ring-offset-2 ring-offset-white dark:ring-offset-[#14121f]',
                        )}
                      >
                        <span className="block h-12 w-12 overflow-hidden rounded-full border-2 border-white bg-white shadow-md">
                          <Avatar m={row.member} className="h-full w-full" />
                        </span>
                      </button>
                      <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-bold ring-1', tag.cls)}>{tag.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {/* Central matte-lavender capacity badge */}
        <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2">
          <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full border border-[#C4B5FD] bg-gradient-to-br from-[#EDE9FE] to-[#DDD6FE] shadow-xs">
            <span className="text-[20px] font-bold leading-none tabular-nums text-[#4338CA]">{booked}%</span>
            <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-[#6D5DF6]">Booked</span>
          </div>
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

const TASK_STATUS_LABEL: Record<string, string> = {
  todo: 'Not Started', in_progress: 'In Progress', in_review: 'Pending Review',
  changes_requested: 'Revision', on_hold: 'On Hold', completed: 'Completed',
  approved: 'Approved', cancelled: 'Cancelled', submitted: 'Submitted',
};
const taskStatusLabel = (t: any) => TASK_STATUS_LABEL[statusOf(t)] ?? statusOf(t).replace(/_/g, ' ');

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
        <div className="rounded-2xl border border-[#ECEAF4] bg-white p-4 shadow-[0_16px_40px_-12px_rgba(24,20,50,0.25)] dark:border-zinc-800 dark:bg-zinc-900">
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
            <Avatar m={row.member} className="h-14 w-14" />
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
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(row.load, 3)}%`, background: tag.bar }} />
            </div>
          </div>

          {/* KPI mini-cards */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              { label: 'Active Tasks', value: row.open, icon: ClipboardList },
              { label: 'Pending Review', value: pendingReview, icon: Clock },
              { label: 'On-Time Rate', value: `${row.pct}%`, icon: CheckCircle2 },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-[#ECEAF4] bg-[#F8F7FC] p-2.5 text-center dark:border-zinc-800 dark:bg-zinc-800/50">
                <k.icon className="mx-auto h-3.5 w-3.5 text-[#6D5DF6]" />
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
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5 transition hover:border-[#C9C2F0] hover:bg-[#F3F1FA] dark:border-zinc-800 dark:hover:border-[#6D5DF6]/40 dark:hover:bg-[#6D5DF6]/10"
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
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#18181B] text-[12px] font-semibold text-white transition hover:bg-[#27272A] active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" /> Assign Task
            </button>
            <Link
              href={`/employees?user=${encodeURIComponent(row.member.key)}`}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#ECEAF4] text-[12px] font-semibold text-slate-600 transition hover:bg-[#F8F7FC] dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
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
/* Task Velocity — Actual / Ideal / Projected week spline               */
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

const WEEK_LETTERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

interface VelocityModel {
  actual: [number, number][];
  projected: [number, number][];
  idealStart: number;
  onTrack: boolean;
  anchor: { x: number; y: number };
  donePct: number;
  horizonIdx: number;
  monday: Date;
}

function useVelocity(tasks: any[], total: number, done: number, range: WeekRange): VelocityModel {
  return useMemo(() => {
    const W = 600, PL = 42, PR = 14, PT = 16, IH = 236 - PT - 38;
    const IW = W - PL - PR;
    const slotW = IW / 5;
    const X = (i: number) => PL + slotW * (i + 0.5);
    const Y = (pct: number) => PT + IH - (Math.min(100, Math.max(0, pct)) / 100) * IH;

    const monday = weekStart(range);
    const monTs = monday.getTime();
    const todayTs = startOfDay(new Date()).getTime();
    const totalN = Math.max(1, total || tasks.length);
    const horizonIdx = range === 'this'
      ? Math.max(0, Math.min(4, Math.floor((todayTs - monTs) / DAY_MS)))
      : -1;

    const comp = [0, 0, 0, 0, 0];
    let weekCompletions = 0;
    let trailing = 0;
    const trailStart = monTs - 5 * DAY_MS;
    for (const t of tasks) {
      if (!isDone(t)) continue;
      const raw = t.completedAt ?? t.updatedAt ?? t.updated_at ?? t.createdAt;
      const ts = raw ? new Date(raw).getTime() : NaN;
      if (!Number.isFinite(ts)) continue;
      const idx = Math.floor((startOfDay(ts).getTime() - monTs) / DAY_MS);
      if (idx >= 0 && idx < 5) {
        comp[idx] += 1;
        weekCompletions += 1;
      } else if (ts >= trailStart && ts < monTs) {
        trailing += 1;
      }
    }

    const elapsed = range === 'this' ? horizonIdx + 1 : 0;
    const elapsedComps = range === 'this' ? comp.slice(0, horizonIdx + 1).reduce((a, b) => a + b, 0) : 0;
    const windowDays = Math.max(1, 5 + elapsed);
    const pctPerDay = ((trailing + elapsedComps) / windowDays) * (100 / totalN);

    const doneBeforeWeek = Math.max(0, done - weekCompletions);
    const baselinePct = Math.min(100, (doneBeforeWeek / totalN) * 100);
    const donePct = Math.min(100, (done / totalN) * 100);

    // Cumulative actual % at the end of each weekday.
    const cum: number[] = [];
    let run = baselinePct;
    for (let i = 0; i < 5; i++) {
      run += (comp[i] / totalN) * 100;
      cum.push(Math.min(100, run));
    }

    // Actual spline: edge point at week start, then each elapsed weekday.
    const actual: [number, number][] = [];
    if (range === 'this') {
      actual.push([PL, Y(baselinePct)]);
      for (let i = 0; i <= horizonIdx; i++) actual.push([X(i), Y(cum[i])]);
    } else {
      actual.push([PL, Y(donePct)]);
      for (let i = 0; i < 5; i++) actual.push([X(i), Y(donePct)]);
    }

    // Projected: continues from the last actual point at the current pace.
    const lastActualPct = range === 'this' ? cum[horizonIdx] : donePct;
    const projVal = (i: number) => {
      const steps = range === 'this' ? i - horizonIdx : i + 1;
      return Math.min(100, lastActualPct + pctPerDay * steps);
    };
    const projIdx = range === 'this'
      ? Array.from({ length: 5 - horizonIdx }, (_, k) => horizonIdx + k)
      : [0, 1, 2, 3, 4];
    const projected: [number, number][] = projIdx.map((i) => [X(i), Y(projVal(i))]);
    if (projected.length === 1) projected.push([PL + slotW * 5, Y(projVal(4.5))]);

    const projEndRaw = lastActualPct + pctPerDay * (range === 'this' ? 4 - horizonIdx : 5);
    const onTrack = donePct >= 99.5 || projEndRaw >= 100;

    const anchor = range === 'this'
      ? { x: X(horizonIdx), y: Y(cum[horizonIdx]) }
      : { x: X(4), y: Y(projVal(4)) };

    return {
      actual,
      projected,
      idealStart: Math.min(100, range === 'this' ? baselinePct : donePct),
      onTrack,
      anchor,
      donePct,
      horizonIdx,
      monday,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, total, done, range]);
}

function VelocityChart({ tasks, total, done, range }: { tasks: any[]; total: number; done: number; range: WeekRange }) {
  const gradId = useId().replace(/:/g, '');
  const m = useVelocity(tasks, total, done, range);

  const W = 600, H = 236, PL = 42, PR = 14, PT = 16, PB = 38;
  const IW = W - PL - PR;
  const slotW = IW / 5;
  const X = (i: number) => PL + slotW * (i + 0.5);
  const Y = (pct: number) => PT + (H - PT - PB) - (Math.min(100, Math.max(0, pct)) / 100) * (H - PT - PB);

  const actualD = spline(m.actual);
  const projD = spline(m.projected);
  const areaD = m.actual.length >= 2
    ? `${actualD} L${m.actual[m.actual.length - 1][0]},${H - PB} L${m.actual[0][0]},${H - PB} Z`
    : '';

  const tip = `${Math.round(m.donePct)}% done`;
  const tipW = tip.length * 6.4 + 22;
  const tipX = Math.max(PL, Math.min(W - PR - tipW, m.anchor.x - tipW / 2));
  const tipY = Math.max(PT, m.anchor.y - 38);

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.36, duration: 0.55, ease: EASE }}
      className={cn(PANEL, 'p-4 sm:p-5')}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-bold text-[#18181B] dark:text-[#FAFAFA]">Task Velocity</h3>
          <p className="text-[12.5px] text-gray-500 dark:text-zinc-400">{range === 'next' ? 'Next week forecast' : 'This week pace'} · completion vs plan</p>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold',
            m.onTrack ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF7ED] text-[#EA580C]',
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', m.onTrack ? 'bg-[#10B981]' : 'bg-[#F59E0B]')} />
          {m.onTrack ? 'On track' : 'Behind pace'}
        </span>
      </div>

      <div className="no-scrollbar -mx-1 mt-3 overflow-x-auto px-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[560px]" role="img" aria-label={`Task velocity: ${Math.round(m.donePct)}% done`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6D5DF6" stopOpacity="0.20" />
            <stop offset="100%" stopColor="#6D5DF6" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Y-axis 0–100 dashed gridlines + labels */}
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            <line x1={PL} x2={W - PR} y1={Y(t)} y2={Y(t)} strokeWidth="1" strokeDasharray="4 4" stroke="#ECEAF4" />
            <text x={PL - 8} y={Y(t) + 3.5} textAnchor="end" fontSize="10" fontWeight="500" fill="#8E8AA8">{t}%</text>
          </g>
        ))}

        {/* Ideal — dashed line from period-start level to 100% */}
        <motion.path
          d={`M${PL},${Y(m.idealStart)} L${W - PR},${Y(100)}`}
          fill="none"
          stroke="#A8A3C7"
          strokeWidth="1.8"
          strokeDasharray="6 5"
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ delay: 0.55, duration: 0.9, ease: 'easeInOut' }}
        />

        {/* Projected — dotted coral forecast */}
        {projD && (
          <motion.path
            d={projD}
            fill="none"
            stroke="#F97316"
            strokeWidth="2"
            strokeDasharray="1 7"
            strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ delay: 0.7, duration: 0.9, ease: 'easeInOut' }}
          />
        )}

        {/* Gradient area under actual */}
        {areaD && (
          <motion.path
            d={areaD}
            fill={`url(#${gradId})`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.9, duration: 0.6 }}
          />
        )}

        {/* Actual — smooth violet spline */}
        {actualD && (
          <motion.path
            d={actualD}
            fill="none"
            stroke="#6D5DF6"
            strokeWidth="2.6"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: 0.25, duration: 1.0, ease: 'easeInOut' }}
          />
        )}

        {/* Live pulse on the current-day point + obsidian tooltip pill */}
        <motion.circle
          cx={m.anchor.x}
          cy={m.anchor.y}
          r="9"
          fill="#6D5DF6"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0.4, 0], scale: [0.7, 1.9] }}
          transition={{ duration: 1.7, repeat: Infinity, ease: 'easeOut' }}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        />
        <circle cx={m.anchor.x} cy={m.anchor.y} r="4.5" fill="#6D5DF6" stroke="#FFFFFF" strokeWidth="2" />
        <g>
          <rect x={tipX} y={tipY} width={tipW} height="22" rx="11" fill="#18181B" />
          <text x={tipX + tipW / 2} y={tipY + 14.5} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#FFFFFF">{tip}</text>
        </g>

        {/* X-axis: 5 evenly spaced date labels */}
        {WEEK_LETTERS.map((d, i) => {
          const day = new Date(m.monday);
          day.setDate(day.getDate() + i);
          return (
            <text key={i} x={X(i)} y={H - 12} textAnchor="middle" fontSize="10.5" fontWeight="500" fill="#8E8AA8">
              {d} {day.getDate()}
            </text>
          );
        })}
      </svg>
      </div>

      {/* Legend */}
      <div className="mt-1 flex items-center justify-center gap-4 text-[11px] font-medium text-gray-500 dark:text-zinc-400">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-[#6D5DF6]" /> Actual</span>
        <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[#A8A3C7]" /> Ideal</span>
        <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dotted border-[#F97316]" /> Projected</span>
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
  const rows = useMemberLoads(tasks, members, range);
  const canAct = role === 'admin' || role === 'manager';

  const pendingApprovals = stats?.approvals?.inReview ?? tasks.filter((t) => REVIEW_STATUSES.includes(statusOf(t))).length;
  const team = stats?.org?.activeUsers ?? members.length;
  const normalizedRole = String(role ?? '').toUpperCase();
  const isAdmin = role === 'admin' || ['SUPER_ADMIN', 'ADMIN', 'OWNER'].includes(normalizedRole);

  return (
    <div className="space-y-4 sm:space-y-5">
      <KpiStrip
        cycle={cycle}
        pendingApprovals={pendingApprovals}
        overdue={cycle.overdue}
        team={team}
        members={members}
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-8">
          {isAdmin && <WorkloadMatrix rows={rows} range={range} />}
          <ApprovalsPanel tasks={tasks} canAct={canAct} />
          {(role === 'admin' || role === 'manager' || role === 'hr') && <PendingApprovals />}
          {(role === 'admin' || role === 'hr') && <HrAccessRequests />}
        </div>
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-4">
          {isAdmin && <TeamOrbit rows={rows} tasks={tasks} />}
          <VelocityChart tasks={tasks} total={cycle.total} done={cycle.done} range={range} />
        </div>
      </div>
    </div>
  );
}
