'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { initials, avatarSrc } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Plus, LayoutGrid, ListChecks, GanttChart, ShieldCheck, Inbox, Menu } from 'lucide-react';
import { NotificationsMenu, UserMenu } from './header';
import { TimeTrackerButton } from '@/components/time-tracker';

const ROLE_TITLE: Record<string, string> = {
  admin: 'Admin Dashboard',
  manager: 'Manager Dashboard',
  strategist: 'Strategist Dashboard',
  hr: 'HR Dashboard',
  employee: 'Employee Dashboard',
};

function ProgressRing({ pct, size = 40 }: { pct: number; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F0EEF7" strokeWidth="5" />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#ringGrad)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * Math.min(100, pct)) / 100 }}
          transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
        />
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6D5DF6" />
            <stop offset="100%" stopColor="#8B7CF8" />
          </linearGradient>
        </defs>
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold tabular-nums text-gray-800">{pct}%</span>
    </div>
  );
}

export function WorkspaceHeader({ section }: { section?: string }) {
  const { user, role } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const { data: usersData } = useQuery({
    queryKey: ['workspace-header', 'users'],
    queryFn: () => api.get('/users', { params: { limit: 12 } }).then((r) => r.data).catch(() => null),
    staleTime: 120_000,
    retry: false,
  });
  const users: any[] = Array.isArray(usersData) ? usersData : usersData?.items ?? usersData?.data ?? [];

  const { data: statsData } = useQuery({
    queryKey: ['workspace-header', 'stats', role],
    queryFn: () =>
      api.get(role === 'admin' ? '/dashboard/stats' : `/dashboard/${role === 'client' ? 'my' : role}-stats`).then((r) => r.data).catch(() => null),
    staleTime: 60_000,
    retry: false,
  });

  const pct = Math.round(
    statsData?.tasks?.total
      ? ((statsData.tasks.completed ?? statsData.tasks.done ?? 0) / statsData.tasks.total) * 100
      : statsData?.progress ?? 68,
  );

  const home = role === 'strategist' ? '/creative' : `/${role === 'admin' ? 'admin' : role}`;
  const title = ROLE_TITLE[role] ?? 'Dashboard';
  const tabs = [
    { name: 'Overview', href: home, icon: LayoutGrid },
    { name: 'Board', href: '/tasks', icon: ListChecks },
    { name: 'Timeline', href: '/projects', icon: GanttChart },
    { name: 'Approvals', href: '/tasks?approval=toApprove', icon: ShieldCheck },
    { name: 'Inbox', href: '/chat', icon: Inbox },
  ];

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F3F1F8] text-[#6D5DF6] ring-1 ring-[#ECEAF4]">
          <LayoutGrid className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-gray-400">
            Workspace <span className="mx-1 text-gray-300">/</span> {section ?? title}
            <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold normal-case tracking-normal text-emerald-600 ring-1 ring-emerald-100">Active cycle</span>
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
            <h1 className="text-[22px] font-extrabold tracking-tight text-gray-900 sm:text-[26px]">{title}</h1>
            <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-600 ring-1 ring-emerald-100">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> On track
            </span>
          </div>
        </div>

        <ProgressRing pct={pct} />

        <div className="hidden items-center md:flex">
          <div className="flex -space-x-2">
            {users.slice(0, 4).map((u, i) => (
              <span
                key={u.id ?? i}
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#F3F1F8] text-[10px] font-bold text-[#6D5DF6] ring-2 ring-white"
                title={fullNameSafe(u)}
              >
                {avatarSrc(u.avatar) ? <img src={avatarSrc(u.avatar)!} alt="" className="h-full w-full object-cover" /> : initials(u.firstName, u.lastName)}
              </span>
            ))}
            {users.length > 4 && (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#6D5DF6] text-[10px] font-bold text-white ring-2 ring-white">+{users.length - 4}</span>
            )}
          </div>
        </div>

        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={() => router.push('/tasks?create=1')}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-[#18181B] px-4 text-[13px] font-medium text-white shadow-[0_10px_24px_-10px_rgba(27,23,48,0.6)] transition hover:bg-[#27272A]"
        >
          <Plus className="h-4 w-4" /> New Task
        </motion.button>
      </div>

      <div className="mt-4 flex items-center gap-1 overflow-x-auto rounded-2xl border border-[#ECEAF4] bg-white p-1 shadow-[0_8px_24px_-18px_rgba(17,24,39,0.2)]">
        {tabs.map((t) => {
          const active = pathname === t.href.split('?')[0] || (t.name === 'Overview' && pathname === home);
          return (
            <Link
              key={t.name}
              href={t.href}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold transition',
                active ? 'bg-[#F3F1F8] text-[#6D5DF6] shadow-sm' : 'text-gray-500 hover:text-gray-800',
              )}
            >
              <t.icon className="h-3.5 w-3.5" /> {t.name}
            </Link>
          );
        })}
        <div className="ml-auto hidden shrink-0 items-center gap-1 rounded-xl bg-[#F3F1F8] p-0.5 text-[11px] font-bold sm:flex">
          <span className="rounded-lg bg-white px-2.5 py-1 text-gray-800 shadow-sm">This week</span>
          <span className="px-2.5 py-1 text-gray-400">Next week</span>
        </div>
      </div>
    </div>
  );
}

/** Slim icon-only utility strip — replaces the legacy top navbar (no search/CTA duplication). */
export function WorkspaceUtilityBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#F0EEF7] bg-white/80 px-3 backdrop-blur-md sm:px-5">
      <button
        type="button"
        onClick={onOpenMenu}
        className="flex h-10 w-10 items-center justify-center rounded-xl text-gray-500 transition hover:bg-[#F3F1F8] hover:text-gray-800 lg:hidden"
        aria-label="Open menu"
      >
        <Menu className="h-5 w-5" />
      </button>
      <div className="hidden lg:block" />
      <div className="flex items-center gap-1.5">
        <TimeTrackerButton />
        <NotificationsMenu />
        <UserMenu />
      </div>
    </div>
  );
}

function fullNameSafe(u: any) {
  return `${u?.firstName ?? ''} ${u?.lastName ?? ''}`.trim() || u?.email || 'Member';
}
