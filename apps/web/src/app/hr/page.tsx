'use client';

import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { fmtDate, fullName, initials, timeAgo } from '@/lib/format';
import { Users, CalendarOff, Clock, Network, AlertTriangle, UserPlus, CheckSquare, FolderKanban } from 'lucide-react';
import Link from 'next/link';
import { StatCard } from '@/components/ui/stat-card';
import { PendingApprovals } from '@/components/pending-approvals';
import { HrProjectsAccess } from '@/components/hr-projects-access';
import { Stagger } from '@/components/ui/motion';
import { useHrDashboardStats } from '@/lib/hooks/dashboard';
import { DeliverableZone } from '@/components/deliverable-zone';
import { TaskProgressOverview } from '@/components/task-progress-overview';
import { useRouter } from 'next/navigation';

export default function HRDashboard() {
  const router = useRouter();
  const { data: stats } = useHrDashboardStats();

  const { data: leaveData } = useQuery({
    queryKey: ['leave-pending'],
    queryFn: () => api.get('/leave', { params: { status: 'pending' } }).then((r) => r.data),
  });

  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
  });

  const { data: attendanceData } = useQuery({
    queryKey: ['attendance-today-all'],
    queryFn: () => api.get('/attendance').then((r) => r.data),
  });

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () => api.get('/departments').then((r) => r.data),
  });

  const { data: tasksData } = useQuery({
    queryKey: ['hr-all-tasks'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
    staleTime: 30_000,
  });

  const { data: projectsData } = useQuery({
    queryKey: ['hr-projects'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
    staleTime: 30_000,
  });

  const pendingLeave = leaveData ?? [];
  const users = usersData ?? [];
  const todayAttendance = (attendanceData ?? []).filter((r: any) => new Date(r.date).toDateString() === new Date().toDateString());
  const presentToday = todayAttendance.filter((r: any) => r.status === 'present').length;
  const newJoiners = users.filter((u: any) => u.employeeProfile?.dateOfJoining && new Date(u.employeeProfile.dateOfJoining) > new Date(Date.now() - 30 * 86400000));

  const decide = async (id: string, action: 'approve' | 'reject') => {
    await api.post(`/leave/${id}/decide`, { action });
    window.location.reload();
  };

  const hrTasks = tasksData?.tasks ?? [];
  const hrProjects = (projectsData?.projects ?? []).filter((p: any) => !['cancelled'].includes(p.status));

  const cards = [
    { label: 'Total Employees', sub: 'Everyone in the org', value: stats?.org?.totalUsers ?? 0, delta: stats?.recent?.users, icon: Users, href: '/employees', tone: 'blue' as const },
    { label: 'Present Today', sub: 'Checked in today', value: presentToday, icon: Clock, href: '/attendance', tone: 'green' as const },
    { label: 'Departments', sub: 'Active departments', value: stats?.org?.departments ?? (departments ?? []).length, delta: stats?.recent?.departments, icon: Network, href: '/departments', tone: 'purple' as const },
    { label: 'New This Month', sub: 'Joined in 30 days', value: newJoiners.length, icon: UserPlus, href: '/employees', tone: 'pink' as const },
    { label: 'Pending Leave', sub: 'Awaiting decision', value: pendingLeave.length, delta: stats?.recent?.pendingLeave, icon: CalendarOff, href: '/leave', tone: 'amber' as const },
    { label: 'HR Tasks', sub: 'Visible to HR', value: hrTasks.length, icon: CheckSquare, href: '/tasks', tone: 'orange' as const },
    { label: 'Overdue Tasks', sub: 'Past due', value: stats?.tasks?.overdue ?? 0, delta: stats?.recent?.overdue, icon: AlertTriangle, href: '/tasks?overdue=true', tone: 'red' as const },
    { label: 'Approved Projects', sub: 'Live projects', value: hrProjects.length, icon: FolderKanban, href: '/projects', tone: 'emerald' as const },
  ];

  return (
    <></>
  );
}
