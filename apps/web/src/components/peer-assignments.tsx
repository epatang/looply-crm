'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { StatusBadge, PriorityBadge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fmtDate, isOverdue } from '@/lib/format';
import { useToast, errorMessage } from '@/components/ui/toast';
import { ArrowLeftRight, ArrowRight, RotateCcw, UserCheck, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PeerUser {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  role: string;
  roleNames: string[];
}

interface PeerAssignment {
  id: string;
  taskId: string;
  title: string;
  status: string;
  priority: string;
  deadline: string | null;
  progress: number;
  isIndividual: boolean;
  isSelfTask: boolean;
  createdAt: string;
  project: { id: string; name: string } | null;
  creator: PeerUser;
  assignee: PeerUser;
}

function RoleBadge({ role }: { role: string }) {
  return (
    <span className="shrink-0 rounded-full bg-[#F1EFFA] px-2 py-0.5 text-[10px] font-semibold text-[#6D5DF6] dark:bg-[#6D5DF6]/15 dark:text-[#A99DF9]">
      {role}
    </span>
  );
}

function PersonChip({ user, side }: { user: PeerUser; side: 'from' | 'to' }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <UserAvatar user={user} size="sm" className="h-8 w-8 shrink-0" textClassName="text-[9px]" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">{user.name}</span>
          <RoleBadge role={user.role} />
        </span>
        <span className="block truncate text-[11px] text-gray-400 dark:text-zinc-500">
          {side === 'from' ? 'Assigned by' : 'Assigned to'} · {user.email}
        </span>
      </span>
    </span>
  );
}

function AssignmentRow({ item, onRetrieve, retrieving }: {
  item: PeerAssignment;
  onRetrieve: (taskId: string) => void;
  retrieving: boolean;
}) {
  const overdue = isOverdue(item.deadline, item.status);
  return (
    <div className="rounded-2xl border border-[#ECEAF4] bg-white p-3.5 shadow-[0_1px_2px_rgba(24,20,50,0.03)] transition hover:shadow-md dark:border-[#27272a] dark:bg-[#111113] sm:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        {/* Parties */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <PersonChip user={item.creator} side="from" />
          <ArrowRight className="h-4 w-4 shrink-0 text-[#A99DF9]" />
          <PersonChip user={item.assignee} side="to" />
        </div>

        {/* Task meta */}
        <div className="min-w-0 flex-1">
          <Link href={`/tasks/${item.taskId}`} className="block truncate text-[13.5px] font-semibold text-[#18181B] transition hover:text-[#6D5DF6] dark:text-[#FAFAFA]">
            {item.title}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-semibold',
              item.isIndividual
                ? 'bg-[#FDF6E7] text-[#B45309] dark:bg-[#B45309]/15 dark:text-[#FBBF77]'
                : 'bg-[#F1EFFA] text-[#6D5DF6] dark:bg-[#6D5DF6]/15 dark:text-[#A99DF9]',
            )}>
              {item.isIndividual ? 'Individual Task' : item.project?.name ?? 'Team Task'}
            </span>
            <StatusBadge status={item.status} />
            <PriorityBadge priority={item.priority} />
          </div>
        </div>

        {/* Progress + due + actions */}
        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#F1EFFA] dark:bg-[#27272a] sm:w-20">
              <div className="h-full rounded-full bg-[#6D5DF6] transition-all" style={{ width: `${item.progress ?? 0}%` }} />
            </div>
            <span className="text-[11px] font-semibold tabular-nums text-gray-500 dark:text-zinc-400">{item.progress ?? 0}%</span>
          </div>
          <p className={cn('text-[11px] font-medium', overdue ? 'text-[#E11D48]' : 'text-gray-400 dark:text-zinc-500')}>
            {item.deadline ? `Due ${fmtDate(item.deadline)}` : 'No due date'}
          </p>
          {['completed', 'approved'].includes(item.status) && (
            <button
              type="button"
              onClick={() => onRetrieve(item.taskId)}
              disabled={retrieving}
              className="mt-1 inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400 sm:mt-0"
            >
              <RotateCcw className="h-3 w-3" /> Retrieve
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const selectCls = 'h-9 rounded-xl border border-[#E4E0F0] bg-white px-2.5 text-[12.5px] font-medium text-[#18181B] outline-none focus:border-[#6D5DF6] dark:border-[#27272a] dark:bg-[#111113] dark:text-[#FAFAFA]';

export function PeerAssignments() {
  const { role, user } = useAuth();
  const isAdmin = role === 'admin';
  const queryClient = useQueryClient();
  const toast = useToast();
  const [side, setSide] = useState<'created' | 'assigned'>('created');
  const [fAssignor, setFAssignor] = useState('');
  const [fAssignee, setFAssignee] = useState('');
  const [fStatus, setFStatus] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['tasks', 'peer-assignments'],
    queryFn: () => api.get('/tasks/assignments').then((r) => r.data),
    staleTime: 30_000,
  });

  const retrieve = useMutation({
    mutationFn: (taskId: string) => api.post(`/tasks/${taskId}/status`, { status: 'in_progress' }).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', 'peer-assignments'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Task retrieved', 'The task is back in progress for the assignee.');
    },
    onError: (e) => toast.error('Could not retrieve', errorMessage(e)),
  });

  const allItems: PeerAssignment[] = useMemo(() => {
    if (isAdmin) return (data?.items ?? []) as PeerAssignment[];
    return [...((data?.createdByMe ?? []) as PeerAssignment[]), ...((data?.assignedToMe ?? []) as PeerAssignment[])];
  }, [data, isAdmin]);

  const peopleOptions = useMemo(() => {
    const map = new Map<string, PeerUser>();
    for (const i of allItems) {
      if (i.creator.id !== user?.id) map.set(i.creator.id, i.creator);
      if (i.assignee.id !== user?.id) map.set(i.assignee.id, i.assignee);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [allItems, user?.id]);

  const statusOptions = useMemo(
    () => [...new Set(allItems.map((i) => i.status))].sort(),
    [allItems],
  );

  const filtered = useMemo(() => {
    let list: PeerAssignment[] = isAdmin
      ? allItems
      : ((side === 'created' ? data?.createdByMe : data?.assignedToMe) ?? []) as PeerAssignment[];
    if (fAssignor) list = list.filter((i) => i.creator.id === fAssignor);
    if (fAssignee) list = list.filter((i) => i.assignee.id === fAssignee);
    if (fStatus) list = list.filter((i) => i.status === fStatus);
    return list;
  }, [isAdmin, side, data, allItems, fAssignor, fAssignee, fStatus]);

  const createdCount = isAdmin ? allItems.length : (data?.createdByMe?.length ?? 0);
  const assignedCount = isAdmin ? 0 : (data?.assignedToMe?.length ?? 0);

  return (
    <div className="space-y-4">
      {/* Header + filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-[16px] font-bold text-[#18181B] dark:text-[#FAFAFA]">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3F1FA] text-[#6D5DF6]">
              {isAdmin ? <Users className="h-4 w-4" /> : <ArrowLeftRight className="h-4 w-4" />}
            </span>
            {isAdmin ? 'Team Assignments' : 'Assigned Tasks'}
          </h2>
          <p className="mt-1 text-[12px] text-gray-500 dark:text-zinc-400">
            {isAdmin
              ? 'Every task assigned between non-admin team members.'
              : 'Peer-to-peer task assignments — strictly visible to the assignor and assignee.'}
          </p>
        </div>
        {!isAdmin && (
          <div className="flex rounded-xl bg-[#F1EFFA] p-1 dark:bg-[#1B1B1D]" role="group" aria-label="Assignment direction">
            {([
              { key: 'created', label: `Assigned by Me`, count: createdCount, icon: UserCheck },
              { key: 'assigned', label: `Assigned to Me`, count: assignedCount, icon: Users },
            ] as const).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setSide(t.key)}
                className={cn(
                  'relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition active:scale-[0.98]',
                  side === t.key ? 'text-[#18181B] dark:text-[#FAFAFA]' : 'text-gray-400 dark:text-zinc-500 hover:text-gray-700 dark:text-zinc-300',
                )}
              >
                {side === t.key && <span className="absolute inset-0 rounded-lg bg-white shadow-xs dark:bg-[#111113]" />}
                <t.icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{t.label}</span>
                <span className={cn('relative z-10 rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums', side === t.key ? 'bg-[#6D5DF6] text-white' : 'bg-[#E4E0F0] text-gray-500 dark:bg-[#27272a] dark:text-zinc-400')}>{t.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Admin filters */}
      {isAdmin && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={fAssignor} onChange={(e) => setFAssignor(e.target.value)} className={selectCls} aria-label="Filter by assignor">
            <option value="">All assignors</option>
            {peopleOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={fAssignee} onChange={(e) => setFAssignee(e.target.value)} className={selectCls} aria-label="Filter by assignee">
            <option value="">All assignees</option>
            {peopleOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className={selectCls} aria-label="Filter by status">
            <option value="">All statuses</option>
            {statusOptions.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
          {(fAssignor || fAssignee || fStatus) && (
            <button
              type="button"
              onClick={() => { setFAssignor(''); setFAssignee(''); setFStatus(''); }}
              className="text-[12px] font-semibold text-[#6D5DF6] hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* List */}
      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton h-[92px] rounded-2xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E4E0F0] bg-white/60 px-6 py-12 text-center dark:border-[#27272a] dark:bg-[#111113]/60">
          <ArrowLeftRight className="mx-auto h-8 w-8 text-[#C4B5FD]" />
          <p className="mt-3 text-[14px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">No peer assignments yet</p>
          <p className="mt-1 text-[12px] text-gray-400 dark:text-zinc-500">
            {isAdmin ? 'Assignments between team members will appear here.' : 'Tasks you assign to colleagues — or that colleagues assign to you — will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => (
            <AssignmentRow
              key={item.id}
              item={item}
              onRetrieve={(id) => retrieve.mutate(id)}
              retrieving={retrieve.isPending}
            />
          ))}
        </div>
      )}
    </div>
  );
}
