'use client';

import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { RemoteTaskControls } from '@/components/remote-task-controls';
import { TaskProgressBar } from '@/components/task-progress-bar';
import { UrgentAlarm } from '@/components/urgent-alarm';
import { CelebrationBurst } from '@/components/ui/celebration';
import { useCompletionCelebration } from '@/lib/use-sound-prefs';
import { fmtDate, isOverdue, timeAgo } from '@/lib/format';
import { CheckSquare, Clock, Send, AlertTriangle, Megaphone, CheckCheck, MessageCircle, FolderKanban, Palette, Clapperboard } from 'lucide-react';
import { TaskBreakdownTabs } from '@/components/task-breakdown';
import { DeliverableZone } from '@/components/deliverable-zone';
import { TaskProgressOverview } from '@/components/task-progress-overview';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { StatCard } from '@/components/ui/stat-card';
import { Stagger } from '@/components/ui/motion';
import { useMyDashboardStats } from '@/lib/hooks/dashboard';
import { getTaskDeliverableCategory } from '@/components/deliverable-zone';

export default function EmployeeDashboard() {
  const router = useRouter();
  const { celebrating } = useCompletionCelebration();

  const { data: stats } = useMyDashboardStats();

  const { data: tasksData, isLoading } = useQuery({
    queryKey: ['my-tasks'],
    queryFn: () => api.get('/tasks/my', { params: { limit: 50 } }).then((r) => r.data),
  });

  const { data: announcements } = useQuery({
    queryKey: ['announcements'],
    queryFn: () => api.get('/announcements').then((r) => r.data),
  });

  const tasks: any[] = tasksData?.tasks ?? [];
  const now = new Date();

  const inProgress = tasks.filter((t) => t.status === 'in_progress');
  const inReview = tasks.filter((t) => t.status === 'in_review');
  const overdue = tasks.filter((t) => isOverdue(t.deadline, t.status));
  const completed = tasks.filter((t) => t.status === 'completed').slice(0, 5);
  const waAlertTasks = tasks.filter((t) => ['client_review', 'in_review'].includes(t.status) || (t.creativeStage ?? 0) >= 2);
  const doneCount = tasks.filter((t) => ['completed', 'approved'].includes(t.status)).length;
  const myProjects = new Set(tasks.map((t) => t.project?.id ?? t.project?.name).filter(Boolean)).size;
  const myCreatives = tasks.filter((t) => getTaskDeliverableCategory(t) === 'creative').length;
  const myVideos = tasks.filter((t) => getTaskDeliverableCategory(t) === 'video').length;

  const cards = [
    { label: 'My Projects', sub: 'Projects I work on', value: myProjects, icon: FolderKanban, tone: 'green' as const },
    { label: 'My Assigned Tasks', sub: 'All my tasks', value: tasks.length, icon: CheckSquare, tone: 'blue' as const },
    { label: 'In Progress', sub: 'Being worked on', value: inProgress.length, icon: Clock, tone: 'sky' as const },
    { label: 'Completed', sub: 'All time', value: stats?.tasks?.my?.completed ?? doneCount, icon: CheckCheck, tone: 'emerald' as const },
    { label: 'In Review', sub: 'Pending review', value: inReview.length, icon: Send, tone: 'purple' as const },
    { label: 'Overdue', sub: 'Past due', value: overdue.length, icon: AlertTriangle, tone: 'red' as const },
    { label: 'My Creatives', sub: 'Static, banners, design', value: myCreatives, icon: Palette, tone: 'pink' as const },
    { label: 'My Videos', sub: 'Reels, edits, motion', value: myVideos, icon: Clapperboard, tone: 'violet' as const },
  ];

  return (
    <>
      <CelebrationBurst active={celebrating} />
      <UrgentAlarm tasks={tasks} />
    </>
  );
}
