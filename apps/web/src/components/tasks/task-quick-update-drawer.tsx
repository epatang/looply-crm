'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, ExternalLink, Loader2, MessageSquare, Send, X } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isManager } from '@/lib/roles';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fullName } from '@/lib/format';
import { DONE_STATUSES } from '@/lib/task-workflows';
import { cn } from '@/lib/utils';

function fmtTime(d?: string | null) {
  if (!d) return '';
  return new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Quick-update slide-over for tasks needing attention (Revisions Required /
 * Changes Requested). Reuses the existing task comments + workflow-step APIs:
 *  - Request Update  → workflow-step 'revision' (logs comment + notifies assignees)
 *  - Post Update     → POST /tasks/:id/comments
 *  - Approve & Complete → workflow-step 'complete'
 */
export function TaskQuickUpdateDrawer({
  task,
  onClose,
  onChanged,
}: {
  task: any | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { role, hasRole, user } = useAuth();
  const canAct = isManager(role) || hasRole('Strategist');
  const meName = user ? (fullName(user as any) !== '—' ? fullName(user as any) : ((user as any).email ?? 'Reviewer')) : 'Reviewer';
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const { data: detail, isLoading } = useQuery({
    queryKey: ['task-quick-update', task?.id],
    queryFn: () => api.get(`/tasks/${task.id}`).then((r) => r.data),
    enabled: !!task?.id,
  });
  const dt = detail ?? task;
  const comments: any[] = [...((dt?.comments as any[]) ?? [])].reverse();
  const assignee = dt?.assignees?.[0]?.user ?? dt?.createdBy ?? null;
  const closed = DONE_STATUSES.includes(dt?.status) || dt?.status === 'cancelled';

  useEffect(() => { setDraft(''); setError(''); }, [task?.id]);

  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task, onClose]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['task-quick-update', task?.id] });
    queryClient.invalidateQueries({ queryKey: ['task', task?.id] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['task-approvals-board'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    onChanged?.();
  };

  const postComment = useMutation({
    mutationFn: (content: string) => api.post(`/tasks/${task.id}/comments`, { content }).then((r) => r.data),
    onSuccess: () => { setDraft(''); setError(''); refresh(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Failed to post update'),
  });

  const requestUpdate = useMutation({
    mutationFn: () => {
      const extra = draft.trim();
      const note = `Update requested by ${meName}${extra ? `: ${extra}` : ' — please share an update on the requested changes.'}`;
      return api.post(`/tasks/${task.id}/workflow-step`, { action: 'revision', note }).then((r) => r.data);
    },
    onSuccess: () => { setDraft(''); setError(''); refresh(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Failed to request update'),
  });

  const approveComplete = useMutation({
    mutationFn: () => api.post(`/tasks/${task.id}/workflow-step`, { action: 'complete' }).then((r) => r.data),
    onSuccess: () => { setError(''); refresh(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Failed to approve task'),
  });

  if (!task || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[80]">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-full max-w-[430px] flex-col border-l border-slate-200 bg-white shadow-2xl animate-slide-in-right dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5 dark:border-zinc-800">
          <div className="min-w-0">
            <p className="text-[14px] font-bold leading-snug text-gray-900 dark:text-zinc-100">{dt?.title ?? task.title}</p>
            <p className="mt-0.5 font-mono text-[10.5px] text-gray-400 dark:text-zinc-500">{dt?.taskNumber ?? task.taskNumber ?? ''}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-300" aria-label="Close">
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {isLoading && !detail ? (
            <div className="flex h-32 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
          ) : (
            <>
              {/* Meta */}
              <div className="space-y-1.5 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 dark:text-zinc-500">Assigned To</span>
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-gray-700 dark:text-zinc-200">
                    <UserAvatar user={assignee} size="xs" />
                    <span className="truncate">{assignee ? fullName(assignee) : 'Unassigned'}</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 dark:text-zinc-500">Status</span>
                  <span className="font-medium capitalize text-gray-700 dark:text-zinc-200">{(dt?.status ?? '').replace(/_/g, ' ') || '—'}</span>
                </div>
                {dt?.deadline && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 dark:text-zinc-500">Due Date</span>
                    <span className="font-medium text-gray-700 dark:text-zinc-200">{fmtDate(dt.deadline)}</span>
                  </div>
                )}
              </div>

              {dt?.description && (
                <div>
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Description</p>
                  <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-gray-600 dark:text-zinc-300">{dt.description}</p>
                </div>
              )}

              {/* Action buttons */}
              {!closed && (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  {canAct && (
                    <>
                      <button
                        type="button"
                        onClick={() => requestUpdate.mutate()}
                        disabled={requestUpdate.isPending || approveComplete.isPending}
                        className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[12.5px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        {requestUpdate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-3.5 w-3.5" />} Request Update
                      </button>
                      <button
                        type="button"
                        onClick={() => approveComplete.mutate()}
                        disabled={approveComplete.isPending || requestUpdate.isPending}
                        className="flex items-center justify-center gap-1.5 rounded-lg bg-[#0D9468] px-3 py-2 text-[12.5px] font-semibold text-white transition hover:bg-[#0A7A55] disabled:opacity-50"
                      >
                        {approveComplete.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve &amp; Complete
                      </button>
                    </>
                  )}
                  <Link
                    href={`/tasks/${task.id}`}
                    className={cn('flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] font-medium text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800', canAct ? 'col-span-2' : '')}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open Full Task
                  </Link>
                </div>
              )}
              {closed && (
                <Link
                  href={`/tasks/${task.id}`}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] font-medium text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open Full Task
                </Link>
              )}

              {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400">{error}</p>}

              {/* Revision comments feed */}
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                  <MessageSquare className="h-3 w-3" /> Updates &amp; Revision Comments ({comments.length})
                </p>
                {comments.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-[11.5px] text-gray-400 dark:border-zinc-700 dark:text-zinc-500">No updates yet — revision feedback will appear here.</p>
                ) : (
                  <div className="space-y-2.5">
                    {comments.map((c: any) => (
                      <div key={c.id} className="flex items-start gap-2">
                        <UserAvatar user={c.user} size="xs" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-1.5">
                            <span className="text-[12px] font-semibold text-gray-800 dark:text-zinc-200">{c.user ? fullName(c.user) : 'System'}</span>
                            <span className="text-[10px] text-gray-400 dark:text-zinc-500">{c.createdAt ? `${fmtDate(c.createdAt)}, ${fmtTime(c.createdAt)}` : ''}</span>
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-gray-600 dark:text-zinc-300">{c.content}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Composer */}
        <div className="border-t border-slate-100 px-4 py-3 dark:border-zinc-800">
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (draft.trim()) postComment.mutate(draft.trim()); } }}
              placeholder="Ask for an update or leave feedback..."
              className="min-w-0 flex-1 resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-emerald-500/50"
            />
            <button
              type="button"
              onClick={() => { if (draft.trim()) postComment.mutate(draft.trim()); }}
              disabled={postComment.isPending || !draft.trim()}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#0D9468] px-3 text-[12px] font-semibold text-white transition hover:bg-[#0A7A55] disabled:opacity-50"
            >
              {postComment.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Post Update
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
