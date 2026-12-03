'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { homeFor } from '@/lib/roles';
import { fullName, initials, avatarSrc } from '@/lib/format';
import { LooplyLogo } from '@/components/LooplyLogo';
import { useDashboardNavStats } from '@/lib/hooks/dashboard';
import { Tooltip } from '@/components/ui/tooltip';
import {
  LayoutDashboard,
  CheckSquare,
  FolderKanban,
  Users,
  CalendarOff,
  Palette,
  Clapperboard,
  Network,
  Megaphone,
  LayoutGrid,
  ScrollText,
  Settings,
  Clock,
  ChevronDown,
  ChevronsLeft,
  ChevronLeft,
  LogOut,
  X,
  AlertCircle,
  Layers,
  MessageCircle,
  UserRoundCog,
  ClipboardList,
  Video,
  Search,
  Zap,
  ShieldCheck,
} from 'lucide-react';

interface NavItem {
  name: string;
  href: string;
  icon: any;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const TASK_APPROVALS: NavItem = { name: 'Task Approvals', href: '/tasks?approval=toApprove', icon: ShieldCheck };

function navFor(role: string, opts?: { hrProjects?: boolean }): NavSection[] {
  switch (role) {
    case 'admin':
      return [
        {
          title: 'Main',
          items: [
            { name: 'Dashboard', href: '/admin', icon: LayoutDashboard },
            { name: 'Chat', href: '/chat', icon: MessageCircle },
            { name: 'Tasks', href: '/tasks', icon: CheckSquare },
            { name: 'Individual Tasks', href: '/individual-tasks', icon: ClipboardList },
            { name: 'Projects', href: '/projects', icon: FolderKanban },
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Client access', href: '/client-accounts', icon: UserRoundCog },
            { name: 'Client messages', href: '/client-messages', icon: MessageCircle },
            { name: 'Issues', href: '/issues', icon: AlertCircle },
            { name: 'Templates', href: '/templates', icon: Layers },
          ],
        },
        {
          title: 'Approvals',
          items: [
            TASK_APPROVALS,
            { name: 'Creative Approval', href: '/creative', icon: Palette },
            { name: 'Video', href: '/video', icon: Clapperboard },
          ],
        },
        {
          title: 'Organization',
          items: [
            { name: 'Departments', href: '/departments', icon: Network },
            { name: 'Employees', href: '/employees', icon: Users },
            { name: 'Leave', href: '/leave', icon: CalendarOff },
            { name: 'Attendance', href: '/attendance', icon: Clock },
            { name: 'Announcements', href: '/announcements', icon: Megaphone },
          ],
        },
        {
          title: 'System',
          items: [
            { name: 'Modules', href: '/modules', icon: LayoutGrid },
            { name: 'Audit Logs', href: '/audit', icon: ScrollText },
            { name: 'Settings', href: '/settings', icon: Settings },
          ],
        },
      ];
    case 'manager':
      return [
        {
          title: 'Main',
          items: [
            { name: 'Dashboard', href: '/manager', icon: LayoutDashboard },
            { name: 'Chat', href: '/chat', icon: MessageCircle },
            { name: 'Tasks', href: '/tasks', icon: CheckSquare },
            { name: 'Individual Tasks', href: '/individual-tasks', icon: ClipboardList },
            { name: 'Projects', href: '/projects', icon: FolderKanban },
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Client messages', href: '/client-messages', icon: MessageCircle },
            { name: 'Issues', href: '/issues', icon: AlertCircle },
            { name: 'Templates', href: '/templates', icon: Layers },
          ],
        },
        {
          title: 'Approvals',
          items: [
            TASK_APPROVALS,
            { name: 'Creative Approval', href: '/creative', icon: Palette },
            { name: 'Video', href: '/video', icon: Clapperboard },
          ],
        },
        {
          title: 'Workspace',
          items: [
            { name: 'Leave', href: '/leave', icon: CalendarOff },
            { name: 'Attendance', href: '/attendance', icon: Clock },
            { name: 'Announcements', href: '/announcements', icon: Megaphone },
            { name: 'Settings', href: '/settings', icon: Settings },
          ],
        },
      ];
    case 'strategist':
      return [
        {
          title: 'Main',
          items: [
            { name: 'Dashboard', href: '/creative', icon: Palette },
            { name: 'Chat', href: '/chat', icon: MessageCircle },
            { name: 'Tasks', href: '/tasks', icon: CheckSquare },
            { name: 'Projects', href: '/projects', icon: FolderKanban },
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Templates', href: '/templates', icon: Layers },
          ],
        },
        {
          title: 'Approvals',
          items: [TASK_APPROVALS],
        },
        {
          title: 'Workspace',
          items: [
            { name: 'Issues', href: '/issues', icon: AlertCircle },
            { name: 'Leave', href: '/leave', icon: CalendarOff },
            { name: 'Attendance', href: '/attendance', icon: Clock },
            { name: 'Announcements', href: '/announcements', icon: Megaphone },
            { name: 'Settings', href: '/settings', icon: Settings },
          ],
        },
      ];
    case 'hr':
      return [
        {
          title: 'Main',
          items: [
            { name: 'Dashboard', href: '/hr', icon: LayoutDashboard },
            { name: 'Chat', href: '/chat', icon: MessageCircle },
            ...(opts?.hrProjects ? [{ name: 'Projects', href: '/projects', icon: FolderKanban }] : []),
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Employees', href: '/employees', icon: Users },
            { name: 'Departments', href: '/departments', icon: Network },
          ],
        },
        {
          title: 'Approvals',
          items: [TASK_APPROVALS],
        },
        {
          title: 'Workforce',
          items: [
            { name: 'Leave', href: '/leave', icon: CalendarOff },
            { name: 'Attendance', href: '/attendance', icon: Clock },
            { name: 'Announcements', href: '/announcements', icon: Megaphone },
            { name: 'Settings', href: '/settings', icon: Settings },
          ],
        },
      ];
    default:
      return [
        {
          title: 'My Work',
          items: [
            { name: 'Dashboard', href: '/employee', icon: LayoutDashboard },
            { name: 'Chat', href: '/chat', icon: MessageCircle },
            { name: 'My Tasks', href: '/tasks', icon: CheckSquare },
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Issues', href: '/issues', icon: AlertCircle },
          ],
        },
        {
          title: 'Resources',
          items: [
            { name: 'Templates', href: '/templates', icon: Layers },
          ],
        },
        {
          title: 'Approvals',
          items: [
            TASK_APPROVALS,
            { name: 'Creative Approval', href: '/creative', icon: Palette },
            { name: 'Video', href: '/video', icon: Clapperboard },
          ],
        },
        {
          title: 'Workspace',
          items: [
            { name: 'Leave', href: '/leave', icon: CalendarOff },
            { name: 'Attendance', href: '/attendance', icon: Clock },
            { name: 'Announcements', href: '/announcements', icon: Megaphone },
            { name: 'Settings', href: '/settings', icon: Settings },
          ],
        },
      ];
  }
}

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return desktop;
}

interface SidebarProps {
  isMobileSidebarOpen?: boolean;
  setIsMobileSidebarOpen?: (open: boolean) => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const EXPANDED = 250;
const COLLAPSED = 84;

export function Sidebar({ isMobileSidebarOpen = false, setIsMobileSidebarOpen, collapsed = false, onToggleCollapsed }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout, user, role } = useAuth();
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const navigation = navFor(role, { hrProjects: user?.projectAccessStatus === 'approved' });
  const home = homeFor(role);
  const desktop = useIsDesktop();
  const mini = collapsed && desktop;
  const { data: stats } = useDashboardNavStats();
  const [activeMeetings, setActiveMeetings] = useState(0);

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navigation;
    return navigation
      .map((s) => ({ ...s, items: s.items.filter((i) => i.name.toLowerCase().includes(q)) }))
      .filter((s) => s.items.length > 0);
  }, [navigation, query]);

  const { data: projectsData } = useQuery({
    queryKey: ['sidebar', 'projects'],
    queryFn: () => api.get('/projects', { params: { limit: 6 } }).then((r) => r.data).catch(() => null),
    staleTime: 60_000,
    retry: false,
  });
  const { data: tasksData } = useQuery({
    queryKey: ['sidebar', 'task-categories'],
    queryFn: () => api.get('/tasks', { params: { limit: 200 } }).then((r) => r.data).catch(() => null),
    staleTime: 120_000,
    retry: false,
  });
  const projectRows = useMemo(() => {
    const d: any = projectsData;
    const list = Array.isArray(d) ? d : d?.items ?? d?.data ?? d?.projects ?? [];
    const PALETTE = ['#10B981', '#3B82F6', '#8B5CF6', '#F59E0B', '#F97316', '#EC4899'];
    const rows = list.slice(0, 5).map((p: any, i: number) => ({
      id: p.id,
      name: p.name,
      pct: Math.min(100, Math.round(p.progress ?? 0)),
      open: p._count?.tasks ?? p.tasks?.length ?? p.openTasks ?? 0,
      color: PALETTE[i % PALETTE.length],
    }));
    if (rows.length > 0) return rows;
    // Fallback: top task categories so the section is never empty
    const td: any = tasksData;
    const tasks = Array.isArray(td) ? td : td?.items ?? td?.data ?? td?.tasks ?? [];
    const counts = new Map<string, number>();
    for (const t of tasks) {
      const c = (t.category || 'General').toString();
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const total = Math.max(1, [...counts.values()].reduce((a, b) => a + b, 0));
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, n], i) => ({
        id: `cat-${name}`,
        name,
        pct: Math.round((n / total) * 100),
        open: n,
        color: PALETTE[i % PALETTE.length],
      }));
  }, [projectsData, tasksData]);

  useEffect(() => {
    const hrefs = [...new Set(navigation.flatMap((s) => s.items.map((i) => i.href)))];
    const warm = () => hrefs.forEach((h) => router.prefetch(h));
    const t = setTimeout(warm, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    void import('@/lib/meet').then((m) => {
      unsub = m.watchActiveMeetingCount(setActiveMeetings);
    }).catch(() => {});
    return () => unsub?.();
  }, []);

  const badges: Record<string, number | undefined> = {
    '/tasks': role === 'admin' || role === 'manager' ? stats?.approvals?.inReview : undefined,
    '/creative': stats?.approvals?.pendingCreatives,
    '/video': stats?.approvals?.pendingVideos,
    '/leave': role === 'admin' || role === 'hr' ? stats?.hr?.pendingLeave : undefined,
  };

  const toggleSection = (title: string) =>
    setCollapsedSections((prev) => ({ ...prev, [title]: !prev[title] }));

  const roleLabel = (role === 'hr' ? 'HR' : role.charAt(0).toUpperCase() + role.slice(1));

  return (
    <motion.aside
      initial={false}
      animate={{ width: desktop ? (mini ? COLLAPSED : EXPANDED) : 288, x: desktop || isMobileSidebarOpen ? 0 : -296 }}
      transition={{ type: 'spring', stiffness: 320, damping: 34 }}
      id="primary-navigation"
      aria-label="Primary navigation"
      aria-hidden={!desktop && !isMobileSidebarOpen}
      inert={!desktop && !isMobileSidebarOpen}
      className="fixed inset-y-0 left-0 z-50 flex max-h-dvh max-w-[88vw] flex-col overflow-hidden lg:relative lg:my-3 lg:ml-3 lg:rounded-[24px]"
    >
      {/* Soft lavender surface */}
      <div className="absolute inset-0 rounded-[24px] bg-[#F6F5FB] ring-1 ring-[#EAE8F2]" />
      <div className="pointer-events-none absolute -left-16 -top-16 h-48 w-48 rounded-full bg-[#6D5DF6]/10 blur-[70px]" />

      {/* Brand */}
      <div className={cn('relative flex h-[64px] shrink-0 items-center', mini ? 'justify-center px-0' : 'justify-between pl-4 pr-3')}>
        <Link href={home} className="group flex items-center gap-2.5">
          <AnimatePresence initial={false}>
            {!mini ? (
              <motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.2 }}>
                <LooplyLogo animate={true} size="md" theme="light" />
              </motion.div>
            ) : (
              <LooplyLogo animate={true} size="sm" theme="light" />
            )}
          </AnimatePresence>
        </Link>
        {!mini && (
          <motion.button
            onClick={onToggleCollapsed}
            whileHover={{ x: -2 }}
            whileTap={{ scale: 0.9 }}
            className="hidden rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-white hover:text-gray-700 lg:block"
            aria-label="Collapse sidebar"
          >
            <ChevronLeft className="h-4 w-4" />
          </motion.button>
        )}
        <button
          onClick={() => setIsMobileSidebarOpen?.(false)}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-white hover:text-gray-700 lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Search */}
      {!mini && (
        <div className="relative px-3 pb-2">
          <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) router.push(`/tasks?search=${encodeURIComponent(query.trim())}`);
            }}
            placeholder="Search tasks...  ⌘K"
            className="h-9 w-full rounded-xl border border-[#EAE8F2] bg-white pl-9 pr-3 text-[12.5px] text-gray-700 placeholder:text-gray-400 focus:border-[#6D5DF6]/50 focus:outline-none focus:ring-2 focus:ring-[#6D5DF6]/15"
          />
        </div>
      )}

      {/* Navigation */}
      <LayoutGroup id="sidebar">
        <nav className="sidebar-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-2">
          {filteredNav.map((section, sIdx) => {
            const isCollapsed = !mini && collapsedSections[section.title];
            return (
              <div key={section.title} className="mb-2">
                {mini ? (
                  sIdx > 0 && <div className="mx-auto mb-2 h-px w-8 bg-[#E4E2F0]" />
                ) : (
                  <button
                    onClick={() => toggleSection(section.title)}
                    className="group flex w-full items-center justify-between px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-gray-400 transition-colors hover:text-gray-600"
                  >
                    <span>{section.title}</span>
                    <motion.span animate={{ rotate: isCollapsed ? -90 : 0 }} transition={{ type: 'spring', stiffness: 400, damping: 25 }}>
                      <ChevronDown className="h-3.5 w-3.5 opacity-50 transition-opacity group-hover:opacity-100" />
                    </motion.span>
                  </button>
                )}
                <AnimatePresence initial={false}>
                  {!isCollapsed && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="mt-1 space-y-0.5">
                        {section.items.map((item, idx) => {
                          const isActive =
                            item.href === '/'
                              ? pathname === '/'
                              : pathname === item.href.split('?')[0] || pathname.startsWith(item.href.split('?')[0] + '/');
                          const Icon = item.icon;
                          const badge = badges[item.href];
                          return (
                            <Tooltip key={item.name} content={item.name} disabled={!mini}>
                              <motion.div
                                initial={{ opacity: 0, x: -14 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.04 * idx + 0.05 * sIdx, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                              >
                                <Link
                                  href={item.href}
                                  prefetch
                                  onClick={() => setIsMobileSidebarOpen?.(false)}
                                  className={cn(
                                    'group/item relative flex min-h-9 items-center gap-3 rounded-xl py-2 text-[13px] font-medium transition-colors duration-200',
                                    mini ? 'justify-center px-0' : 'px-3',
                                    isActive ? 'text-[#18181B] font-semibold' : 'text-gray-500 hover:text-gray-800',
                                  )}
                                >
                                  {isActive && (
                                    <motion.span
                                      layoutId="sidebar-active"
                                      className="absolute inset-0 rounded-xl border border-[#6D5DF6]/25 bg-white shadow-[0_4px_14px_-6px_rgba(109,93,246,0.4)]"
                                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                                    />
                                  )}
                                  {!isActive && <span className="absolute inset-0 rounded-xl bg-transparent transition-colors duration-200 group-hover/item:bg-white" />}
                                  <motion.span
                                    className={cn(
                                      'relative flex h-6 w-6 shrink-0 items-center justify-center transition-colors duration-300',
                                      isActive ? 'text-[#6D5DF6]' : 'text-gray-400 group-hover/item:text-[#6D5DF6]',
                                    )}
                                    whileHover={{ rotate: -12, scale: 1.18 }}
                                    transition={{ type: 'spring', stiffness: 500, damping: 14 }}
                                  >
                                    <Icon className="h-[17px] w-[17px]" />
                                    {mini && !!badge && badge > 0 && (
                                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#6D5DF6] ring-2 ring-[#F6F5FB]" />
                                    )}
                                  </motion.span>
                                  {!mini && (
                                    <span className="relative flex flex-1 items-center gap-1.5 truncate">
                                      {item.name}
                                      {item.href === '/meetings' && activeMeetings > 0 && (
                                        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" title="Meeting in progress" />
                                      )}
                                    </span>
                                  )}
                                  {!mini && !!badge && badge > 0 && (
                                    <motion.span
                                      initial={{ scale: 0 }}
                                      animate={{ scale: 1 }}
                                      transition={{ type: 'spring', stiffness: 500, damping: 15 }}
                                      className="relative flex h-5 min-w-5 items-center justify-center rounded-full bg-[#6D5DF6] px-1.5 text-[10px] font-bold text-white"
                                    >
                                      {badge}
                                    </motion.span>
                                  )}
                                </Link>
                              </motion.div>
                            </Tooltip>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}

          {/* PROJECTS section */}
          {!mini && (
            <div className="mt-4 border-t border-[#EAE8F2] pt-3">
              <p className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-slate-400">Projects</p>
              <div className="space-y-1.5">
                {projectRows.map((p: any, pi: number) => (
                  <Link
                    key={p.id ?? p.name}
                    href="/projects"
                    className="group block rounded-xl px-3 py-2 transition hover:bg-white"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} />
                        <span className="truncate text-[12.5px] font-semibold text-slate-700 group-hover:text-slate-900">{p.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-500">{p.pct}%</span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-2 pl-4">
                      <span className="h-1 flex-1 overflow-hidden rounded-full bg-[#EAE8F2]">
                        <motion.span
                          initial={{ width: 0 }}
                          animate={{ width: `${p.pct}%` }}
                          transition={{ duration: 0.7, delay: pi * 0.05 }}
                          className="block h-full rounded-full"
                          style={{ background: p.color }}
                        />
                      </span>
                      <span className="shrink-0 text-[9.5px] font-semibold text-slate-400">{p.open} open</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Sprint summary card — inside scroll area, below PROJECTS */}
          {!mini && (
            <div className="mt-4 px-1 pb-2">
              <div className="rounded-2xl border border-[#F3E5C3] bg-[#FDF6E7] p-3.5 shadow-[0_8px_20px_-14px_rgba(180,140,60,0.35)]">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-[#B8860B]" />
                  <p className="text-[12px] font-bold text-[#4A3F22]">Current sprint</p>
                </div>
                <p className="mt-1.5 text-[22px] font-extrabold tabular-nums leading-none text-[#2E2812]">
                  {stats?.tasks?.inProgress ?? stats?.sprint?.active ?? '—'}
                  <span className="ml-1.5 text-[11px] font-semibold text-[#8A7A4E]">active tasks</span>
                </p>
                <div className="mt-2.5 flex h-1.5 w-full gap-1">
                  {[0, 1, 2].map((seg) => {
                    const fill = Math.min(100, stats?.tasks?.completion ?? stats?.sprint?.progress ?? 62);
                    const segFill = Math.max(0, Math.min(100, (fill - seg * 34) / 34));
                    return (
                      <span key={seg} className="h-full flex-1 overflow-hidden rounded-full bg-[#F3E5C3]">
                        <motion.span
                          initial={{ width: 0 }}
                          animate={{ width: `${segFill}%` }}
                          transition={{ duration: 0.9, delay: seg * 0.12, ease: [0.16, 1, 0.3, 1] }}
                          className="block h-full rounded-full"
                          style={{ background: seg === 0 ? '#F97316' : seg === 1 ? '#EAB308' : '#6D5DF6' }}
                        />
                      </span>
                    );
                  })}
                </div>
                {(() => {
                  const now = new Date();
                  const day = now.getDate();
                  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                  const pct = Math.round(stats?.tasks?.completion ?? stats?.sprint?.progress ?? 62);
                  return <p className="mt-1.5 text-[10.5px] font-semibold text-[#8A7A4E]">Day {day} of {daysInMonth} · {pct}%</p>;
                })()}
              </div>
            </div>
          )}
        </nav>
      </LayoutGroup>

      {/* Expand toggle (collapsed desktop) */}
      {mini && (
        <Tooltip content="Expand sidebar">
          <motion.button
            onClick={onToggleCollapsed}
            whileHover={{ x: 2 }}
            whileTap={{ scale: 0.9 }}
            className="relative mx-auto mb-2 hidden h-9 w-9 items-center justify-center rounded-xl bg-white text-gray-400 ring-1 ring-[#EAE8F2] transition-colors hover:text-gray-700 lg:flex"
            aria-label="Expand sidebar"
          >
            <ChevronsLeft className="h-4 w-4 rotate-180" />
          </motion.button>
        </Tooltip>
      )}

      {/* User card */}
      <div className="relative p-3">
        <div className={cn('group flex items-center gap-3 rounded-2xl bg-white p-2.5 ring-1 ring-[#ECEAF4] shadow-[0_8px_20px_-14px_rgba(90,80,150,0.35)] transition-all duration-300 hover:shadow-[0_12px_26px_-14px_rgba(109,93,246,0.4)]', mini && 'flex-col p-2')}>
          <div className="avatar relative h-9 w-9 shrink-0 overflow-hidden text-xs ring-2 ring-[#F3F1F8]">
            {avatarSrc(user?.avatar) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarSrc(user?.avatar)!} alt="" className="h-full w-full object-cover" />
            ) : (
              initials(user?.firstName, user?.lastName)
            )}
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-white" />
          </div>
          {!mini && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-gray-800">{fullName(user)}</p>
              <p className="truncate text-[11px] text-gray-400">{user?.primaryRole ?? roleLabel} · Member</p>
            </div>
          )}
          <Tooltip content="Log out" disabled={!mini}>
            <motion.button
              onClick={logout}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-rose-50 hover:text-rose-500"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </motion.button>
          </Tooltip>
        </div>
      </div>
    </motion.aside>
  );
}
