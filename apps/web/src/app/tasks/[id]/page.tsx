'use client';

import { useState, use, useMemo, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { CelebrationBurst } from '@/components/ui/celebration';
import { useCompletionCelebration, useSoundPrefs } from '@/lib/use-sound-prefs';
import { shouldPlay } from '@/lib/sound';
import { speakHindiAlert } from '@/lib/hindi-voice';
import { fmtDate, fmtDateTime, fullName, initials, isOverdue, statusLabel, timeAgo } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import {
  ArrowLeft, Send, MessageSquare, ListChecks, History, Trash2,
  UserPlus, Check, ClipboardPaste, Link2, MessageCircle, Loader2, ChevronRight, XCircle,
  Download, Copy, Film, Globe, ImageIcon, CheckCircle2,
} from 'lucide-react';
import Link from 'next/link';
import { TaskProgressBar } from '@/components/task-progress-bar';
import { TaskDependenciesPanel } from '@/components/tasks/task-dependencies-panel';
import { TASK_WORKFLOWS, TASK_TYPE_KEYS, pipelineOf, stageIndex, DONE_STATUSES } from '@/lib/task-workflows';
import { UserAvatar } from '@/components/ui/user-avatar';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export default function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { user, role, hasRole } = useAuth();
  const manager = isManager(role);
  const reviewer = manager || hasRole('Strategist');
  const { celebrating } = useCompletionCelebration();
  const { data: soundPrefs } = useSoundPrefs();
  const queryClient = useQueryClient();
  const [comment, setComment] = useState('');
  const [newItem, setNewItem] = useState('');
  const [error, setError] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [deliverableLink, setDeliverableLink] = useState('');
  const [pasteFlash, setPasteFlash] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionNote, setRevisionNote] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [localPreview, setLocalPreview] = useState<{ url: string; name: string; size: number } | null>(null);

  const { data: task, isLoading } = useQuery({
    queryKey: ['task', id],
    queryFn: () => api.get(`/tasks/${id}`).then((r) => r.data),
  });

  useEffect(() => {
    if (task?.deliverableUrl && !deliverableLink) setDeliverableLink(task.deliverableUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['task', id] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const addComment = useMutation({
    mutationFn: () => api.post(`/tasks/${id}/comments`, { content: comment }),
    onSuccess: () => { invalidate(); setComment(''); },
  });

  const addChecklist = useMutation({
    mutationFn: () => api.post(`/tasks/${id}/checklist`, { title: newItem }),
    onSuccess: () => { invalidate(); setNewItem(''); },
  });

  const toggleItem = useMutation({
    mutationFn: ({ itemId, completed }: { itemId: string; completed: boolean }) =>
      api.put(`/tasks/${id}/checklist/${itemId}`, { completed }),
    onSuccess: invalidate,
  });

  const uploadFile = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post(`/tasks/${id}/attachments`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: () => {
      invalidate();
      setLocalPreview(null);
      setPasteFlash(true);
      setTimeout(() => setPasteFlash(false), 3000);
    },
    onError: (e: any) => setError(e.response?.data?.message || 'Upload failed'),
  });

  // Configurable task-type workflow engine — advances creativeStage through the pipeline
  const workflowStep = useMutation({
    mutationFn: (body: { action?: string; note?: string }) => api.post(`/tasks/${id}/workflow-step`, body).then((r) => r.data),
    onSuccess: (data: any) => {
      invalidate(); setRevisionOpen(false); setRevisionNote('');
      if (shouldPlay(soundPrefs) && data?.status) {
        if (['completed', 'approved'].includes(data.status)) {
          speakHindiAlert('task_completed', { id: `task_completed:${id}`, gender: user?.gender });
        } else if (['in_review', 'submitted'].includes(data.status)) {
          speakHindiAlert('task_submitted', { id: `task_submitted:${id}`, gender: user?.gender });
        }
      }
    },
    onError: (e: any) => setError(e.response?.data?.message || 'Stage update failed'),
  });

  // Task Info live edits (task type, approval toggle, priority, due date, project, description)
  const updateTask = useMutation({
    mutationFn: (fields: Record<string, any>) => api.put(`/tasks/${id}`, fields).then((r) => r.data),
    onSuccess: invalidate,
    onError: (e: any) => setError(e.response?.data?.message || 'Update failed'),
  });

  const { data: infoProjects } = useQuery({
    queryKey: ['projects', 'task-info'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then((r) => r.data),
    staleTime: 60_000,
  });
  // Approver directory (Admin / Strategist / Manager) for the Send Approval To selector
  const { data: approverOptions } = useQuery({
    queryKey: ['task-approvers'],
    queryFn: () => api.get('/tasks/approvers').then((r) => r.data),
    staleTime: 60_000,
  });

  const saveLink = useMutation({
    mutationFn: (url: string) => api.put(`/tasks/${id}`, { deliverableUrl: url || null }).then((r) => r.data),
    onSuccess: invalidate,
    onError: (e: any) => setError(e.response?.data?.message || 'Failed to save link'),
  });

  const setStatus = useMutation({
    mutationFn: (status: string) => api.post(`/tasks/${id}/status`, { status }),
    onSuccess: invalidate,
    onError: (e: any) => setError(e.response?.data?.message || 'Failed'),
  });

  const deleteTask = useMutation({
    mutationFn: () => api.delete(`/tasks/${id}`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['tasks'] }); router.push('/tasks'); },
    onError: (e: any) => setError(e.response?.data?.message || 'Delete failed'),
  });

  // People who can be assigned: project team members first, then all active employees
  const { data: assignUsers } = useQuery({
    queryKey: ['users', 'assign-picker'],
    queryFn: () => api.get('/users').then((r) => r.data),
    enabled: manager,
  });
  const { data: assignProject } = useQuery({
    queryKey: ['project', 'assign-picker', task?.projectId],
    queryFn: () => api.get(`/projects/${task!.projectId}`).then((r) => r.data),
    enabled: manager && !!task?.projectId,
  });

  const assignTask = useMutation({
    mutationFn: (userId: string) => api.put(`/tasks/${id}`, { assigneeIds: [userId] }).then((r) => r.data),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      setAssignOpen(false);
    },
    onError: (e: any) => setError(e.response?.data?.message || 'Failed to update assignee'),
  });

  const assignOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: { id: string; name: string; email?: string; member: boolean }[] = [];
    for (const m of assignProject?.members ?? []) {
      const u = m.user;
      if (!u?.id || seen.has(u.id)) continue;
      seen.add(u.id);
      opts.push({ id: u.id, name: fullName(u) || u.email, email: u.email, member: true });
    }
    for (const u of assignUsers ?? []) {
      if (!u?.id || !u.isActive || seen.has(u.id)) continue;
      if ((u.roleNames ?? []).some((r: string) => ['Super Admin', 'Admin', 'Project Manager', 'HR Manager', 'Client'].includes(r))) continue;
      seen.add(u.id);
      opts.push({ id: u.id, name: fullName(u) || u.email, email: u.email, member: false });
    }
    return opts;
  }, [assignProject, assignUsers]);

  const isAssignee = task?.assignees?.some((a: any) => a.userId === user?.id);
  const canWork = isAssignee || manager;

  const handleFile = (file: File | null | undefined) => {
    if (!file) return;
    if (file.type.startsWith('image/') || file.type.startsWith('video/') || file.type === 'application/pdf' || file.size < 30 * 1024 * 1024) {
      setLocalPreview(file.type.startsWith('image/') ? { url: URL.createObjectURL(file), name: file.name, size: file.size } : null);
      uploadFile.mutate(file);
    } else {
      setError('Please attach an image, video or PDF.');
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) { e.preventDefault(); handleFile(f); return; }
      }
    }
  };

  // Global Ctrl+V anywhere on the task page attaches screenshots directly
  useEffect(() => {
    const onWinPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f && f.type.startsWith('image/')) {
            e.preventDefault();
            const named = new File([f], `screenshot-${Date.now()}.png`, { type: f.type || 'image/png' });
            handleFile(named);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onWinPaste);
    return () => window.removeEventListener('paste', onWinPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const sendWhatsApp = () => {
    if (!task) return;
    const project = task.project?.name ?? 'No project';
    const stageName = (() => {
      const { steps } = pipelineOf(task);
      const idx = stageIndex(task, steps.length);
      return steps[idx]?.label ?? 'Not started';
    })();
    const link = `${window.location.origin}/tasks/${task.id}`;
    const text = encodeURIComponent(
      `🔔 *LOOPLY — Approval Needed*\n\n*Project:* ${project}\n*Task:* ${task.title}${task.taskNumber ? ` (${task.taskNumber})` : ''}\n*Stage:* ${stageName}\n*Deliverable:* ${task.deliverableUrl ?? 'See attachments in LOOPLY'}\n*Review & approve:* ${link}`,
    );
    window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener');
    api.post(`/tasks/${id}/comments`, { content: `📲 Important WhatsApp Alert sent — "${stageName}" stage • ${project}` }).then(invalidate).catch(() => {});
  };

  if (isLoading) {
    return <div className="flex h-96 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-brand-500 animate-spin" /></div>;
  }
  if (!task) {
    return <div className="py-16 text-center text-sm text-gray-400 dark:text-zinc-500">Task not found</div>;
  }

  // Dynamic task-type workflow pipeline (creativeStage = index of current step)
  const { key: typeKey, steps } = pipelineOf(task);
  const curIdx = stageIndex(task, steps.length);
  const curStep = steps[curIdx];
  const nextStep = steps[curIdx + 1];
  const closed = DONE_STATUSES.includes(task.status) || task.status === 'cancelled';
  const posted = closed;
  const imageAttachments = (task.attachments ?? []).filter((f: any) => (f.mimeType ?? '').startsWith('image/'));
  const videoAttachments = (task.attachments ?? []).filter((f: any) => (f.mimeType ?? '').startsWith('video/'));
  const otherAttachments = (task.attachments ?? []).filter((f: any) => !(f.mimeType ?? '').startsWith('image/') && !(f.mimeType ?? '').startsWith('video/'));
  const hasSubmittedWork = imageAttachments.length + videoAttachments.length + otherAttachments.length > 0 || !!task.deliverableUrl || !!task.workNote;
  const submitter = task.assignees?.[0]?.user ?? task.createdBy;

  // Role label of the currently selected approver (Admin / Strategist / Manager)
  const approverRoleLabel = (() => {
    const names = [task.approver?.role, task.approver?.roleName, ...(task.approver?.roleNames ?? []), ...(task.approver?.roles ?? []).map((r: any) => r.role?.name ?? r.name)].filter(Boolean).join(' ');
    if (/admin/i.test(names)) return 'Admin';
    if (/strateg/i.test(names)) return 'Strategist';
    if (/manager/i.test(names)) return 'Manager';
    return '';
  })();

  // Primary CTA label driven by task type + current pipeline position
  const primaryCta = (() => {
    if (closed || !nextStep) return null;
    if (curStep?.key === 'work') {
      if (nextStep.final) return reviewer ? 'Approve & Complete' : 'Submit for Approval →';
      if (reviewer) return 'Approve → Next Stage';
      return `Submit Work to ${approverRoleLabel || 'the Approver'} →`;
    }
    if (curStep?.key === 'submitted') return 'Approve & Complete →';
    if (nextStep.client) return 'Approve → Send to Client';
    if (nextStep.final) return typeKey === 'social' ? 'Mark as Published' : 'Approve & Complete';
    return 'Approve → Next Stage';
  })();
  const canAdvance = canWork && !closed && !!nextStep && (reviewer || curStep?.key === 'work');
  const subtaskTotal = (task.checklists ?? []).length;
  const subtaskDone = (task.checklists ?? []).filter((c: any) => c.completed).length;

  return (
    <div className="mx-auto w-full max-w-[1380px] animate-fade-in px-3 py-3 sm:my-6 sm:px-6 lg:px-8">
      <CelebrationBurst active={celebrating} />
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        {/* Top header bar */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-3 dark:border-zinc-800 sm:px-5">
          <Link href="/tasks" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-slate-300 hover:shadow-sm dark:border-zinc-700 dark:text-zinc-400">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 flex-1 basis-40">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">{task.title}</h1>
              <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">{task.taskNumber}</span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-zinc-400">
              {task.project?.name ?? 'No project'}{task.department ? ` · ${task.department.name}` : ''}{task.category ? ` · ${task.category}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={sendWhatsApp}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <MessageCircle className="h-3.5 w-3.5 text-[#128C7E]" /> WhatsApp
            </button>
            <StatusBadge status={task.status} />
            <PriorityBadge priority={task.priority} />
          </div>
        </div>

        {error && <div className="mx-4 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400 sm:mx-5">{error}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4 p-3 sm:p-5 lg:border-r lg:border-slate-200 lg:dark:border-zinc-800">
          {/* ============ ADMIN REVIEW — Submitted Deliverables ============ */}
          {reviewer && !closed && (
            <Card className="card-premium !border-amber-200/80 dark:!border-amber-500/30">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-zinc-100">
                  <ClipboardPaste className="h-4 w-4 text-amber-600 dark:text-amber-400" /> Submitted Deliverables for Admin Review
                </CardTitle>
                {submitter && (
                  <div className="flex items-center gap-2 pt-1">
                    <UserAvatar user={submitter} size="sm" />
                    <div>
                      <p className="text-xs font-semibold text-gray-800 dark:text-zinc-200">{fullName(submitter)}</p>
                      <p className="text-[10px] text-gray-400 dark:text-zinc-500">Submitted {fmtDateTime(task.updatedAt)}</p>
                    </div>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {!hasSubmittedWork && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    <XCircle className="h-4 w-4 shrink-0" /> No image, video, or link attached yet
                  </div>
                )}
                {task.workNote && (
                  <p className="whitespace-pre-wrap rounded-xl bg-gray-50 px-3 py-2.5 text-sm text-gray-700 dark:bg-zinc-800/60 dark:text-zinc-300">{task.workNote}</p>
                )}
                {!canWork && imageAttachments.length > 0 && (
                  <div>
                    <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500"><ImageIcon className="h-3 w-3" /> Images / Screenshots</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {imageAttachments.map((f: any) => (
                        <div key={f.id} className="group relative overflow-hidden rounded-xl border border-gray-200 dark:border-zinc-800">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`${API_BASE}${f.url}`} alt={f.name} onClick={() => setLightbox(`${API_BASE}${f.url}`)} className="h-32 w-full cursor-zoom-in object-cover transition group-hover:scale-[1.03]" />
                          <a href={`${API_BASE}${f.url}`} download={f.name} className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-black/50 text-white opacity-0 transition group-hover:opacity-100" title="Download"><Download className="h-3.5 w-3.5" /></a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {!canWork && videoAttachments.length > 0 && (
                  <div>
                    <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500"><Film className="h-3 w-3" /> Videos</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {videoAttachments.map((f: any) => (
                        <video key={f.id} src={`${API_BASE}${f.url}`} controls playsInline className="max-h-56 w-full rounded-xl bg-gray-950" />
                      ))}
                    </div>
                  </div>
                )}
                {!canWork && otherAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {otherAttachments.map((f: any) => (
                      <a key={f.id} href={`${API_BASE}${f.url}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                        <Link2 className="h-3 w-3" /> {f.name}
                      </a>
                    ))}
                  </div>
                )}
                {task.deliverableUrl && (
                  <a
                    href={task.deliverableUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 transition hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10/60 dark:hover:bg-emerald-500/15"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Globe className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-emerald-800 dark:text-emerald-300">Open Website / Link</span>
                        <span className="block truncate text-[10px] text-emerald-700/70 dark:text-emerald-400/70">{task.deliverableUrl}</span>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); navigator.clipboard?.writeText(task.deliverableUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                      title="Copy link"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </a>
                )}
              </CardContent>
            </Card>
          )}

          {/* ============ 3-STEP WORKFLOW ============ */}
          <Card className="card-premium !border-emerald-200/70 dark:border-emerald-500/30/70">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-gray-900 dark:text-zinc-100">Submit &amp; Get Approval</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 p-4 sm:p-5">
              {/* STEP 1 — Deliverables & proof (dual-panel) */}
              <div>
                <p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">1</span>
                  Deliverables &amp; proof
                </p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Left — dropzone */}
                  <div
                    onPaste={onPaste}
                    onClick={() => canWork && fileRef.current?.click()}
                    className={`flex min-h-[170px] flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center transition md:h-[220px] ${canWork ? 'cursor-pointer border-emerald-200 bg-emerald-50/30 hover:border-emerald-300 hover:bg-emerald-50/60 dark:border-emerald-800/70 dark:bg-emerald-950/20 dark:hover:border-emerald-700/60 dark:hover:bg-emerald-950/30' : 'border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900/60'}`}
                  >
                    {uploadFile.isPending ? (
                      <Loader2 className="mx-auto h-6 w-6 animate-spin text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                        <ClipboardPaste className="h-5 w-5" />
                      </span>
                    )}
                    <p className="mt-2.5 text-[13px] font-bold text-slate-800 dark:text-zinc-100">Drop files or Paste Screenshot</p>
                    <p className="mt-1 flex items-center justify-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                      <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] shadow-sm dark:border-zinc-700 dark:bg-zinc-800">Ctrl</kbd>
                      <span>+</span>
                      <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] shadow-sm dark:border-zinc-700 dark:bg-zinc-800">V</kbd>
                    </p>
                    <p className="mt-1.5 text-[10.5px] text-slate-400 dark:text-zinc-500">Upload Image, Video, or PDF</p>
                    <div className="mt-2.5 flex gap-1.5">
                      {['PNG/JPG', 'MP4', 'PDF'].map((f) => (
                        <span key={f} className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold text-slate-500 ring-1 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700">{f}</span>
                      ))}
                    </div>
                    <input ref={fileRef} type="file" accept="image/*,video/*,application/pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" className="hidden" onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ''; }} />
                  </div>

                  {/* Right — uncropped preview */}
                  <div className="relative min-h-[170px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 md:h-[220px]">
                    {localPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={localPreview.url} alt={localPreview.name} className="h-full min-h-[170px] w-full object-contain" />
                    ) : imageAttachments[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`${API_BASE}${imageAttachments[0].url}`} alt={imageAttachments[0].name} className="h-full min-h-[170px] w-full object-contain" />
                    ) : videoAttachments[0] ? (
                      <video src={`${API_BASE}${videoAttachments[0].url}`} controls playsInline className="h-full min-h-[170px] w-full object-contain" />
                    ) : (
                      <div className="flex h-full min-h-[170px] flex-col items-center justify-center gap-2 text-slate-300 dark:text-zinc-700">
                        <ImageIcon className="h-8 w-8" />
                        <p className="text-[11px] font-medium">No deliverable attached yet</p>
                      </div>
                    )}
                    {(localPreview || imageAttachments[0] || videoAttachments[0]) && (
                      <>
                        <button
                          type="button"
                          onClick={() => setLightbox(localPreview?.url ?? `${API_BASE}${(imageAttachments[0] ?? videoAttachments[0]).url}`)}
                          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/70"
                          aria-label="Zoom"
                        >
                          <ImageIcon className="h-4 w-4" />
                        </button>
                        {localPreview && (
                          <button type="button" onClick={() => setLocalPreview(null)} className="absolute left-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/70" aria-label="Remove">
                            <XCircle className="h-4 w-4" />
                          </button>
                        )}
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-6">
                          <p className="truncate text-[10px] font-semibold text-white">
                            {(localPreview?.name ?? imageAttachments[0]?.name ?? videoAttachments[0]?.name)}
                            {localPreview ? ' · uploading…' : ''}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                {pasteFlash && <p className="mt-1.5 text-center text-[11px] font-bold text-emerald-700 dark:text-emerald-400">Pasted via Ctrl+V ✓</p>}

                {/* Extra attachments strip */}
                {(imageAttachments.length + videoAttachments.length + otherAttachments.length) > 1 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[...imageAttachments.slice(1), ...videoAttachments, ...otherAttachments].map((f: any) => (
                      <a key={f.id} href={`${API_BASE}${f.url}`} target="_blank" rel="noreferrer" className="inline-flex max-w-[180px] items-center gap-1.5 truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-emerald-300 hover:text-emerald-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-emerald-500/40">
                        <Link2 className="h-3 w-3 shrink-0" /> <span className="truncate">{f.name}</span>
                      </a>
                    ))}
                  </div>
                )}

                {/* Deliverable link */}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Link2 className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
                    <input
                      value={deliverableLink}
                      onChange={(e) => setDeliverableLink(e.target.value)}
                      placeholder="Deliverable link (Figma / Drive / live URL)"
                      className="h-10 w-full rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] pl-9 pr-3 text-xs outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!deliverableLink.trim() || saveLink.isPending || deliverableLink === task.deliverableUrl}
                    onClick={() => saveLink.mutate(deliverableLink.trim())}
                    className="h-10 w-full shrink-0 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-40 dark:bg-emerald-600 dark:hover:bg-emerald-500 sm:w-auto"
                  >
                    Save
                  </button>
                </div>
              </div>

              {/* STEP 2 — Approval routing & stage */}
              <div>
                  <p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">2</span>
                    Approval routing &amp; stage
                  </p>
                  <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3.5 dark:bg-[#1B1B1D]/50 sm:p-4">
                    <ApproverSelector
                      value={task.approverId}
                      options={approverOptions ?? []}
                      disabled={updateTask.isPending || !canWork}
                      onChange={(id) => updateTask.mutate({ approverId: id })}
                    />
                    {typeKey !== 'general' && (
                      <label className="mt-2.5 flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1">
                        <input
                          type="checkbox"
                          checked={!!task.approvalChain}
                          disabled={updateTask.isPending || !canWork}
                          onChange={(e) => updateTask.mutate({ approvalChain: e.target.checked })}
                          className="h-4 w-4 rounded border-gray-300 text-emerald-600 dark:text-emerald-400"
                        />
                        <span className="text-xs font-medium text-gray-600 dark:text-zinc-300">Require Strategist review before final sign-off</span>
                      </label>
                    )}
                    <div className="mt-4 border-t border-slate-200 pt-4 dark:border-zinc-800">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Workflow progress</p>
                      <div className="mb-4 overflow-x-auto">
                        <div className="flex min-w-[380px] items-start">
                    {steps.map((s, i) => {
                      const reached = closed || i < curIdx;
                      const current = !closed && i === curIdx;
                      return (
                        <div key={s.key} className="flex flex-1 items-start last:flex-none">
                          <div className="flex flex-col items-center">
                            <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ring-2 transition ${
                              reached ? 'bg-emerald-500 text-white ring-emerald-300' : 'bg-white dark:bg-[#111113] text-gray-400 dark:text-zinc-500 ring-gray-200'
                            } ${current ? 'shadow-[0_0_0_4px_rgba(16,185,129,0.15)]' : ''}`}>
                              {reached ? <Check className="h-3.5 w-3.5" /> : i + 1}
                            </span>
                            <span className={`mt-1.5 max-w-[86px] text-center text-[9px] font-semibold leading-tight ${reached ? 'text-emerald-700 dark:text-emerald-400' : 'text-gray-400 dark:text-zinc-500'}`}>
                              {s.label}
                            </span>
                            <span className="text-[8px] text-gray-300">{s.client ? 'optional' : s.final ? 'final' : s.status.replace(/_/g, ' ')}</span>
                          </div>
                          {i < steps.length - 1 && (
                            <div className={`mx-1 mt-3 h-0.5 flex-1 rounded-full ${closed || i < curIdx ? 'bg-emerald-400' : 'bg-gray-200 dark:bg-zinc-700'}`} />
                          )}
                        </div>
                      );
                    })}
                    </div>
                  </div>

                  {canAdvance && primaryCta && (
                    <div className="space-y-2">
                      {reviewer ? (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={workflowStep.isPending}
                            onClick={() => workflowStep.mutate({})}
                            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#059669] text-[13px] font-semibold text-white shadow-sm transition hover:bg-[#047857] active:scale-[0.99] disabled:opacity-50"
                          >
                            {workflowStep.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
                            {primaryCta}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevisionOpen((v) => !v)}
                            className={`flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-[13px] font-semibold transition ${revisionOpen ? 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300' : 'border-amber-200 bg-amber-50/70 text-amber-700 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20'}`}
                          >
                            <XCircle className="h-4 w-4" /> Revision
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={workflowStep.isPending}
                          onClick={() => workflowStep.mutate({ action: 'submit' })}
                          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#059669] text-[13px] font-semibold text-white shadow-sm transition hover:bg-[#047857] active:scale-[0.99] disabled:opacity-50"
                        >
                          {workflowStep.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
                          {primaryCta}
                        </button>
                      )}
                      {reviewer && nextStep?.client && !task.clientApprovalRequired && (
                        <div className="flex items-center justify-center">
                          <button
                            type="button"
                            disabled={workflowStep.isPending}
                            onClick={() => workflowStep.mutate({ action: 'skip' })}
                            className="text-[11px] font-semibold text-slate-500 underline-offset-2 transition hover:text-slate-700 hover:underline dark:text-zinc-400"
                          >
                            or Skip Client Approval
                          </button>
                        </div>
                      )}
                      {revisionOpen && (
                        <div className="space-y-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10/70 p-3">
                          <input
                            value={revisionNote}
                            onChange={(e) => setRevisionNote(e.target.value)}
                            placeholder="What needs to change?"
                            className="h-9 w-full rounded-lg border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-[#111113] px-3 text-xs outline-none focus:ring-2 focus:ring-rose-300"
                          />
                          <button
                            type="button"
                            disabled={!revisionNote.trim() || workflowStep.isPending}
                            onClick={() => workflowStep.mutate({ action: 'revision', note: revisionNote })}
                            className="h-9 w-full rounded-lg bg-rose-600 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                          >
                            Send Revision Request
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {posted && (
                    <div className="rounded-xl bg-emerald-100/70 dark:bg-emerald-500/15/70 px-3 py-2.5 text-center">
                      <p className="flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Completed — task approved at 100%</p>
                    </div>
                  )}
                  {!canWork && !posted && (
                    <p className="text-center text-[11px] text-gray-400 dark:text-zinc-500">Only the assignee or a manager can advance this task.</p>
                  )}
                    </div>
                  </div>
                </div>
            </CardContent>
          </Card>

          {/* STEP 3 — Checklist & notes (kept clean below) */}
          <Card className="card-premium">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Subtasks &amp; Discussion
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Checklist */}
              <div className="space-y-2">
                {(task.checklists ?? []).map((item: any) => (
                  <label key={item.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-gray-50 dark:bg-[#1B1B1D] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.completed}
                      onChange={(e) => toggleItem.mutate({ itemId: item.id, completed: e.target.checked })}
                      className="h-4 w-4 rounded border-gray-300 text-emerald-600 dark:text-emerald-400"
                    />
                    <span className={`text-sm ${item.completed ? 'text-gray-400 dark:text-zinc-500 line-through' : 'text-gray-700 dark:text-zinc-300'}`}>{item.title}</span>
                  </label>
                ))}
                {subtaskTotal > 0 && (
                  <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">{subtaskDone}/{subtaskTotal} subtasks done</p>
                )}
                {canWork && (
                  <div className="flex gap-2 pt-1">
                    <input value={newItem} onChange={(e) => setNewItem(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newItem && addChecklist.mutate()} placeholder="Add a subtask..." className="flex-1 rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
                    <button onClick={() => addChecklist.mutate()} disabled={!newItem.trim()} className="rounded-xl border border-gray-200 dark:border-zinc-800 px-3 text-xs font-semibold text-gray-600 dark:text-zinc-400 hover:bg-gray-50 dark:bg-[#1B1B1D] disabled:opacity-40">Add</button>
                  </div>
                )}
              </div>

              {/* Comments */}
              <div className="border-t border-gray-100 pt-4">
                <p className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                  <MessageSquare className="h-3.5 w-3.5" /> Revision notes &amp; updates
                </p>
                <div className="mb-3 flex gap-2">
                  <input value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && comment.trim() && addComment.mutate()} placeholder="Add a comment or work note..." className="flex-1 rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
                  <button onClick={() => addComment.mutate()} disabled={!comment.trim() || addComment.isPending} className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-40">
                    <Send className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-3">
                  {(task.comments ?? []).map((c: any) => (
                    <div key={c.id} className="flex gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-zinc-800 text-[10px] font-semibold text-gray-600 dark:text-zinc-400">{initials(c.user?.firstName, c.user?.lastName)}</span>
                      <div className="min-w-0">
                        <p className="text-xs text-gray-500 dark:text-zinc-400"><span className="font-semibold text-gray-800 dark:text-zinc-200">{fullName(c.user)}</span> · {timeAgo(c.createdAt)}</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-700 dark:text-zinc-300">{c.content}</p>
                      </div>
                    </div>
                  ))}
                  {!task.comments?.length && <p className="text-sm text-gray-400 dark:text-zinc-500">No comments yet</p>}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Description */}
          <Card className="card-premium">
            <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900 dark:text-zinc-100">Description</CardTitle></CardHeader>
            <CardContent>
              {canWork ? (
                <DescriptionEditor
                  value={task.description ?? ''}
                  saving={updateTask.isPending}
                  onSave={(v) => updateTask.mutate({ description: v })}
                />
              ) : (
                <p className="whitespace-pre-wrap text-sm text-gray-600 dark:text-zinc-400">{task.description || 'No description provided.'}</p>
              )}
              {(task.workNote || task.deliverableUrl) && (
                <div className="mt-4 rounded-xl bg-gray-50 dark:bg-[#1B1B1D] px-4 py-3 text-sm">
                  {task.workNote && <p className="whitespace-pre-wrap text-gray-700 dark:text-zinc-300">{task.workNote}</p>}
                  {task.deliverableUrl && (
                    <a href={task.deliverableUrl} target="_blank" rel="noreferrer" className="mt-1 block break-all text-emerald-600 dark:text-emerald-400 hover:underline">{task.deliverableUrl}</a>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ============ LIGHT RIGHT SIDEBAR ============ */}
        <div className="space-y-3 p-3 sm:p-4">
          {/* Task info */}
          <Card className="card-premium">
            <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold text-gray-900 dark:text-zinc-100">Task Info</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {/* Task Type drives the approval pipeline stepper + CTA */}
              {manager && (
                <div>
                  <span className="text-[11px] text-gray-400 dark:text-zinc-500">Task Type</span>
                  <select
                    value={typeKey}
                    disabled={updateTask.isPending}
                    onChange={(e) => updateTask.mutate({ taskType: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {TASK_TYPE_KEYS.map((k) => <option key={k} value={k}>{TASK_WORKFLOWS[k].label}</option>)}
                  </select>
                  {['creative', 'social', 'client_deliverable'].includes(typeKey) && (
                    <label className="mt-2 flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={!!task.clientApprovalRequired}
                        disabled={updateTask.isPending}
                        onChange={(e) => updateTask.mutate({ clientApprovalRequired: e.target.checked })}
                        className="h-4 w-4 rounded border-gray-300 text-emerald-600 dark:text-emerald-400"
                      />
                      <span className="text-xs text-gray-600 dark:text-zinc-300">Client Approval Required</span>
                    </label>
                  )}
                </div>
              )}
              {!manager && (
                <div className="flex items-center justify-between"><span className="text-[11px] text-gray-400 dark:text-zinc-500">Task Type</span><span className="font-medium text-gray-800 dark:text-zinc-200">{TASK_WORKFLOWS[typeKey]?.label ?? 'General Task'}</span></div>
              )}
              {manager ? (
                <div>
                  <span className="text-[11px] text-gray-400 dark:text-zinc-500">Project</span>
                  <select
                    value={task.projectId ?? ''}
                    disabled={updateTask.isPending}
                    onChange={(e) => updateTask.mutate({ projectId: e.target.value || null })}
                    className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <option value="">No project</option>
                    {(infoProjects?.projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              ) : (
                <div className="flex items-center justify-between"><span className="text-[11px] text-gray-400 dark:text-zinc-500">Project</span><span className="font-medium text-gray-800 dark:text-zinc-200">{task.project?.name ?? '—'}</span></div>
              )}
              {manager ? (
                <div>
                  <span className="text-[11px] text-gray-400 dark:text-zinc-500">Due date</span>
                  <input
                    type="date"
                    defaultValue={task.deadline ? new Date(task.deadline).toISOString().slice(0, 10) : ''}
                    key={task.deadline ?? 'none'}
                    disabled={updateTask.isPending}
                    onChange={(e) => updateTask.mutate({ deadline: e.target.value ? new Date(`${e.target.value}T23:59:00`).toISOString() : null })}
                    className={`mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 ${isOverdue(task.deadline, task.status) ? 'text-rose-600 dark:text-rose-400' : 'text-gray-800 dark:text-zinc-200'}`}
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between"><span className="text-[11px] text-gray-400 dark:text-zinc-500">Due date</span><span className={`font-medium ${isOverdue(task.deadline, task.status) ? 'text-rose-600 dark:text-rose-400' : 'text-gray-800 dark:text-zinc-200'}`}>{fmtDate(task.deadline)}</span></div>
              )}
              {manager ? (
                <div>
                  <span className="text-[11px] text-gray-400 dark:text-zinc-500">Priority</span>
                  <select
                    value={task.priority ?? 'medium'}
                    disabled={updateTask.isPending}
                    onChange={(e) => updateTask.mutate({ priority: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px] font-medium text-gray-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p} className="capitalize">{p}</option>)}
                  </select>
                </div>
              ) : (
                <div className="flex items-center justify-between"><span className="text-[11px] text-gray-400 dark:text-zinc-500">Priority</span><PriorityBadge priority={task.priority} /></div>
              )}
              <div>
                <div className="mb-1 flex items-center justify-between"><span className="text-[11px] text-gray-400 dark:text-zinc-500">Progress</span><span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">{task.progress ?? 0}%</span></div>
                <TaskProgressBar status={task.status} progress={task.progress} creativeStage={task.creativeStage} compact />
              </div>
            </CardContent>
          </Card>

          {/* Assignees */}
          <Card className="card-premium">
            <CardHeader className="pb-2 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-semibold text-gray-900 dark:text-zinc-100">Assigned To</CardTitle>
              {manager && (
                <button
                  type="button"
                  onClick={() => setAssignOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/15"
                >
                  <UserPlus className="h-3 w-3" /> {task.assignees?.length ? 'Change' : '+ Assign'}
                </button>
              )}
            </CardHeader>
            <CardContent className="space-y-2.5">
              {task.assignees?.length ? task.assignees.map((a: any) => (
                <div key={a.id} className="flex items-center gap-2.5">
                  <UserAvatar user={a.user} size="sm" />
                  <div>
                    <p className="text-sm font-medium text-gray-800 dark:text-zinc-200">{fullName(a.user)}</p>
                    <p className="text-[11px] text-gray-400 dark:text-zinc-500">{a.user.email}</p>
                  </div>
                </div>
              )) : <p className="text-sm text-gray-400 dark:text-zinc-500">Unassigned</p>}

              {manager && assignOpen && (
                <div className="relative pt-1">
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] shadow-lg">
                    {assignOptions.length === 0 && (
                      <p className="px-3 py-2.5 text-[12px] text-gray-400 dark:text-zinc-500">No assignable employees found</p>
                    )}
                    {assignOptions.map((o) => {
                      const current = task.assignees?.some((a: any) => a.userId === o.id);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          disabled={assignTask.isPending}
                          onClick={() => assignTask.mutate(o.id)}
                          className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-emerald-50/60 dark:bg-emerald-500/10/60 ${current ? 'bg-emerald-50/40 dark:bg-emerald-500/10/40' : ''}`}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-[9px] font-bold text-emerald-700 dark:text-emerald-400">
                            {initials(o.name.split(' ')[0] ?? '', o.name.split(' ').slice(1).join(' '))}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-gray-800 dark:text-zinc-200">{o.name}</span>
                            <span className="block truncate text-[10px] text-gray-400 dark:text-zinc-500">{o.member ? 'Project team' : o.email}</span>
                          </span>
                          {current && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Hold / Delete actions */}
              {manager && !['completed', 'cancelled', 'approved'].includes(task.status) && (
                <div className="flex gap-2 border-t border-slate-100 pt-3 dark:border-zinc-800">
                  {task.status !== 'on_hold' ? (
                    <button onClick={() => setStatus.mutate('on_hold')} className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800">Put on Hold</button>
                  ) : (
                    <button onClick={() => setStatus.mutate('in_progress')} className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800">Resume</button>
                  )}
                  {role === 'admin' && (
                    <button
                      onClick={() => setShowDeleteConfirm(true)}
                      disabled={deleteTask.isPending}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Task Dependencies */}
          <Card className="card-premium">
            <CardContent className="p-4">
              <TaskDependenciesPanel taskId={task.id} currentTask={task} />
            </CardContent>
          </Card>

          {/* Activity */}
          <Card className="card-premium">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-2"><History className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Activity Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="relative space-y-3">
                <div className="absolute left-[5px] top-2 bottom-2 w-px bg-gray-100 dark:bg-zinc-800" />
                {(task.statusHistory ?? []).slice(0, 8).map((h: any) => (
                  <div key={h.id} className="relative flex gap-3 pl-5">
                    <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full bg-emerald-100 dark:bg-emerald-500/15 ring-2 ring-emerald-400" />
                    <div>
                      <p className="text-xs text-gray-700 dark:text-zinc-300">
                        <span className="font-medium">{statusLabel(h.fromStatus)}</span> → <span className="font-medium">{statusLabel(h.toStatus)}</span>
                      </p>
                      <p className="text-[11px] text-gray-400 dark:text-zinc-500">{fmtDateTime(h.changedAt)}</p>
                    </div>
                  </div>
                ))}
                {!task.statusHistory?.length && <p className="text-sm text-gray-400 dark:text-zinc-500">No activity yet</p>}
              </div>
            </CardContent>
          </Card>
        </div>
        </div>
      </div>

      {/* Image lightbox */}
      {lightbox && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={() => setLightbox(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Full preview" className="max-h-[90vh] max-w-full rounded-xl object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
          <button onClick={() => setLightbox(null)} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20" aria-label="Close"><XCircle className="h-5 w-5" /></button>
        </div>
      )}

      {/* Delete confirmation modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] animate-fade-in" onClick={() => setShowDeleteConfirm(false)}>
          <Card className="w-full max-w-sm animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <CardContent className="p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-500/10">
                <Trash2 className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              </div>
              <h3 className="mt-3 text-base font-bold text-gray-900 dark:text-zinc-100">Delete Task?</h3>
              <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">Delete "{task.title}"? This action cannot be undone.</p>
              <div className="mt-5 flex gap-2">
                <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={() => setShowDeleteConfirm(false)}>Cancel</Button>
                <Button
                  type="button"
                  disabled={deleteTask.isPending}
                  onClick={() => { setShowDeleteConfirm(false); deleteTask.mutate(); }}
                  className="flex-1 rounded-xl bg-rose-600 text-white hover:bg-rose-700"
                >
                  {deleteTask.isPending ? 'Deleting...' : 'Delete Task'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

/** Admin / Strategist / Manager approver picker — role pills + member dropdown. */
function ApproverSelector({ value, options, onChange, disabled }: { value?: string | null; options: any[]; onChange: (id: string) => void; disabled?: boolean }) {
  const roleText = (u: any) => [u?.role, u?.roleName, ...(u?.roleNames ?? []), ...(u?.roles ?? []).map((r: any) => r?.role?.name ?? r?.name)].filter(Boolean).join(' ');
  const kindOf = (u: any) => {
    const t = roleText(u);
    if (/admin/i.test(t)) return 'admin';
    if (/strateg/i.test(t)) return 'strategist';
    if (/manager/i.test(t)) return 'manager';
    return '';
  };
  const current = options.find((o) => o.id === value);
  const [pickedRole, setPickedRole] = useState('');
  const activeRole = pickedRole || (current ? kindOf(current) : 'admin');
  const members = options.filter((o) => kindOf(o) === activeRole);
  const pills = [
    { k: 'admin', label: 'Admin' },
    { k: 'strategist', label: 'Strategist' },
    { k: 'manager', label: 'Manager' },
  ];
  const pillCls = (active: boolean) => `flex h-11 items-center justify-center rounded-xl px-2 text-[12px] font-bold ring-1 ring-inset transition disabled:opacity-40 ${active ? 'bg-emerald-600 text-white ring-emerald-600 shadow-sm' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800'}`;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1.5">
        {pills.map((p) => {
          const active = activeRole === p.k;
          const count = options.filter((o) => kindOf(o) === p.k).length;
          return (
            <button
              key={p.k}
              type="button"
              disabled={disabled || !count}
              onClick={() => {
                setPickedRole(p.k);
                const first = options.find((o) => kindOf(o) === p.k);
                if (first) onChange(first.id);
              }}
              className={pillCls(active)}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-zinc-700 dark:bg-zinc-900">
        {members.length === 0 && <p className="px-2 py-2 text-center text-[11px] text-gray-400 dark:text-zinc-500">No approver available</p>}
        {members.map((m) => {
          const sel = m.id === value;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              onClick={() => onChange(m.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${sel ? 'bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30' : 'hover:bg-slate-50 dark:hover:bg-zinc-800'}`}
            >
              <UserAvatar user={m} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-gray-800 dark:text-zinc-200">{fullName(m) || m.email}</span>
                <span className="block text-[10px] font-medium text-gray-400 dark:text-zinc-500">{pills.find((p) => p.k === kindOf(m))?.label ?? 'Approver'}{m.employeeProfile?.designation ? ` · ${m.employeeProfile.designation}` : ''}</span>
              </span>
              {sel && <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Click-to-edit description with auto-save on blur / Ctrl+Enter. */
function DescriptionEditor({ value, saving, onSave }: { value: string; saving: boolean; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  const commit = () => {
    setEditing(false);
    if (draft !== value) onSave(draft);
  };
  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="block w-full rounded-lg text-left transition hover:bg-gray-50 dark:hover:bg-zinc-800/50">
        <p className="whitespace-pre-wrap text-sm text-gray-600 dark:text-zinc-400">{value || 'No description provided — click to edit.'}</p>
        <span className="mt-1 inline-block text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">Click to edit</span>
      </button>
    );
  }
  return (
    <div>
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        rows={5}
        className="w-full resize-y rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:ring-2 focus:ring-emerald-200 dark:border-emerald-500/40 dark:bg-zinc-900 dark:text-zinc-200"
        placeholder="Add a description..."
      />
      <p className="mt-1 text-[10px] text-gray-400 dark:text-zinc-500">{saving ? 'Saving…' : 'Click away or Ctrl+Enter to save · Esc to cancel'}</p>
    </div>
  );
}
