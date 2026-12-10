'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2, Copy, Download, ExternalLink, Eye, FileText, Image as ImageIcon, Link2, Loader2, Maximize2, X, XCircle,
} from 'lucide-react';
import api from '@/lib/api-client';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, fmtDateTime, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const DONE = ['completed', 'approved', 'cancelled'];

function isImage(f: any) { return (f.mimeType ?? '').startsWith('image/'); }
function isVideo(f: any) { return (f.mimeType ?? '').startsWith('video/'); }

/**
 * Floating Task Deliverable Review modal for /task-approvals.
 * Review → inspect media/links → Approve & Complete or Reject with inline edits.
 */
export function DeliverableReviewModal({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [note, setNote] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editPriority, setEditPriority] = useState('medium');
  const [editDue, setEditDue] = useState('');
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const { data: task, isLoading } = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => api.get(`/tasks/${taskId}`).then((r) => r.data),
  });

  // Seed editable fields once detail loads
  useEffect(() => {
    if (task) {
      setEditTitle(task.title ?? '');
      setEditPriority(task.priority ?? 'medium');
      setEditDue(task.deadline ? new Date(task.deadline).toISOString().slice(0, 10) : '');
    }
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['task-approvals-board'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['task', taskId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const approve = useMutation({
    mutationFn: () => api.post(`/tasks/${taskId}/workflow-step`, { action: 'complete' }).then((r) => r.data),
    onSuccess: () => { invalidate(); onClose(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Approve failed'),
  });

  const reject = useMutation({
    mutationFn: async () => {
      const patch: any = {};
      if (editTitle.trim() && editTitle.trim() !== task?.title) patch.title = editTitle.trim();
      if (editPriority && editPriority !== task?.priority) patch.priority = editPriority;
      if (editDue && editDue !== (task?.deadline ? new Date(task.deadline).toISOString().slice(0, 10) : '')) {
        patch.deadline = new Date(`${editDue}T23:59:00`).toISOString();
      }
      if (Object.keys(patch).length) await api.put(`/tasks/${taskId}`, patch);
      return api.post(`/tasks/${taskId}/workflow-step`, { action: 'revision', note: note.trim() }).then((r) => r.data);
    },
    onSuccess: () => { invalidate(); onClose(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Reject failed'),
  });

  const attachments: any[] = task?.attachments ?? [];
  const images = attachments.filter(isImage);
  const videos = attachments.filter(isVideo);
  const files = attachments.filter((f) => !isImage(f) && !isVideo(f));
  const submitter = task?.assignees?.[0]?.user ?? task?.createdBy;
  const hasMedia = images.length + videos.length + files.length > 0 || !!task?.deliverableUrl;
  const busy = approve.isPending || reject.isPending;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/45 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl animate-scale-in dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[16px] font-bold text-slate-900 dark:text-white">{task?.title ?? 'Loading…'}</h2>
              {task?.taskNumber && (
                <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">{task.taskNumber}</span>
              )}
            </div>
            {task && (
              <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-zinc-400">
                {submitter && <UserAvatar user={submitter} size="xs" />}
                Submitted by {submitter ? fullName(submitter) : '—'} · {fmtDateTime(task.updatedAt)}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300" aria-label="Close">
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {isLoading ? (
            <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
          ) : (
            <>
              {/* Submitted deliverables */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Submitted Deliverables</p>
                {!hasMedia ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-[12px] text-slate-400 dark:border-zinc-700 dark:bg-zinc-800/40 dark:text-zinc-500">
                    No media file or deliverable link attached yet
                  </p>
                ) : (
                  <div className="space-y-3">
                    {videos.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {videos.map((f) => (
                          <div key={f.id} className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-zinc-800">
                            <video src={`${API_BASE}${f.url}`} controls playsInline className="max-h-64 w-full object-contain" />
                            <span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white backdrop-blur-sm">Video</span>
                            <a href={`${API_BASE}${f.url}`} download={f.name} className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-black/50 text-white opacity-0 transition group-hover:opacity-100" title="Download"><Download className="h-3.5 w-3.5" /></a>
                          </div>
                        ))}
                      </div>
                    )}
                    {images.length > 0 && (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {images.map((f) => (
                          <button key={f.id} type="button" onClick={() => setLightbox(`${API_BASE}${f.url}`)} className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`${API_BASE}${f.url}`} alt={f.name} className="h-36 w-full object-contain" />
                            <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-black/50 text-white opacity-0 transition group-hover:opacity-100" title="Zoom"><Maximize2 className="h-3.5 w-3.5" /></span>
                            <span className="absolute bottom-0 left-0 right-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-5 text-left text-[9px] font-semibold text-white">{f.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {files.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {files.map((f) => (
                          <a key={f.id} href={`${API_BASE}${f.url}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                            <FileText className="h-3 w-3" /> {f.name}
                          </a>
                        ))}
                      </div>
                    )}
                    {task?.deliverableUrl && (
                      <a
                        href={task.deliverableUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 transition hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10/60"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Link2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span className="min-w-0">
                            <span className="block truncate text-[11px] font-bold text-emerald-800 dark:text-emerald-300">Open Website / Link</span>
                            <span className="block truncate text-[10px] text-emerald-700/70 dark:text-emerald-400/70">{task.deliverableUrl}</span>
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => { e.preventDefault(); navigator.clipboard?.writeText(task.deliverableUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                            title="Copy link"
                          >
                            {copied ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                          <ExternalLink className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        </span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Work note */}
              {task?.workNote && (
                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">Submission Note</p>
                  <p className="whitespace-pre-wrap rounded-xl bg-slate-50 px-3 py-2.5 text-[13px] text-slate-700 dark:bg-zinc-800/60 dark:text-zinc-300">{task.workNote}</p>
                </div>
              )}

              {/* Inline reject / revision panel */}
              {rejectOpen && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/25">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400"><XCircle className="h-3.5 w-3.5" /> Revision &amp; Feedback</p>
                  <textarea
                    autoFocus
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Revision instructions — what should the employee change?"
                    className="w-full resize-y rounded-lg border border-amber-200 bg-white px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-amber-200 dark:border-amber-800/60 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Due Date</label>
                      <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-amber-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Priority</label>
                      <select value={editPriority} onChange={(e) => setEditPriority(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-medium capitalize outline-none focus:border-amber-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                        {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400 dark:text-zinc-500">Title / Brief</label>
                      <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-amber-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200" />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!note.trim() || reject.isPending}
                    onClick={() => reject.mutate()}
                    className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 text-[12.5px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                  >
                    {reject.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                    Confirm Reject &amp; Send for Edits
                  </button>
                </div>
              )}

              {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400">{error}</p>}
            </>
          )}
        </div>

        {/* Footer — strictly two actions */}
        {!isLoading && !DONE.includes(task?.status) && (
          <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 px-5 py-4 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setRejectOpen((v) => !v)}
              className={cn(
                'flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-medium transition',
                rejectOpen
                  ? 'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-300'
                  : 'border-rose-200 bg-rose-50/40 text-rose-700 hover:bg-rose-50 dark:border-rose-800/70 dark:bg-rose-950/30 dark:text-rose-400 dark:hover:bg-rose-950/50',
              )}
            >
              <XCircle className="h-4 w-4" /> Reject
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => approve.mutate()}
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#059669] text-[12.5px] font-semibold text-white transition hover:bg-[#047857] disabled:opacity-50"
            >
              {approve.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Approve
            </button>
          </div>
        )}
      </div>

      {/* Lightbox */}
      {lightbox && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/85 p-4" onClick={() => setLightbox(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Full preview" className="max-h-[90vh] max-w-full rounded-xl object-contain" onClick={(e) => e.stopPropagation()} />
          <button type="button" onClick={() => setLightbox(null)} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
      )}
    </div>
  );
}
