'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Upload, Trash2, User as UserIcon, X, Loader2, Check } from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { avatarSrc, fullName } from '@/lib/format';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';

const MAX_SIZE = 5 * 1024 * 1024;

interface Props {
  open: boolean;
  onClose: () => void;
  /** When provided (admin managing another user), uploads go to /users/:id/avatar. */
  targetUser?: { id: string; firstName?: string; lastName?: string; name?: string; avatar?: string | null } | null;
  onUpdated?: (avatar: string | null) => void;
}

/**
 * Universal profile photo manager — self-service for every role (incl. Client)
 * via POST/DELETE /users/me/avatar, or admin-on-behalf via /users/:id/avatar.
 */
export function ProfileAvatarModal({ open, onClose, targetUser, onUpdated }: Props) {
  const { user, updateUser } = useAuth();
  const isSelf = !targetUser || targetUser.id === user?.id;
  const subject = targetUser ?? user;

  const [preview, setPreview] = useState<string | null>(null); // object URL of picked file
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const currentAvatar = isSelf ? user?.avatar : targetUser?.avatar;
  const displayName = subject ? fullName(subject as any) || (subject as any).name || 'User' : 'User';
  const previewSrc = preview ?? avatarSrc(currentAvatar);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setPendingFile(null);
      setError('');
      setSavedFlash(false);
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const pickFile = (file?: File | null) => {
    setError('');
    setSavedFlash(false);
    if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Please choose an image file (JPG, PNG, WEBP).');
    if (file.size > MAX_SIZE) return setError('Image must be 5MB or smaller.');
    setPendingFile(file);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(file); });
  };

  const save = async () => {
    if (!pendingFile) return;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', pendingFile);
      const url = isSelf ? '/users/me/avatar' : `/users/${targetUser!.id}/avatar`;
      const { data } = await api.post(url, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const avatarUrl = data?.avatar ?? null;
      if (isSelf) updateUser({ avatar: avatarUrl });
      onUpdated?.(avatarUrl);
      setPendingFile(null);
      setPreview(null);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Upload failed. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setRemoving(true);
    setError('');
    try {
      const url = isSelf ? '/users/me/avatar' : `/users/${targetUser!.id}/avatar`;
      await api.delete(url);
      if (isSelf) updateUser({ avatar: null });
      onUpdated?.(null);
      setPendingFile(null);
      setPreview(null);
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Could not remove photo.');
    } finally {
      setRemoving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      onClick={onClose}
      onPaste={(e) => {
        const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
        if (item) pickFile(item.getAsFile());
      }}
    >
      <div
        className="w-[94vw] max-w-md overflow-y-auto overflow-x-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113] sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Profile &amp; Avatar</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              {isSelf ? 'Update your profile photo — visible across the workspace.' : `Update photo for ${displayName}`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Preview */}
        <div className="mt-6 flex flex-col items-center gap-3">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files?.[0]); }}
            className={cn(
              'relative flex h-28 w-28 items-center justify-center rounded-full transition',
              dragOver ? 'ring-4 ring-emerald-400/60' : 'ring-1 ring-slate-200 dark:ring-zinc-700',
            )}
          >
            {previewSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewSrc} alt={displayName} className="h-full w-full rounded-full object-cover" />
            ) : (
              <UserAvatar name={displayName} className="h-full w-full text-2xl" />
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#059669] text-white shadow-lg transition hover:bg-emerald-700"
              title="Change photo"
            >
              <Camera className="h-4 w-4" />
            </button>
          </div>
          <p className="text-sm font-bold text-slate-800 dark:text-zinc-100">{displayName}</p>
        </div>

        {/* Dropzone */}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className={cn(
            'mt-5 flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition',
            dragOver ? 'border-emerald-400 bg-emerald-50/60 dark:bg-emerald-500/10' : 'border-slate-200 hover:border-emerald-300 dark:border-zinc-800 dark:hover:border-emerald-500/40',
          )}
        >
          <Upload className="h-5 w-5 text-slate-400" />
          <span className="text-xs font-bold text-slate-600 dark:text-zinc-300">
            {pendingFile ? pendingFile.name : 'Click to upload or drag & drop'}
          </span>
          <span className="text-[10px] text-slate-400 dark:text-zinc-500">JPG, PNG or WEBP · max 5MB · or paste with Ctrl+V</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0])}
        />

        {error && <p className="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}
        {savedFlash && (
          <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400"><Check className="h-3.5 w-3.5" /> Photo updated across the workspace.</p>
        )}

        <div className="mt-5 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={remove}
            disabled={removing || (!currentAvatar && !preview)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 transition hover:border-rose-300 hover:text-rose-600 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
          >
            {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Remove Photo
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-xs font-bold text-slate-500 transition hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
              Close
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!pendingFile || saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#059669] px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserIcon className="h-3.5 w-3.5" />}
              Save Photo
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
