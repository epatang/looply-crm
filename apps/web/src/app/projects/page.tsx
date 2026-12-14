'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Plus, Filter, Search, MoreHorizontal, Calendar, Users, TrendingUp, FolderKanban, X, Pencil, Trash2, Loader2, RefreshCw, ChevronDown, Check, Video, Layers, Pin, ClipboardList, SlidersHorizontal, Share2, Globe, Palette, Sparkles, ArrowRight, ArrowLeft, UserCheck, Edit3, Image } from 'lucide-react';
import { initials } from '@/lib/format';
import dynamic from 'next/dynamic';
import { AnimatePresence } from 'motion/react';
import { ManagerProjectProgressWidget } from '@/components/manager-project-progress';
import api from '@/lib/api-client';
import { useToast, errorMessage } from '@/components/ui/toast';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { PROJECT_SERVICES, dueDateFor, fmtShortDate, todayInputValue } from '@/lib/smm-template';
import {
  WORKFLOW_MILESTONES, buildDefaultDeliverables, approvalRoute,
  decodeTemplateInstructions, type WorkflowMilestone, type Deliverable, type ProjectTemplateData,
} from '@/lib/project-templates';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { SlimProgressBar, buildProjectStats } from '@/components/team-progress-overview';
import { ProjectVelocityOverview } from '@/components/project-velocity-overview';
import { DeliverableZone } from '@/components/deliverable-zone';
import { BUCKETS, candidateText } from '@/lib/autoAssign';
import { createMeetingRoom } from '@/lib/meet';
// Heavy sections lazy-load only when the page actually renders them
const ProjectMetricDeck = dynamic(() => import('@/components/project-metric-deck').then((m) => m.ProjectMetricDeck), { ssr: false });
const ProjectAnalytics = dynamic(() => import('@/components/project-analytics').then((m) => m.ProjectAnalytics), { ssr: false });
const ContentCalendar = dynamic(() => import('@/components/content-calendar').then((m) => m.ContentCalendar), { ssr: false });
const ProjectAllotment = dynamic(() => import('@/components/project-allotment').then((m) => m.ProjectAllotment), { ssr: false });
const ProjectDetailDrawer = dynamic(() => import('@/components/project-detail-drawer').then((m) => m.ProjectDetailDrawer), { ssr: false });
const MetricFullscreen = dynamic(() => import('@/components/project-metric-deck').then((m) => m.MetricFullscreen), { ssr: false });
import { AnimatedEmptyState } from '@/components/animated-empty-state';
import { EmployeeProjectsView } from '@/components/employee-projects';
import { DateTimePicker } from '@/components/ui/date-time-picker';

const LEAD_ROLE_NAMES = ['Super Admin', 'Admin', 'Project Manager', 'HR Manager'];
const NON_EMPLOYEE_ROLES = [...LEAD_ROLE_NAMES, 'Client'];

interface Project {
  id: string;
  name: string;
  description?: string;
  section?: string;
  status: string;
  priority: string;
  startDate?: string;
  deadline?: string;
  progress: number;
  client?: {
    id: string;
    name: string;
  };
  owner: {
    id: string;
    firstName: string;
    lastName: string;
  };
  members: Array<{
    user: {
      id: string;
      firstName: string;
      lastName: string;
    };
  }>;
  _count?: {
    tasks: number;
  };
  projectType?: string;
  tenureUnit?: string;
  tenureValue?: number;
  planStructure?: string;
  service?: string;
  currentCycle?: number;
  cycleStartDate?: string;
}

const SERVICE_ICONS: Record<string, typeof Search> = {
  smm: Share2, website: Globe, seo: Search, performance_ads: TrendingUp, branding: Palette, other: Sparkles,
};
const WIZARD_STEPS = [
  { n: 1, label: 'Project Basics' },
  { n: 2, label: 'Team & Role Assignment' },
  { n: 3, label: 'Workflow & Deliverables' },
];

/* Workflow template model lives in @/lib/project-templates (shared with Templates page) */

const TASK_DOT: Record<string, string> = {
  completed: 'bg-emerald-500',
  approved: 'bg-emerald-500',
  in_progress: 'bg-amber-500',
  in_review: 'bg-sky-500',
  changes_requested: 'bg-amber-500',
  todo: 'bg-slate-300',
  on_hold: 'bg-slate-300',
};

const TASK_PILL: Record<string, { label: string; cls: string }> = {
  completed: { label: 'Completed', cls: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  approved: { label: 'Completed', cls: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  in_progress: { label: 'In Progress', cls: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  in_review: { label: 'Internal Review', cls: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400' },
  changes_requested: { label: 'Revisions Required', cls: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400' },
};
const taskPillOf = (s: string) => TASK_PILL[s] ?? { label: 'Not Started', cls: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300' };

const SECTIONS = [
  { value: 'all', label: 'All Sections' },
  { value: 'corporate', label: 'Corporate' },
  { value: 'it', label: 'IT' },
  { value: 'facilities', label: 'Facilities' },
  { value: 'template_set', label: 'Template Set' },
  { value: 'floors', label: 'Floors' },
  { value: 'work', label: 'Work' },
];

export default function ProjectsPage() {
  const { user, role } = useAuth();
  const router = useRouter();
  const [meetStartingId, setMeetStartingId] = useState<string | null>(null);
  const currentUserIsManager = isManager(role);
  const [filter, setFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [allotOpen, setAllotOpen] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [taskProject, setTaskProject] = useState<Project | null>(null);
  const [newProject, setNewProject] = useState({
    name: '',
    description: '',
    status: 'planning',
    priority: 'medium',
    section: 'corporate',
    startDate: '',
    deadline: '',
  });
  const [formError, setFormError] = useState('');
  const toast = useToast();
  const queryClient = useQueryClient();

  // Smart create-project wizard state (zero manual task-date entry)
  const emptySmart = {
    name: '',
    description: '',
    startDate: todayInputValue(),
    projectType: 'recurring',
    tenureUnit: 'months',
    tenureValue: 1,
    planStructure: 'fixed',
    service: 'smm',
    managerId: '',
    employeeIds: [] as string[],
  };
  const [smart, setSmart] = useState(emptySmart);
  const [autoTeam, setAutoTeam] = useState(true);
  const [teamOpen, setTeamOpen] = useState(false);
  const [deliverables, setDeliverables] = useState<Deliverable[]>(buildDefaultDeliverables);
  const [milestones, setMilestones] = useState<WorkflowMilestone[]>(WORKFLOW_MILESTONES);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [schedOpen, setSchedOpen] = useState(false);
  const [schedFilter, setSchedFilter] = useState<'all' | 'creative' | 'reel'>('all');
  const [cadence, setCadence] = useState<'custom' | '3day' | 'alt'>('custom');
  const [day1Owner, setDay1Owner] = useState('Prachi');
  const autoPickedRef = useRef(false);
  const skipTemplateResetRef = useRef(false);
  const [customTasks, setCustomTasks] = useState<{ title: string; dayOffset: number }[]>([]);
  const [createStep, setCreateStep] = useState(1);

  const { data: projectsData, isLoading } = useQuery({
    queryKey: ['projects', { status: filter, section: sectionFilter }],
    queryFn: () => api.get('/projects', {
      params: {
        ...(filter !== 'all' && { status: filter }),
        ...(sectionFilter !== 'all' && { section: sectionFilter }),
      }
    }).then(res => res.data),
  });

  // Project workflow templates (shared store with the Templates page)
  const { data: templatesData } = useQuery({
    queryKey: ['templates'],
    queryFn: () => api.get('/templates').then((r) => r.data),
    staleTime: 30_000,
  });
  const projectTemplates = useMemo(() => {
    const list = templatesData?.templates ?? templatesData ?? [];
    return list
      .map((t: any) => ({ id: t.id, name: t.name, service: t.category, data: decodeTemplateInstructions(t.instructions) }))
      .filter((t: any) => t.data);
  }, [templatesData]);

  const applyTemplateData = (data: ProjectTemplateData, templateId?: string) => {
    setMilestones(data.milestones?.length ? data.milestones : WORKFLOW_MILESTONES);
    setDeliverables(data.deliverables?.length ? data.deliverables : buildDefaultDeliverables());
    if (data.day1Owner) setDay1Owner(data.day1Owner);
    if (templateId !== undefined) setSelectedTemplateId(templateId);
    const tenureNum = Number((data.tenure ?? '').match(/\d+/)?.[0]);
    if (Number.isFinite(tenureNum) && tenureNum > 0) setSmart((s) => ({ ...s, tenureValue: tenureNum }));
  };

  const selectTemplate = (id: string) => {
    setSelectedTemplateId(id);
    if (!id) {
      setMilestones(WORKFLOW_MILESTONES);
      setDeliverables(buildDefaultDeliverables());
      setDay1Owner('Prachi');
      return;
    }
    const t = projectTemplates.find((x: any) => x.id === id);
    if (t?.data) applyTemplateData(t.data, id);
  };

  // Team directory for the Assign Project section + drawer pickers
  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: showCreateModal || !!taskProject || allotOpen,
  });

  const allUsers: any[] = usersData ?? [];
  const leadOptions = allUsers.filter(
    (u) => u.isActive !== false && (u.roleNames ?? []).some((r: string) => LEAD_ROLE_NAMES.includes(r)),
  );
  const employeeOptions = useMemo(() => {
    const seen = new Set<string>();
    return allUsers.filter((u) => {
      if (u.isActive === false || (u.roleNames ?? []).some((r: string) => NON_EMPLOYEE_ROLES.includes(r))) return false;
      const key = u.id ?? u.email;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [allUsers]);

  // Pool for smart auto-pick: employees + Project Managers (deduped by id/email)
  const assignablePool = useMemo(() => {
    const seen = new Set<string>();
    const pool: any[] = [];
    for (const u of [...employeeOptions, ...allUsers.filter((x) => x.isActive !== false && (x.roleNames ?? []).includes('Project Manager'))]) {
      const key = u.id ?? u.email;
      if (seen.has(key)) continue;
      seen.add(key);
      pool.push(u);
    }
    return pool;
  }, [allUsers, employeeOptions]);

  const roleLabelOf = (u: any) => u?.employeeProfile?.designation ?? u?.roleNames?.[0] ?? 'Employee';

  // Candidates for client-side role matching (preview badges in the modal)
  const assignCandidates = useMemo(
    () => assignablePool.map((u) => ({ id: u.id, name: fullName(u), text: candidateText(u) })),
    [assignablePool],
  );
  const autoPickRoles = () => {
    const picked: string[] = [];
    for (const bucket of BUCKETS) {
      const hit = assignablePool.find((u) => bucket.member.test(candidateText(u)));
      if (hit && !picked.includes(hit.id)) picked.push(hit.id);
    }
    return picked.length ? picked : assignablePool.map((u) => u.id);
  };

  // Auto-select one specialist per role bucket when "Auto-Assign Team & Tasks by Role" is on
  useEffect(() => {
    if (!showCreateModal) { autoPickedRef.current = false; return; }
    if (!autoTeam || autoPickedRef.current || !assignablePool.length) return;
    const picked: string[] = [];
    for (const bucket of BUCKETS) {
      const hit = assignablePool.find((u) => bucket.member.test(candidateText(u)));
      if (hit && !picked.includes(hit.id)) picked.push(hit.id);
    }
    autoPickedRef.current = true;
    // Specialists matched → pre-select them; none matched → select the whole
    // pool so execution tasks still spread across every team employee.
    const next = picked.length ? picked : assignablePool.map((u) => u.id);
    if (next.length) setSmart((s) => (s.employeeIds.length ? s : { ...s, employeeIds: next }));
  }, [showCreateModal, autoTeam, assignablePool]);

  // Auto-select the logged-in manager/admin as project lead when the modal opens
  useEffect(() => {
    if (showCreateModal && currentUserIsManager && user?.id && !smart.managerId) {
      setSmart((s) => ({ ...s, managerId: user.id }));
    }
  }, [showCreateModal, currentUserIsManager, user?.id, smart.managerId]);

  // Reset wizard state whenever the create modal opens
  useEffect(() => {
    if (showCreateModal) {
      setCreateStep(1);
      if (!skipTemplateResetRef.current) {
        setDeliverables(buildDefaultDeliverables());
        setMilestones(WORKFLOW_MILESTONES);
        setSelectedTemplateId('');
        setDay1Owner('Prachi');
      }
      skipTemplateResetRef.current = false;
      setSchedOpen(false);
      setSchedFilter('all');
      setCadence('custom');
    }
  }, [showCreateModal]);

  // "Use in New Project" handoff: /projects?template=<id> pre-loads the template
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const id = new URLSearchParams(window.location.search).get('template');
    if (!id) return;
    window.history.replaceState({}, '', window.location.pathname);
    api.get(`/templates/${id}`).then((r) => {
      const data = decodeTemplateInstructions(r.data?.instructions);
      if (!data) return;
      setSmart((s) => ({ ...s, planStructure: 'fixed' }));
      applyTemplateData(data, id);
      skipTemplateResetRef.current = true;
      setShowCreateModal(true);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createProjectMutation = useMutation({
    mutationFn: (projectData: any) => api.post('/projects', projectData).then(res => res.data),
    onSuccess: (created: any) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      setShowCreateModal(false);
      setNewProject({
        name: '',
        description: '',
        status: 'planning',
        priority: 'medium',
        section: 'corporate',
        startDate: '',
        deadline: '',
      });
      setSmart(emptySmart);
      setDeliverables(buildDefaultDeliverables());
      setMilestones(WORKFLOW_MILESTONES);
      setSelectedTemplateId('');
      setSchedOpen(false);
      setSchedFilter('all');
      setCadence('custom');
      setDay1Owner('Prachi');
      setCustomTasks([]);
      setTeamOpen(false);
      setAutoTeam(true);
      setFormError('');
      const auto = created?.autoAssigned;
      const roleSummary = auto?.byRole && Object.keys(auto.byRole).length
        ? ` Auto-assigned ${auto.count} tasks by role: ${Object.entries(auto.byRole).map(([r, n]) => `${r} ×${n}`).join(', ')}.`
        : '';
      toast.success('Project created', `"${created?.name ?? 'Project'}" is now in your projects list.${roleSummary}`);
    },
    onError: (e: any) => setFormError(errorMessage(e)),
  });

  const generateCycleMutation = useMutation({
    mutationFn: (id: string) => api.post(`/projects/${id}/cycles`).then((r) => r.data),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast.success('Next cycle generated', `${data?.tasksCreated ?? 0} auto-dated tasks scheduled for cycle ${data?.cycle}.`);
    },
    onError: (e: any) => toast.error('Could not generate cycle', errorMessage(e)),
  });

  const smartAssignMutation = useMutation({
    mutationFn: (id: string) => api.post(`/projects/${id}/smart-assign`).then((r) => r.data),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Smart auto-assign complete', `${data?.assigned ?? 0} tasks assigned by role.`);
    },
    onError: (e: any) => toast.error('Smart auto-assign failed', errorMessage(e)),
  });

  const updateProjectMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.put(`/projects/${id}`, data).then(res => res.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      setShowEditModal(false);
      setSelectedProject(null);
      setFormError('');
      toast.success('Project updated');
    },
    onError: (e: any) => setFormError(errorMessage(e)),
  });

  const deleteProjectMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/projects/${id}`).then(res => res.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const projects = projectsData?.projects || [];

  // The projects endpoint backfills unassigned project tasks server-side —
  // refetch tasks once project data arrives so assignee pills stay in sync.
  useEffect(() => {
    if (projectsData?.projects?.length) {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    }
  }, [projectsData, queryClient]);

  // Live task data powers the auto-calculated per-project progress bars
  const { data: tasksData } = useQuery({
    queryKey: ['tasks', 'progress-overview'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
  });
  const projectStats = new Map(
    buildProjectStats(tasksData?.tasks ?? [], projects).map((s) => [s.projectId, s]),
  );

  // Tasks grouped per project, active/upcoming first — powers card previews + drawer
  const tasksByProject = useMemo(() => {
    const rank = (s: string) =>
      ({ in_progress: 0, in_review: 1, changes_requested: 2, todo: 3, on_hold: 4, completed: 5, approved: 6, cancelled: 7 } as Record<string, number>)[s] ?? 8;
    const map = new Map<string, any[]>();
    for (const t of tasksData?.tasks ?? []) {
      if (!t.projectId) continue;
      if (!map.has(t.projectId)) map.set(t.projectId, []);
      map.get(t.projectId)!.push(t);
    }
    for (const arr of map.values()) {
      arr.sort(
        (a, b) =>
          rank(a.status) - rank(b.status) ||
          (a.dayOffset ?? 999) - (b.dayOffset ?? 999) ||
          new Date(a.deadline ?? 0).getTime() - new Date(b.deadline ?? 0).getTime(),
      );
    }
    return map;
  }, [tasksData]);

  // Data for the analytics → fullscreen task-view bridge
  const allTasks = tasksData?.tasks ?? [];
  const DONE_STATUSES = ['completed', 'approved'];
  const metricClients = useMemo(() => {
    const map = new Map<string, { name: string; projects: any[] }>();
    for (const p of projects) {
      const name = p.client?.name ?? 'No client';
      if (!map.has(name)) map.set(name, { name, projects: [] });
      map.get(name)!.projects.push(p);
    }
    return [...map.values()].sort((a, b) => b.projects.length - a.projects.length);
  }, [projects]);
  const metricActive = useMemo(() => allTasks.filter((t: any) => !DONE_STATUSES.includes(t.status) && t.status !== 'cancelled'), [allTasks]);
  const metricDue = useMemo(() => allTasks.filter((t: any) => {
    if (DONE_STATUSES.includes(t.status) || t.status === 'cancelled' || !t.deadline) return false;
    return new Date(t.deadline).getTime() <= Date.now() + 7 * 86400000;
  }).sort((a: any, b: any) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime()), [allTasks]);
  const metricDone = useMemo(() => allTasks.filter((t: any) => DONE_STATUSES.includes(t.status)), [allTasks]);
  const [taskView, setTaskView] = useState<null | 'active' | 'due' | 'done'>(null);

  // Team-lead summaries: group each project's tasks under its manager/lead
  const managerSummaries = useMemo(() => {
    const userById = new Map((allUsers ?? []).map((u: any) => [u.id, u]));
    const map = new Map<string, { id: string; name: string; user?: any; tasks: any[] }>();
    for (const p of projects) {
      const mid = p.managerId ?? p.manager?.id ?? p.leadId ?? p.ownerId;
      const mu = mid ? userById.get(mid) : null;
      const name = mu ? `${mu.firstName ?? ''} ${mu.lastName ?? ''}`.trim() : p.manager?.name ?? p.name ?? 'Team Lead';
      const key = mid ?? `proj-${p.id}`;
      if (!map.has(key)) map.set(key, { id: key, name, user: mu, tasks: [] });
      map.get(key)!.tasks.push(...(tasksByProject.get(p.id) ?? []));
    }
    return [...map.values()].filter((m) => m.tasks.length > 0);
  }, [projects, tasksByProject, allUsers]);

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      planning: 'bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 border-gray-200 dark:border-zinc-800',
      active: 'bg-brand-100 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-500/30',
      on_hold: 'bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 border-gray-200 dark:border-zinc-800',
      completed: 'bg-brand-100 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-500/30',
      cancelled: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/30',
    };
    return colors[status] || colors.planning;
  };

  const getPriorityColor = (priority: string) => {
    const colors: Record<string, string> = {
      low: 'bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 border-gray-200 dark:border-zinc-800',
      medium: 'bg-brand-100 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-500/30',
      high: 'bg-white dark:bg-[#111113] text-gray-900 dark:text-zinc-100 border-gray-400',
      urgent: 'bg-gray-900 text-white border-gray-900',
    };
    return colors[priority] || colors.medium;
  };

  const filteredProjects = projects.filter((project: Project) =>
    project.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    project.description?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleEditProject = (project: Project) => {
    setSelectedProject(project);
    setNewProject({
      name: project.name,
      description: project.description || '',
      status: project.status,
      priority: project.priority,
      section: project.section || 'corporate',
      startDate: project.startDate ? new Date(project.startDate).toISOString().split('T')[0] : '',
      deadline: project.deadline ? new Date(project.deadline).toISOString().split('T')[0] : '',
    });
    setShowEditModal(true);
  };

  const handleDeleteProject = (id: string) => {
    if (confirm('Are you sure you want to delete this project? This will also delete all associated tasks.')) {
      deleteProjectMutation.mutate(id);
    }
  };

  // Employees get a dedicated assigned-projects view instead of the manager console.
  if (role === 'employee') {
    return <EmployeeProjectsView />;
  }

  return (
    <div className="space-y-6">
      <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-zinc-100">Projects</h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">Manage and track your projects</p>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row">
          <Button
            variant="outline"
            className="w-full justify-center whitespace-nowrap border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10/60 px-3.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 shadow-sm hover:bg-emerald-50 dark:bg-emerald-500/10 sm:w-auto sm:text-sm"
            onClick={() => setAllotOpen(true)}
          >
            <Layers className="mr-2 h-4 w-4" />
            Project Allotment
          </Button>
          <Button
            className="w-full justify-center whitespace-nowrap bg-brand-600 px-3.5 py-2 text-xs text-white shadow-sm hover:bg-brand-700 sm:w-auto sm:text-sm"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus className="mr-2 h-4 w-4" />
            New Project
          </Button>
        </div>
      </div>

      {/* Top metric tabs — click any card for a fullscreen filtered view */}
      <ProjectMetricDeck projects={projects} tasks={tasksData?.tasks ?? []} />

      {/* Visual analytics: weekly trend + completion donut */}
      <ProjectAnalytics
        tasks={allTasks}
        onStatusClick={(s) => setTaskView(s === 'overdue' ? 'due' : s === 'done' ? 'done' : 'active')}
      />

      {/* Team Lead progress — crowned manager widgets per project manager */}
      {managerSummaries.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white/80 dark:bg-[#111113]/80 p-4 shadow-sm backdrop-blur-sm">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">Team Lead Progress</p>
          <div className="flex gap-4 overflow-x-auto pb-1">
            {managerSummaries.map((m) => (
              <div key={m.id} className="w-56 shrink-0">
                <ManagerProjectProgressWidget tasks={m.tasks} manager={m.user} label={m.name} />
              </div>
            ))}
          </div>
        </div>
      )}

      <Card className="border-gray-200 dark:border-zinc-800 shadow-sm">
        <CardContent className="p-4">
          <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
            <div className="relative w-full sm:min-w-[200px] sm:max-w-md sm:flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
              <input
                type="search"
                placeholder="Search projects..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-[#1B1B1D] py-2 pl-10 pr-4 text-sm text-gray-900 dark:text-zinc-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all"
              />
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Filter className="h-4 w-4 shrink-0 text-gray-500 dark:text-zinc-400" />
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="w-full min-w-0 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all"
              >
                <option value="all">All Status</option>
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="on_hold">On Hold</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <FolderKanban className="h-4 w-4 shrink-0 text-gray-500 dark:text-zinc-400" />
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="w-full min-w-0 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all"
              >
                {SECTIONS.map(section => (
                  <option key={section.value} value={section.value}>{section.label}</option>
                ))}
              </select>
            </div>
            {(searchQuery || filter !== 'all' || sectionFilter !== 'all') && (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setFilter('all'); setSectionFilter('all'); }}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 text-xs font-bold text-emerald-700 dark:text-emerald-400 transition hover:bg-emerald-100 dark:bg-emerald-500/15"
              >
                <span className="rounded-full bg-emerald-600 px-1.5 py-px text-[10px] font-extrabold text-white">
                  {[searchQuery, filter !== 'all', sectionFilter !== 'all'].filter(Boolean).length}
                </span>
                Active filters · Clear
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Executive analytics: project completion + 24-day sprint velocity */}
      <ProjectVelocityOverview />

      {/* Live production deliverable counts across all project tasks */}
      <DeliverableZone tasks={tasksData?.tasks ?? [...tasksByProject.values()].flat()} projectWise />

      {/* Content Calendar & Social Posting Tracker */}
      <div id="content-calendar">
        <ContentCalendar projects={projects} tasks={tasksData?.tasks ?? []} />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="text-gray-500 dark:text-zinc-400">Loading projects...</div>
        </div>
      ) : filteredProjects.length === 0 ? (
        <Card className="border-gray-200 dark:border-zinc-800 shadow-sm">
          <CardContent className="p-0">
            <AnimatedEmptyState
              title="No projects found"
              hint={searchQuery || filter !== 'all' || sectionFilter !== 'all' ? 'Try clearing your filters to see more projects.' : 'Create your first project to start tracking deliverables.'}
              actionLabel="Create Your First Project"
              onAction={() => setShowCreateModal(true)}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 stagger">
          {filteredProjects.map((project: Project) => {
            const cardTasks: any[] = tasksByProject.get(project.id) ?? [];
            const previewTasks = cardTasks.slice(0, 3);
            const remainingTasks = Math.max(0, cardTasks.length - previewTasks.length);
            const doneCount = cardTasks.filter((t) => ['completed', 'approved'].includes(t.status)).length;
            const activeCount = cardTasks.filter((t) => ['in_progress', 'in_review', 'changes_requested'].includes(t.status)).length;
            const todoCount = cardTasks.filter((t) => ['todo', 'on_hold'].includes(t.status)).length;
            const unassignedPreview = cardTasks.filter((t) => !(t.assignees?.length)).length;
            return (
            <Card
              key={project.id}
              onClick={() => setTaskProject(project)}
              className="card-premium cursor-pointer transition-shadow hover:shadow-xl"
            >
              <CardContent className="p-0">
                {/* health accent strip */}
                {(() => {
                  const stat = projectStats.get(project.id);
                  const pct = stat?.progress ?? project.progress ?? 0;
                  const isDone = project.status === 'completed' || pct >= 100;
                  const isLate = !isDone && project.deadline && new Date(project.deadline) < new Date();
                  return (
                    <div className={cn('h-1.5 w-full rounded-t-[inherit]', isDone ? 'bg-gradient-to-r from-slate-300 to-slate-400' : isLate ? 'bg-gradient-to-r from-rose-400 to-orange-400' : 'bg-gradient-to-r from-emerald-400 via-teal-400 to-emerald-400')} />
                  );
                })()}
                <div className="p-5">
                  {/* title + meta + quick actions */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-[15px] font-extrabold tracking-tight text-slate-900 dark:text-zinc-100">{project.name}</h3>
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', project.status === 'active' ? 'bg-emerald-500' : project.status === 'completed' ? 'bg-slate-400' : 'bg-amber-500')} />
                      </div>
                      <p className="mt-0.5 truncate text-[10.5px] font-semibold text-slate-400">
                        {SECTIONS.find(s => s.value === project.section)?.label || project.section}
                        {project.service ? ` • ${PROJECT_SERVICES.find(s => s.value === project.service)?.label ?? project.service}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        title="Content Calendar"
                        onClick={() => document.getElementById('content-calendar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-emerald-600 dark:text-emerald-400"
                      >
                        <Calendar className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Start HD video meeting"
                        disabled={meetStartingId === project.id}
                        onClick={async () => {
                          setMeetStartingId(project.id);
                          try {
                            const id = await createMeetingRoom({
                              title: `${project.name} — Client Meeting`,
                              projectId: project.id,
                              projectName: project.name,
                              clientId: project.client?.id,
                              clientName: project.client?.name,
                              hostName: user ? fullName(user) || user.email : 'Host',
                            });
                            router.push(`/meet/${id}`);
                          } catch {
                            setMeetStartingId(null);
                            toast?.error?.('Could not start meeting');
                          }
                        }}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-emerald-600 dark:text-emerald-400 disabled:opacity-50"
                      >
                        {meetStartingId === project.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
                      </button>
                      <DropdownMenu
                        trigger={
                          <Button variant="ghost" size="icon" className="h-7 w-7">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        }
                      >
                        {project.projectType === 'recurring' && (
                          <DropdownMenuItem onClick={() => generateCycleMutation.mutate(project.id)}>
                            <RefreshCw className="h-4 w-4 mr-2 inline" />
                            Generate Next Cycle{(project.currentCycle ?? 1) > 1 ? ` (Cycle ${project.currentCycle})` : ''}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => handleEditProject(project)}>
                          <Pencil className="h-4 w-4 mr-2 inline" />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDeleteProject(project.id)} danger>
                          <Trash2 className="h-4 w-4 mr-2 inline" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenu>
                    </div>
                  </div>

                  {/* cycle + priority pill */}
                  <div className="mt-2 flex items-center gap-1.5">
                    {project.projectType === 'recurring' && (
                      <span className="rounded-full bg-brand-50 dark:bg-brand-500/10 px-2 py-0.5 text-[9.5px] font-extrabold text-brand-700 dark:text-brand-300 ring-1 ring-brand-200">Cycle {project.currentCycle ?? 1}</span>
                    )}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9.5px] font-extrabold capitalize text-slate-500 ring-1 ring-slate-200">{project.priority} Priority</span>
                  </div>

                  {/* ring + deliverable counters + segmented bar */}
                  {(() => {
                    const stat = projectStats.get(project.id);
                    const pct = Math.round(Math.max(0, Math.min(100, stat?.progress ?? project.progress ?? 0)));
                    const total = stat?.total ?? project._count?.tasks ?? cardTasks.length;
                    const isDone = project.status === 'completed' || pct >= 100;
                    const isLate = !isDone && project.deadline && new Date(project.deadline) < new Date();
                    const badge = isDone
                      ? { label: 'Completed', cls: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 ring-emerald-200' }
                      : isLate
                        ? { label: 'Overdue', cls: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 ring-rose-200' }
                        : { label: 'On Track', cls: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 ring-emerald-200' };
                    const ringR = 17, ringC = 2 * Math.PI * ringR;
                    const counters = [
                      { label: 'Total', value: total, cls: 'text-slate-800 dark:text-zinc-100' },
                      { label: 'Done', value: doneCount, cls: 'text-emerald-600 dark:text-emerald-400' },
                      { label: 'Active', value: activeCount, cls: 'text-blue-600 dark:text-blue-400' },
                      { label: 'Not Started', value: todoCount, cls: 'text-slate-500 dark:text-zinc-400' },
                    ];
                    const segTotal = Math.max(1, doneCount + activeCount + todoCount);
                    return (
                      <div className="mt-4">
                        <div className="flex items-center gap-4">
                          {/* radial ring */}
                          <div className="relative h-12 w-12 shrink-0">
                            <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
                              <circle cx="22" cy="22" r={ringR} fill="none" stroke="#f4f4f5" strokeWidth="5" />
                              <circle cx="22" cy="22" r={ringR} fill="none" stroke={isLate ? '#f43f5e' : '#10b981'} strokeWidth="5" strokeLinecap="round"
                                strokeDasharray={ringC} strokeDashoffset={ringC * (1 - pct / 100)}
                                style={{ filter: `drop-shadow(0 0 3px ${isLate ? '#f43f5e' : '#10b981'}66)`, transition: 'stroke-dashoffset .7s' }} />
                            </svg>
                            <span className="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold tabular-nums text-slate-800 dark:text-zinc-100">{pct}%</span>
                          </div>
                          {/* counters */}
                          <div className="grid flex-1 grid-cols-4 gap-1.5">
                            {counters.map((c) => (
                              <div key={c.label} className="rounded-lg bg-slate-50 dark:bg-zinc-800 px-1 py-1.5 text-center ring-1 ring-slate-100 dark:ring-zinc-700">
                                <p className={cn('text-sm font-extrabold tabular-nums leading-none', c.cls)}>{c.value}</p>
                                <p className="mt-0.5 text-[8px] font-bold uppercase tracking-wide text-slate-400">{c.label}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                        {/* segmented progress bar */}
                        <div className="mt-2.5 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                          {[
                            { n: doneCount, c: '#10b981' },
                            { n: activeCount, c: '#3b82f6' },
                            { n: todoCount, c: '#cbd5e1' },
                          ].map((s, i) => (
                            <div key={i} className="h-full rounded-full transition-all duration-700" style={{ width: `${(s.n / segTotal) * 100}%`, background: s.c, minWidth: s.n ? 4 : 0 }} />
                          ))}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between">
                          <span className="text-[9.5px] font-semibold text-slate-400 tabular-nums">{doneCount} Done • {activeCount} Active • {todoCount} Not Started</span>
                          <span className={cn('rounded-full px-2 py-px text-[9px] font-extrabold ring-1', badge.cls)}>{badge.label}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* NEXT UP TASKS preview */}
                  {cardTasks.length > 0 && (
                    <div className="mt-4 rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-800/50 p-2.5">
                      <p className="mb-1.5 px-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">Next Up Tasks</p>
                      <div className="space-y-0.5">
                        {previewTasks.map((t: any) => {
                          const pill = taskPillOf(t.status);
                          const assignees: any[] = t.assignees ?? [];
                          const first = assignees[0]?.user;
                          const extra = assignees.length - 1;
                          const role = first?.employeeProfile?.designation ?? first?.roles?.[0]?.role?.name;
                          const tooltip = assignees.map((a: any) => fullName(a.user)).join(', ');
                          return (
                            <div key={t.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 transition hover:bg-white dark:bg-[#111113]">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TASK_DOT[t.status] ?? 'bg-slate-300'}`} />
                              <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-slate-700">{t.title}</span>
                              {first ? (
                                <span
                                  title={`${fullName(first)}${role ? ` • ${role}` : ''}${extra > 0 ? ` +${extra}` : ''}`}
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-[7px] font-extrabold text-white ring-2 ring-white"
                                >
                                  {initials(first.firstName, first.lastName)}
                                </span>
                              ) : (
                                <span className="h-5 w-5 shrink-0 rounded-full bg-slate-200 ring-2 ring-white" title="Unassigned" />
                              )}
                              <span className={`hidden shrink-0 rounded-full px-1.5 py-px text-[8.5px] font-bold sm:inline ${pill.cls}`}>{pill.label}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-200/60 px-1 pt-1.5">
                        <span className="text-[10px] font-semibold text-slate-400">
                          {remainingTasks > 0 ? `+ ${remainingTasks} more tasks` : `${cardTasks.length} task${cardTasks.length === 1 ? '' : 's'}`}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); document.getElementById('content-calendar')?.scrollIntoView({ behavior: 'smooth' }); }}
                          className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          Content Calendar →
                        </button>
                      </div>
                    </div>
                  )}

                  {/* footer: due + team + CTA */}
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      {project.deadline ? (
                        <span className="flex items-center gap-1.5 font-semibold text-slate-500">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" /> Due {fmtShortDate(new Date(project.deadline))}
                        </span>
                      ) : <span />}
                      <span className="flex items-center gap-1.5">
                        <span className="flex -space-x-1.5">
                          {(project.members ?? []).slice(0, 4).map((m: any) => (
                            <span key={m.user.id} title={fullName(m.user)} className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[7px] font-extrabold text-emerald-700 dark:text-emerald-400 ring-2 ring-white">
                              {initials(m.user.firstName, m.user.lastName)}
                            </span>
                          ))}
                        </span>
                        {(project.members?.length ?? 0) > 4 && <span className="rounded-full bg-slate-100 px-1.5 py-px text-[9px] font-extrabold text-slate-500 ring-1 ring-slate-200">+{project.members.length - 4}</span>}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setTaskProject(project); }}
                      className="block w-full rounded-xl bg-slate-900 py-2.5 text-center text-[11.5px] font-extrabold text-white shadow-sm transition hover:bg-slate-800"
                    >
                      View Project Workspace ({project._count?.tasks ?? cardTasks.length} Tasks) →
                    </button>
                  </div>
                </div>
              </CardContent>
            </Card>
            );
          })}
        </div>
      )}

      {/* Project detail slide-over: tasks + team */}
      {taskProject && (
        <ProjectDetailDrawer
          project={taskProject}
          tasks={tasksByProject.get(taskProject.id) ?? []}
          assignableUsers={assignablePool.length ? assignablePool : allUsers.filter((u: any) => u.isActive !== false)}
          canManage={currentUserIsManager}
          onClose={() => setTaskProject(null)}
        />
      )}

      {/* Create Project Modal — smart auto-dated wizard */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center z-50 p-2 sm:p-4 animate-fade-in">
          <Card className="mx-auto w-[94vw] max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-3xl border-slate-200/90 dark:border-zinc-800 shadow-2xl animate-scale-in">
            <CardHeader className="p-5 pb-4 sm:p-7 sm:pb-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="text-xl font-bold text-slate-900 dark:text-white">Create New Project</CardTitle>
                  <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">All task due dates are auto-computed from the start date — no manual date entry.</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 rounded-full"
                  onClick={() => setShowCreateModal(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              {/* 3-step progressive stepper */}
              <div className="mt-5 flex items-center">
                {WIZARD_STEPS.map((s, i) => {
                  const done = createStep > s.n;
                  const active = createStep === s.n;
                  return (
                    <div key={s.n} className={cn('flex items-center', i < WIZARD_STEPS.length - 1 && 'flex-1')}>
                      <button
                        type="button"
                        disabled={s.n > createStep}
                        onClick={() => setCreateStep(s.n)}
                        className="flex shrink-0 items-center gap-2 disabled:cursor-default"
                      >
                        <span className={cn(
                          'flex h-7 w-7 items-center justify-center rounded-full border-2 text-[11px] font-extrabold transition-all',
                          done && 'border-emerald-500 bg-emerald-500 text-white',
                          active && 'border-amber-500 bg-amber-50 text-amber-600 ring-4 ring-amber-100 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/15',
                          !done && !active && 'border-slate-200 bg-white text-slate-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-500',
                        )}>
                          {done ? <Check className="h-3.5 w-3.5" /> : s.n}
                        </span>
                        <span className={cn('hidden text-[11px] font-bold sm:block', active ? 'text-slate-900 dark:text-white' : done ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-zinc-500')}>
                          {s.label}
                        </span>
                      </button>
                      {i < WIZARD_STEPS.length - 1 && (
                        <span className={cn('mx-2 h-0.5 flex-1 rounded-full transition-colors', createStep > s.n ? 'bg-emerald-400' : 'bg-slate-200 dark:bg-zinc-700')} />
                      )}
                    </div>
                  );
                })}
              </div>
            </CardHeader>
            <CardContent className="p-5 pt-2 sm:p-7 sm:pt-2">
              <form onSubmit={(e) => {
                e.preventDefault();
                setFormError('');
                // Wizard gate: Enter/submit before step 3 advances instead of creating
                if (createStep === 1 && !smart.name.trim()) { setFormError('Project title is required.'); return; }
                if (createStep < 3) { setCreateStep(createStep + 1); return; }
                const taskTemplate = [
                  ...milestones.map((m) => ({
                    title: `Day ${m.day} · ${m.title}${m.day === 1 ? ` (${day1Owner})` : ''}`,
                    dayOffset: m.day,
                  })),
                  ...deliverables.map((d) => ({
                    title: `${d.type === 'reel' ? 'Reel' : 'Creative'} — ${d.title}`,
                    dayOffset: d.day,
                  })),
                  ...customTasks.filter((t) => t.title.trim() && t.dayOffset > 0),
                ];
                const projectData: any = {
                  name: smart.name,
                  description: smart.description || undefined,
                  status: 'active',
                  priority: 'medium',
                  section: 'corporate',
                  startDate: new Date(`${smart.startDate}T00:00:00`).toISOString(),
                  projectType: smart.projectType,
                  planStructure: smart.planStructure,
                  service: smart.service,
                  managerId: smart.managerId || undefined,
                  assignedEmployeeIds: smart.employeeIds.length ? smart.employeeIds : undefined,
                  ...(smart.projectType === 'recurring' && {
                    tenureUnit: smart.tenureUnit,
                    tenureValue: Number(smart.tenureValue) || 1,
                  }),
                  ...(taskTemplate.length ? { taskTemplate } : {}),
                };
                createProjectMutation.mutate(projectData);
              }} className="space-y-5">
                {formError && (
                  <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-[13px] font-medium text-rose-700 dark:text-rose-400">{formError}</div>
                )}

                {/* ============ STEP 1 — Project Basics ============ */}
                {createStep === 1 && (<>
                {/* Step 1 — title */}
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Project Title *</label>
                  <input
                    type="text"
                    value={smart.name}
                    onChange={(e) => setSmart({ ...smart, name: e.target.value })}
                    placeholder="e.g. Monthly SMM Campaign"
                    className="h-11 w-full rounded-xl border border-slate-200/80 bg-slate-100/80 px-3.5 text-sm text-gray-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    required
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Start Date</label>
                  <DateTimePicker
                    mode="date"
                    value={smart.startDate}
                    onChange={(v) => setSmart({ ...smart, startDate: v })}
                  />
                  <p className="text-[11px] text-gray-400 dark:text-zinc-500 mt-1">Day 1 of every cycle is anchored to this date.</p>
                </div>

                {/* Step 2 — project type */}
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-2 block">Project Type</label>
                  <div className="flex gap-2">
                    {(['recurring', 'one_time'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSmart({ ...smart, projectType: t })}
                        className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold transition-all ${smart.projectType === t ? 'border-amber-400 bg-amber-50 text-amber-700 shadow-sm dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-300' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-400'}`}
                      >
                        {t === 'recurring' ? <><RefreshCw className="h-4 w-4" /> Recurring</> : <><Pin className="h-4 w-4" /> One-Time</>}
                      </button>
                    ))}
                  </div>
                  {smart.projectType === 'recurring' && (
                    <div className="mt-3 grid w-full grid-cols-12 items-center gap-2 rounded-xl border border-brand-100 bg-brand-50/50 dark:bg-brand-500/10/50 p-3">
                      <span className="col-span-12 text-xs font-medium text-gray-600 dark:text-zinc-400 sm:col-span-3">Tenure:</span>
                      <select
                        value={smart.tenureUnit}
                        onChange={(e) => setSmart({ ...smart, tenureUnit: e.target.value })}
                        className="col-span-8 w-full min-w-0 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 sm:col-span-6"
                      >
                        <option value="days">Days</option>
                        <option value="weeks">Weeks</option>
                        <option value="months">Months</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={smart.tenureValue}
                        onChange={(e) => setSmart({ ...smart, tenureValue: Number(e.target.value) })}
                        className="col-span-4 w-full min-w-0 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2.5 py-2 text-center text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 sm:col-span-3"
                      />
                      <span className="col-span-12 text-xs leading-snug text-gray-500 dark:text-zinc-400">
                        {smart.tenureUnit === 'days' ? 'day(s)' : smart.tenureUnit === 'weeks' ? 'week(s)' : 'month(s)'} per cycle — use “Generate Next Cycle” on the project card to renew.
                      </span>
                    </div>
                  )}
                </div>

                {/* Step 3 — plan structure */}
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-2 block">Plan Structure</label>
                  <div className="flex gap-2">
                    {(['fixed', 'customised'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setSmart({ ...smart, planStructure: p })}
                        className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold transition-all ${smart.planStructure === p ? 'border-emerald-400 bg-emerald-50 text-emerald-700 shadow-sm dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-400'}`}
                      >
                        {p === 'fixed' ? <><ClipboardList className="h-4 w-4" /> Fixed Template</> : <><SlidersHorizontal className="h-4 w-4" /> Customised</>}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Step 4 — service */}
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-2 block">Service</label>
                  <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3">
                    {PROJECT_SERVICES.map((s) => {
                      const SvcIcon = SERVICE_ICONS[s.value] ?? Sparkles;
                      const active = smart.service === s.value;
                      return (
                        <button
                          key={s.value}
                          type="button"
                          onClick={() => setSmart({ ...smart, service: s.value })}
                          className={cn('flex w-full min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-xl border px-2 py-3 text-center text-xs font-semibold leading-tight transition-all', active ? 'border-amber-400 bg-amber-50 text-amber-700 shadow-[0_0_0_3px_rgba(245,158,11,0.12)] dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-300' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-400')}
                        >
                          <SvcIcon className="h-3.5 w-3.5 shrink-0" /> {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Workflow template picker — synced with the Templates page */}
                {smart.planStructure === 'fixed' && (
                  <div>
                    <label className="mb-2 flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                      <ClipboardList className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Workflow Template
                    </label>
                    <select
                      value={selectedTemplateId}
                      onChange={(e) => selectTemplate(e.target.value)}
                      className="h-11 w-full rounded-xl border border-slate-200/80 bg-slate-100/80 px-3.5 text-sm text-slate-800 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      <option value="">Default — SMM &amp; Ads 15-Day Workflow</option>
                      {projectTemplates
                        .filter((t: any) => !smart.service || !t.service || t.service === smart.service)
                        .map((t: any) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-400 dark:text-zinc-500">Templates are managed on the Templates page — edits sync here automatically.</p>
                  </div>
                )}

                </>) }

                {/* ============ STEP 2 — Team & Role Assignment ============ */}
                {createStep === 2 && (<>
                {/* Step 4b — assign project lead & team */}
                <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-[#1B1B1D]/60 p-4">
                  <p className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-zinc-100"><UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Assign Project</p>
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-medium text-gray-600 dark:text-zinc-400 mb-1 block">Assign Manager / Lead</label>
                      <select
                        value={smart.managerId}
                        onChange={(e) => setSmart({ ...smart, managerId: e.target.value })}
                        className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      >
                        <option value="">No lead — defaults to you</option>
                        {leadOptions.map((u) => (
                          <option key={u.id} value={u.id}>
                            {fullName(u)}{u.id === user?.id ? ' (you)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-gray-600 dark:text-zinc-400 mb-1.5 flex items-center justify-between gap-2">
                        <span>
                          Assign Team Employees{smart.employeeIds.length > 0 && (
                            <span className="ml-1.5 rounded-full bg-brand-100 dark:bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:text-brand-300">{smart.employeeIds.length} selected</span>
                          )}
                        </span>
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          <input
                            type="checkbox"
                            checked={autoTeam}
                            onChange={(e) => setAutoTeam(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-gray-300 text-emerald-600 dark:text-emerald-400"
                          />
                          Auto-Assign Team &amp; Tasks by Role
                        </label>
                      </label>
                      {/* Multi-select team dropdown */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setTeamOpen((v) => !v)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white dark:bg-[#111113] px-3.5 py-2.5 text-sm text-gray-800 dark:text-zinc-200 shadow-sm transition hover:border-emerald-300 dark:border-emerald-500/30 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {smart.employeeIds.length === 0 ? (
                              <span className="text-gray-400 dark:text-zinc-500">Select team members…</span>
                            ) : (
                              <>
                                <span className="flex -space-x-1.5">
                                  {smart.employeeIds.slice(0, 4).map((id) => {
                                    const u = assignablePool.find((x) => x.id === id);
                                    if (!u) return null;
                                    return (
                                      <span key={id} className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[8px] font-bold text-emerald-700 dark:text-emerald-400 ring-2 ring-white">
                                        {initials(u.firstName, u.lastName)}
                                      </span>
                                    );
                                  })}
                                </span>
                                <span className="truncate font-medium">
                                  {smart.employeeIds.length} Team Member{smart.employeeIds.length === 1 ? '' : 's'} Selected{autoTeam ? ' (Auto-Assigned by Role)' : ''}
                                </span>
                              </>
                            )}
                          </span>
                          <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500 transition-transform ${teamOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {teamOpen && (
                          <div className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white dark:bg-[#111113] shadow-xl">
                            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                              <button
                                type="button"
                                onClick={() => setSmart({ ...smart, employeeIds: assignablePool.map((u) => u.id) })}
                                className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
                              >
                                Select All
                              </button>
                              <button
                                type="button"
                                onClick={() => setSmart({ ...smart, employeeIds: autoPickRoles() })}
                                className="rounded-lg bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/15"
                              >
                                <Sparkles className="mr-1 inline h-3 w-3" /> Auto-Select by Role
                              </button>
                              {smart.employeeIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setSmart({ ...smart, employeeIds: [] })}
                                  className="ml-auto text-[11px] font-medium text-gray-400 dark:text-zinc-500 hover:text-rose-500"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            <div className="max-h-52 overflow-y-auto p-1.5">
                              {assignablePool.length === 0 && (
                                <p className="px-2 py-3 text-center text-xs text-gray-400 dark:text-zinc-500">No employees available to assign.</p>
                              )}
                              {assignablePool.map((u) => {
                                const selected = smart.employeeIds.includes(u.id);
                                return (
                                  <button
                                    key={u.id}
                                    type="button"
                                    onClick={() =>
                                      setSmart({
                                        ...smart,
                                        employeeIds: selected
                                          ? smart.employeeIds.filter((id) => id !== u.id)
                                          : [...smart.employeeIds, u.id],
                                      })
                                    }
                                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-gray-700 dark:text-zinc-300 transition hover:bg-emerald-50/60 dark:bg-emerald-500/10/60"
                                  >
                                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${selected ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-300 bg-white dark:bg-[#111113]'}`}>
                                      {selected && <Check className="h-3 w-3" />}
                                    </span>
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[8px] font-bold text-emerald-700 dark:text-emerald-400">
                                      {initials(u.firstName, u.lastName)}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate font-medium">{fullName(u)}</span>
                                    <span className="shrink-0 text-[11px] text-gray-400 dark:text-zinc-500">{roleLabelOf(u)}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                      <p className="mt-1.5 text-[11px] text-gray-500 dark:text-zinc-400">
                        Tasks will be automatically assigned to selected team members by role on creation.
                      </p>
                    </div>
                  </div>
                </div>

                </>)}

                {/* ============ STEP 3 — Workflow Template & 24 Deliverables ============ */}
                {createStep === 3 && (<>
                {/* SMM & Ads day-offset timeline */}
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100">SMM &amp; Ads Day-Offset Timeline</p>
                  {milestones.map((m) => (
                    <div key={m.day} className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[10px] font-extrabold text-slate-500 ring-1 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700">Day {m.day}</span>
                        <span className="truncate text-xs font-semibold text-slate-700 dark:text-zinc-200">{m.title}</span>
                      </div>
                      {m.owner === 'editable' ? (
                        <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 dark:border-zinc-700 dark:bg-zinc-800">
                          <input
                            value={day1Owner}
                            onChange={(e) => setDay1Owner(e.target.value)}
                            className="w-16 bg-transparent text-center text-[10px] font-bold text-slate-600 outline-none dark:text-zinc-300"
                          />
                          <Edit3 className="h-3 w-3 text-slate-400 dark:text-zinc-500" />
                        </span>
                      ) : (
                        <span className="max-w-[48%] shrink-0 truncate rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30">{m.owner}</span>
                      )}
                    </div>
                  ))}
                </div>

                {/* 24 Creative & Reel deliverables scheduler */}
                {(() => {
                  const creatives = deliverables.filter((d) => d.type === 'creative').length;
                  const reels = deliverables.length - creatives;
                  const filtered = deliverables.filter((d) => schedFilter === 'all' || d.type === schedFilter);
                  const setType = (id: number, type: 'creative' | 'reel') =>
                    setDeliverables((prev) => prev.map((d) => (d.id === id ? { ...d, type } : d)));
                  const applyCadence = (kind: 'custom' | '3day' | 'alt') => {
                    setCadence(kind);
                    if (kind === '3day') {
                      setDeliverables((prev) => prev.map((d, i) => ({ ...d, type: (d.day - 5) % 3 === 0 ? 'reel' : 'creative' })));
                    } else if (kind === 'alt') {
                      setDeliverables((prev) => prev.map((d, i) => ({ ...d, type: i % 2 === 0 ? 'reel' : 'creative' })));
                    }
                  };
                  return (
                    <div className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-zinc-800 dark:bg-[#111113]">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100">
                            24 Creative &amp; Reel Deliverables <span className="font-medium text-slate-400 dark:text-zinc-500">(Day 5 – Day 24)</span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                            {creatives} Creatives + {reels} Reels · Design approval: {approvalRoute('creative').chain.join(' → ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSchedOpen((v) => !v)}
                          className="shrink-0 rounded-full border border-slate-200 px-3.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:border-emerald-300 hover:text-emerald-600 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-400"
                        >
                          {schedOpen ? 'Hide 24 Tasks' : 'View All 24 Tasks'}
                        </button>
                      </div>

                      {schedOpen && (
                        <div className="mt-3 space-y-2.5">
                          {/* Filter tabs + cadence presets */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1 dark:bg-zinc-900">
                              {(['all', 'creative', 'reel'] as const).map((f) => (
                                <button
                                  key={f}
                                  type="button"
                                  onClick={() => setSchedFilter(f)}
                                  className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold capitalize transition', schedFilter === f ? 'bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-white' : 'text-slate-500 dark:text-zinc-400')}
                                >
                                  {f === 'all' ? `All (${deliverables.length})` : f === 'creative' ? `Creatives (${creatives})` : `Reels (${reels})`}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-1">
                              {([['3day', 'Every 3rd Day Reel'], ['alt', 'Alternate Days'], ['custom', 'Custom']] as const).map(([k, label]) => (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => applyCadence(k)}
                                  className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold transition', cadence === k ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-slate-100 text-slate-500 hover:text-slate-700 dark:bg-zinc-900 dark:text-zinc-400')}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Deliverable rows */}
                          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                            {filtered.map((d) => (
                              <div key={d.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/50">
                                <select
                                  value={d.day}
                                  onChange={(e) => setDeliverables((prev) => prev.map((x) => (x.id === d.id ? { ...x, day: Number(e.target.value) } : x)))}
                                  className="h-7 shrink-0 rounded-lg border border-slate-200 bg-white px-1.5 text-[10px] font-bold text-slate-600 outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                                >
                                  {Array.from({ length: 20 }, (_, i) => 5 + i).map((day) => (
                                    <option key={day} value={day}>Day {day} · {fmtShortDate(dueDateFor(smart.startDate, day))}</option>
                                  ))}
                                </select>
                                <input
                                  value={d.title}
                                  onChange={(e) => setDeliverables((prev) => prev.map((x) => (x.id === d.id ? { ...x, title: e.target.value } : x)))}
                                  className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium text-slate-700 outline-none hover:border-slate-200 focus:border-emerald-400 focus:bg-white dark:text-zinc-200 dark:hover:border-zinc-700 dark:focus:bg-zinc-800"
                                />
                                <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-white p-0.5 ring-1 ring-slate-200 dark:bg-zinc-800 dark:ring-zinc-700">
                                  <button
                                    type="button"
                                    onClick={() => setType(d.id, 'creative')}
                                    title="Creative — Designer"
                                    className={cn('flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-bold transition', d.type === 'creative' ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' : 'text-slate-400 dark:text-zinc-500')}
                                  >
                                    <Image className="h-3 w-3" /> Creative
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setType(d.id, 'reel')}
                                    title="Reel — Designer / Video Editor"
                                    className={cn('flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-bold transition', d.type === 'reel' ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' : 'text-slate-400 dark:text-zinc-500')}
                                  >
                                    <Video className="h-3 w-3" /> Reel
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Custom day-offset tasks — always available to append */}
                <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-[#1B1B1D]/60 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100">Custom tasks — day offsets (optional)</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-lg text-xs"
                      onClick={() => setCustomTasks([...customTasks, { title: '', dayOffset: customTasks.length + 1 }])}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add custom task (day offset)
                    </Button>
                  </div>
                  {customTasks.length === 0 ? (
                    <p className="text-xs text-gray-400 dark:text-zinc-500 py-2">No custom tasks — add extra day-offset tasks below the content plan if needed.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {customTasks.map((t, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={t.title}
                            onChange={(e) => {
                              const next = [...customTasks];
                              next[i] = { ...next[i], title: e.target.value };
                              setCustomTasks(next);
                            }}
                            placeholder={`Task ${i + 1} title`}
                            className="flex-1 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                          />
                          <input
                            type="number"
                            min={1}
                            value={t.dayOffset}
                            onChange={(e) => {
                              const next = [...customTasks];
                              next[i] = { ...next[i], dayOffset: Number(e.target.value) };
                              setCustomTasks(next);
                            }}
                            className="w-20 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                            title="Day offset"
                          />
                          <span className="w-16 text-right text-[11px] text-gray-400 dark:text-zinc-500">
                            {t.dayOffset > 0 ? fmtShortDate(dueDateFor(smart.startDate, t.dayOffset)) : '—'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setCustomTasks(customTasks.filter((_, j) => j !== i))}
                            className="text-gray-400 dark:text-zinc-500 hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Description (optional)</label>
                  <textarea
                    value={smart.description}
                    onChange={(e) => setSmart({ ...smart, description: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] py-2 px-3 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    rows={2}
                  />
                </div>
                </>)}

                {/* Wizard footer — Back / Continue / Create */}
                <div className="flex items-center justify-between gap-3 pt-4">
                  {createStep > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateStep(createStep - 1)}
                      className="inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-semibold"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Back
                    </Button>
                  ) : <span />}
                  {createStep < 3 ? (
                    <Button
                      type="button"
                      onClick={() => {
                        setFormError('');
                        if (createStep === 1 && !smart.name.trim()) { setFormError('Project title is required.'); return; }
                        setCreateStep(createStep + 1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-7 py-2.5 text-xs font-semibold text-white shadow-md transition hover:from-amber-600 hover:to-orange-600"
                    >
                      Save &amp; Continue <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-7 py-2.5 text-xs font-semibold text-white shadow-md transition hover:from-amber-600 hover:to-orange-600"
                      disabled={createProjectMutation.isPending || !smart.name.trim()}
                    >
                      {createProjectMutation.isPending ? <><Loader2 className="h-4 w-4 animate-spin" />Creating...</> : 'Create Project'}
                    </Button>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Edit Project Modal */}
      {showEditModal && selectedProject && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center z-50 p-4 animate-fade-in">
          <Card className="w-[95vw] sm:w-full max-w-md max-h-[90vh] overflow-y-auto border-gray-200 dark:border-zinc-800 shadow-2xl animate-scale-in">
            <CardHeader className="pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg font-semibold">Edit Project</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowEditModal(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => {
                e.preventDefault();
                setFormError('');
                const projectData = {
                  name: newProject.name,
                  description: newProject.description,
                  status: newProject.status,
                  priority: newProject.priority,
                  section: newProject.section,
                  startDate: newProject.startDate ? new Date(newProject.startDate).toISOString() : null,
                  deadline: newProject.deadline ? new Date(newProject.deadline).toISOString() : null,
                };
                updateProjectMutation.mutate({ id: selectedProject.id, data: projectData });
              }} className="space-y-4">
                {formError && (
                  <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-[13px] font-medium text-rose-700 dark:text-rose-400">{formError}</div>
                )}
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Project Name</label>
                  <input
                    type="text"
                    value={newProject.name}
                    onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] py-2 px-3 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    required
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Description</label>
                  <textarea
                    value={newProject.description}
                    onChange={(e) => setNewProject({ ...newProject, description: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] py-2 px-3 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    rows={3}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Status</label>
                    <select
                      value={newProject.status}
                      onChange={(e) => setNewProject({ ...newProject, status: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] py-2 px-3 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    >
                      <option value="planning">Planning</option>
                      <option value="active">Active</option>
                      <option value="on_hold">On Hold</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Priority</label>
                    <select
                      value={newProject.priority}
                      onChange={(e) => setNewProject({ ...newProject, priority: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] py-2 px-3 text-sm text-gray-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Start Date</label>
                    <DateTimePicker
                      mode="date"
                      value={newProject.startDate}
                      onChange={(v) => setNewProject({ ...newProject, startDate: v })}
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700 dark:text-zinc-300 mb-1 block">Deadline</label>
                    <DateTimePicker
                      mode="date"
                      value={newProject.deadline}
                      onChange={(v) => setNewProject({ ...newProject, deadline: v })}
                    />
                  </div>
                </div>
                <div className="grid w-full grid-cols-2 gap-2.5 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowEditModal(false)}
                    className="w-full justify-center whitespace-nowrap px-3 py-2.5 text-xs font-semibold"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="w-full justify-center whitespace-nowrap bg-brand-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-brand-700"
                    disabled={updateProjectMutation.isPending}
                  >
                    {updateProjectMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Updating...</> : 'Update Project'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Analytics status → fullscreen task view */}
      <AnimatePresence>
        {taskView && (
          <MetricFullscreen
            kind={taskView}
            clients={metricClients}
            projects={projects}
            activeTasks={metricActive}
            dueTasks={metricDue}
            doneTasks={metricDone}
            onClose={() => setTaskView(null)}
          />
        )}
      </AnimatePresence>

      {/* Project Allotment drawer — templates, team assignment, calendar sync */}
      <ProjectAllotment
        open={allotOpen}
        onClose={() => setAllotOpen(false)}
        users={allUsers}
        projects={projects}
        tasks={tasksData?.tasks ?? []}
        onChanged={() => {
          queryClient.invalidateQueries({ queryKey: ['projects'] });
          queryClient.invalidateQueries({ queryKey: ['tasks'] });
        }}
      />
    </div>
  );
}
