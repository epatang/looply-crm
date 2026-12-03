'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth-context';
import { useDashboardStats, type TrendPoint } from '@/lib/hooks/dashboard';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { DeliverableZone } from '@/components/deliverable-zone';
import { TaskProgressOverview } from '@/components/task-progress-overview';
import { SectionTitle } from '@/components/ui/card';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { fmtDate, fullName, initials, isOverdue, timeAgo } from '@/lib/format';
import { notificationMeta } from '@/lib/notification-meta';
import {
  Users, Network, FolderOpen, SquareCheckBig, AlertTriangle, Send, CalendarDays, CalendarRange, Palette,
  Activity, BellRing, Clock, ArrowRight, ChevronRight, MoreHorizontal, RefreshCw, Plus, ListChecks,
  BarChart3, FileText, Clapperboard, Megaphone, TrendingUp, PenTool, Code2, Building2, UsersRound,
} from 'lucide-react';
import { StatCard } from '@/components/ui/stat-card';
import { PendingApprovals } from '@/components/pending-approvals';
import { HrAccessRequests } from '@/components/hr-access-requests';
import { TeamProgressOverview } from '@/components/team-progress-overview';
import { Stagger, Reveal } from '@/components/ui/motion';
import { EmptyState, PageLoader } from '@/components/ui/empty-state';
import { DropdownMenu, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/toast';

const StatusChart = dynamic(() => import('@/components/status-chart').then((module) => module.StatusChart), {
  ssr: false,
  loading: () => <div className="h-[540px] w-full animate-pulse rounded-xl bg-gray-100/70 dark:bg-zinc-800/70 sm:h-[470px]" />,
});
const TrendChart = dynamic(() => import('@/components/trend-chart').then((module) => module.TrendChart), {
  ssr: false,
  loading: () => <div className="h-[280px] w-full animate-pulse rounded-xl bg-gray-100/70 dark:bg-zinc-800/70" />,
});

function DeferredStatusChart(props: ComponentProps<typeof StatusChart>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!('IntersectionObserver' in window)) {
      const timeout = setTimeout(() => setShouldLoad(true), 150);
      return () => clearTimeout(timeout);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { root: container.closest('main'), threshold: 0.25 },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="h-[540px] sm:h-[470px]">
      {shouldLoad ? (
        <StatusChart {...props} />
      ) : (
        <div className="h-full w-full animate-pulse rounded-xl bg-gray-100/70 dark:bg-zinc-800/70" />
      )}
    </div>
  );
}

function DeferredTrendChart({ data }: { data: TrendPoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!('IntersectionObserver' in window)) {
      const timeout = setTimeout(() => setShouldLoad(true), 150);
      return () => clearTimeout(timeout);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { root: container.closest('main'), threshold: 0.25 },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef}>
      {shouldLoad ? (
        <TrendChart data={data} />
      ) : (
        <div className="h-[280px] w-full animate-pulse rounded-xl bg-gray-100/70 dark:bg-zinc-800/70" />
      )}
    </div>
  );
}

function deptIcon(name: string) {
  const n = name.toLowerCase();
  if (n.includes('smm') || n.includes('social') || n.includes('market')) return Megaphone;
  if (n.includes('sale')) return TrendingUp;
  if (n.includes('design') || n.includes('creative')) return PenTool;
  if (n.includes('dev') || n.includes('it') || n.includes('tech')) return Code2;
  if (n.includes('hr') || n.includes('people')) return UsersRound;
  return Building2;
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: stats, isLoading, isError } = useDashboardStats();
  const { data: allTasksData } = useQuery({
    queryKey: ['admin-all-tasks'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
    staleTime: 30_000,
  });

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
  const dateStr = `${now.toLocaleDateString('en-US', { weekday: 'long' })}, ${now.getDate()} ${now.toLocaleDateString('en-US', { month: 'short' })} ${now.getFullYear()}`;

  const refresh = async () => {
    try {
      await queryClient.refetchQueries({ queryKey: ['dashboard'] });
      toast.success('Dashboard refreshed', 'Statistics are up to date.');
    } catch {
      toast.error('Refresh failed', 'Could not reach the dashboard API.');
    }
  };

  if (isLoading) return <PageLoader label="Loading your dashboard…" />;

  const r = stats?.recent ?? {};
  const cards = [
    { label: 'Employees', sub: 'Total team members', value: stats?.org?.activeUsers ?? 0, delta: r.users, icon: Users, cornerIcon: UsersRound, href: '/employees', tone: 'blue' as const },
    { label: 'Departments', sub: 'Active departments', value: stats?.org?.departments ?? 0, delta: r.departments, icon: Network, cornerIcon: BarChart3, href: '/departments', tone: 'purple' as const },
    { label: 'Active Projects', sub: 'Currently active', value: stats?.org?.activeProjects ?? 0, delta: r.projects, icon: FolderOpen, cornerIcon: BarChart3, href: '/projects', tone: 'green' as const },
    { label: 'Total Tasks', sub: 'All assigned tasks', value: stats?.tasks?.total ?? 0, delta: r.tasks, icon: SquareCheckBig, cornerIcon: BarChart3, href: '/tasks', tone: 'orange' as const },
    { label: 'In Review', sub: 'Pending review', value: stats?.approvals?.inReview ?? 0, delta: r.inReview, deltaTitle: 'Entered review in the last 7 days', icon: Send, cornerIcon: FileText, href: '/tasks?status=in_review', tone: 'pink' as const },
    { label: 'Overdue', sub: 'Past due tasks', value: stats?.tasks?.overdue ?? 0, delta: r.overdue, deltaTitle: 'Became overdue in the last 7 days', icon: AlertTriangle, href: '/tasks?overdue=true', tone: 'red' as const },
    { label: 'Pending Leave', sub: 'Awaiting approval', value: stats?.hr?.pendingLeave ?? 0, delta: r.pendingLeave, icon: CalendarRange, cornerIcon: CalendarDays, href: '/leave', tone: 'sky' as const },
    { label: 'Creative + Video Queue', sub: 'Items in queue', value: (stats?.approvals?.pendingCreatives ?? 0) + (stats?.approvals?.pendingVideos ?? 0), delta: r.approvals, deltaTitle: 'Requests created in the last 7 days', icon: Palette, cornerIcon: Clapperboard, href: '/creative', tone: 'violet' as const },
  ];

  const departments: any[] = stats?.departmentStats ?? [];
  const maxActive = Math.max(1, ...departments.map((d) => d.total - d.completed));
  const notifications: any[] = stats?.recentNotifications ?? [];
  const deadlines: any[] = stats?.upcomingDeadlines ?? [];
  const trend: TrendPoint[] = stats?.trend ?? [];

  return (
    <>
      {isError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-500/10/90 px-4 py-3 text-sm text-rose-700 dark:text-rose-400">
          Couldn&apos;t refresh dashboard statistics. Showing the last loaded data.
        </div>
      )}
    </>
  );
}
