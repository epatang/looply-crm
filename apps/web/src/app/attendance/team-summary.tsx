'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Search, Users } from 'lucide-react';
import api from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/user-avatar';
import { errorMessage } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { ProtectedThumb } from './photo-thumb';

type SummaryUser = {
  id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  avatar?: string | null;
  department?: { id: string; name: string } | null;
};

type SummaryRow = {
  user: SummaryUser;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  leaveBalance: number | null;
};

type TeamSummaryResponse = {
  month: string;
  timeZone: string;
  lowBalanceThreshold: number;
  summary: { totalStaff: number; totalPresentDays: number; totalHalfDays: number; totalLeavesTaken: number };
  departments: { id: string; name: string }[];
  rows: SummaryRow[];
};

type HistoryRecord = {
  id: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  totalHours: number | null;
  status: string;
  sessions: {
    id: string;
    checkIn: string;
    checkOut: string | null;
    checkInPhotoUrl: string | null;
    checkOutPhotoUrl: string | null;
  }[];
};

const INPUT = 'h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 outline-none focus:border-brand-400 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200';

const FILTERS = [
  ['', 'All employees'],
  ['has_leaves', 'Has leaves'],
  ['has_half_days', 'Has half days'],
  ['low_balance', 'Low balance'],
] as const;

const STATUS_LABELS: Record<string, string> = {
  absent: 'Absent', on_time: 'On time', slightly_late: 'Slightly late', late: 'Late',
  half_day: 'Half day', present: 'Present', on_leave: 'On leave',
};
const STATUS_STYLES: Record<string, string> = {
  absent: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-100',
  late: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-100',
  slightly_late: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-100',
  half_day: 'bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-400 ring-orange-100',
  on_time: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-100',
  present: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-100',
  on_leave: 'bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 ring-violet-100',
};

function currentMonth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
}

function formatTime(value: string | null | undefined, timeZone: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value));
}

function formatDate(value: string, timeZone: string) {
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat(undefined, { timeZone: isDateOnly ? 'UTC' : timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(isDateOnly ? `${value}T00:00:00.000Z` : value));
}

function employeeName(user: SummaryUser) {
  return `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email || 'Employee';
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset', STATUS_STYLES[status] ?? 'bg-gray-100 text-gray-600 ring-gray-200 dark:bg-zinc-800 dark:text-zinc-400')}>
      {STATUS_LABELS[status] ?? status.replaceAll('_', ' ')}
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

function HistoryDialog({ user, month, timeZone, onClose, onSelectPhoto }: {
  user: SummaryUser;
  month: string;
  timeZone: string;
  onClose: () => void;
  onSelectPhoto: (url: string) => void;
}) {
  const historyQuery = useQuery<HistoryRecord[]>({
    queryKey: ['attendance', month, 'user', user.id],
    queryFn: () => api.get('/attendance', { params: { month, userId: user.id } }).then((r) => r.data as HistoryRecord[]),
  });
  const rows = historyQuery.data ?? [];
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#111113]" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <UserAvatar user={user} size="sm" />
            <div>
              <h2 className="font-semibold text-gray-900 dark:text-zinc-100">{employeeName(user)}</h2>
              <p className="text-xs text-gray-500 dark:text-zinc-400">{user.department?.name ?? 'No department'} · {month}</p>
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}><span className="text-lg leading-none">×</span></Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {historyQuery.isPending && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">Loading history…</p>}
          {historyQuery.isError && <p role="alert" className="py-8 text-center text-sm text-rose-600 dark:text-rose-400">Could not load this employee&apos;s records. {errorMessage(historyQuery.error)}</p>}
          {!historyQuery.isPending && !rows.length && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">No attendance records this month.</p>}
          <div className="space-y-2">
            {rows.map((record) => {
              const photo = [...record.sessions].reverse().find((s) => s.checkInPhotoUrl)?.checkInPhotoUrl
                ?? [...record.sessions].reverse().find((s) => s.checkOutPhotoUrl)?.checkOutPhotoUrl
                ?? null;
              return (
                <div key={record.id} className="flex items-center gap-3 rounded-xl border border-gray-100 p-3 dark:border-zinc-800">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">{formatDate(record.date, timeZone)}</p>
                      <StatusBadge status={record.status} />
                    </div>
                    <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                      In {formatTime(record.checkIn, timeZone)} · Out {record.checkOut ? formatTime(record.checkOut, timeZone) : 'Ongoing'} · {record.totalHours !== null ? `${record.totalHours}h` : '—'}
                    </p>
                  </div>
                  <ProtectedThumb url={photo} onSelect={onSelectPhoto} className="h-9 w-9 shrink-0 rounded-lg border border-gray-200 dark:border-zinc-700" />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function TeamLeaveSummary({ timeZone, onSelectPhoto }: { timeZone: string; onSelectPhoto: (url: string) => void }) {
  const [month, setMonth] = useState(currentMonth);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [filter, setFilter] = useState('');
  const [historyUser, setHistoryUser] = useState<SummaryUser | null>(null);

  const query = useQuery<TeamSummaryResponse>({
    queryKey: ['attendance-team-summary', month, search, departmentId, filter],
    queryFn: () => api.get('/attendance/team-summary', {
      params: {
        month,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(departmentId ? { departmentId } : {}),
        ...(filter ? { filter } : {}),
      },
    }).then((r) => r.data as TeamSummaryResponse),
  });
  const data = query.data;
  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);

  return (
    <Card className="card-premium min-w-0 max-w-full">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 pb-3">
        <div>
          <CardTitle>Team Leave &amp; Summary</CardTitle>
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
            Month-to-date present, half-day, leave and balance counts{data ? ` · ${data.month}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Summary month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={INPUT} />
          <label className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400 dark:text-zinc-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Employee..." className={`${INPUT} w-44 pl-8`} />
          </label>
          <select aria-label="Filter by department" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={INPUT}>
            <option value="">All Departments</option>
            {(data?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            <option value="none">No department</option>
          </select>
          <select aria-label="Filter rows" value={filter} onChange={(e) => setFilter(e.target.value)} className={INPUT}>
            {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-0">
        {query.isError && <p role="alert" className="px-5 text-sm text-rose-600 dark:text-rose-400">Could not load the team summary. {errorMessage(query.error)}</p>}

        <div className="grid grid-cols-2 gap-3 px-5 lg:grid-cols-4">
          <KpiCard label="Total Staff" value={data?.summary.totalStaff ?? 0} icon={Users} tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400" />
          <KpiCard label="Total Present Days" value={data?.summary.totalPresentDays ?? 0} icon={CalendarDays} tone="bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400" />
          <KpiCard label="Total Half Days" value={data?.summary.totalHalfDays ?? 0} icon={CalendarDays} tone="bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400" />
          <KpiCard label="Total Leaves Taken" value={data?.summary.totalLeavesTaken ?? 0} icon={CalendarDays} tone="bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400" />
        </div>

        {/* Desktop table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[900px] text-left">
            <thead>
              <tr className="border-y border-gray-100 bg-gray-50/60 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-zinc-800 dark:bg-[#1B1B1D]/60 dark:text-zinc-500">
                <th className="px-5 py-3">Employee</th>
                <th className="px-4 py-3">Present</th>
                <th className="px-4 py-3">Half Days</th>
                <th className="px-4 py-3">Absent</th>
                <th className="px-4 py-3">Leaves Taken</th>
                <th className="px-4 py-3">Leave Balance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {query.isPending && <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-gray-400 dark:text-zinc-500">Loading team summary…</td></tr>}
              {rows.map((row) => (
                <tr key={row.user.id} className="border-b border-gray-50 transition-colors hover:bg-gray-50/50 dark:border-zinc-800/60 dark:hover:bg-[#1B1B1D]/50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar user={row.user} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-800 dark:text-zinc-200">{employeeName(row.user)}</p>
                        <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.department?.name ?? 'No department'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3"><span className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{row.presentDays} <span className="text-[10px] font-medium text-gray-400 dark:text-zinc-500">days</span></span></td>
                  <td className="px-4 py-3">{row.halfDays > 0
                    ? <span className="inline-flex items-center rounded-md bg-orange-50 px-1.5 py-0.5 text-[11px] font-bold text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/10 dark:text-orange-400 dark:ring-orange-500/30">{row.halfDays}</span>
                    : <span className="text-sm text-gray-300 dark:text-zinc-600">0</span>}</td>
                  <td className="px-4 py-3"><span className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">{row.absentDays} <span className="text-[10px] font-medium text-gray-400 dark:text-zinc-500">days</span></span></td>
                  <td className="px-4 py-3"><span className="inline-flex items-center rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-bold text-violet-700 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30">{row.leaveDays} {row.leaveDays === 1 ? 'leave' : 'leaves'}</span></td>
                  <td className="px-4 py-3">
                    {row.leaveBalance === null
                      ? <span className="text-xs text-gray-400 dark:text-zinc-500">N/A</span>
                      : <span className={cn('text-sm font-bold tabular-nums', row.leaveBalance <= (data?.lowBalanceThreshold ?? 5) ? 'text-rose-600 dark:text-rose-400' : 'text-gray-700 dark:text-zinc-300')}>{row.leaveBalance} left</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button type="button" size="sm" variant="outline" onClick={() => setHistoryUser(row.user)}>View History</Button>
                  </td>
                </tr>
              ))}
              {!query.isPending && !rows.length && <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-gray-400 dark:text-zinc-500">No employees match these filters.</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="space-y-3 px-5 pb-5 md:hidden">
          {query.isPending && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">Loading team summary…</p>}
          {rows.map((row) => (
            <div key={row.user.id} className="rounded-xl border border-gray-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <UserAvatar user={row.user} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-800 dark:text-zinc-200">{employeeName(row.user)}</p>
                  <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.department?.name ?? 'No department'}</p>
                </div>
                {row.leaveBalance === null
                  ? <span className="text-[10px] font-semibold text-gray-400 dark:text-zinc-500">Balance N/A</span>
                  : <span className={cn('text-[11px] font-bold tabular-nums', row.leaveBalance <= (data?.lowBalanceThreshold ?? 5) ? 'text-rose-600 dark:text-rose-400' : 'text-gray-600 dark:text-zinc-300')}>{row.leaveBalance} left</span>}
              </div>
              <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
                {([
                  ['Present', row.presentDays, 'text-emerald-600 dark:text-emerald-400'],
                  ['Half', row.halfDays, 'text-orange-600 dark:text-orange-400'],
                  ['Absent', row.absentDays, 'text-rose-600 dark:text-rose-400'],
                  ['Leaves', row.leaveDays, 'text-violet-600 dark:text-violet-400'],
                ] as const).map(([label, value, cls]) => (
                  <div key={label} className="rounded-lg bg-gray-50 px-1 py-1.5 dark:bg-zinc-900/60">
                    <p className={cn('text-sm font-extrabold tabular-nums', cls)}>{value}</p>
                    <p className="text-[9px] font-bold uppercase tracking-wide text-gray-400 dark:text-zinc-500">{label}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 border-t border-gray-100 pt-3 dark:border-zinc-800">
                <Button type="button" size="sm" variant="outline" className="w-full" onClick={() => setHistoryUser(row.user)}>View History</Button>
              </div>
            </div>
          ))}
          {!query.isPending && !rows.length && <p className="rounded-xl border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400 dark:border-zinc-800 dark:text-zinc-500">No employees match these filters.</p>}
        </div>
      </CardContent>

      {historyUser && (
        <HistoryDialog
          user={historyUser}
          month={month}
          timeZone={timeZone}
          onClose={() => setHistoryUser(null)}
          onSelectPhoto={onSelectPhoto}
        />
      )}
    </Card>
  );
}
