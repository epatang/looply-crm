'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Search, Users } from 'lucide-react';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/user-avatar';
import { errorMessage } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

type PersonaUser = {
  id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  avatar?: string | null;
  department?: { id: string; name: string } | null;
};

type LeaveBreakdown = {
  totalLeft: number | null;
  leavesTaken: number;
  casual: number;
  sick: number;
  earned: number;
  unpaid: number;
  other: number;
  pendingDays: number;
  upcomingDays: number;
  nextLeave: { type: string; startDate: string; endDate: string; days: number } | null;
};

type PersonaRow = {
  user: PersonaUser;
  persona: string;
  roles: string[];
  employmentStatus: string;
  leaveStatus: 'on_leave' | 'pending' | 'approved' | 'active';
  leave: LeaveBreakdown;
};

type LeavePersonaResponse = {
  timeZone: string;
  year: string;
  summary: { totalStaff: number; onLeave: number; pending: number; approved: number; active: number; totalLeaveBalance: number };
  departments: { id: string; name: string }[];
  personas: string[];
  rows: PersonaRow[];
};

const INPUT = 'h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 outline-none focus:border-brand-400 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200';

const STATUS_META: Record<string, { label: string; cls: string }> = {
  on_leave: { label: 'On Leave', cls: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30' },
  pending: { label: 'Pending', cls: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30' },
  approved: { label: 'Approved', cls: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30' },
  active: { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30' },
};

const STATUS_FILTERS = [
  ['', 'All statuses'],
  ['on_leave', 'On Leave'],
  ['pending', 'Pending'],
  ['approved', 'Approved'],
  ['active', 'Active'],
] as const;

function employeeName(user: PersonaUser) {
  return `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email || 'Employee';
}

function formatDate(value: string, timeZone: string) {
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat(undefined, { timeZone: isDateOnly ? 'UTC' : timeZone, month: 'short', day: 'numeric' }).format(new Date(isDateOnly ? `${value}T00:00:00.000Z` : value));
}

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, cls: 'bg-gray-100 text-gray-600 ring-gray-200 dark:bg-zinc-800 dark:text-zinc-400' };
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset', meta.cls)}>
      {meta.label}
    </span>
  );
}

function KpiCard({ label, value, icon: Icon, tone }: { label: string; value: number; icon: typeof Users; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-gray-100 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111827]">
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', tone)}><Icon className="h-4.5 w-4.5" /></span>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">{label}</p>
        <p className="text-lg font-extrabold tabular-nums text-gray-900 dark:text-white">{value}</p>
      </div>
    </div>
  );
}

export default function LeavePersonaView({ timeZone }: { timeZone: string }) {
  const [persona, setPersona] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');

  const query = useQuery<LeavePersonaResponse>({
    queryKey: ['attendance-leave-persona'],
    queryFn: () => api.get('/attendance/leave-persona').then((r) => r.data as LeavePersonaResponse),
  });
  const data = query.data;

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.rows ?? []).filter((row) =>
      (!term || `${row.user.firstName ?? ''} ${row.user.lastName ?? ''} ${row.user.email ?? ''}`.toLowerCase().includes(term)),
    );
  }, [data?.rows, search]);

  return (
    <Card className="card-premium min-w-0 max-w-full">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 pb-3">
        <div>
          <CardTitle>Leave — Persona Wise</CardTitle>
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
            Admin-only view · leave status &amp; balance breakdown for {data?.year ?? 'this year'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400 dark:text-zinc-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Employee..." className={`${INPUT} w-44 pl-8`} />
          </label>
          <select aria-label="Filter by persona" value={persona} onChange={(e) => setPersona(e.target.value)} className={INPUT}>
            <option value="">All Personas</option>
            {(data?.departments ?? []).map((d) => <option key={d.id} value={d.name.toLowerCase()}>{d.name}</option>)}
            <option value="none">No department</option>
          </select>
          <select aria-label="Filter by leave status" value={status} onChange={(e) => setStatus(e.target.value)} className={INPUT}>
            {STATUS_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-0">
        {query.isError && (
          <p role="alert" className="px-5 text-sm text-rose-600 dark:text-rose-400">
            Could not load the leave persona summary. {errorMessage(query.error)}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 px-5 lg:grid-cols-5">
          <KpiCard label="On Leave" value={data?.summary.onLeave ?? 0} icon={CalendarDays} tone="bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400" />
          <KpiCard label="Pending" value={data?.summary.pending ?? 0} icon={Users} tone="bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400" />
          <KpiCard label="Approved Upcoming" value={data?.summary.approved ?? 0} icon={CalendarDays} tone="bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400" />
          <KpiCard label="Active" value={data?.summary.active ?? 0} icon={Users} tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400" />
          <KpiCard label="Total Leave Balance" value={data?.summary.totalLeaveBalance ?? 0} icon={CalendarDays} tone="bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-300" />
        </div>

        {/* Desktop table */}
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[1080px] text-left">
            <thead>
              <tr className="border-y border-gray-100 bg-gray-50/60 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-zinc-800 dark:bg-[#1B1B1D]/60 dark:text-zinc-500">
                <th className="px-5 py-3">Employee</th>
                <th className="px-4 py-3">Persona</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Total Left</th>
                <th className="px-4 py-3">Casual</th>
                <th className="px-4 py-3">Sick</th>
                <th className="px-4 py-3">Earned</th>
                <th className="px-4 py-3">Taken YTD</th>
                <th className="px-4 py-3">Pending</th>
                <th className="px-4 py-3">Next Leave</th>
              </tr>
            </thead>
            <tbody>
              {query.isPending && <tr><td colSpan={11} className="px-5 py-10 text-center text-sm text-gray-400 dark:text-zinc-500">Loading leave persona summary…</td></tr>}
              {rows.filter((row) =>
                (!persona || (persona === 'none' ? !row.user.department : row.user.department?.name.toLowerCase() === persona)) &&
                (!status || row.leaveStatus === status),
              ).map((row) => (
                <tr key={row.user.id} className="border-b border-gray-50 transition-colors hover:bg-gray-50/50 dark:border-zinc-800/60 dark:hover:bg-[#1B1B1D]/50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar user={row.user} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-800 dark:text-zinc-200">{employeeName(row.user)}</p>
                        <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <p className="truncate text-sm text-gray-700 dark:text-zinc-300">{row.persona}</p>
                    {row.roles.length > 0 && <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.roles.join(', ')}</p>}
                  </td>
                  <td className="px-4 py-3"><span className="text-sm text-gray-600 dark:text-zinc-400">{row.user.department?.name ?? '—'}</span></td>
                  <td className="px-4 py-3"><StatusBadge status={row.leaveStatus} /></td>
                  <td className="px-4 py-3">
                    {row.leave.totalLeft === null
                      ? <span className="text-xs text-gray-400 dark:text-zinc-500">N/A</span>
                      : <span className="text-sm font-bold tabular-nums text-gray-700 dark:text-zinc-300">{row.leave.totalLeft} left</span>}
                  </td>
                  <td className="px-4 py-3"><span className="text-sm tabular-nums text-gray-600 dark:text-zinc-400">{row.leave.casual || '—'}</span></td>
                  <td className="px-4 py-3"><span className="text-sm tabular-nums text-gray-600 dark:text-zinc-400">{row.leave.sick || '—'}</span></td>
                  <td className="px-4 py-3"><span className="text-sm tabular-nums text-gray-600 dark:text-zinc-400">{row.leave.earned || '—'}</span></td>
                  <td className="px-4 py-3"><span className="text-sm font-semibold tabular-nums text-violet-600 dark:text-violet-400">{row.leave.leavesTaken}d</span></td>
                  <td className="px-4 py-3">
                    {row.leave.pendingDays > 0
                      ? <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30">{row.leave.pendingDays}d pending</span>
                      : <span className="text-sm text-gray-300 dark:text-zinc-600">—</span>}
                  </td>
                  <td className="px-4 py-3">
                    {row.leave.nextLeave
                      ? <span className="text-xs text-gray-600 dark:text-zinc-400">{row.leave.nextLeave.type} · {formatDate(row.leave.nextLeave.startDate, timeZone)} ({row.leave.nextLeave.days}d)</span>
                      : <span className="text-sm text-gray-300 dark:text-zinc-600">—</span>}
                  </td>
                </tr>
              ))}
              {!query.isPending && !rows.filter((row) =>
                (!persona || (persona === 'none' ? !row.user.department : row.user.department?.name.toLowerCase() === persona)) &&
                (!status || row.leaveStatus === status),
              ).length && <tr><td colSpan={11} className="px-5 py-12 text-center text-sm text-gray-400 dark:text-zinc-500">No employees match these filters.</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Mobile / tablet cards */}
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 xl:hidden">
          {query.isPending && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500 sm:col-span-2">Loading leave persona summary…</p>}
          {rows.filter((row) =>
            (!persona || (persona === 'none' ? !row.user.department : row.user.department?.name.toLowerCase() === persona)) &&
            (!status || row.leaveStatus === status),
          ).map((row) => (
            <div key={row.user.id} className="rounded-xl border border-gray-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <UserAvatar user={row.user} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-800 dark:text-zinc-200">{employeeName(row.user)}</p>
                  <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.persona} · {row.user.department?.name ?? 'No department'}</p>
                </div>
                <StatusBadge status={row.leaveStatus} />
              </div>
              <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
                {([
                  ['Left', row.leave.totalLeft === null ? 'N/A' : `${row.leave.totalLeft}`, 'text-sky-600 dark:text-sky-400'],
                  ['Casual', row.leave.casual || 0, 'text-gray-600 dark:text-zinc-300'],
                  ['Sick', row.leave.sick || 0, 'text-gray-600 dark:text-zinc-300'],
                  ['Taken', row.leave.leavesTaken, 'text-violet-600 dark:text-violet-400'],
                ] as const).map(([label, value, cls]) => (
                  <div key={label} className="rounded-lg bg-gray-50 px-1 py-1.5 dark:bg-zinc-900/60">
                    <p className={cn('truncate text-sm font-extrabold tabular-nums', cls)}>{value}</p>
                    <p className="text-[9px] font-bold uppercase tracking-wide text-gray-400 dark:text-zinc-500">{label}</p>
                  </div>
                ))}
              </div>
              {(row.leave.pendingDays > 0 || row.leave.nextLeave) && (
                <p className="mt-2 text-[11px] text-gray-500 dark:text-zinc-400">
                  {row.leave.pendingDays > 0 && <span className="font-semibold text-amber-600 dark:text-amber-400">{row.leave.pendingDays}d pending</span>}
                  {row.leave.pendingDays > 0 && row.leave.nextLeave && ' · '}
                  {row.leave.nextLeave && <>Next: {row.leave.nextLeave.type} {formatDate(row.leave.nextLeave.startDate, timeZone)}</>}
                </p>
              )}
            </div>
          ))}
          {!query.isPending && !rows.filter((row) =>
            (!persona || (persona === 'none' ? !row.user.department : row.user.department?.name.toLowerCase() === persona)) &&
            (!status || row.leaveStatus === status),
          ).length && <p className="rounded-xl border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400 dark:border-zinc-800 dark:text-zinc-500 sm:col-span-2">No employees match these filters.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
