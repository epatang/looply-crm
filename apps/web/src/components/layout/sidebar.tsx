'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '@/lib/auth-context';
import { homeFor } from '@/lib/roles';
import { fullName } from '@/lib/format';
import { LooplyLogo } from '@/components/LooplyLogo';
import { UserAvatar } from '@/components/ui/user-avatar';
import { useDashboardNavStats } from '@/lib/hooks/dashboard';
import { isOpen, useCycleCompletion, useWorkspaceProjects, useWorkspaceTasks } from '@/lib/hooks/workspace';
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
  LogOut,
  X,
  AlertCircle,
  Layers,
  MessageCircle,
  UserRoundCog,
  ClipboardList,
  ListChecks,
  Video,
  Search,
  Zap,
  ShieldCheck,
  Camera,
  type LucideIcon,
} from 'lucide-react';
import { ProfileAvatarModal } from '@/components/profile-avatar-modal';

export interface NavItem {
  name: string;
  href: string;
  icon: LucideIcon;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

const TASK_APPROVALS: NavItem = { name: 'Task Approvals', href: '/task-approvals', icon: ShieldCheck };

export function navFor(role: string, opts?: { hrProjects?: boolean }): NavSection[] {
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
            { name: 'My Tasks', href: '/my-tasks', icon: ListChecks },
            { name: 'Projects', href: '/projects', icon: FolderKanban },
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Client access', href: '/client-accounts', icon: UserRoundCog },
            { name: 'Client messages', href: '/client-messages', icon: MessageCircle },
            { name: 'Dependency', href: '/dependencies', icon: AlertCircle },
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
            { name: 'Dependency', href: '/dependencies', icon: AlertCircle },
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
            { name: 'Dependency', href: '/dependencies', icon: AlertCircle },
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
            ...(role === 'employee' ? [{ name: 'Projects', href: '/projects', icon: FolderKanban }] : []),
            { name: 'Meetings', href: '/meetings', icon: Video },
            { name: 'Dependency', href: '/dependencies', icon: AlertCircle },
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

const pathOf = (href: string) => href.split('?')[0];

export function isNavActive(href: string, pathname: string) {
  const p = pathOf(href);
  return pathname === p || pathname.startsWith(p + '/');
}

/** Nav item matching the current route (used for the compact workspace header). */
export function findNavItem(role: string, pathname: string): NavItem | undefined {
  const items = navFor(role, { hrProjects: true }).flatMap((s) => s.items);
  return items.find((i) => pathOf(i.href) === pathname) ?? items.find((i) => isNavActive(i.href, pathname));
}

const PROJECT_PALETTE = ['#10B981', '#3B82F6', '#8B5CF6', '#F59E0B', '#F97316', '#EC4899'];

function useSidebarProjects() {
  const { projects } = useWorkspaceProjects(6);
  const { tasks } = useWorkspaceTasks();
  return useMemo(() => {
    const rows = projects.slice(0, 5).map((p: any, i: number) => {
      const projectTasks = tasks.filter((t) => (t.projectId ?? t.project?.id) === p.id);
      return {
        id: p.id as string,
        name: p.name as string,
        pct: Math.min(100, Math.round(p.progress ?? 0)),
        open: projectTasks.length ? projectTasks.filter(isOpen).length : p._count?.tasks ?? 0,
        color: PROJECT_PALETTE[i % PROJECT_PALETTE.length],
        href: '/projects',
      };
    });
    if (rows.length > 0) return rows;
    // Fallback: top task categories so the section is never empty
    const counts = new Map<string, { total: number; open: number }>();
    for (const t of tasks) {
      const c = String(t.category || 'General');
      const cur = counts.get(c) ?? { total: 0, open: 0 };
      cur.total += 1;
      if (isOpen(t)) cur.open += 1;
      counts.set(c, cur);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 5)
      .map(([name, c], i) => ({
        id: `cat-${name}`,
        name,
        pct: c.total ? Math.round(((c.total - c.open) / c.total) * 100) : 0,
        open: c.open,
        color: PROJECT_PALETTE[i % PROJECT_PALETTE.length],
        href: '/tasks',
      }));
  }, [projects, tasks]);
}

interface SidebarContentProps {
  /** Called after any navigation — the mobile drawer uses it to close itself. */
  onNavigate?: () => void;
  /** Renders a close button in the brand row (mobile drawer). */
  onClose?: () => void;
}

/** Sidebar body shared by the sticky desktop rail and the mobile slide-over drawer. */
export function SidebarContent({ onNavigate, onClose }: SidebarContentProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout, user, role } = useAuth();
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const navigation = useMemo(() => navFor(role, { hrProjects: user?.projectAccessStatus === 'approved' }), [role, user?.projectAccessStatus]);
  const home = homeFor(role);
  const { data: navStats } = useDashboardNavStats();
  const { tasks: workspaceTasks } = useWorkspaceTasks();
  const myTasksBadge = useMemo(
    () => workspaceTasks.filter((t) =>
      isOpen(t) && (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === user?.id),
    ).length,
    [workspaceTasks, user?.id],
  );
  const cycle = useCycleCompletion(role);
  const projectRows = useSidebarProjects();
  const [activeMeetings, setActiveMeetings] = useState(0);
  const [avatarOpen, setAvatarOpen] = useState(false);

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navigation;
    return navigation
      .map((s) => ({ ...s, items: s.items.filter((i) => i.name.toLowerCase().includes(q)) }))
      .filter((s) => s.items.length > 0);
  }, [navigation, query]);

  useEffect(() => {
    const hrefs = [...new Set(navigation.flatMap((s) => s.items.map((i) => i.href)))];
    const t = setTimeout(() => hrefs.forEach((h) => router.prefetch(h)), 1200);
    return () => clearTimeout(t);
  }, [navigation, router]);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    void import('@/lib/meet').then((m) => {
      unsub = m.watchActiveMeetingCount(setActiveMeetings);
    }).catch(() => {});
    return () => unsub?.();
  }, []);

  // ⌘K / Ctrl+K focuses the search pill (only the visible instance reacts).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && searchRef.current?.offsetParent) {
        e.preventDefault();
        searchRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const badges: Record<string, number | undefined> = {
    '/tasks': role === 'admin' || role === 'manager' ? navStats?.approvals?.inReview : undefined,
    '/creative': navStats?.approvals?.pendingCreatives,
    '/video': navStats?.approvals?.pendingVideos,
    '/leave': role === 'admin' || role === 'hr' ? navStats?.hr?.pendingLeave : undefined,
    '/my-tasks': role === 'admin' ? myTasksBadge : undefined,
  };

  const roleLabel = role === 'hr' ? 'HR' : role.charAt(0).toUpperCase() + role.slice(1);
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top: logo + search */}
      <div className="shrink-0 space-y-3 p-4 pb-3">
        <div className="flex items-center justify-between">
          <Link href={home} onClick={onNavigate} className="flex items-center" aria-label="Looply home">
            <LooplyLogo animate size="md" theme="auto" />
          </Link>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 dark:text-zinc-500 transition hover:bg-white dark:bg-[#111113] hover:text-gray-700 dark:text-zinc-300"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                router.push(`/tasks?search=${encodeURIComponent(query.trim())}`);
                onNavigate?.();
              }
            }}
            placeholder="Search tasks..."
            aria-label="Search tasks"
            className="h-9 w-full rounded-full border border-[#E4E0F0] bg-white pl-9 pr-11 text-[12.5px] text-gray-700 shadow-xs placeholder:text-gray-400 focus:border-[#6D5DF6]/50 focus:outline-none focus:ring-2 focus:ring-[#6D5DF6]/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-[#E4E0F0] bg-[#fafafa] px-1.5 py-px font-sans text-[10px] font-semibold text-gray-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-500">
            ⌘K
          </kbd>
        </label>
      </div>

      {/* Scrollable middle: nav groups, projects, sprint card */}
      <div className="no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        <nav aria-label="Primary navigation" className="space-y-3">
          {filteredNav.map((section) => {
            const isCollapsed = !query && collapsedSections[section.title];
            return (
              <div key={section.title}>
                <button
                  type="button"
                  onClick={() => setCollapsedSections((prev) => ({ ...prev, [section.title]: !prev[section.title] }))}
                  aria-expanded={!isCollapsed}
                  className="group flex w-full items-center justify-between px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-gray-400 dark:text-zinc-500 transition-colors hover:text-gray-600 dark:text-zinc-400"
                >
                  <span>{section.title}</span>
                  <ChevronDown className={cn('h-3.5 w-3.5 opacity-60 transition-transform duration-200', isCollapsed && '-rotate-90')} />
                </button>
                <AnimatePresence initial={false}>
                  {!isCollapsed && (
                    <motion.ul
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                      className="mt-1 space-y-0.5 overflow-hidden"
                    >
                      {section.items.map((item) => {
                        const active = isNavActive(item.href, pathname);
                        const Icon = item.icon;
                        const badge = badges[item.href];
                        return (
                          <li key={item.name}>
                            <Link
                              href={item.href}
                              prefetch
                              onClick={onNavigate}
                              aria-current={active ? 'page' : undefined}
                              className={cn(
                                'flex min-h-9 items-center gap-2.5 rounded-xl border px-3 py-2 text-[13px] transition-colors',
                                active
                                  ? 'border-[#E6E2F3] bg-white font-semibold text-[#18181B] shadow-2xs rounded-xl dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                                  : 'border-transparent font-medium text-gray-500 hover:bg-white/70 hover:text-gray-800 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-200',
                              )}
                            >
                              <Icon className={cn('h-[17px] w-[17px] shrink-0', active ? 'text-[#6D5DF6] dark:text-indigo-400' : 'text-gray-400 dark:text-zinc-500')} />
                              <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
                                {item.name}
                                {item.href === '/meetings' && activeMeetings > 0 && (
                                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" title="Meeting in progress" />
                                )}
                              </span>
                              {!!badge && badge > 0 && (
                                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#6D5DF6] px-1.5 text-[10px] font-bold tabular-nums text-white">
                                  {badge}
                                </span>
                              )}
                              {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#6D5DF6]" aria-hidden />}
                            </Link>
                          </li>
                        );
                      })}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          {filteredNav.length === 0 && (
            <p className="px-3 py-2 text-[12px] text-gray-400 dark:text-zinc-500">No pages match. Press Enter to search tasks.</p>
          )}
        </nav>

        {/* PROJECTS */}
        {projectRows.length > 0 && (
          <section className="border-t border-[#EAE6F5] pt-3 dark:border-slate-800">
            <p className="px-3 pb-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-gray-400 dark:text-zinc-500">Projects</p>
            <ul className="space-y-1">
              {projectRows.map((p) => (
                <li key={p.id}>
                  <Link href={p.href} onClick={onNavigate} className="block rounded-xl px-3 py-2 transition hover:bg-white dark:bg-[#111113]">
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} />
                        <span className="truncate text-[12.5px] font-semibold text-gray-700 dark:text-zinc-300">{p.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] font-bold tabular-nums text-gray-500 dark:text-zinc-400">{p.pct}%</span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-2 pl-4">
                      <span className="h-1 flex-1 overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-zinc-700">
                        <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${p.pct}%`, background: p.color }} />
                      </span>
                      <span className="shrink-0 text-[10px] font-semibold tabular-nums text-gray-400 dark:text-zinc-500">{p.open} open</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Sprint card — inside the scroll area so it never covers nav links */}
        <section className="rounded-2xl border border-[#F3E5C3] bg-[#FDF6E7] p-3.5 dark:border-amber-500/25 dark:bg-amber-500/10">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-[#B8860B] dark:text-amber-400" />
            <p className="text-[12px] font-bold text-[#4A3F22] dark:text-amber-200">Current sprint</p>
          </div>
          <p className="mt-1.5 text-[22px] font-extrabold leading-none tabular-nums text-[#2E2812] dark:text-amber-100">
            {cycle.inProgress}
            <span className="ml-1.5 text-[11px] font-semibold text-[#8A7A4E] dark:text-amber-300/80">active tasks</span>
          </p>
          <div className="mt-2.5 flex h-1.5 w-full gap-1">
            {['#F97316', '#EAB308', '#10b981'].map((color, seg) => {
              const fill = Math.max(0, Math.min(100, ((cycle.pct - seg * (100 / 3)) / (100 / 3)) * 100));
              return (
                <span key={color} className="h-full flex-1 overflow-hidden rounded-full bg-[#F3E5C3] dark:bg-amber-500/20">
                  <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${fill}%`, background: color }} />
                </span>
              );
            })}
          </div>
          <p className="mt-1.5 text-[10.5px] font-semibold tabular-nums text-[#8A7A4E] dark:text-amber-300/80">
            Day {now.getDate()} of {daysInMonth} · {cycle.pct}% complete
          </p>
        </section>
      </div>

      {/* Pinned bottom: user */}
      <div className="shrink-0 border-t border-[#EAE6F5] p-3 dark:border-slate-800">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-xs ring-1 ring-[#EAE6F5] dark:bg-slate-900 dark:ring-slate-800">
          <button
            type="button"
            onClick={() => setAvatarOpen(true)}
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition hover:ring-2 hover:ring-emerald-300 dark:hover:ring-emerald-500/50"
            title="Update profile photo"
          >
            <UserAvatar user={user} className="h-full w-full text-xs" />
            <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#6D5DF6] text-white ring-2 ring-white dark:ring-slate-900">
              <Camera className="h-2.5 w-2.5" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(user)}</p>
            <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{user?.primaryRole ?? roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 dark:text-zinc-500 transition-colors hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-500"
            title="Log out"
            aria-label="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
      <ProfileAvatarModal open={avatarOpen} onClose={() => setAvatarOpen(false)} />
    </div>
  );
}

/** Desktop rail (≥1024px), pinned to the viewport; the workspace card is offset with lg:ml-[266px]. */
export function DesktopSidebar() {
  return (
    <aside
      id="primary-navigation"
      className="fixed bottom-4 left-4 top-4 z-30 hidden w-[250px] flex-col overflow-hidden rounded-[24px] border border-[#E5E1F2] bg-[#F6F5FB] lg:flex dark:border-slate-800 dark:bg-[#0F172A]"
    >
      <SidebarContent />
    </aside>
  );
}

/** Slide-over drawer (<1024px). Mounted only while open. */
export function MobileSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="backdrop"
            type="button"
            aria-label="Close navigation"
            className="fixed inset-0 z-40 cursor-default bg-black/30 backdrop-blur-xs lg:hidden"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.aside
            key="drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="fixed inset-y-0 left-0 z-50 w-[275px] max-w-[88vw] border-r border-[#E5E1F2] bg-[#F6F5FB] shadow-2xl lg:hidden dark:border-slate-800 dark:bg-[#0F172A]"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
          >
            <SidebarContent onNavigate={onClose} onClose={onClose} />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
