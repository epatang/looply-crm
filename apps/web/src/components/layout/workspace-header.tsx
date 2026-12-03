'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { useAuth } from '@/lib/auth-context';
import { homeFor } from '@/lib/roles';
import { UserAvatar } from '@/components/ui/user-avatar';
import { LooplyLogo } from '@/components/LooplyLogo';
import { cn } from '@/lib/utils';
import { useCycleCompletion, useTeamMembers } from '@/lib/hooks/workspace';
import { Plus, LayoutGrid, ListChecks, GanttChart, ShieldCheck, Inbox, Menu } from 'lucide-react';
import { NotificationsMenu, UserMenu } from './header';
import { ThemeToggle } from '@/components/theme-toggle';
import { TimeTrackerButton } from '@/components/time-tracker';
import { findNavItem } from './sidebar';

export type WeekRange = 'this' | 'next';

const ROLE_TITLE: Record<string, string> = {
  admin: 'Admin Dashboard',
  manager: 'Manager Dashboard',
  strategist: 'Strategist Dashboard',
  hr: 'HR Dashboard',
  employee: 'Employee Dashboard',
};

function ProgressRing({ pct, size = 40 }: { pct: number; size?: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Cycle completion ${clamped}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F0EEF7" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#10b981"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * clamped) / 100 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10.5px] font-bold tabular-nums text-gray-800 dark:text-zinc-200">{clamped}%</span>
    </div>
  );
}

function MenuButton({ onClick }: { onClick?: () => void }) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e4e4e7] dark:border-[#27272a] text-gray-500 dark:text-zinc-400 transition hover:bg-[#f4f4f5] dark:bg-[#18181b] hover:text-gray-800 dark:text-zinc-200 lg:hidden"
      aria-label="Open menu"
      aria-controls="primary-navigation"
    >
      <Menu className="h-5 w-5" />
    </button>
  );
}

function Utilities() {
  return (
    <div className="flex items-center gap-1">
      <TimeTrackerButton />
      <ThemeToggle />
      <NotificationsMenu />
      <UserMenu />
    </div>
  );
}

interface WorkspaceHeaderProps {
  onOpenMenu?: () => void;
  /** Compact single-row header for inner pages (pages render their own titles). */
  compact?: boolean;
  range?: WeekRange;
  onRangeChange?: (range: WeekRange) => void;
}

export function WorkspaceHeader({ onOpenMenu, compact = false, range = 'this', onRangeChange }: WorkspaceHeaderProps) {
  const { role } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  if (compact) {
    const item = findNavItem(role, pathname);
    const Icon = item?.icon ?? LayoutGrid;
    return (
      <header className="relative z-20 flex items-center gap-3 border-b border-[#e4e4e7] dark:border-[#27272a] px-4 py-3 sm:px-6">
        <MenuButton onClick={onOpenMenu} />
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f4f4f5] dark:bg-[#18181b] text-[#10b981] sm:flex">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.12em] text-gray-400 dark:text-zinc-500">
            Workspace <span className="mx-1 text-gray-300">/</span> {item?.name ?? 'Page'}
          </p>
        </div>
        <Utilities />
      </header>
    );
  }

  return <FullHeader onOpenMenu={onOpenMenu} range={range} onRangeChange={onRangeChange} role={role} pathname={pathname} router={router} />;
}

function FullHeader({
  onOpenMenu,
  range,
  onRangeChange,
  role,
  pathname,
  router,
}: {
  onOpenMenu?: () => void;
  range: WeekRange;
  onRangeChange?: (range: WeekRange) => void;
  role: string;
  pathname: string;
  router: ReturnType<typeof useRouter>;
}) {
  const cycle = useCycleCompletion(role);
  const members = useTeamMembers(role);
  const home = homeFor(role as any);
  const title = ROLE_TITLE[role] ?? 'Dashboard';
  const tabs = [
    { name: 'Overview', href: home, icon: LayoutGrid },
    { name: 'Board', href: '/tasks', icon: ListChecks },
    { name: 'Timeline', href: '/projects', icon: GanttChart },
    { name: 'Approvals', href: '/tasks?approval=toApprove', icon: ShieldCheck },
    { name: 'Inbox', href: '/chat', icon: Inbox },
  ];
  const stack = members.slice(0, 4);

  const onTrackPill = (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
        cycle.onTrack ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF7ED] text-[#EA580C]',
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" /> {cycle.onTrack ? 'On track' : 'At risk'}
    </span>
  );

  const memberStack = stack.length > 0 && (
    <div className="flex -space-x-2" aria-label={`${members.length} team members`}>
      {stack.map((m) => (
        <span key={m.key} title={m.name} className="block h-8 w-8 rounded-full ring-2 ring-white">
          <UserAvatar name={m.name} src={m.avatar} className="h-full w-full" textClassName="text-[10px]" />
        </span>
      ))}
      {members.length > stack.length && (
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#18181B] text-[10px] font-bold tabular-nums text-white ring-2 ring-white">
          +{members.length - stack.length}
        </span>
      )}
    </div>
  );

  const newTaskButton = (
    <button
      type="button"
      onClick={() => router.push('/tasks?create=1')}
      className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#27272A] active:scale-[0.98]"
    >
      <Plus className="h-4 w-4" /> New Task
    </button>
  );

  return (
    <header className="relative z-20 border-b border-[#e4e4e7] dark:border-[#27272a]">
      {/* Mobile (<lg): compact top bar + dashboard strip */}
      <div className="px-4 pt-4 sm:px-6 lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <MenuButton onClick={onOpenMenu} />
            <Link href={home} className="flex items-center" aria-label="Looply home">
              <LooplyLogo size="sm" theme="light" animate={false} />
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <NotificationsMenu />
            <UserMenu />
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <h1 className="truncate text-[20px] font-bold tracking-tight text-[#18181B] dark:text-[#FAFAFA] sm:text-[24px]">{title}</h1>
          {onTrackPill}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <ProgressRing pct={cycle.pct} />
          {memberStack}
          <span className="ml-auto flex items-center">{newTaskButton}</span>
        </div>
      </div>

      {/* Desktop (≥lg) */}
      <div className="hidden p-4 sm:p-6 lg:block">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f4f4f5] dark:bg-[#18181b] text-[#10b981]">
              <LayoutGrid className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.12em] text-gray-400 dark:text-zinc-500">
                Workspace <span className="mx-0.5 text-gray-300">/</span> Overview <span className="mx-0.5 text-gray-300">·</span> Active cycle
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="truncate text-[20px] font-bold tracking-tight text-[#18181B] dark:text-[#FAFAFA] sm:text-[24px]">{title}</h1>
                {onTrackPill}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <ProgressRing pct={cycle.pct} />
            {memberStack}
            {newTaskButton}
            <span className="hidden h-6 w-px bg-[#e4e4e7] sm:block" />
            <Utilities />
          </div>
        </div>
      </div>

      {/* Sub-navigation tabs + week segmented toggle */}
      <div className="mt-4 flex flex-col gap-2 px-4 pb-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <nav className="no-scrollbar flex items-center gap-1 overflow-x-auto" aria-label="Workspace views">
          {tabs.map((t) => {
            const active = pathname === t.href;
            return (
              <Link
                key={t.name}
                href={t.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12.5px] font-medium transition active:scale-[0.98] sm:px-3 sm:text-[13px]',
                  active ? 'font-semibold text-[#18181B] dark:text-[#FAFAFA]' : 'text-gray-500 dark:text-zinc-400 hover:bg-[#F9F8FC] hover:text-gray-800 dark:text-zinc-200',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="workspace-tab-pill"
                    className="absolute inset-0 rounded-xl bg-[#f4f4f5] dark:bg-[#18181b]"
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                  />
                )}
                <t.icon className={cn('relative z-10 h-3.5 w-3.5', active ? 'text-[#10b981]' : 'text-gray-400 dark:text-zinc-500')} />
                <span className="relative z-10">{t.name}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex self-end rounded-xl bg-[#f4f4f5] dark:bg-[#18181b] p-1 sm:self-auto" role="group" aria-label="Week range">
          {(['this', 'next'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onRangeChange?.(r)}
              aria-pressed={range === r}
              className={cn(
                'relative rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition active:scale-[0.98] sm:px-3 sm:text-[12px]',
                range === r ? 'text-[#18181B] dark:text-[#FAFAFA]' : 'text-gray-400 dark:text-zinc-500 hover:text-gray-700 dark:text-zinc-300',
              )}
            >
              {range === r && (
                <motion.span
                  layoutId="workspace-week-pill"
                  className="absolute inset-0 rounded-lg bg-white dark:bg-[#111113] shadow-xs"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
              <span className="relative z-10">{r === 'this' ? 'This week' : 'Next week'}</span>
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
