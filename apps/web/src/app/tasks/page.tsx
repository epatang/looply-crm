'use client';

import { useState, useRef, useMemo, useEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Plus, Search, List, LayoutGrid, X, CalendarDays, MoreVertical, Eye, Pencil, Trash2, UserPlus, UserCheck, Send, Loader2, RotateCcw, CheckCircle2, Lock, Layers, ChevronDown, ListChecks, Globe, Play, Activity, ClipboardList, Clock, Zap, Paperclip, Tag, Link2, UploadCloud, GitBranch, Flag, FolderOpen, Building2, Info, StickyNote, Bell } from 'lucide-react';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { TaskActions } from '@/components/task-actions';
import { fmtDate, fullName, initials, isOverdue } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { TaskProgressBar } from '@/components/task-progress-bar';
import { TaskProgressOverview } from '@/components/task-progress-overview';
import { CleanTaskTable } from '@/components/tasks/clean-task-table';
import { DeadlinePicker } from '@/components/tasks/deadline-picker';
import { AssigneePopoverSelect } from '@/components/ui/assignee-popover-select';
import { useToast, errorMessage } from '@/components/ui/toast';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { TaskSubtasksBuilder, subtaskTitles, type SubtaskDraft } from '@/components/task-subtasks-builder';
import { TaskQuickUpdateDrawer } from '@/components/tasks/task-quick-update-drawer';
import { TASK_WORKFLOWS } from '@/lib/task-workflows';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';
import Link from 'next/link';

const STATUS_COLUMNS = ['todo', 'in_progress', 'in_review', 'changes_requested', 'completed'];
const TASK_CATEGORIES = ['Design', 'Video / Reel', 'Social Media', 'Content / Copywriting', 'Paid Ads', 'Web / Tech', 'SEO', 'Strategy', 'Client Revision', 'Other'];
const COLUMN_LABELS: Record<string, string> = {
  todo: 'Not Started',
  in_progress: 'In Progress',
  in_review: 'Internal Review',
  changes_requested: 'Revisions Required',
  completed: 'Completed',
};
type KpiKey = 'all' | 'todo' | 'progress' | 'review' | 'overdue' | 'done';

// Canonical agency team names — mapped to real department records when they exist.
const AGENCY_TEAMS = [
  'Account Management',
  'Social Media',
  'Graphic Design',
  'Video Editing',
  'Performance Marketing',
  'SEO',
  'Website Development',
  'Business Development',
  'Operations',
];

function TaskMenu({ task, manager, canDelete, onEdit, onDelete, onQuickUpdate }: { task: any; manager: boolean; canDelete: boolean; onEdit: (t: any) => void; onDelete: (t: any) => void; onQuickUpdate?: (t: any) => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const toggle = () => {
    if (pos) { setPos(null); return; }
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 176;
    const left = Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8);
    const top = rect.bottom + 4 + 180 > window.innerHeight ? rect.top - 184 : rect.bottom + 4;
    setPos({ top: Math.max(8, top), left: Math.max(8, left) });
  };

  const close = () => setPos(null);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(); }}
        className="rounded-lg p-1.5 text-gray-500 dark:text-zinc-400 transition-all duration-150 hover:bg-gray-200 dark:bg-zinc-700 hover:text-gray-800 dark:text-zinc-200 active:scale-90"
        title="Task actions"
        aria-label="Task actions"
        aria-expanded={!!pos}
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {pos && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={close} />
          <div
            className="fixed z-[9999] w-44 overflow-hidden rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] py-1 shadow-2xl animate-scale-in"
            style={{ top: pos.top, left: pos.left }}
            role="menu"
          >
            <Link href={`/tasks/${task.id}`} onClick={close} className="flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:bg-[#1B1B1D]">
              <Eye className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500" /> View Details
            </Link>
            {onQuickUpdate && task.status === 'changes_requested' && (
              <button type="button" onClick={() => { close(); onQuickUpdate(task); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:bg-amber-500/10">
                <Bell className="h-3.5 w-3.5" /> Request Update / Add Feedback
              </button>
            )}
            <Link href="/creative?new=1" onClick={close} className="flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:bg-brand-500/10">
              <Send className="h-3.5 w-3.5 text-brand-500 dark:text-brand-400" /> Submit for Approval
            </Link>
            {manager && (
              <>
                <button type="button" onClick={() => { close(); onEdit(task); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:bg-[#1B1B1D]">
                  <Pencil className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500" /> Edit Task
                </button>
                {canDelete && (
                  <button type="button" onClick={() => { close(); onDelete(task); }} className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:bg-rose-500/10">
                    <Trash2 className="h-3.5 w-3.5" /> Delete Task
                  </button>
                )}
              </>
            )}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}

// Portal-anchored dropdown for the filter toolbar — escapes the toolbar's
// overflow-x-auto scroll container so menus are never clipped.
function ToolbarMenu({ open, anchorRef, width, estHeight = 280, onClose, children, className }: {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  width: number;
  estHeight?: number;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) { setPos(null); return; }
    const r = anchorRef.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(width, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    let top = r.bottom + 8;
    if (top + estHeight > window.innerHeight - 8) top = Math.max(8, r.top - estHeight - 8);
    setPos({ top, left });
  }, [open, anchorRef, width, estHeight]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Node;
      if (menuRef.current?.contains(el)) return;
      if (anchorRef.current?.contains(el)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [open, onClose, anchorRef]);

  if (!open || !pos || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={menuRef}
      data-tasks-menu
      className={cn('fixed z-[9999] animate-scale-in overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]', className)}
      style={{ top: pos.top, left: pos.left, width: Math.min(width, window.innerWidth - 16), maxHeight: 'calc(100vh - 16px)' }}
    >
      {children}
    </div>,
    document.body,
  );
}

function TasksPageInner() {
  const { role, user } = useAuth();
  const manager = isManager(role);
  const searchParams = useSearchParams();
  const router = useRouter();
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [status, setStatus] = useState(searchParams.get('status') ?? 'all');
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const debouncedSearch = useDebouncedValue(search);
  const [departmentId, setDepartmentId] = useState('all');
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? 'all');
  const [showCreate, setShowCreate] = useState(searchParams.get('create') === '1');
  const [editing, setEditing] = useState<any>(null);
  const isAdmin = role === 'admin';
  const [groupTab, setGroupTab] = useState<'tasklist' | 'project' | 'employee' | 'strategist' | 'manager'>(manager ? 'strategist' : 'tasklist');
  const [groupTouched, setGroupTouched] = useState(false);
  const [viewFilter] = useState<'all' | 'open' | 'overdue' | 'completed'>('all');
  const [ownerId, setOwnerId] = useState('all');
  const [completionMember, setCompletionMember] = useState('all');
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>([]);
  const [selfOnly, setSelfOnly] = useState(false);
  const [indOnly, setIndOnly] = useState(false);
  const [quickSelf, setQuickSelf] = useState('');
  const [showIndividual, setShowIndividual] = useState(false);
  const [indForm, setIndForm] = useState({ title: '', assigneeId: '', priority: 'medium', deadline: '', description: '' });
  const [indError, setIndError] = useState('');

  // Deep-link: /tasks?create=1&assignee=<userId> opens the modal pre-assigned to that member
  const prefillAssignee = searchParams.get('assignee');
  useEffect(() => {
    if (showCreate && !editing && prefillAssignee) {
      setForm((f) => ({ ...f, assigneeIds: [prefillAssignee], isSelfTask: prefillAssignee === user?.id }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCreate, editing, prefillAssignee]);
  const [quick, setQuick] = useState<'active' | 'done' | 'overdue' | null>(null);
  const [quickTask, setQuickTask] = useState<any>(null);
  const [viewTab, setViewTab] = useState<'all' | 'mine' | 'byMe' | 'today'>('all');
  const [activeKpi, setActiveKpi] = useState<KpiKey | null>(null);
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [showDateFilter, setShowDateFilter] = useState(false);
  const [showCols, setShowCols] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [hideCols, setHideCols] = useState<Set<string>>(new Set());
  const [advPriority, setAdvPriority] = useState('all');
  const [advApproval, setAdvApproval] = useState('all');
  const [advDue, setAdvDue] = useState('all');
  const [advScope, setAdvScope] = useState('all');
  const colsBtnRef = useRef<HTMLButtonElement>(null);
  const filtersBtnRef = useRef<HTMLButtonElement>(null);
  const [overduePanelOpen, setOverduePanelOpen] = useState(false);
  const [openOverdueEmp, setOpenOverdueEmp] = useState<string | null>(null);
  const [workflowChoice, setWorkflowChoice] = useState<'standard' | 'review' | 'client'>('review');
  const approvalView: 'all' | 'toApprove' | 'raised' =
    searchParams.get('approval') === 'toApprove' ? 'toApprove' : searchParams.get('approval') === 'raised' ? 'raised' : 'all';
  const [formError, setFormError] = useState('');
  const [catChoice, setCatChoice] = useState('');
  const [advOpen, setAdvOpen] = useState(false);
  const [advTab, setAdvTab] = useState<'workflow' | 'details' | 'subtasks' | 'dependencies' | 'access'>('details');
  const [attachFiles, setAttachFiles] = useState<File[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [approvalFlow, setApprovalFlow] = useState<'none' | 'admin' | 'custom' | 'multi'>('admin');
  const approverTouched = useRef(false);
  const [customCategory, setCustomCategory] = useState('');
  const queryClient = useQueryClient();

  const params: any = { limit: 100 };
  // 'completed' is resolved client-side so both completed + approved archive entries show
  if (status !== 'all' && status !== 'pending_approval' && status !== 'completed') params.status = status;
  if (debouncedSearch) params.search = debouncedSearch;
  if (departmentId !== 'all') params.departmentId = departmentId;
  if (projectId !== 'all') params.projectId = projectId;
  if (searchParams.get('overdue') === 'true') params.overdue = 'true';
  if (approvalView === 'toApprove') {
    // Strategist queue = tasks routed to them; Admin/Manager queue = all in-review tasks
    if (role === 'strategist') params.approverId = 'me';
    else params.status = 'in_review';
  }
  if (approvalView === 'raised') params.createdById = 'me';

  const { data, isLoading } = useQuery({
    queryKey: ['tasks', params],
    queryFn: () => api.get(manager ? '/tasks' : '/tasks/my', { params }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () => api.get('/departments').then((r) => r.data),
  });
  const { data: users } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: manager,
  });
  // Lightweight member directory for the "Assign To" picker — available to every role
  const { data: assigneeOptions } = useQuery({
    queryKey: ['tasks-assignee-options'],
    queryFn: () => api.get('/tasks/assignee-options').then((r) => r.data),
    staleTime: 60_000,
  });
  const { data: projects } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
  });

  // Canonical 9 agency teams mapped onto real department records (unmatched shown disabled).
  // Each department record may back AT MOST ONE canonical team — duplicate option values
  // make the <select> render the first matching label (e.g. "Video Editing") regardless
  // of what the user picked.
  const teamDepartmentOptions = useMemo(() => {
    const deps = (departments ?? []) as any[];
    const compact = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const claimed = new Set<string>();
    const assigned = new Map<string, string>();

    // Pass 1 — exact normalized matches win for every team before any fuzzy claims.
    for (const name of AGENCY_TEAMS) {
      const t = compact(name);
      const hit = deps.find((d) => !claimed.has(d.id) && compact(d.name ?? '') === t);
      if (hit) { claimed.add(hit.id); assigned.set(name, hit.id); }
    }
    // Pass 2 — containment matches (min length 5 on the shorter side) into unclaimed depts.
    for (const name of AGENCY_TEAMS) {
      if (assigned.has(name)) continue;
      const t = compact(name);
      const hit = deps.find((d) => {
        if (claimed.has(d.id)) return false;
        const n = compact(d.name ?? '');
        if (!n || Math.min(n.length, t.length) < 5) return false;
        return n === t || n.includes(t) || t.includes(n);
      });
      if (hit) { claimed.add(hit.id); assigned.set(name, hit.id); }
    }

    const canonical = AGENCY_TEAMS.map((name) => ({
      key: `team-${name}`,
      value: assigned.get(name) ?? '',
      label: name,
      disabled: !assigned.has(name),
    }));
    const extras = deps
      .filter((d) => !claimed.has(d.id))
      .map((d) => ({ key: d.id, value: d.id, label: d.name, disabled: false }));
    return [...canonical, ...extras];
  }, [departments]);

  const emptyForm = {
    title: '', description: '', priority: 'medium', category: '', status: 'todo',
    departmentId: '', projectId: '', deadline: '', estimatedHours: '',
    requiresApproval: true, clientVisible: false, assigneeIds: [] as string[], approverId: '', approvalChain: false,
    taskType: 'general', clientApprovalRequired: false, isSelfTask: false, isIndividual: false,
    startDate: '', durationDays: '', estimatedCost: '', tags: [] as string[], notes: '', dependsOnIds: [] as string[],
    recurrence: 'none', recurrenceEnd: '',
  };
  const [form, setForm] = useState(emptyForm);

  // Default "Send for Approval to" → first active Admin/Super Admin user.
  // Uses the full member directory so it works for every role (not just managers).
  const adminApproverId = useMemo(() => {
    const list: any[] = users?.users ?? users ?? assigneeOptions ?? [];
    const admins = list.filter(
      (u: any) => u.isActive !== false && /admin/i.test([u.role, u.roleName, ...(u.roleNames ?? [])].filter(Boolean).join(' ')),
    );
    return (admins.find((u: any) => u.id !== user?.id) ?? admins[0])?.id ?? '';
  }, [users, assigneeOptions, user?.id]);

  // Auto-default the approver to Admin once the member directory resolves —
  // skipped as soon as the user picks or clears an approver themselves.
  useEffect(() => {
    if (!showCreate || editing || approverTouched.current) return;
    if (adminApproverId) {
      setForm((f) => (f.approverId ? f : { ...f, approverId: adminApproverId }));
    }
  }, [adminApproverId, showCreate, editing]);

  const invalidateTasks = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveTask = useMutation({
    mutationFn: (payload: any) => editing ? api.put(`/tasks/${editing.id}`, payload) : api.post('/tasks', payload),
    onSuccess: async (res: any) => {
      // Optional subtasks → existing TaskChecklist API (titles only; blanks ignored)
      if (!editing) {
        const newId = res?.data?.id ?? res?.id;
        const titles = subtaskTitles(subtasks);
        if (newId && titles.length) {
          for (const title of titles) {
            try { await api.post(`/tasks/${newId}/checklist`, { title }); } catch { /* non-blocking */ }
          }
        }
        // Dependencies selected in the modal → real TaskDependency rows
        for (const predId of form.dependsOnIds ?? []) {
          try { await api.post(`/tasks/${newId}/dependencies`, { dependsOnTaskId: predId, type: 'finish_to_start' }); } catch { /* non-blocking */ }
        }
        queryClient.invalidateQueries({ queryKey: ['task-dependencies-map'] });
      }
      invalidateTasks();
      closeModal();
    },
  });

  const toast = useToast();
  const deleteTasks = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => api.delete(`/tasks/${id}`))),
    onSuccess: () => {
      invalidateTasks();
      setDelTarget(null);
      toast.success('Task deleted');
    },
    onError: (e: any) => toast.error('Delete failed', errorMessage(e)),
  });
  const [delTarget, setDelTarget] = useState<{ ids: string[]; label: string } | null>(null);

  // Kanban drag-and-drop state
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOver, setDropOver] = useState<{ col: string; index: number } | null>(null);
  const [cardOrder, setCardOrder] = useState<Record<string, string[]>>({});

  const closeModal = () => {
    setShowCreate(false);
    setEditing(null);
    setForm({ ...emptyForm, assigneeIds: [], approverId: '', approvalChain: false });
    setApprovalFlow('admin');
    approverTouched.current = false;
    setAdvOpen(false);
    setAdvTab('details');
    setCatChoice(''); setCustomCategory(''); setFormError('');
    setSubtasks([]);
    setAttachFiles([]);
    setTagDraft('');
    saveTask.reset();
  };

  const openEdit = (task: any) => {
    setEditing(task);
    setForm({
      title: task.title, description: task.description ?? '', priority: task.priority ?? 'medium',
      category: task.category ?? '', status: task.status ?? 'todo',
      departmentId: task.departmentId ?? task.department?.id ?? '', projectId: task.projectId ?? task.project?.id ?? '',
      deadline: task.deadline ? new Date(task.deadline).toISOString().slice(0, 16) : '',
      estimatedHours: task.estimatedHours != null ? String(task.estimatedHours) : '',
      requiresApproval: task.requiresApproval ?? true, clientVisible: task.clientVisible ?? false,
      taskType: task.taskType ?? 'general', clientApprovalRequired: task.clientApprovalRequired ?? false,
      assigneeIds: (task.assignees ?? []).map((a: any) => a.userId ?? a.user?.id).filter(Boolean),
      approverId: task.approverId || adminApproverId,
      approvalChain: !!task.approvalChain,
      isSelfTask: !!task.isSelfTask,
      isIndividual: !!task.isIndividual && !task.projectId && !task.project?.id,
      startDate: task.startDate ? new Date(task.startDate).toISOString().slice(0, 10) : '',
      durationDays: (task as any).durationDays != null ? String((task as any).durationDays) : '',
      estimatedCost: (task as any).estimatedCost != null ? String((task as any).estimatedCost) : '',
      tags: Array.isArray((task as any).tags) ? (task as any).tags : [],
      notes: (task as any).notes ?? (task as any).workNote ?? '',
      dependsOnIds: Array.isArray((task as any).dependsOnIds) ? (task as any).dependsOnIds : [],
      recurrence: (task as any).recurrenceRule ?? ((task as any).isRecurring ? 'DAILY' : 'none'),
      recurrenceEnd: (task as any).recurrenceEndDate ? String((task as any).recurrenceEndDate).slice(0, 10) : '',
    });
    setApprovalFlow(task.approvalChain ? 'multi' : task.requiresApproval ? 'admin' : 'none');
    approverTouched.current = true;
    setAdvOpen(false);
    setAdvTab('details');
    setWorkflowChoice(task.clientVisible ? 'client' : task.requiresApproval ? 'review' : 'standard');
    const cat = task.category ?? '';
    setCatChoice(TASK_CATEGORIES.includes(cat) ? cat : cat ? 'Other' : '');
    setCustomCategory(cat && !TASK_CATEGORIES.includes(cat) ? cat : '');
    setFormError('');
    setSubtasks([]);
    setAttachFiles([]);
    setShowCreate(true);
  };

  const confirmDelete = (task: any) => {
    setDelTarget({ ids: [task.id], label: `"${task.title}" (${task.taskNumber ?? task.id})` });
  };

  // "Individual / Private Task" toggle — locks project & department, keeps the
  // Assign To picker active so the task can go to yourself or any colleague.
  const toggleIndividual = () => {
    if (form.isIndividual) {
      setApprovalFlow('admin');
      setForm({
        ...form,
        isIndividual: false,
        isSelfTask: form.assigneeIds.length === 1 && form.assigneeIds[0] === user?.id,
      });
    } else {
      // Keep whatever assignees are already picked (possibly none) — never
      // auto-fill, so Assign To always starts empty until the user chooses.
      const nextAssignees = form.assigneeIds;
      setForm({
        ...form,
        isIndividual: true,
        isSelfTask: nextAssignees.length === 1 && nextAssignees[0] === user?.id,
        assigneeIds: nextAssignees,
        projectId: '',
        departmentId: '',
        requiresApproval: false,
        clientVisible: false,
        approverId: '',
      });
      setApprovalFlow('none');
      setWorkflowChoice('standard');
    }
  };

  const buildPayload = () => {
    const { notes, ...taskFields } = form;
    return {
      ...taskFields,
      assigneeIds: form.assigneeIds,
      isSelfTask: form.assigneeIds.length === 1 && form.assigneeIds[0] === user?.id ? true : undefined,
      isIndividual: form.isIndividual || undefined,
      departmentId: form.isIndividual ? null : (form.departmentId || undefined),
      projectId: form.isIndividual ? null : (form.projectId || undefined),
      deadline: form.deadline ? new Date(form.deadline).toISOString() : undefined,
      estimatedHours: form.estimatedHours ? Number(form.estimatedHours) : undefined,
      category: (catChoice === 'Other' ? customCategory.trim() : catChoice) || undefined,
      approverId: form.isIndividual || approvalFlow === 'none' ? undefined : (form.approverId || adminApproverId || undefined),
      approvalChain: !form.isIndividual && approvalFlow === 'multi' ? true : undefined,
      requiresApproval: form.isIndividual ? false : approvalFlow !== 'none',
      clientVisible: form.isIndividual ? false : form.clientVisible,
      startDate: form.startDate ? new Date(form.startDate).toISOString() : undefined,
      durationDays: form.durationDays ? Number(form.durationDays) : undefined,
      estimatedCost: form.estimatedCost ? Number(form.estimatedCost) : undefined,
      tags: form.tags.length ? form.tags : undefined,
      dependsOnIds: form.dependsOnIds.length ? form.dependsOnIds : undefined,
      workNote: [notes, attachFiles.length ? `Attachments: ${attachFiles.map((f) => f.name).join(', ')}` : ''].filter(Boolean).join('\n') || undefined,
      isRecurring: form.recurrence !== 'none',
      recurrenceRule: form.recurrence === 'none' ? null : form.recurrence,
      recurrenceEndDate: form.recurrence !== 'none' && form.recurrenceEnd ? new Date(`${form.recurrenceEnd}T23:59:59`).toISOString() : null,
    };
  };

  const applyApprovalFlow = (v: 'none' | 'admin' | 'custom' | 'multi') => {
    setApprovalFlow(v);
    setForm((f) => ({ ...f, requiresApproval: v !== 'none', approvalChain: v === 'multi' }));
  };

  const tasks: any[] = data?.tasks ?? [];

  // Self-assigned = flagged isSelfTask, or created by me and assigned to me
  const isSelfTask = (t: any) =>
    !!t.isSelfTask || (t.createdById === user?.id && (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === user?.id));
  const selfCount = tasks.filter(isSelfTask).length;
  // Live count of private 1-on-1 tasks visible to the current user (backend already scopes this)
  const indCount = tasks.filter((t: any) => t.isIndividual).length;

  // Quick-add self-assigned task from the filter bar
  const quickSelfAdd = useMutation({
    mutationFn: (title: string) =>
      api.post('/tasks', {
        title,
        taskType: 'general',
        priority: 'medium',
        requiresApproval: false,
        isIndividual: true,
        isSelfTask: true,
        assigneeIds: user?.id ? [user.id] : [],
        startDate: new Date().toISOString(),
        dayOffset: 1,
        deadline: new Date(Date.now() + 86400000).toISOString(),
      }).then((r) => r.data),
    onSuccess: () => {
      setQuickSelf('');
      invalidateTasks();
      toast.success('Self task created', 'Assigned to you instantly.');
    },
    onError: (e: any) => toast.error('Could not create task', errorMessage(e)),
  });

  // Admin-only "Add Individual Task (Private 1-on-1)" — strict single assignee, no project
  const openIndividualModal = () => {
    setIndForm({ title: '', assigneeId: '', priority: 'medium', deadline: '', description: '' });
    setIndError('');
    setShowIndividual(true);
  };
  const closeIndividualModal = () => { setShowIndividual(false); setIndError(''); };
  const createIndividual = useMutation({
    mutationFn: () =>
      api.post('/tasks', {
        title: indForm.title.trim(),
        description: indForm.description || undefined,
        priority: indForm.priority,
        taskType: 'general',
        requiresApproval: false,
        isIndividual: true,
        projectId: null,
        assigneeIds: [indForm.assigneeId],
        startDate: new Date().toISOString(),
        deadline: indForm.deadline ? new Date(indForm.deadline).toISOString() : undefined,
      }).then((r) => r.data),
    onSuccess: () => {
      invalidateTasks();
      closeIndividualModal();
      toast.success('Individual task created', 'It lives in the Individual Tasks workspace — visible only to Admin and the assigned person.');
      router.push('/individual-tasks');
    },
    onError: (e: any) => setIndError(errorMessage(e)),
  });
  const submitIndividual = () => {
    setIndError('');
    if (!indForm.title.trim()) { setIndError('Task title is required'); return; }
    if (!indForm.assigneeId) { setIndError('Select an employee'); return; }
    if (!indForm.deadline) { setIndError('Due date is required'); return; }
    createIndividual.mutate();
  };

  // Inline status updates from grouped views
  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.post(`/tasks/${id}/status`, { status }),
    onSuccess: (_d, vars) => {
      invalidateTasks();
      if (DONE_STATUSES.includes(vars.status)) {
        // Completed → offer a 6s Undo/Retrieve toast back to the previous status
        const prev = statusPrevRef.current[vars.id];
        const t = tasks.find((x: any) => x.id === vars.id);
        setUndoToast({
          id: vars.id,
          title: t?.title ?? 'Task',
          prevStatus: prev && !DONE_STATUSES.includes(prev) ? prev : 'in_progress',
        });
      } else if (['in_progress', 'todo'].includes(vars.status)) {
        toast.success('Task reopened', 'Back in All Task Statuses');
      }
    },
  });

  // Track the status a task had before each change so completions can be undone.
  const statusPrevRef = useRef<Record<string, string>>({});
  const goStatus = (id: string, status: string, opts?: any) => {
    const t = tasks.find((x: any) => x.id === id);
    if (t) statusPrevRef.current[id] = t.status;
    updateStatus.mutate({ id, status }, opts);
  };

  // 6-second undo toast shown whenever a task is marked completed
  const [undoToast, setUndoToast] = useState<{ id: string; title: string; prevStatus: string } | null>(null);
  useEffect(() => {
    if (!undoToast) return;
    const timer = setTimeout(() => setUndoToast(null), 6000);
    return () => clearTimeout(timer);
  }, [undoToast]);
  const undoComplete = () => {
    if (!undoToast) return;
    const { id, prevStatus } = undoToast;
    setUndoToast(null);
    updateStatus.mutate(
      { id, status: prevStatus },
      { onSuccess: () => toast.success('Task retrieved and moved back to active tasks') },
    );
  };
  // Dedicated retrieve action for accidentally completed tasks
  const retrieveTask = (t: any) => {
    const status = t.startDate || Number(t.actualHours) > 0 ? 'in_progress' : 'todo';
    goStatus(t.id, status, {
      onSuccess: () => toast.success('Task retrieved and moved back to active tasks'),
    });
  };

  // Two-tier approval routing: employee → Strategist or Admin; strategist → Admin
  const submitApproval = useMutation({
    mutationFn: async ({ ids, routeTo }: { ids: string[]; routeTo: 'strategist' | 'admin' }) => {
      for (const id of ids) await api.post(`/tasks/${id}/submit`, { routeTo });
    },
    onSuccess: invalidateTasks,
  });

  // Reviewer decision (approve → completed 100%, changes → back to employee)
  const reviewTask = useMutation({
    mutationFn: ({ id, action, feedback }: { id: string; action: 'approve' | 'changes'; feedback?: string }) =>
      api.post(`/tasks/${id}/review`, { action, feedback }).then((r) => r.data),
    onSuccess: (_d, vars) => {
      invalidateTasks();
      if (vars.action === 'approve') {
        if (manager) {
          const t = tasks.find((x: any) => x.id === vars.id);
          setUndoToast({ id: vars.id, title: t?.title ?? 'Task', prevStatus: 'in_review' });
        } else {
          toast.success('Task completed', 'View under Completed in status filter');
        }
      } else {
        toast.success('Changes requested', 'Returned to the assignee');
      }
    },
  });

  // Quick KPI filters (Active / Done / Overdue) + toolbar view filter
  const DONE_STATUSES = ['completed', 'approved'];
  const effectiveQuick = quick ?? (viewFilter === 'overdue' ? 'overdue' : viewFilter === 'completed' ? 'done' : viewFilter === 'open' ? 'active' : null);
  // Status helpers — case/space/underscore-insensitive, overdue is an
  // independent deadline metric and never removes a task from its status bucket.
  const normStatus = (s: any) => String(s ?? '').toUpperCase().replace(/[\s_]+/g, '');
  const isDoneTask = (t: any) => ['COMPLETED', 'DONE', 'APPROVED'].includes(normStatus(t.status)) || normStatus(t.approvalStatus) === 'APPROVED';
  const statusBucket = (t: any): 'todo' | 'progress' | 'review' | 'done' | 'other' => {
    if (isDoneTask(t)) return 'done';
    const s = normStatus(t.status);
    if (s === 'INPROGRESS' || s === 'REVISIONSREQUIRED') return 'progress';
    if (s === 'INREVIEW' || s === 'CLIENTREVIEW' || s === 'PENDINGREVIEW' || normStatus(t.approvalStatus) === 'PENDINGREVIEW') return 'review';
    if (s === 'TODO' || s === 'NOTSTARTED' || !t.status) return 'todo';
    return 'other';
  };
  const isPastDue = (t: any) => {
    if (isDoneTask(t) || !t.deadline) return false;
    const due = new Date(t.deadline); due.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return due.getTime() < today.getTime();
  };
  // Approval lifecycle bucket — mirrors the Approval column badge in CleanTaskTable.
  const approvalBucket = (t: any): 'not_submitted' | 'pending_review' | 'changes_requested' | 'approved' => {
    if (DONE_STATUSES.includes(t.status) || normStatus(t.approvalStatus) === 'APPROVED') return 'approved';
    const s = normStatus(t.status);
    const a = normStatus(t.approvalStatus);
    if (s === 'CHANGESREQUESTED' || a === 'CHANGESREQUESTED') return 'changes_requested';
    if (['INREVIEW', 'CLIENTREVIEW', 'PENDINGREVIEW', 'PENDINGAPPROVAL'].includes(s) || a === 'PENDINGREVIEW' || a === 'PENDING') return 'pending_review';
    return 'not_submitted';
  };
  const dueBucket = (t: any): 'overdue' | 'today' | 'week' | 'none' | null => {
    if (!t.deadline) return 'none';
    const due = new Date(t.deadline); due.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
    if (diff < 0) return isDoneTask(t) ? null : 'overdue';
    if (diff === 0) return 'today';
    if (diff <= 7) return 'week';
    return null;
  };
  // Single source of truth for KPI cards and the table rows they filter to.
  const matchesKpiFilter = (t: any, kpiKey: KpiKey) => {
    if (kpiKey === 'all') return true;
    if (kpiKey === 'done') return isDoneTask(t);
    if (kpiKey === 'overdue') return isPastDue(t);
    return statusBucket(t) === kpiKey;
  };
  const displayTasks = useMemo(() => {
    return tasks.filter((t: any) => {
      // KPI card filter — the exact predicate used by the KPI counters
      if (activeKpi !== null && !matchesKpiFilter(t, activeKpi)) return false;
      if (selfOnly && !isSelfTask(t)) return false;
      if (indOnly && !t.isIndividual) return false;
      // Advanced Filters popover — priority / approval / due-date / scope
      if (advPriority !== 'all' && (t.priority ?? 'medium') !== advPriority) return false;
      if (advApproval !== 'all' && approvalBucket(t) !== advApproval) return false;
      if (advDue !== 'all' && dueBucket(t) !== advDue) return false;
      if (advScope === 'individual' && !t.isIndividual) return false;
      if (advScope === 'team' && !!t.isIndividual) return false;
      // Default "All Task Statuses" auto-hides completed/approved; an active KPI
      // selection is authoritative so its counted rows always render. My Tasks
      // always shows every task assigned to me — including completed ones.
      if (viewTab !== 'mine' && status === 'all' && activeKpi === null && DONE_STATUSES.includes(t.status)) return false;
      if (status === 'completed' && !DONE_STATUSES.includes(t.status)) return false;
      if (status === 'pending_approval' && !['in_review', 'changes_requested', 'approved'].includes(t.status)) return false;
      if (effectiveQuick === 'done' && !DONE_STATUSES.includes(t.status)) return false;
      if (effectiveQuick === 'active' && (DONE_STATUSES.includes(t.status) || t.status === 'cancelled')) return false;
      if (effectiveQuick === 'overdue' && (DONE_STATUSES.includes(t.status) || !t.deadline || new Date(t.deadline).getTime() >= Date.now())) return false;
      // Dynamic group-aware filter (value lives in ownerId, reset on group change)
      if (ownerId !== 'all') {
        if (groupTab === 'project') {
          const pid = t.projectId ?? t.project?.id;
          if (ownerId === '__none' ? !!pid : pid !== ownerId) return false;
        } else if (groupTab === 'manager') {
          const mid = t.project?.managerId ?? t.project?.leadId ?? t.project?.manager?.id;
          if (ownerId === '__none' ? !!mid : mid !== ownerId) return false;
        } else if (groupTab === 'strategist') {
          const hit = (t.assignees ?? []).some((a: any) => {
            const u = a.user ?? a;
            const id = a.userId ?? u?.id;
            return id === ownerId && /strateg/i.test([...(u?.roleNames ?? []), u?.designation, u?.role, u?.roleName].filter(Boolean).join(' '));
          });
          if (!hit) return false;
        } else {
          if (ownerId === '__none' && (t.assignees?.length ?? 0) > 0) return false;
          if (ownerId !== '__none' && !(t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === ownerId)) return false;
        }
      }
      // View tabs: My Tasks / Assigned by Me / Due Today
      if (viewTab === 'mine' && !(t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === user?.id)) return false;
      if (viewTab === 'byMe' && (t.createdById ?? t.creator?.id ?? t.createdBy?.id) !== user?.id) return false;
      if (viewTab === 'today' && !(t.deadline && new Date(t.deadline).toDateString() === new Date().toDateString())) return false;
      // Header date-range filter (client-side deadline window)
      if (dueFrom && (!t.deadline || new Date(t.deadline) < new Date(`${dueFrom}T00:00:00`))) return false;
      if (dueTo && (!t.deadline || new Date(t.deadline) > new Date(`${dueTo}T23:59:59`))) return false;
      // Task Completion donut member selector (admin): scopes list + ring to one member
      if (completionMember === '__unassigned__') {
        if ((t.assignees ?? []).length > 0) return false;
      } else if (completionMember !== 'all' && !(t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === completionMember)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, effectiveQuick, ownerId, groupTab, completionMember, status, selfOnly, indOnly, viewTab, dueFrom, dueTo, user?.id, activeKpi, advPriority, advApproval, advDue, advScope]);

  // Active-filter count + reset for the Filters popover
  const advFilterCount = [advPriority, advApproval, advDue, advScope].filter((v) => v !== 'all').length
    + (selfOnly ? 1 : 0) + (indOnly ? 1 : 0) + (quick ? 1 : 0);
  const clearAdvFilters = () => {
    setAdvPriority('all'); setAdvApproval('all'); setAdvDue('all'); setAdvScope('all');
    setSelfOnly(false); setIndOnly(false); setQuick(null);
  };

  // Overdue-by-employee rollup (managers) — deadline < now, not completed/done.
  const overdueByEmployee = useMemo(() => {
    const now = Date.now();
    const byUser = new Map<string, { user: any; items: any[] }>();
    const unassigned: any[] = [];
    for (const t of tasks) {
      if (DONE_STATUSES.includes(t.status) || t.status === 'cancelled') continue;
      if (!t.deadline || new Date(t.deadline).getTime() >= now) continue;
      const assignees: any[] = t.assignees ?? [];
      if (!assignees.length) { unassigned.push(t); continue; }
      for (const a of assignees) {
        const u = a.user ?? a;
        const id = a.userId ?? u?.id;
        if (!id) continue;
        const entry = byUser.get(id) ?? { user: u, items: [] as any[] };
        entry.items.push(t);
        byUser.set(id, entry);
      }
    }
    const list = [...byUser.values()]
      .map((e) => ({ ...e, items: [...e.items].sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime()) }))
      .sort((a, b) => b.items.length - a.items.length);
    const un = unassigned.sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());
    return { list, unassigned: un, total: list.reduce((s, e) => s + e.items.length, 0) + un.length };
  }, [tasks]);

  const daysOverdueLabel = (t: any) => {
    const days = Math.floor((Date.now() - new Date(t.deadline).getTime()) / 86400000);
    return days <= 0 ? 'Due today' : `${days}d overdue`;
  };

  // One click → filter the whole task list to this employee's overdue tasks.
  const jumpToEmployeeOverdue = (userId: string | null) => {
    setGroupTab('employee');
    setGroupTouched(true);
    setOwnerId(userId ?? '__none');
    setQuick('overdue');
    setViewTab('all');
    setSelfOnly(false);
    setIndOnly(false);
    setActiveKpi(null);
  };

  // 6 pastel KPI cards + view-tab counts — same bucket aggregation as the
  // Task Status Distribution donut so every number matches 1:1.
  const kpiStats = useMemo(() => {
    const list: any[] = tasks ?? [];
    const counts = { todo: 0, progress: 0, review: 0, done: 0, other: 0 };
    let overdue = 0;
    for (const t of list) {
      if (matchesKpiFilter(t, 'todo')) counts.todo++;
      if (matchesKpiFilter(t, 'progress')) counts.progress++;
      if (matchesKpiFilter(t, 'review')) counts.review++;
      if (matchesKpiFilter(t, 'done')) counts.done++;
      if (matchesKpiFilter(t, 'overdue')) overdue++;
    }
    const donePct = list.length ? Math.round((counts.done / list.length) * 100) : 0;
    return {
      total: list.length,
      todo: counts.todo, progress: counts.progress, review: counts.review, done: counts.done,
      donePct,
      overdue,
      // View-tab badges show the exact rendered count while that tab is active
      // (displayTasks already applies every active filter for that view).
      mine: viewTab === 'mine' ? displayTasks.length : list.filter((t) => (t.assignees ?? []).some((a: any) => (a.userId ?? a.user?.id) === user?.id)).length,
      byMe: viewTab === 'byMe' ? displayTasks.length : list.filter((t) => (t.createdById ?? t.creator?.id ?? t.createdBy?.id) === user?.id).length,
      approval: list.filter((t) => ['in_review', 'client_review'].includes(t.status)).length,
      today: viewTab === 'today' ? displayTasks.length : list.filter((t) => t.deadline && new Date(t.deadline).toDateString() === new Date().toDateString()).length,
      // Last-7-day completion sparkline + week-over-week delta for KPI cards
      spark: (() => {
        const out: number[] = [];
        const now = new Date(); now.setHours(0, 0, 0, 0);
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now); d.setDate(d.getDate() - i);
          out.push(list.filter((t) => DONE_STATUSES.includes(t.status) && t.completedAt && new Date(t.completedAt).toDateString() === d.toDateString()).length);
        }
        return out;
      })(),
      doneDelta: (() => {
        const now = Date.now();
        const wk = (daysBack: number) => list.filter((t) => DONE_STATUSES.includes(t.status) && t.completedAt && now - new Date(t.completedAt).getTime() < daysBack * 86400000).length;
        const cur = wk(7), prev = Math.max(1, wk(14) - cur);
        return Math.round(((cur - prev) / prev) * 100);
      })(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, user?.id, displayTasks, viewTab]);

  // Owner filter options — every assignee across the loaded task set
  const ownerOptions = useMemo(() => {
    const map = new Map<string, string>();
    let hasUnassigned = false;
    for (const t of tasks) {
      if (!(t.assignees ?? []).length) { hasUnassigned = true; continue; }
      for (const a of t.assignees ?? []) {
        const u = a.user ?? a;
        const id = a.userId ?? u?.id;
        if (id && !map.has(id)) map.set(id, fullName(u) || 'Unknown');
      }
    }
    return { list: [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), hasUnassigned };
  }, [tasks]);

  // Dynamic dropdown config — adapts label/options to the active Group By mode
  const dynFilter = useMemo(() => {
    const allUsers: any[] = users?.users ?? users ?? [];
    const roleText = (u: any) => [u?.role, u?.roleName, ...(u?.roleNames ?? []), u?.designation].filter(Boolean).join(' ');
    const userById = new Map<string, any>();
    for (const u of allUsers) if (u?.id) userById.set(u.id, u);
    const ensureUser = (u: any, fallbackId?: string) => {
      const id = u?.id ?? fallbackId;
      if (!id) return null;
      const name = fullName(u) || u?.name || u?.email || 'Unknown';
      return { id, name };
    };

    if (groupTab === 'project') {
      const list = (projects?.projects ?? []).map((p: any) => ({ id: p.id, name: p.name })).sort((a: any, b: any) => a.name.localeCompare(b.name));
      return { label: 'All Clients / Projects', options: list, hasNone: true };
    }
    if (groupTab === 'manager') {
      const map = new Map<string, string>();
      for (const u of allUsers) {
        if (/manager|admin|hr/i.test(roleText(u))) { const e = ensureUser(u); if (e) map.set(e.id, e.name); }
      }
      for (const t of tasks) {
        const mid = t.project?.managerId ?? t.project?.leadId;
        const mu = t.project?.manager ?? (mid ? userById.get(mid) : null);
        if (mid && !map.has(mid)) { const e = ensureUser(mu, mid); if (e) map.set(e.id, e.name); }
      }
      return { label: 'All Managers', options: [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), hasNone: true };
    }
    if (groupTab === 'strategist') {
      const map = new Map<string, string>();
      for (const u of allUsers) {
        if (/strateg/i.test(roleText(u))) { const e = ensureUser(u); if (e) map.set(e.id, e.name); }
      }
      for (const t of tasks) {
        for (const a of t.assignees ?? []) {
          const u = a.user ?? userById.get(a.userId);
          const id = a.userId ?? u?.id;
          if (id && /strateg/i.test(roleText(u))) map.set(id, fullName(u) || 'Strategist');
        }
      }
      const list = [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
      return { label: 'All Account Strategists', options: list.length ? list : ownerOptions.list, hasNone: false };
    }
    // employee / tasklist / default
    return {
      label: groupTab === 'employee' ? 'All Employees' : 'All Assignees',
      options: ownerOptions.list,
      hasUnassigned: ownerOptions.hasUnassigned,
      hasNone: false,
    };
  }, [groupTab, users, projects, tasks, ownerOptions]);

  // Analytics scope: quick-filtered list
  const analyticsTasks = displayTasks;

  // userId → display name for requester/approver badges
  const userNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users?.users ?? users ?? []) map.set(u.id, fullName(u));
    return map;
  }, [users]);

  // Member directory: managers get the full /users payload, everyone else falls
  // back to the lightweight /tasks/assignee-options directory.
  const memberDirectory: any[] = useMemo(
    () => users?.users ?? users ?? assigneeOptions ?? [],
    [users, assigneeOptions],
  );

  // Internal assignee candidates: active users, excluding Client-role accounts
  const assigneeMembers = useMemo(
    () =>
      memberDirectory.filter(
        (u: any) => u.isActive !== false && !(u.roleNames ?? u.roles ?? []).some((r: any) => (typeof r === 'string' ? r : r?.role?.name ?? r?.name) === 'Client'),
      ),
    [memberDirectory],
  );

  const GROUP_LABELS: Record<string, string> = { tasklist: 'Task List', project: 'Project-Wise', employee: 'Employee-Wise', strategist: 'Strategist-Wise', manager: 'Manager-Wise' };

  // Projects with unassigned tasks → one-click auto-assign to the project team
  const projectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects?.projects ?? []) map.set(p.id, p.name);
    return map;
  }, [projects]);
  const unassignedByProject = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tasks) {
      if (t.projectId && !(t.assignees?.length)) {
        map.set(t.projectId, (map.get(t.projectId) ?? 0) + 1);
      }
    }
    return [...map.entries()];
  }, [tasks]);

  const autoAssign = useMutation({
    mutationFn: (projectId: string) => api.post(`/projects/${projectId}/auto-assign`).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  // Kanban DnD helpers
  const colTaskIds = (col: string) => displayTasks.filter((t) => t.status === col).map((t) => t.id);
  const orderedColTasks = (col: string) => {
    const list = displayTasks.filter((t) => t.status === col);
    const ord = cardOrder[col];
    if (!ord?.length) return list;
    const pos = new Map(ord.map((id, i) => [id, i]));
    return [...list].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
  };
  const dragIndexAt = (e: any, colEl: HTMLElement) => {
    const cards = Array.from(colEl.querySelectorAll<HTMLElement>('[data-task-card]'));
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) return i;
    }
    return cards.length;
  };
  const applyDrop = (targetCol: string, targetIndex: number) => {
    const id = dragId;
    setDragId(null);
    setDropOver(null);
    if (!id) return;
    const task = tasks.find((t: any) => t.id === id);
    if (!task) return;
    setCardOrder((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) next[k] = next[k].filter((x) => x !== id);
      const current = next[targetCol] ?? colTaskIds(targetCol).filter((x) => x !== id);
      const idx = Math.max(0, Math.min(targetIndex, current.length));
      next[targetCol] = [...current.slice(0, idx), id, ...current.slice(idx)];
      return next;
    });
    if (task.status !== targetCol) {
      goStatus(id, targetCol, {
        onSuccess: () => toast.success(`Moved to ${COLUMN_LABELS[targetCol] ?? targetCol}`),
        onError: () => {
          queryClient.invalidateQueries({ queryKey: ['tasks'] });
          toast.error('Could not move task', 'Status update failed — list refreshed.');
        },
      });
    }
  };

  // Inline quick-add from grouped spreadsheet rows
  const quickAddTask = useMutation({
    mutationFn: ({ title, projectId }: { title: string; projectId?: string }) =>
      api.post('/tasks', { title, status: 'todo', priority: 'medium', projectId: projectId || undefined }),
    onSuccess: invalidateTasks,
  });

  const indAssignee = assigneeMembers.find((u: any) => u.id === indForm.assigneeId);
  const indAssigneeName = indAssignee ? (fullName(indAssignee) !== '—' ? fullName(indAssignee) : (indAssignee.email ?? 'the selected person')) : 'the selected person';

  // KPI card click → toggle filter, clear conflicting filters, scroll to results
  const tableRef = useRef<HTMLDivElement>(null);
  const KPI_CARD_LABELS: Record<string, string> = { all: 'Total Tasks', todo: 'To Do', progress: 'In Progress', review: 'Pending Review', overdue: 'Overdue', done: 'Completed' };
  const onKpiClick = (key: KpiKey) => {
    const next = activeKpi === key ? null : key;
    setActiveKpi(next);
    if (next !== null) {
      setStatus('all');
      setProjectId('all');
      setDepartmentId('all');
      setOwnerId('all');
      setCompletionMember('all');
      setViewTab('all');
      setQuick(null);
      setSelfOnly(false);
      setIndOnly(false);
      setAdvPriority('all'); setAdvApproval('all'); setAdvDue('all'); setAdvScope('all');
      setDueFrom('');
      setDueTo('');
      setShowDateFilter(false);
      router.replace('/tasks');
      requestAnimationFrame(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  return (
    <div className="w-full max-w-full space-y-5 overflow-x-hidden animate-fade-in-blur">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="animate-fade-in-up">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-zinc-100 tracking-tight">Tasks</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-slate-500 dark:text-zinc-400">
            Manage and monitor work across the organization
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500 dark:bg-slate-800 dark:text-zinc-400"><Zap className="h-3 w-3 text-emerald-500" /> Real-time Sync</span>
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-1.5 animate-slide-in-right sm:w-auto sm:gap-2">
          {/* Date-range filter pill */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowDateFilter((v) => !v)}
              className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            >
              <CalendarDays className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {dueFrom || dueTo ? `${dueFrom || '…'} – ${dueTo || '…'}` : 'All time'}
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>
            {showDateFilter && (
              <div className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Due date range</p>
                <div className="space-y-2">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400">From<input type="date" value={dueFrom} onChange={(e) => setDueFrom(e.target.value)} className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200" /></label>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400">To<input type="date" value={dueTo} onChange={(e) => setDueTo(e.target.value)} className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200" /></label>
                </div>
                {(dueFrom || dueTo) && (
                  <button type="button" onClick={() => { setDueFrom(''); setDueTo(''); }} className="mt-2 text-[11px] font-semibold text-rose-500 hover:underline">Clear</button>
                )}
              </div>
            )}
          </div>
          <Button onClick={() => { setEditing(null); setForm({ ...emptyForm, assigneeIds: [], isSelfTask: false, approverId: '', approvalChain: false }); setApprovalFlow('admin'); approverTouched.current = false; setAdvOpen(false); setAdvTab('details'); setWorkflowChoice('standard'); setCatChoice(''); setCustomCategory(''); setFormError(''); saveTask.reset(); setShowCreate(true); }} className="h-8 whitespace-nowrap rounded-xl border-0 bg-emerald-600 px-2.5 text-xs font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-700 btn-micro sm:px-4">
            <Plus className="mr-1 h-4 w-4" /> Create Task
          </Button>
        </div>
      </div>

      {/* 6 dense pastel KPI summary cards */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
        {([
          { key: 'all', label: 'Total Tasks', value: kpiStats.total, sub: 'All active scope', pill: `+${kpiStats.spark.reduce((a, b) => a + b, 0)} this week`, grad: 'from-[#059669] to-[#10B981]', icon: Layers },
          { key: 'todo', label: 'To Do', value: kpiStats.todo, sub: 'Not started yet', pill: `${kpiStats.total ? Math.round((kpiStats.todo / kpiStats.total) * 100) : 0}% of total`, grad: 'from-[#5B46F6] to-[#7C3AED]', icon: Play },
          { key: 'progress', label: 'In Progress', value: kpiStats.progress, sub: 'Being worked on', pill: 'Active tracking', grad: 'from-[#2563EB] to-[#3B82F6]', icon: Activity },
          { key: 'review', label: 'Pending Review', value: kpiStats.review, sub: 'Awaiting approval', pill: 'Awaiting action', grad: 'from-[#7E22CE] to-[#9333EA]', icon: ClipboardList },
          { key: 'overdue', label: 'Overdue', value: kpiStats.overdue, sub: 'Past deadline', pill: 'Critical priority', grad: 'from-[#E11D48] to-[#F43F5E]', icon: Clock },
          { key: 'done', label: 'Completed', value: kpiStats.done, sub: 'Successfully delivered', pill: `↑ ${kpiStats.donePct}% completed`, grad: 'from-[#0D9488] to-[#14B8A6]', icon: CheckCircle2 },
        ] as const).map((k) => {
          const max = Math.max(1, ...kpiStats.spark);
          const pts = kpiStats.spark.map((v, i) => `${(i / 6) * 48 + 2},${14 - (v / max) * 12}`).join(' ');
          return (
            <div
              key={k.label}
              role="button"
              tabIndex={0}
              onClick={() => onKpiClick(k.key)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onKpiClick(k.key); }}
              className={cn('relative cursor-pointer overflow-hidden rounded-2xl bg-gradient-to-br p-3.5 text-white shadow-md transition-all hover:shadow-lg', k.grad, activeKpi === k.key ? 'scale-[1.01] shadow-lg ring-2 ring-offset-2 ring-slate-900/30 dark:ring-white/50' : '')}
            >
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/90">{k.label}</p>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><k.icon className="h-3.5 w-3.5 text-white" /></span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <p className="text-2xl font-bold tabular-nums">{k.value}</p>
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">{k.pill}</span>
              </div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <p className="min-w-0 truncate text-[10.5px] font-medium text-white/75">{k.sub}</p>
                <svg viewBox="0 0 52 14" className="h-3.5 w-12 shrink-0 opacity-60" aria-hidden>
                  <polyline points={pts} fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          );
        })}
      </div>

      {/* Graphical task progress & delivery overview — recalculates per tab/filter/group focus */}
      {!isLoading && analyticsTasks.length > 0 && (
        <TaskProgressOverview
          tasks={tasks}
          onSelectStage={(s) => setStatus(s ?? 'all')}
          onQuickFilter={(k) => setQuick((q) => (q === k ? null : k))}
          quickActive={effectiveQuick}
          scopeLabel={groupTab !== 'tasklist' ? GROUP_LABELS[groupTab] : undefined}
          velocityForAllRoles
          completionMembers={assigneeMembers}
          completionMemberId={completionMember}
          onCompletionMemberChange={setCompletionMember}
          completionAllTasks={tasks}
        />
      )}

      {/* View tabs — individual elevated pill buttons, strictly one active */}
      <div className="flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {([
          { key: 'all', label: 'All Tasks', count: kpiStats.total, active: viewTab === 'all' && !quick && !selfOnly && !indOnly && approvalView === 'all', onClick: () => { setViewTab('all'); setQuick(null); setSelfOnly(false); setIndOnly(false); setStatus('all'); setOwnerId('all'); setProjectId('all'); setDepartmentId('all'); setCompletionMember('all'); setActiveKpi(null); router.replace('/tasks'); } },
          { key: 'mine', label: 'My Tasks', count: kpiStats.mine, active: viewTab === 'mine', onClick: () => { setViewTab('mine'); setQuick(null); setSelfOnly(false); setIndOnly(false); setStatus('all'); setOwnerId('all'); setProjectId('all'); setDepartmentId('all'); setCompletionMember('all'); setActiveKpi(null); router.replace('/tasks'); } },
          { key: 'byMe', label: 'Assigned by Me', count: kpiStats.byMe, active: viewTab === 'byMe', onClick: () => { setViewTab('byMe'); setQuick(null); setSelfOnly(false); setIndOnly(false); setStatus('all'); setOwnerId('all'); setProjectId('all'); setDepartmentId('all'); setCompletionMember('all'); setActiveKpi(null); router.replace('/tasks'); } },
          { key: 'approval', label: 'Needs My Approval', count: kpiStats.approval, active: approvalView !== 'all', onClick: () => { setViewTab('all'); setQuick(null); setSelfOnly(false); setIndOnly(false); setOwnerId('all'); setCompletionMember('all'); setActiveKpi(null); router.replace('/tasks?approval=toApprove'); } },
          { key: 'overdue', label: 'Overdue', count: kpiStats.overdue, active: effectiveQuick === 'overdue' && viewTab === 'all' && !selfOnly && !indOnly && approvalView === 'all', onClick: () => { setViewTab('all'); setQuick('overdue'); setSelfOnly(false); setIndOnly(false); setOwnerId('all'); setCompletionMember('all'); setActiveKpi(null); router.replace('/tasks'); } },
          { key: 'today', label: 'Due Today', count: kpiStats.today, active: viewTab === 'today', onClick: () => { setViewTab('today'); setQuick(null); setSelfOnly(false); setIndOnly(false); setStatus('all'); setOwnerId('all'); setProjectId('all'); setDepartmentId('all'); setCompletionMember('all'); setActiveKpi(null); router.replace('/tasks'); } },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={tab.onClick}
            className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-sm transition-all focus:outline-none ${tab.active ? 'border-[1.5px] border-emerald-500 bg-emerald-50/90 font-semibold text-emerald-700 shadow-sm dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300' : 'border-slate-200/90 bg-white font-medium text-slate-700 shadow-xs hover:border-slate-300 hover:shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}
          >
            {tab.label} <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${tab.active ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{tab.count}</span>
          </button>
        ))}
        {manager && (
          <button
            type="button"
            onClick={() => setOverduePanelOpen((v) => !v)}
            className={cn('ml-auto flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-sm transition-all focus:outline-none', overduePanelOpen ? 'border-[1.5px] border-rose-500 bg-rose-50/90 font-semibold text-rose-700 shadow-sm dark:border-rose-500 dark:bg-rose-950/50 dark:text-rose-300' : 'border-rose-200 bg-rose-50/80 font-medium text-rose-700 shadow-xs hover:border-rose-300 hover:shadow-sm dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300')}
          >
            <Clock className="h-3 w-3" /> Overdue by Employee <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs font-bold tabular-nums">{overdueByEmployee.total}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setIndOnly((v) => !v)}
          className={cn('flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-sm transition-all focus:outline-none', indOnly ? 'border-[1.5px] border-purple-500 bg-purple-50/90 font-semibold text-purple-700 shadow-sm dark:border-purple-500 dark:bg-purple-950/50 dark:text-purple-300' : 'border-purple-200 bg-purple-50/80 font-medium text-purple-700 shadow-xs hover:border-purple-300 hover:shadow-sm dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-300')}
        >
          <Lock className="h-3 w-3" /> Individual Tasks <span className="rounded-full bg-purple-500/15 px-2 py-0.5 text-xs font-bold tabular-nums">{indCount}</span>
        </button>
      </div>

      {/* Overdue Tasks — Employee Wise collapsible panel (managers) */}
      {overduePanelOpen && manager && (
        <Card className="card-premium animate-scale-in border-rose-200/80 dark:border-rose-500/30">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-gray-900 dark:text-zinc-100">Overdue Tasks — Employee Wise</p>
              <button type="button" onClick={() => setOverduePanelOpen(false)} className="rounded-lg p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200" aria-label="Close overdue panel"><X className="h-4 w-4" /></button>
            </div>
            {overdueByEmployee.total === 0 ? (
              <p className="mt-3 text-sm text-gray-400 dark:text-zinc-500">No overdue tasks right now.</p>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {[
                  ...overdueByEmployee.list.map((e) => ({ key: `u-${e.user?.id}`, user: e.user, items: e.items })),
                  ...(overdueByEmployee.unassigned.length ? [{ key: '__unassigned', user: null, items: overdueByEmployee.unassigned }] : []),
                ].map((emp) => {
                  const open = openOverdueEmp === emp.key;
                  const empId = emp.user?.id ?? null;
                  return (
                    <div key={emp.key} className="min-w-0 rounded-xl border border-gray-100 bg-gray-50/60 dark:border-zinc-800 dark:bg-zinc-900/60">
                      <div className="flex w-full items-center gap-2.5 p-2.5">
                        <button type="button" onClick={() => jumpToEmployeeOverdue(empId)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" title="Show this employee's overdue tasks">
                          {emp.user ? (
                            <UserAvatar user={emp.user} size="sm" />
                          ) : (
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-200 text-gray-500 dark:bg-zinc-700 dark:text-zinc-300"><UserPlus className="h-4 w-4" /></span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-gray-800 dark:text-zinc-200">{emp.user ? fullName(emp.user) : 'Unassigned'}</span>
                            <span className="block truncate text-[10.5px] text-gray-400 dark:text-zinc-500">{emp.user?.employeeProfile?.designation ?? ''}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToEmployeeOverdue(empId)}
                          className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-rose-700 transition hover:bg-rose-200 dark:bg-rose-500/15 dark:text-rose-400 dark:hover:bg-rose-500/25"
                          title="Filter task list to this employee's overdue tasks"
                        >
                          {emp.items.length} overdue
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenOverdueEmp((k) => (k === emp.key ? null : emp.key))}
                          className="shrink-0 rounded-lg p-1 text-gray-400 transition hover:bg-gray-200 hover:text-gray-600 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
                          aria-label={open ? 'Collapse' : 'Expand'}
                          aria-expanded={open}
                        >
                          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
                        </button>
                      </div>
                      {open && (
                        <div className="space-y-1 border-t border-gray-100 px-3 py-2 dark:border-zinc-800">
                          {emp.items.map((t: any) => (
                            <div key={t.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-white/70 dark:hover:bg-zinc-800/60">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12px] font-medium text-gray-700 dark:text-zinc-300">{t.title}</p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10.5px] text-gray-400 dark:text-zinc-500">
                                  <span className="truncate">{t.project?.name ?? 'No project'}</span>
                                  <PriorityBadge priority={t.priority} />
                                  <span className="font-semibold text-rose-500 dark:text-rose-400">{daysOverdueLabel(t)}</span>
                                </p>
                              </div>
                              <span className="shrink-0 text-[10.5px] font-medium text-gray-400 dark:text-zinc-500">{fmtDate(t.deadline)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Unified filter toolbar */}
      <Card className="card-premium card-hover-premium animate-scale-in">
        <CardContent className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar p-1.5 sm:flex-wrap sm:gap-2.5 sm:p-3.5">
          <div className="relative w-[155px] shrink-0 sm:w-[220px] sm:max-w-sm">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-zinc-500 sm:left-3 sm:h-4 sm:w-4" />
            <input
              type="search"
              placeholder="Search tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 w-full rounded-lg border border-slate-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-[#1B1B1D]/60 pl-7 pr-2.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:bg-white dark:bg-[#111113] transition-all duration-200 sm:pl-9 sm:pr-3 sm:text-sm"
            />
          </div>
          <select value={groupTab} onChange={(e) => { setGroupTab(e.target.value as any); setGroupTouched(true); setOwnerId('all'); }} className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 text-[12px] font-medium text-slate-600 dark:text-zinc-300 smooth-transition hover:border-brand-300 focus:ring-2 focus:ring-brand-500/40 sm:px-3 sm:text-sm">
            <option value="tasklist">Group By: Task List</option>
            <option value="project">Group By: Project-Wise</option>
            <option value="employee">Group By: Owner / Employee-Wise</option>
            <option value="strategist">Group By: Account Strategist</option>
            <option value="manager">Group By: Manager-Wise</option>
          </select>
          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 text-[12px] font-medium text-slate-600 dark:text-zinc-300 smooth-transition hover:border-brand-300 focus:ring-2 focus:ring-brand-500/40 sm:px-3 sm:text-sm">
            <option value="all">{dynFilter.label}</option>
            {dynFilter.options.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}
            {dynFilter.hasNone && <option value="__none">{groupTab === 'project' ? 'No project' : 'No manager'}</option>}
            {!dynFilter.hasNone && dynFilter.hasUnassigned && <option value="__none">Unassigned</option>}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 text-[12px] font-medium text-slate-600 dark:text-zinc-300 smooth-transition hover:border-brand-300 focus:ring-2 focus:ring-brand-500/40 sm:px-3 sm:text-sm">
            <option value="all">All Task Statuses</option>
            <option value="pending_approval">Pending Internal Approval</option>
            {Object.entries(COLUMN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            <option value="client_review">Awaiting Client Approval</option>
            <option value="on_hold">On Hold</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 text-[12px] font-medium text-slate-600 dark:text-zinc-300 smooth-transition hover:border-brand-300 focus:ring-2 focus:ring-brand-500/40 sm:px-3 sm:text-sm">
            <option value="all">All Projects</option>
            {(projects?.projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {/* List | Kanban segmented toggle */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {([['list', 'List', List], ['kanban', 'Kanban', LayoutGrid]] as const).map(([v, label, Icon]) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${view === v ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-zinc-100' : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'}`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          {tasks.length > 0 && displayTasks.length === 0 && (
            <button
              type="button"
              onClick={() => { setSearch(''); setStatus('all'); setProjectId('all'); setDepartmentId('all'); setOwnerId('all'); setCompletionMember('all'); setQuick(null); setViewTab('all'); setSelfOnly(false); setIndOnly(false); setActiveKpi(null); clearAdvFilters(); setDueFrom(''); setDueTo(''); router.replace('/tasks'); }}
              className="shrink-0 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Reset filters
            </button>
          )}
          {/* Status filter is the single source of truth: All hides completed; Completed shows the archive */}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              ref={colsBtnRef}
              type="button"
              onClick={() => { setShowCols((v) => !v); setShowFilters(false); }}
              aria-expanded={showCols}
              className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            >
              Columns <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>
            <ToolbarMenu open={showCols} anchorRef={colsBtnRef} width={224} estHeight={300} onClose={() => setShowCols(false)} className="p-2">
              <div className="flex items-center justify-between px-1.5 pb-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Toggle columns</p>
                {hideCols.size > 0 && (
                  <button type="button" onClick={() => setHideCols(new Set())} className="text-[10px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400">Reset Columns</button>
                )}
              </div>
              {([
                ['assignee', 'Assignee'],
                ['status', 'Status'],
                ['approval', 'Approval'],
                ['priority', 'Priority'],
                ['due', 'Due Date'],
                ['progress', 'Progress'],
              ] as const).map(([c, label]) => (
                <label key={c} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                  <input
                    type="checkbox"
                    checked={!hideCols.has(c)}
                    onChange={() => setHideCols((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; })}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                  />
                  {label}
                </label>
              ))}
            </ToolbarMenu>
            <button
              ref={filtersBtnRef}
              type="button"
              onClick={() => { setShowFilters((v) => !v); setShowCols(false); }}
              aria-expanded={showFilters}
              className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-emerald-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            >
              Filters
              {advFilterCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[9px] font-bold tabular-nums text-white">{advFilterCount}</span>
              )}
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>
            <ToolbarMenu open={showFilters} anchorRef={filtersBtnRef} width={384} estHeight={430} onClose={() => setShowFilters(false)} className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Advanced filters</p>
                {advFilterCount > 0 && (
                  <button type="button" onClick={clearAdvFilters} className="text-[11px] font-semibold text-rose-500 hover:underline dark:text-rose-400">Clear All</button>
                )}
              </div>
              <div className="space-y-3">
                {([
                  ['Priority', advPriority, setAdvPriority, [
                    ['all', 'All priorities'], ['urgent', 'Urgent'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'],
                  ]],
                  ['Approval Status', advApproval, setAdvApproval, [
                    ['all', 'All approval states'], ['not_submitted', 'Not Submitted'], ['pending_review', 'Pending Review'], ['changes_requested', 'Changes Requested'], ['approved', 'Approved'],
                  ]],
                  ['Due Date', advDue, setAdvDue, [
                    ['all', 'Any due date'], ['overdue', 'Overdue'], ['today', 'Due Today'], ['week', 'This Week'], ['none', 'No Deadline'],
                  ]],
                  ['Task Scope', advScope, setAdvScope, [
                    ['all', 'All tasks'], ['team', 'Team / Project Tasks'], ['individual', 'Private / Individual Tasks'],
                  ]],
                ] as const).map(([label, value, setter, options]) => (
                  <label key={label} className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">{label}</span>
                    <select
                      value={value}
                      onChange={(e) => setter(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 dark:border-zinc-800">
                <p className="pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Quick filters</p>
                {([
                  ['all', 'All statuses'],
                  ['active', 'Active only'],
                  ['done', 'Completed'],
                  ['overdue', 'Overdue'],
                ] as const).map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setQuick(k === 'all' ? null : k)} className={cn('flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs font-medium transition', (k === 'all' ? !quick : effectiveQuick === k) ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800')}>
                    {label}{(k === 'all' ? !quick : effectiveQuick === k) && <CheckCircle2 className="h-3.5 w-3.5" />}
                  </button>
                ))}
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                  <input type="checkbox" checked={selfOnly} onChange={(e) => setSelfOnly(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600" /> Self Assigned
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800">
                  <input type="checkbox" checked={indOnly} onChange={(e) => setIndOnly(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600" /> Individual Tasks
                </label>
              </div>
            </ToolbarMenu>
          </div>
        </CardContent>
      </Card>

      {/* Inline quick-add self-assigned task — rendered directly above the task table below */}
      {manager && unassignedByProject.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10/60 px-4 py-3">
          <UserPlus className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <p className="text-[13px] font-medium text-emerald-800 dark:text-emerald-300">Unassigned project tasks detected:</p>
          {unassignedByProject.map(([pid, count]) => (
            <button
              key={pid}
              type="button"
              disabled={autoAssign.isPending}
              onClick={() => autoAssign.mutate(pid)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
            >
              Auto-Assign ({count}) to {projectNameById.get(pid) ?? 'Project Team'}
            </button>
          ))}
        </div>
      )}

      {/* Active KPI filter pill */}
      {activeKpi !== null && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="font-semibold text-slate-600 dark:text-zinc-300">Filtered by: {KPI_CARD_LABELS[activeKpi]} ({({ all: kpiStats.total, todo: kpiStats.todo, progress: kpiStats.progress, review: kpiStats.review, overdue: kpiStats.overdue, done: kpiStats.done } as Record<KpiKey, number>)[activeKpi]})</span>
          <button type="button" onClick={() => setActiveKpi(null)} className="ml-auto font-semibold text-emerald-600 hover:underline dark:text-emerald-400">Clear</button>
        </div>
      )}

      <div ref={tableRef} className="scroll-mt-4">
      {isLoading ? (
        <div className="flex h-48 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-brand-500 animate-spin" /></div>
      ) : view === 'list' ? (
        <CleanTaskTable
          tasks={displayTasks}
          groupBy={groupTab}
          flat={!groupTouched}
          users={users?.users ?? users ?? []}
          canEdit={manager}
          onEdit={openEdit}
          onDelete={isAdmin ? (t) => setDelTarget({ ids: [t.id], label: `"${t.title}" (${t.taskNumber ?? t.id})` }) : undefined}
          onStatus={(id, s) => goStatus(id, s)}
          onRetrieve={retrieveTask}
          viewerRole={role}
          viewerId={user?.id}
          onSubmitApproval={(ids, routeTo) => submitApproval.mutate({ ids, routeTo })}
          onBulkDelete={isAdmin ? (ids) => setDelTarget({ ids, label: `${ids.length} task${ids.length === 1 ? '' : 's'}` }) : undefined}
          onReview={(id, action, feedback) => reviewTask.mutate({ id, action, feedback })}
          onQuickUpdate={setQuickTask}
          hideCols={hideCols}
        />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-3 [-ms-overflow-style:none] [scrollbar-width:thin]">
          {STATUS_COLUMNS.map((col) => {
            const colTasks = orderedColTasks(col);
            return (
              <div
                key={col}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const idx = dragIndexAt(e, e.currentTarget);
                  setDropOver((d) => (d?.col === col && d.index === idx ? d : { col, index: idx }));
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOver((d) => (d?.col === col ? null : d));
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  applyDrop(col, dropOver?.col === col ? dropOver.index : colTasks.length);
                }}
                className={`flex min-h-[120px] w-[280px] shrink-0 flex-col rounded-2xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-900/40 ${dropOver?.col === col ? 'border-dashed border-[#059669] bg-emerald-50/40 dark:bg-emerald-950/20' : ''}`}
              >
                <div className="flex items-center justify-between px-1.5 pb-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    <span className="h-2 w-2 rounded-full" style={{ background: { todo: '#94A3B8', in_progress: '#3B82F6', in_review: '#F59E0B', changes_requested: '#F97316', completed: '#10B981' }[col as string] ?? '#94A3B8' }} />
                    {COLUMN_LABELS[col]}
                  </p>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 shadow-sm dark:bg-slate-800 dark:text-zinc-300">{colTasks.length}</span>
                </div>
                <div className="min-h-[80px] flex-1 space-y-2.5">
                  {dropOver?.col === col && dropOver.index === 0 && (
                    <div className="h-1 rounded-full bg-[#059669]" />
                  )}
                  {colTasks.map((task, cardIdx) => (
                    <div key={task.id} data-task-card>
                      {dropOver?.col === col && dropOver.index === cardIdx + 1 && (
                        <div className="mb-2.5 h-1 rounded-full bg-[#059669]" />
                      )}
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', task.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDragId(task.id);
                      }}
                      onDragEnd={() => { setDragId(null); setDropOver(null); }}
                      className={`group relative cursor-grab rounded-xl bg-white dark:bg-[#111113] p-3.5 shadow-sm ring-1 ring-gray-200/70 transition-all duration-200 animate-fade-in-up smooth-transition hover:ring-brand-300 hover:shadow-lg hover:shadow-brand-100/60 hover:-translate-y-1 active:cursor-grabbing ${dragId === task.id ? 'rotate-[1deg] scale-[1.02] opacity-90 shadow-xl ring-2 ring-[#059669]/60' : ''}`}
                    >
                      <Link href={`/tasks/${task.id}`} className="block">
                        <p className="text-[13px] font-semibold text-gray-900 dark:text-zinc-100 leading-snug pr-6">{task.title}</p>
                        {task.isIndividual ? (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-px text-[10px] font-bold text-violet-600 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30"><Lock className="h-2.5 w-2.5" /> Private Task</span>
                        ) : task.project?.name ? (
                          <p className="mt-0.5 truncate text-[11px] text-slate-400 dark:text-zinc-500">{task.project.name}</p>
                        ) : null}
                        {task.isRecurring && (
                          <span className="mt-1 ml-1 inline-flex items-center gap-0.5 rounded-md bg-sky-50 px-1.5 py-px text-[10px] font-bold text-sky-600 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/30" title="Recurring task">
                            ↻ {({ DAILY: 'Daily', WEEKDAYS: 'Weekdays', WEEKLY: 'Weekly', MONTHLY: 'Monthly' } as Record<string, string>)[task.recurrenceRule] ?? 'Recurring'}
                          </span>
                        )}
                        <p className="text-[11px] text-gray-400 dark:text-zinc-500 mt-1">{task.taskNumber}</p>
                        <div className="mt-2.5 flex items-center justify-between">
                          <PriorityBadge priority={task.priority} />
                          <div className="flex -space-x-1.5">
                            {task.assignees.slice(0, 2).map((a: any) => (
                              <span key={a.id} className="flex h-6 w-6 items-center justify-center rounded-full gradient-brand text-[8px] font-semibold text-white ring-2 ring-white smooth-transition hover:scale-110 hover:z-10">
                                {initials(a.user.firstName, a.user.lastName)}
                              </span>
                            ))}
                          </div>
                        </div>
                        {task.deadline && (
                          <p className={`mt-2 flex items-center gap-1 text-[11px] ${isOverdue(task.deadline, task.status) ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-gray-400 dark:text-zinc-500'}`}>
                            <CalendarDays className="h-3 w-3" /> {fmtDate(task.deadline)}
                          </p>
                        )}
                        <div className="mt-2.5">
                          <TaskProgressBar status={task.status} progress={task.progress} creativeStage={task.creativeStage} compact />
                        </div>
                        {(task.approverId || (task.requiresApproval && task.createdById)) && (
                          <p className="mt-1.5 truncate text-[10px] text-gray-400 dark:text-zinc-500">
                            {task.approverId ? `⏳ Approver: ${userNameById.get(task.approverId) ?? 'Assigned'}` : '⏳ Approval required'}
                            {task.createdById ? ` • by ${userNameById.get(task.createdById) ?? 'teammate'}` : ''}
                          </p>
                        )}
                      </Link>
                      {(task.approverId === user?.id || (manager && task.approverId)) && !DONE_STATUSES.includes(task.status) && task.status !== 'approved' && (
                        <div className="mt-2 flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => goStatus(task.id, 'approved')}
                            className="flex-1 rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white transition hover:bg-emerald-700"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => goStatus(task.id, 'changes_requested')}
                            className="flex-1 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400 transition hover:bg-amber-100 dark:bg-amber-500/15"
                          >
                            Request changes
                          </button>
                        </div>
                      )}
                      <div className="absolute right-2 top-2 rounded-lg bg-white/90 dark:bg-[#111113]/90 opacity-70 backdrop-blur-sm transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <TaskMenu task={task} manager={manager} canDelete={isAdmin} onEdit={openEdit} onDelete={confirmDelete} onQuickUpdate={setQuickTask} />
                      </div>
                      {/* Quick status-move dropdown */}
                      <div className="mt-2">
                        <select
                          value={task.status}
                          onChange={(e) => goStatus(task.id, e.target.value)}
                          className="h-7 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                        >
                          {STATUS_COLUMNS.map((s) => <option key={s} value={s}>{COLUMN_LABELS[s]}</option>)}
                          {task.status === 'client_review' && <option value="client_review">Awaiting Client Approval</option>}
                          {task.status === 'on_hold' && <option value="on_hold">On Hold</option>}
                          {task.status === 'cancelled' && <option value="cancelled">Cancelled</option>}
                        </select>
                      </div>
                    </div>
                    </div>
                  ))}
                  {dropOver?.col === col && dropOver.index >= colTasks.length && colTasks.length > 0 && (
                    <div className="h-1 rounded-full bg-[#059669]" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* Create/Edit modal — portaled to body so page transforms can't clip it */}
      {showCreate && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999] flex bg-black/50 backdrop-blur-[2px] animate-fade-in sm:items-center sm:justify-center sm:p-6" onClick={closeModal}>
          <Card className="flex max-h-[92vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">{editing ? `Edit task — ${editing.taskNumber}` : 'Create Task'}</h2>
              <button onClick={closeModal} className="rounded-lg p-2 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:hover:bg-zinc-800 hover:text-gray-600 dark:hover:text-zinc-400 transition-all duration-150 hover:rotate-90"><X className="h-5 w-5" /></button>
            </div>
            <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setFormError('');
                  if (!form.deadline) { setFormError('Deadline is required'); return; }
                  if (form.isIndividual && form.assigneeIds.length !== 1) { setFormError('Select exactly one assignee for an Individual / Private Task'); return; }
                  if (catChoice === 'Other' && !customCategory.trim()) { setFormError('Please enter a custom category or pick one'); return; }
                  saveTask.mutate(buildPayload());
                }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="flex-1 space-y-3.5 overflow-y-auto px-6 py-4">
                {/* Mode selector — Project/Team vs Individual/Private */}
                {!editing && (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => form.isIndividual && toggleIndividual()}
                      className={cn('flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition', !form.isIndividual ? 'border-[1.5px] border-[#0D9468] bg-[#ECFDF5] dark:border-emerald-500 dark:bg-emerald-950/40' : 'border border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900')}
                    >
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${!form.isIndividual ? 'bg-emerald-100 text-[#0D9468] dark:bg-emerald-500/20 dark:text-emerald-400' : 'bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500'}`}>
                        <Layers className="h-[18px] w-[18px]" />
                      </span>
                      <span>
                        <span className={`block text-sm font-bold ${!form.isIndividual ? 'text-slate-900 dark:text-white' : 'text-slate-700 dark:text-zinc-200'}`}>Project / Team Task</span>
                        <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">Linked to a project, visible to team</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => !form.isIndividual && toggleIndividual()}
                      className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition ${form.isIndividual ? 'border-[1.5px] border-[#0D9468] bg-[#ECFDF5] dark:border-emerald-500 dark:bg-emerald-950/40' : 'border border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900'}`}
                    >
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${form.isIndividual ? 'bg-emerald-100 text-[#0D9468] dark:bg-emerald-500/20 dark:text-emerald-400' : 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300'}`}>
                        <Lock className="h-[18px] w-[18px]" />
                      </span>
                      <span>
                        <span className={`block text-sm font-bold ${form.isIndividual ? 'text-slate-900 dark:text-white' : 'text-slate-700 dark:text-zinc-200'}`}>Individual / Private Task</span>
                        <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">Standalone task, only assignee can see</span>
                      </span>
                    </button>
                  </div>
                )}

                {/* Core fields */}
                <div>
                  <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Task Title <span className="text-rose-500">*</span></label>
                  <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Create Instagram carousel for product launch" className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100 dark:placeholder:text-zinc-500" />
                </div>
                <div>
                  <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Description (Optional)</label>
                  <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Add brief details, references, or links..." rows={2} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100 dark:placeholder:text-zinc-500" />
                </div>

                {/* Row 1 — Department & Project */}
                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                      <Layers className="h-3.5 w-3.5 text-slate-400" />
                      Department
                      {form.isIndividual && <Lock className="h-3 w-3 text-gray-400 dark:text-zinc-500" />}
                    </label>
                    <select value={form.isIndividual ? '' : form.departmentId} disabled={form.isIndividual} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100 dark:disabled:bg-zinc-800/60 dark:disabled:text-zinc-500">
                      <option value="">None</option>
                      {teamDepartmentOptions.map((o) => (
                        <option key={o.key} value={o.value} disabled={o.disabled}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                      <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
                      Project
                      {form.isIndividual && <Lock className="h-3 w-3 text-gray-400 dark:text-zinc-500" />}
                    </label>
                    <select value={form.isIndividual ? '' : form.projectId} disabled={form.isIndividual} onChange={(e) => setForm({ ...form, projectId: e.target.value })} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100 dark:disabled:bg-zinc-800/60 dark:disabled:text-zinc-500">
                      <option value="">None</option>
                      {(projects?.projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 2 — Deadline, Assign To & Priority */}
                <div className="grid grid-cols-3 gap-3.5">
                  <div>
                    <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                      <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                      Deadline <span className="text-rose-500">*</span>
                    </label>
                    <DeadlinePicker value={form.deadline} onChange={(v) => setForm({ ...form, deadline: v })} />
                  </div>
                  <div>
                    <AssigneePopoverSelect
                      label={editing ? 'Assign To' : 'Assign To *'}
                      members={assigneeMembers}
                      selectedIds={form.assigneeIds}
                      onChange={(ids) => setForm({ ...form, assigneeIds: ids, isSelfTask: ids.length === 1 && ids[0] === user?.id })}
                      multiple={!form.isIndividual}
                      meId={user?.id}
                      compact
                      triggerClassName="h-10 min-h-10 rounded-lg px-3 py-0"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                      <Flag className="h-3.5 w-3.5 text-slate-400" />
                      Priority
                    </label>
                    <div className="relative">
                      <span className={`pointer-events-none absolute left-3 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full ${form.priority === 'low' ? 'bg-emerald-500' : form.priority === 'medium' ? 'bg-amber-500' : form.priority === 'high' ? 'bg-orange-500' : 'bg-rose-500'}`} />
                      <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-8 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100">
                        <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
                    </div>
                  </div>
                </div>

                {/* Row 2b — Recurring Task */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                      <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
                      Repeat
                    </label>
                    <div className="relative">
                      <select value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })} className="h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-8 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100">
                        <option value="none">None (One-time)</option>
                        <option value="DAILY">Daily</option>
                        <option value="WEEKDAYS">Weekdays (Mon–Fri)</option>
                        <option value="WEEKLY">Weekly</option>
                        <option value="MONTHLY">Monthly</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
                    </div>
                  </div>
                  {form.recurrence !== 'none' && (
                    <div>
                      <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                        <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                        Repeat Until <span className="text-[10px] font-normal text-slate-400">(optional)</span>
                      </label>
                      <input type="date" value={form.recurrenceEnd} onChange={(e) => setForm({ ...form, recurrenceEnd: e.target.value })} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100" />
                    </div>
                  )}
                  {form.recurrence !== 'none' && (
                    <p className="flex items-end pb-1 text-[11px] leading-snug text-slate-400 dark:text-zinc-500 sm:col-span-1">
                      A new copy of this task will be created automatically on the schedule.
                    </p>
                  )}
                </div>

                {form.isIndividual && (() => {
                  const selId = form.assigneeIds[0];
                  const isSelf = !!selId && selId === user?.id;
                  const sel: any = assigneeMembers.find((u: any) => u.id === selId);
                  const selName = isSelf ? 'you' : (sel ? (fullName(sel) !== '—' ? fullName(sel) : (sel.email ?? 'the selected person')) : 'the selected person');
                  const selEmail = isSelf ? (user?.email ?? '') : (sel?.email ?? '');
                  return (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 dark:border-emerald-500/30 dark:bg-emerald-500/10/60">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400"><Lock className="h-3.5 w-3.5" /> Private Individual Task</p>
                      <p className="mt-1 text-[12px] font-medium text-gray-700 dark:text-zinc-300">
                        PRIVATE INDIVIDUAL TASK — Assigned to {selName}{selEmail ? ` (${selEmail})` : ''}
                      </p>
                      {!isSelf && (
                        <p className="mt-0.5 text-[11px] text-gray-500 dark:text-zinc-400">Strictly visible only to you &amp; {selName}</p>
                      )}
                    </div>
                  );
                })()}

                {/* Advanced Options — collapsible tabbed section */}
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setAdvOpen((o) => !o)}
                    className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm font-bold text-[#0D9468] dark:text-emerald-400"
                  >
                    <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200 ${advOpen ? '' : '-rotate-90'}`} />
                    Advanced Options
                  </button>
                  {advOpen && (
                    <div>
                      <div className="flex items-center gap-5 overflow-x-auto whitespace-nowrap border-b border-slate-200 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-slate-800">
                        {([
                          ['workflow', 'Workflow & Approval', GitBranch],
                          ['details', 'Details', Tag],
                          ['subtasks', `Subtasks (${subtasks.length})`, ListChecks],
                          ['dependencies', 'Dependencies', Link2],
                          ['access', 'Access', Eye],
                        ] as const).map(([key, label, Icon]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setAdvTab(key)}
                            className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-1 py-2 text-[12px] font-semibold transition ${advTab === key ? 'border-[#0D9468] pb-2 text-[#0D9468] dark:text-emerald-400' : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'}`}
                          >
                            <Icon className="h-3.5 w-3.5" /> {label}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-3.5 pt-3">
                        {advTab === 'workflow' && (
                          <div className="space-y-3.5">
                            {/* Top row — Workflow Type & Approval Flow */}
                            <div className="grid grid-cols-2 gap-3.5">
                              <div>
                                <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                                  Workflow Type <span className="text-rose-500">*</span>
                                </label>
                                <select
                                  value={form.taskType}
                                  onChange={(e) => setForm({ ...form, taskType: e.target.value })}
                                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                >
                                  <option value="general">General Task</option>
                                  <option value="manager_reviewed">Manager-Reviewed Task</option>
                                  <option value="creative">Creative Task</option>
                                  <option value="social">Social Media Posting</option>
                                  <option value="research">Research Task</option>
                                  <option value="sales">Sales Task</option>
                                  <option value="operations">Operations Task</option>
                                  <option value="client_deliverable">Client Deliverable</option>
                                </select>
                                {['creative', 'social', 'client_deliverable'].includes(form.taskType) && (
                                  <label className="mt-2 flex items-center gap-2.5 cursor-pointer">
                                    <input type="checkbox" checked={form.clientApprovalRequired} onChange={(e) => setForm({ ...form, clientApprovalRequired: e.target.checked })} className="h-4 w-4 rounded border-gray-300 text-emerald-600 dark:text-emerald-400" />
                                    <span className="text-sm text-gray-700 dark:text-zinc-300">Client Approval Required</span>
                                  </label>
                                )}
                              </div>
                              <div>
                                <label className="mb-1.5 flex h-5 items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-zinc-300">
                                  Approval Flow <span className="text-rose-500">*</span>
                                  <Info className="h-3.5 w-3.5 text-slate-400" />
                                </label>
                                <select
                                  value={approvalFlow}
                                  onChange={(e) => applyApprovalFlow(e.target.value as typeof approvalFlow)}
                                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                >
                                  <option value="custom">Custom (Specific Approver)</option>
                                  <option value="none">No Approval Required</option>
                                  <option value="admin">Manager Approval</option>
                                  <option value="multi">Multi-Stage Approval</option>
                                </select>
                              </div>
                            </div>

                            {/* Bottom row — stage preview + approval stage list */}
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="mb-1.5 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Workflow Stages (Preview)</label>
                                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-zinc-700 dark:text-zinc-300">To Do</span>
                                  {(TASK_WORKFLOWS[form.taskType] ?? TASK_WORKFLOWS.general).steps.map((s) => (
                                    <span key={s.key} className="flex items-center gap-1.5">
                                      <span className="text-slate-300 dark:text-zinc-600">→</span>
                                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${s.final ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : s.client ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' : s.key === 'work' ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' : /review|submit/i.test(s.label) ? 'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300' : 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'}`}>{s.label}</span>
                                    </span>
                                  ))}
                                  {approvalFlow === 'multi' && !((TASK_WORKFLOWS[form.taskType] ?? TASK_WORKFLOWS.general).steps.some((s) => s.key === 'admin_review')) && (
                                    <span className="flex items-center gap-1.5">
                                      <span className="text-slate-300 dark:text-zinc-600">→</span>
                                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">Strategist Review</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className="mb-1.5 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Approval Stages</label>
                                {approvalFlow === 'none' ? (
                                  <p className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5 text-[12px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">No approval required — the task moves straight to completion.</p>
                                ) : (
                                  <div className="space-y-2.5">
                                    <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-500/25 dark:bg-emerald-500/5">
                                      <div className="flex items-center gap-2.5">
                                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0D9468] text-xs font-bold text-white">1</span>
                                        <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{approvalFlow === 'admin' ? 'Manager Approval' : 'Strategist Review'}</p>
                                      </div>
                                      <AssigneePopoverSelect
                                        hideHeader
                                        placeholder={approvalFlow === 'admin' ? 'Manager (default)' : 'Select approver...'}
                                        members={memberDirectory.filter((u: any) => u.isActive !== false)}
                                        selectedIds={form.approverId ? [form.approverId] : []}
                                        onChange={(ids) => { approverTouched.current = true; setForm({ ...form, approverId: ids[0] ?? '' }); }}
                                        multiple={false}
                                        triggerClassName="h-10 min-h-10 rounded-lg px-2.5"
                                      />
                                    </div>
                                    {approvalFlow === 'multi' && (
                                      <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-500/25 dark:bg-emerald-500/5">
                                        <div className="flex items-center gap-2.5">
                                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0D9468] text-xs font-bold text-white">2</span>
                                          <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">Client Approval</p>
                                          <button type="button" onClick={() => applyApprovalFlow('admin')} className="ml-auto rounded-md p-1 text-slate-400 transition hover:bg-white hover:text-rose-500 dark:hover:bg-zinc-800" aria-label="Remove stage">
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                        <select
                                          value={form.clientApprovalRequired ? 'client' : 'internal'}
                                          onChange={(e) => setForm({ ...form, clientApprovalRequired: e.target.value === 'client' })}
                                          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                        >
                                          <option value="client">Client (Project)</option>
                                          <option value="internal">Internal Team</option>
                                        </select>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => { if (approvalFlow !== 'multi') applyApprovalFlow('multi'); }}
                                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#0D9468] transition hover:bg-emerald-500/10 dark:text-emerald-400"
                                    >
                                      <Plus className="h-3.5 w-3.5" /> Add Approval Stage
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div>
                              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Workflow template</label>
                              <select
                                value={workflowChoice}
                                onChange={(e) => {
                                  const v = e.target.value as 'standard' | 'review' | 'client';
                                  setWorkflowChoice(v);
                                  setForm({
                                    ...form,
                                    requiresApproval: v !== 'standard',
                                    clientVisible: v === 'client',
                                  });
                                  if (v === 'standard') applyApprovalFlow('none');
                                  else if (approvalFlow === 'none') applyApprovalFlow('admin');
                                }}
                                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                              >
                                <option value="standard">General / Standard — In Progress → Completed</option>
                                <option value="review">Review Required — In Progress → Submitted → Under Review → Completed</option>
                                <option value="client">Multi-Stage / Client Deliverable — + Client Approval → Completed</option>
                              </select>
                            </div>
                          </div>
                        )}

                        {advTab === 'details' && (
                          <div className="space-y-3.5">
                            <div className="grid grid-cols-2 gap-3.5">
                              <div>
                                <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Category</label>
                                <select value={catChoice} onChange={(e) => setCatChoice(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                                  <option value="">Select category…</option>
                                  {TASK_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                                {catChoice === 'Other' && (
                                  <input value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="Custom category" className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200" />
                                )}
                              </div>
                              <div>
                                <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Tags</label>
                                <div className="flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900">
                                  {form.tags.map((tag) => (
                                    <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30">
                                      {tag}
                                      <button type="button" onClick={() => setForm({ ...form, tags: form.tags.filter((t) => t !== tag) })} className="text-emerald-500 hover:text-rose-500"><X className="h-3 w-3" /></button>
                                    </span>
                                  ))}
                                  <input
                                    value={tagDraft}
                                    onChange={(e) => setTagDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ',') {
                                        e.preventDefault();
                                        const v = tagDraft.trim().replace(/^,+|,+$/g, '');
                                        if (v && !form.tags.includes(v)) setForm({ ...form, tags: [...form.tags, v] });
                                        setTagDraft('');
                                      }
                                    }}
                                    onBlur={() => { const v = tagDraft.trim(); if (v && !form.tags.includes(v)) setForm({ ...form, tags: [...form.tags, v] }); setTagDraft(''); }}
                                    placeholder={form.tags.length ? '' : 'Add tags…'}
                                    className="h-6 min-w-[80px] flex-1 bg-transparent text-[13px] text-slate-700 outline-none placeholder:text-slate-400 dark:text-zinc-200"
                                  />
                                </div>
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-3.5">
                              <div>
                                <label className="mb-1 flex items-center gap-1.5 text-[13px] font-medium text-gray-700 dark:text-zinc-300"><CalendarDays className="h-3.5 w-3.5 text-slate-400" /> Start Date</label>
                                <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200" />
                              </div>
                              <div>
                                <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Duration</label>
                                <select value={form.durationDays} onChange={(e) => setForm({ ...form, durationDays: e.target.value })} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                                  <option value="">Select…</option>
                                  {['1', '3', '5', '7', '14', '30'].map((d) => <option key={d} value={d}>{d} day{d === '1' ? '' : 's'}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Estimated Cost (Optional)</label>
                                <div className="relative">
                                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">₹</span>
                                  <input type="number" min={0} value={form.estimatedCost} onChange={(e) => setForm({ ...form, estimatedCost: e.target.value })} placeholder="0" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200" />
                                </div>
                              </div>
                            </div>
                            {editing && (
                              <div className="grid grid-cols-2 gap-3.5">
                                <div>
                                  <label className="mb-1 block text-[13px] font-medium text-gray-700 dark:text-zinc-300">Status</label>
                                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                                    {Object.entries(COLUMN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    <option value="on_hold">On Hold</option>
                                    <option value="approved">Approved</option>
                                    <option value="cancelled">Cancelled</option>
                                  </select>
                                </div>
                              </div>
                            )}
                            <div>
                              <label className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-gray-700 dark:text-zinc-300"><Paperclip className="h-3.5 w-3.5 text-slate-400" /> Attachments</label>
                              <label
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => { e.preventDefault(); setAttachFiles((f) => [...f, ...Array.from(e.dataTransfer.files)]); }}
                                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-[1.5px] border-dashed border-slate-300 bg-slate-50/50 p-4 text-center transition-colors hover:border-[#0D9468] dark:border-slate-700 dark:bg-slate-800/30"
                              >
                                <UploadCloud className="h-6 w-6 text-slate-400" />
                                <p className="mt-1.5 text-[13px] text-slate-600 dark:text-zinc-300">Drag &amp; drop files here or <span className="font-bold text-[#0D9468]">Browse</span></p>
                                <p className="mt-0.5 text-[11px] text-slate-400 dark:text-zinc-500">Supports PDF, DOC, XLS, PPT, JPG, PNG (Max 25 MB per file)</p>
                                <input type="file" multiple className="hidden" onChange={(e) => { if (e.target.files) setAttachFiles((f) => [...f, ...Array.from(e.target.files!)]); e.target.value = ''; }} />
                              </label>
                              {attachFiles.length > 0 && (
                                <div className="mt-2 space-y-1">
                                  {attachFiles.map((f, i) => (
                                    <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] dark:border-zinc-700 dark:bg-zinc-900">
                                      <Paperclip className="h-3 w-3 shrink-0 text-slate-400" />
                                      <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-zinc-200">{f.name}</span>
                                      <span className="shrink-0 text-[10px] text-slate-400">{(f.size / 1024).toFixed(0)} KB</span>
                                      <button type="button" onClick={() => setAttachFiles((fs) => fs.filter((_, j) => j !== i))} className="text-slate-400 hover:text-rose-500"><X className="h-3.5 w-3.5" /></button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div>
                              <label className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-gray-700 dark:text-zinc-300"><StickyNote className="h-3.5 w-3.5 text-slate-400" /> Notes (Internal)</label>
                              <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Add internal notes (visible to your team only)..." rows={2} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100 dark:placeholder:text-zinc-500" />
                            </div>
                          </div>
                        )}

                        {advTab === 'subtasks' && (
                          <div>
                            <div className="mb-2 flex items-center justify-between">
                              <p className="flex items-center gap-1.5 text-[12px] font-bold text-gray-700 dark:text-zinc-300"><ListChecks className="h-3.5 w-3.5 text-emerald-500" /> Subtasks ({subtasks.length})</p>
                            </div>
                            <TaskSubtasksBuilder items={subtasks} onChange={setSubtasks} />
                            {subtasks.length === 0 && <p className="mt-1 text-[10px] text-slate-400 dark:text-zinc-500">Optional — checklist items saved with the task</p>}
                          </div>
                        )}

                        {advTab === 'dependencies' && (
                          <div>
                            <p className="mb-2 text-[12px] font-semibold text-gray-700 dark:text-zinc-300">Blocked by / depends on</p>
                            <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-zinc-700">
                              {tasks.filter((t: any) => t.id !== editing?.id).slice(0, 50).map((t: any) => (
                                <label key={t.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60">
                                  <input
                                    type="checkbox"
                                    checked={form.dependsOnIds.includes(t.id)}
                                    onChange={(e) => setForm({ ...form, dependsOnIds: e.target.checked ? [...form.dependsOnIds, t.id] : form.dependsOnIds.filter((id) => id !== t.id) })}
                                    className="h-4 w-4 rounded border-gray-300 text-emerald-600 dark:text-emerald-400"
                                  />
                                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                                  <span className="shrink-0 text-[10px] font-semibold uppercase text-slate-400">{COLUMN_LABELS[t.status] ?? t.status}</span>
                                </label>
                              ))}
                              {tasks.length <= 1 && <p className="px-2 py-3 text-[12px] text-slate-400">No other tasks to depend on.</p>}
                            </div>
                            {form.dependsOnIds.length > 0 && <p className="mt-1.5 text-[11px] text-slate-400">{form.dependsOnIds.length} task{form.dependsOnIds.length === 1 ? '' : 's'} selected</p>}
                          </div>
                        )}

                        {advTab === 'access' && (
                          <div className="space-y-3">
                            {!form.isIndividual && (
                              <label className="flex items-center gap-2.5 cursor-pointer">
                                <input type="checkbox" checked={form.clientVisible} onChange={(e) => setForm({ ...form, clientVisible: e.target.checked })} className="h-4 w-4 rounded border-gray-300 text-emerald-600 dark:text-emerald-400" />
                                <span className="text-sm text-gray-700 dark:text-zinc-300">Show task updates in the client portal</span>
                              </label>
                            )}
                            <div className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-[12px] ${form.isIndividual ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-slate-200 bg-slate-50/60 text-slate-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400'}`}>
                              {form.isIndividual ? <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                              <span>
                                {form.isIndividual
                                  ? 'Strictly private — visible only to you, the assignee, and Admin.'
                                  : `Visible to team members with access${form.projectId ? ' to the selected project' : form.departmentId ? ' to the selected department' : ' across the workspace'}.`}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                </div>
                <div className="shrink-0 space-y-2 border-t border-slate-100 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="grid grid-cols-2 gap-3.5">
                    <button type="button" onClick={closeModal} className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-slate-300 bg-white text-sm font-semibold leading-none text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">Cancel</button>
                    <button
                      type="submit"
                      disabled={saveTask.isPending}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0D9468] text-sm font-semibold leading-none text-white shadow-xs transition-colors hover:bg-[#0A7A55] disabled:opacity-60"
                    >
                      {saveTask.isPending ? (editing ? 'Saving...' : 'Creating...') : (editing ? 'Save changes' : 'Create Task')}
                    </button>
                  </div>
                  {formError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{formError}</p>}
                  {saveTask.isError && <p className="text-xs text-rose-600 dark:text-rose-400">{(saveTask.error as any)?.response?.data?.message || `Failed to ${editing ? 'update' : 'create'} task`}</p>}
                </div>
              </form>
            </CardContent>
          </Card>
        </div>,
        document.body,
      )}

      {/* 6s undo toast — shown whenever a task is marked completed */}
      {undoToast && typeof document !== 'undefined' && createPortal(
        <div className="fixed bottom-6 left-1/2 z-[120] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-emerald-200 bg-white py-2.5 pl-3.5 pr-2.5 shadow-2xl dark:border-emerald-500/30 dark:bg-zinc-900">
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-gray-900 dark:text-zinc-100">Task marked as completed</p>
            <p className="max-w-[220px] truncate text-[11px] text-gray-500 dark:text-zinc-400">{undoToast.title}</p>
          </div>
          <button
            type="button"
            onClick={undoComplete}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#059669] px-3 text-[12px] font-bold text-white transition hover:bg-[#047857]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Undo
          </button>
          <button type="button" onClick={() => setUndoToast(null)} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-zinc-800" aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>,
        document.body,
      )}

      {/* Quick-update drawer — Revisions Required / Changes Requested tasks */}
      <TaskQuickUpdateDrawer task={quickTask} onClose={() => setQuickTask(null)} onChanged={invalidateTasks} />

      {/* Add Individual Task (Private 1-on-1) modal — Admin only */}
      {showIndividual && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-black/50 p-3 backdrop-blur-[2px] animate-fade-in sm:p-6" onClick={closeIndividualModal}>
          <Card className="my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[560px] flex-col animate-scale-in shadow-2xl sm:max-h-[calc(100dvh-3rem)]" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex shrink-0 items-center justify-between px-6 pb-3 pt-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 dark:bg-violet-950/40">
                  <Lock className="h-4.5 w-4.5 text-violet-600 dark:text-violet-400" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-zinc-100">Add Individual Task (Private 1-on-1)</h2>
                  <p className="text-[11.5px] text-gray-500 dark:text-zinc-400">Create a standalone task outside of any project.</p>
                </div>
              </div>
              <button onClick={closeIndividualModal} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400 transition-all duration-150 hover:rotate-90"><X className="h-5 w-5" /></button>
            </div>
            <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-6 pt-2">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Task Title</label>
                  <input
                    required
                    value={indForm.title}
                    onChange={(e) => setIndForm({ ...indForm, title: e.target.value })}
                    placeholder="e.g. Prepare weekly report"
                    className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>

                {/* Assign To — single person only */}
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Assign To (Single Person Only)</label>
                  <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-gray-200 p-1 dark:border-zinc-700">
                    {assigneeMembers.length === 0 && <p className="px-2 py-3 text-center text-[11px] text-gray-400 dark:text-zinc-500">No members found</p>}
                    {assigneeMembers.map((u: any) => {
                      const sel = indForm.assigneeId === u.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => setIndForm({ ...indForm, assigneeId: u.id })}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${sel ? 'bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30' : 'hover:bg-slate-50 dark:hover:bg-zinc-800'}`}
                        >
                          <UserAvatar user={u} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(u) || u.email}</span>
                            <span className="block truncate text-[10px] text-gray-400 dark:text-zinc-500">{u.employeeProfile?.designation ?? u.email}</span>
                          </span>
                          {sel && <UserCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Locked project */}
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Project</label>
                  <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[13px] text-slate-500 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400">
                    <Lock className="h-3.5 w-3.5" /> None (Individual Standalone Task)
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Priority</label>
                    <div className="flex gap-1.5">
                      {(['low', 'medium', 'high', 'urgent'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setIndForm({ ...indForm, priority: p })}
                          className={`flex-1 rounded-lg border px-1 py-2 text-[11px] font-bold capitalize transition ${indForm.priority === p ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'border-gray-200 text-gray-500 hover:border-gray-300 dark:border-zinc-700 dark:text-zinc-400'}`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Due Date</label>
                    <DateTimePicker mode="datetime" value={indForm.deadline} onChange={(v) => setIndForm({ ...indForm, deadline: v })} />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Description / Brief</label>
                  <textarea
                    value={indForm.description}
                    onChange={(e) => setIndForm({ ...indForm, description: e.target.value })}
                    rows={2}
                    placeholder="Optional details..."
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-800 dark:bg-[#111113]"
                  />
                </div>

                {/* Highlighted emerald privacy confirmation */}
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/80 px-3.5 py-2.5 text-[12.5px] text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <span className="font-bold">Strict 1-on-1 Privacy:</span>{' '}
                    Only Admin and {indAssigneeName} will see this task. Completely hidden from all other employees.
                  </span>
                </div>
              </div>
              <div className="shrink-0 space-y-2 border-t border-gray-100 pt-3 dark:border-zinc-800">
                {indError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{indError}</p>}
                <div className="flex gap-3">
                  <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={closeIndividualModal}>Cancel</Button>
                  <Button
                    type="button"
                    disabled={createIndividual.isPending}
                    onClick={submitIndividual}
                    className="flex-1 rounded-xl bg-[#059669] text-white hover:bg-[#047857]"
                  >
                    {createIndividual.isPending ? 'Creating...' : 'Create Individual Task'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>,
        document.body,
      )}

      {/* Delete confirmation modal */}
      {delTarget && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] animate-fade-in" onClick={() => setDelTarget(null)}>
          <Card className="w-full max-w-sm animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <CardContent className="p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-500/10">
                <Trash2 className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              </div>
              <h3 className="mt-3 text-base font-bold text-gray-900 dark:text-zinc-100">Delete Task?</h3>
              <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">
                {delTarget.ids.length === 1 ? `Delete ${delTarget.label}?` : `Delete ${delTarget.label}?`} This action cannot be undone.
              </p>
              <div className="mt-5 flex gap-2">
                <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={() => setDelTarget(null)}>Cancel</Button>
                <Button
                  type="button"
                  disabled={deleteTasks.isPending}
                  onClick={() => deleteTasks.mutate(delTarget.ids)}
                  className="flex-1 rounded-xl bg-rose-600 text-white hover:bg-rose-700"
                >
                  {deleteTasks.isPending ? 'Deleting...' : 'Delete Task'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>,
        document.body,
      )}
    </div>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={<div className="flex h-96 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-brand-500 animate-spin" /></div>}>
      <TasksPageInner />
    </Suspense>
  );
}
