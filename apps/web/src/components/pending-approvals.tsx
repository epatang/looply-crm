'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { Card, CardContent } from '@/components/ui/card';
import { CheckCircle2, XCircle, Clock, ShieldCheck } from 'lucide-react';
import { fmtDate, fullName, initials, avatarSrc } from '@/lib/format';

const stageOf = (u: any) =>
  u.rejectedAt ? 'rejected'
  : u.approvedAt ? 'approved'
  : !u.hrApprovedAt ? 'hr_pending'
  : 'admin_pending';

const STAGE_META: Record<string, { label: string; cls: string }> = {
  unverified: { label: 'Unverified', cls: 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400' },
  hr_pending: { label: 'Pending HR review', cls: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  admin_pending: { label: 'Pending admin approval', cls: 'bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-400' },
  rejected: { label: 'Rejected', cls: 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400' },
};

export function PendingApprovals() {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState('');

  const { data: users = [] } = useQuery({
    queryKey: ['pending-approvals'],
    queryFn: () => api.get('/users', { params: { stage: 'all_pending' } }).then((r) => r.data),
    refetchInterval: 15000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
    queryClient.invalidateQueries({ queryKey: ['users'] });
    queryClient.invalidateQueries({ queryKey: ['registration-stats'] });
  };

  const act = async (u: any, kind: 'hr' | 'admin', approve: boolean) => {
    const name = fullName(u);
    let reason: string | undefined;
    if (!approve) {
      const r = window.prompt(`Reason for rejecting ${name}'s registration (visible to them):`);
      if (r === null) return;
      reason = r || undefined;
    } else if (!window.confirm(`${kind === 'hr' ? 'HR' : 'Admin'} approve ${name}?`)) {
      return;
    }
    setBusyId(u.id);
    try {
      await api.post(`/users/${u.id}/${kind}-${approve ? 'approve' : 'reject'}`, approve ? {} : { reason });
      invalidate();
    } catch (err: any) {
      window.alert(err?.response?.data?.message || 'Action failed');
    } finally {
      setBusyId('');
    }
  };

  const pending = (users as any[]).filter((u) => stageOf(u) !== 'approved' && stageOf(u) !== 'rejected');
  if (pending.length === 0) return null;

  return (
    <Card className="rounded-2xl border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] shadow-none backdrop-blur-none">
      <CardContent className="p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            Pending account approvals
            <span className="rounded-full bg-brand-100 dark:bg-brand-500/15 px-2 py-0.5 text-[11px] font-bold text-brand-700 dark:text-brand-300">{pending.length}</span>
          </h3>
          <span className="text-[11px] text-gray-400 dark:text-zinc-500">Auto-refreshes</span>
        </div>
        <div className="space-y-2.5">
          {pending.map((u) => {
            const stage = stageOf(u);
            const meta = STAGE_META[stage];
            const busy = busyId === u.id;
            const isAdmin = role === 'admin';
            return (
              <div key={u.id} className="flex flex-col gap-3 rounded-xl border border-[#e4e4e7] dark:border-[#27272a] bg-[#fafafa] dark:bg-[#1b1b1d] p-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {avatarSrc(u.avatar) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarSrc(u.avatar)!} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-brand-100" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full gradient-brand text-xs font-semibold text-white">
                      {initials(u.firstName, u.lastName)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-zinc-100">{fullName(u)}</p>
                    <p className="truncate text-xs text-gray-500 dark:text-zinc-400">{u.email}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {(u.roleNames ?? []).map((r: string) => (
                        <span key={r} className="rounded-full bg-white dark:bg-[#111113] px-2 py-0.5 text-[10px] font-medium text-gray-600 dark:text-zinc-400 ring-1 ring-gray-200">{r}</span>
                      ))}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}>{meta.label}</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-gray-400 dark:text-zinc-500">
                        <Clock className="h-3 w-3" />{fmtDate(u.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {stage === 'hr_pending' && !isAdmin && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => act(u, 'hr', true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#18181B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#27272A] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> HR Approve
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => act(u, 'hr', false)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:bg-rose-500/15 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {stage === 'hr_pending' && isAdmin && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => act(u, 'admin', true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#18181B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#27272A] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Admin Approve
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => act(u, 'admin', false)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:bg-rose-500/15 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {stage === 'admin_pending' && isAdmin && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => act(u, 'admin', true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#18181B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#27272A] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Admin Approve
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => act(u, 'admin', false)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:bg-rose-500/15 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {stage === 'admin_pending' && !isAdmin && (
                    <span className="text-[11px] font-medium text-sky-600 dark:text-sky-400">Awaiting admin</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
