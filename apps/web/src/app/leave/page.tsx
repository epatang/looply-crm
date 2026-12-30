'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { fmtDate, fullName } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { UserAvatar } from '@/components/ui/user-avatar';
import { cn } from '@/lib/utils';
import { Plus, X, CalendarOff, Palmtree, Lock, Search, Pencil } from 'lucide-react';
import { DateTimePicker } from '@/components/ui/date-time-picker';

type BalanceRow = {
  user: { id: string; firstName?: string; lastName?: string; email?: string; avatar?: string | null; department?: { id: string; name: string } | null };
  persona: string;
  roles: string[];
  employmentStatus: string;
  quota: number;
  taken: number;
  pendingRequests: number;
  pendingDays: number;
  remaining: number;
};

type LeaveBalancesResponse = {
  departments: { id: string; name: string }[];
  roles: string[];
  summary: { totalStaff: number; totalQuota: number; totalTaken: number; totalPending: number; totalRemaining: number };
  rows: BalanceRow[];
};

type MyLeaveSummary = { remaining: number; taken: number; pendingRequests: number; pendingDays: number; quota: number };

const INPUT = 'h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 outline-none focus:border-brand-400 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200';

function balanceName(user: BalanceRow['user']) {
  return `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email || 'Employee';
}

export default function LeavePage() {
  const { role, user, hasRole } = useAuth();
  const canDecide = role === 'admin' || role === 'hr';
  // Team-wide leave balances are restricted to Admin / Super Admin only.
  const isAdminOnly = hasRole('Admin', 'Super Admin');
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ type: 'casual', startDate: '', endDate: '', reason: '' });
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '' });
  const [balanceSearch, setBalanceSearch] = useState('');
  const [balancePersona, setBalancePersona] = useState('');
  const [quotaEdit, setQuotaEdit] = useState<{ id: string; name: string; value: string } | null>(null);

  const { data: leaves, isLoading } = useQuery({
    queryKey: ['leave'],
    queryFn: () => api.get('/leave').then((r) => r.data),
  });
  const { data: holidays } = useQuery({
    queryKey: ['holidays'],
    queryFn: () => api.get('/leave/holidays').then((r) => r.data),
  });
  const { data: balances, isLoading: balancesLoading, isError: balancesError } = useQuery<LeaveBalancesResponse>({
    queryKey: ['leave-balances'],
    queryFn: () => api.get('/leave/balances').then((r) => r.data as LeaveBalancesResponse),
    enabled: isAdminOnly,
  });
  const { data: mySummary } = useQuery<MyLeaveSummary>({
    queryKey: ['leave-my-summary'],
    queryFn: () => api.get('/leave/my-summary').then((r) => r.data as MyLeaveSummary),
    enabled: !isAdminOnly,
  });

  const balanceRows = (balances?.rows ?? []).filter((row) => {
    // Safety net — backend already excludes portal clients.
    if (row.roles.some((r) => r.toLowerCase() === 'client')) return false;
    const term = balanceSearch.trim().toLowerCase();
    if (term && !`${row.user.firstName ?? ''} ${row.user.lastName ?? ''} ${row.user.email ?? ''} ${row.persona}`.toLowerCase().includes(term)) return false;
    if (!balancePersona) return true;
    if (balancePersona.startsWith('dept:')) return row.user.department?.name === balancePersona.slice(5);
    if (balancePersona.startsWith('role:')) return row.roles.includes(balancePersona.slice(5));
    return true;
  });

  const invalidate = () => { queryClient.invalidateQueries({ queryKey: ['leave'] }); queryClient.invalidateQueries({ queryKey: ['holidays'] }); };

  const apply = useMutation({
    mutationFn: () => api.post('/leave', form),
    onSuccess: () => { invalidate(); setShowForm(false); setForm({ type: 'casual', startDate: '', endDate: '', reason: '' }); },
    onError: (e: any) => setError(e.response?.data?.message || 'Failed'),
  });
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) => api.post(`/leave/${id}/decide`, { action }),
    onSuccess: invalidate,
  });
  const addHoliday = useMutation({
    mutationFn: () => api.post('/leave/holidays', holidayForm),
    onSuccess: () => { invalidate(); setHolidayForm({ name: '', date: '' }); },
  });
  const removeHoliday = useMutation({ mutationFn: (id: string) => api.delete(`/leave/holidays/${id}`), onSuccess: invalidate });
  const setQuota = useMutation({
    mutationFn: ({ id, days }: { id: string; days: number }) => api.patch(`/leave/balances/${id}`, { leaveBalance: days }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leave-balances'] });
      setQuotaEdit(null);
    },
  });

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold text-gray-900 dark:text-zinc-100 tracking-tight">Leave</h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">{canDecide ? 'Manage leave requests and holidays' : 'Apply for leave and track requests'}</p>
        </div>
        <Button onClick={() => setShowForm(true)} className="w-full shrink-0 gradient-brand-btn text-white border-0 rounded-xl sm:w-auto"><Plus className="h-4 w-4 mr-1" /> Apply for leave</Button>
      </div>

      {!isAdminOnly && mySummary && (
        <div className="grid min-w-0 grid-cols-3 gap-3">
          {([
            ['My Leave Balance', `${mySummary.remaining} left`, 'text-brand-700 dark:text-brand-300'],
            ['Leaves Taken', mySummary.taken, 'text-violet-600 dark:text-violet-400'],
            ['Pending', mySummary.pendingRequests, 'text-amber-600 dark:text-amber-400'],
          ] as const).map(([label, value, cls]) => (
            <div key={label} className="min-w-0 rounded-xl border border-gray-200/80 bg-white p-3 text-center dark:border-zinc-800 dark:bg-[#111827]">
              <p className={cn('truncate text-lg font-extrabold tabular-nums', cls)}>{value}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">{label}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid min-w-0 gap-5 lg:grid-cols-3">
        <Card className="card-premium min-w-0 lg:col-span-2">
          <CardHeader className="min-w-0 pb-3"><CardTitle className="flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold"><CalendarOff className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" /> {canDecide ? 'All requests' : 'My requests'}</CardTitle></CardHeader>
          <CardContent className="min-w-0 space-y-3 stagger">
            {isLoading ? (
              <p className="py-6 text-center text-sm text-gray-400 dark:text-zinc-500">Loading...</p>
            ) : !(leaves ?? []).length ? (
              <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">No leave requests</p>
            ) : (
              (leaves ?? []).map((l: any) => (
                <div key={l.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-gray-200/80 dark:border-zinc-800/80 p-3 transition-all duration-200 hover:border-brand-200 dark:border-brand-500/30 hover:shadow-md hover:shadow-brand-100/50 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100">{canDecide ? fullName(l.user) : `${l.days} day(s)`} {canDecide && <span className="font-normal text-gray-500 dark:text-zinc-400">· {l.days}d</span>}</p>
                    <p className="mt-0.5 break-words text-xs capitalize text-gray-500 dark:text-zinc-400">{l.type} · {fmtDate(l.startDate)} → {fmtDate(l.endDate)}</p>
                    {l.reason && <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1 italic">"{l.reason}"</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                    <StatusBadge status={l.status} />
                    {canDecide && l.status === 'pending' && (
                      <>
                        <Button size="sm" onClick={() => decide.mutate({ id: l.id, action: 'approve' })} className="gradient-brand-btn text-white border-0 rounded-lg">Approve</Button>
                        <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: l.id, action: 'reject' })} className="rounded-lg border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400">Reject</Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="card-premium min-w-0">
          <CardHeader className="min-w-0 pb-3"><CardTitle className="flex min-w-0 items-center gap-2 text-base font-semibold"><Palmtree className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" /> Holiday calendar</CardTitle></CardHeader>
          <CardContent className="min-w-0 space-y-2 stagger">
            {(holidays ?? []).map((h: any) => (
              <div key={h.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-gray-100 px-3 py-2.5 transition-colors duration-150 hover:border-brand-200 dark:border-brand-500/30">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-gray-800 dark:text-zinc-200">{h.name}</p>
                  <p className="text-[11px] text-gray-400 dark:text-zinc-500">{fmtDate(h.date)}</p>
                </div>
                {canDecide && <button aria-label={`Remove ${h.name}`} onClick={() => removeHoliday.mutate(h.id)} className="flex h-10 w-10 shrink-0 items-center justify-center text-gray-300 hover:text-rose-500"><X className="h-4 w-4" /></button>}
              </div>
            ))}
            {canDecide && (
              <div className="grid min-w-0 grid-cols-1 gap-2 pt-1 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <input value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} placeholder="Holiday" className="min-w-0 rounded-lg border border-gray-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs" />
                <DateTimePicker mode="date" value={holidayForm.date} onChange={(v) => setHolidayForm({ ...holidayForm, date: v })} className="min-w-0" />
                <Button size="sm" variant="outline" onClick={() => addHoliday.mutate()} disabled={!holidayForm.name || !holidayForm.date} className="w-full rounded-lg sm:w-auto">Add</Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {isAdminOnly && (
        <Card className="card-premium min-w-0 max-w-full">
          <CardHeader className="min-w-0 flex-row flex-wrap items-start justify-between gap-3 pb-3">
            <div className="min-w-0">
              <CardTitle className="flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold">
                <CalendarOff className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" /> Employee Leave Balances
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/40">
                  <Lock className="h-3 w-3" /> Admin Only
                </span>
              </CardTitle>
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                {balances ? `${balances.summary.totalStaff} employees · ${balances.summary.totalRemaining} days remaining` : 'Team-wide leave quota and usage'}
              </p>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <label className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400 dark:text-zinc-500" />
                <input value={balanceSearch} onChange={(e) => setBalanceSearch(e.target.value)} placeholder="Search Employee..." className={`${INPUT} w-44 pl-8`} />
              </label>
              <select aria-label="Filter by persona" value={balancePersona} onChange={(e) => setBalancePersona(e.target.value)} className={INPUT}>
                <option value="">All</option>
                {(balances?.departments ?? []).map((d) => <option key={d.id} value={`dept:${d.name}`}>{d.name}</option>)}
                {(balances?.roles ?? []).filter((r) => r !== 'Employee').map((r) => <option key={r} value={`role:${r}`}>{r}</option>)}
              </select>
            </div>
          </CardHeader>
          <CardContent className="min-w-0 p-0">
            {balancesError && <p role="alert" className="px-5 text-sm text-rose-600 dark:text-rose-400">Could not load leave balances.</p>}
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-y border-gray-100 bg-gray-50/60 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-zinc-800 dark:bg-[#1B1B1D]/60 dark:text-zinc-500">
                    <th className="px-4 py-2.5">Employee</th>
                    <th className="px-4 py-2.5">Persona</th>
                    <th className="px-4 py-2.5 text-right">Quota</th>
                    <th className="px-4 py-2.5 text-right">Taken</th>
                    <th className="px-4 py-2.5 text-right">Pending</th>
                    <th className="px-4 py-2.5 text-right">Remaining</th>
                    <th className="px-4 py-2.5 text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {balancesLoading && <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-gray-400 dark:text-zinc-500">Loading leave balances…</td></tr>}
                  {balanceRows.map((row) => (
                    <tr key={row.user.id} className="border-b border-gray-50 transition-colors hover:bg-gray-50/50 dark:border-zinc-800/60 dark:hover:bg-[#1B1B1D]/50">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <UserAvatar user={row.user} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-gray-800 dark:text-zinc-200">{balanceName(row.user)}</p>
                            <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.roles[0] ?? row.user.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="truncate text-sm text-gray-700 dark:text-zinc-300">{row.persona}</p>
                        {row.user.department && <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.department.name}</p>}
                      </td>
                      <td className="px-4 py-2.5 text-right"><span className="text-sm font-semibold tabular-nums text-gray-700 dark:text-zinc-300">{row.quota}d</span></td>
                      <td className="px-4 py-2.5 text-right"><span className="text-sm tabular-nums text-violet-600 dark:text-violet-400">{row.taken}d</span></td>
                      <td className="px-4 py-2.5 text-right">
                        {row.pendingRequests > 0
                          ? <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30">{row.pendingRequests} · {row.pendingDays}d</span>
                          : <span className="text-sm tabular-nums text-gray-300 dark:text-zinc-600">0</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className={cn('text-sm font-bold tabular-nums', row.remaining <= 3 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400')}>{row.remaining} left</span>
                        <div className="ml-auto mt-1 h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800">
                          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, Math.round((row.remaining / Math.max(row.quota, 1)) * 100))}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          aria-label={`Edit leave quota for ${balanceName(row.user)}`}
                          onClick={() => setQuotaEdit({ id: row.user.id, name: balanceName(row.user), value: String(row.remaining) })}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10 dark:hover:text-brand-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!balancesLoading && !balanceRows.length && <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-gray-400 dark:text-zinc-500">No employees match these filters.</td></tr>}
                </tbody>
              </table>
            </div>
            {/* Mobile cards */}
            <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 xl:hidden">
              {balancesLoading && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500 sm:col-span-2">Loading leave balances…</p>}
              {balanceRows.map((row) => (
                <div key={row.user.id} className="rounded-xl border border-gray-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111827]">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar user={row.user} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-800 dark:text-zinc-200">{balanceName(row.user)}</p>
                      <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.department ? `${row.persona} · ${row.user.department.name}` : row.persona}</p>
                    </div>
                    <span className={cn('text-[11px] font-bold tabular-nums', row.remaining <= 3 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400')}>{row.remaining} left</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
                    {([
                      ['Quota', `${row.quota}d`, 'text-gray-700 dark:text-zinc-300'],
                      ['Taken', `${row.taken}d`, 'text-violet-600 dark:text-violet-400'],
                      ['Pending', row.pendingRequests, 'text-amber-600 dark:text-amber-400'],
                      ['Left', `${row.remaining}d`, 'text-emerald-600 dark:text-emerald-400'],
                    ] as const).map(([label, value, cls]) => (
                      <div key={label} className="rounded-lg bg-gray-50 px-1 py-1.5 dark:bg-zinc-900/60">
                        <p className={cn('truncate text-sm font-extrabold tabular-nums', cls)}>{value}</p>
                        <p className="text-[9px] font-bold uppercase tracking-wide text-gray-400 dark:text-zinc-500">{label}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-gray-100 pt-2.5 dark:border-zinc-800">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Remaining balance</span>
                    <button
                      type="button"
                      onClick={() => setQuotaEdit({ id: row.user.id, name: balanceName(row.user), value: String(row.remaining) })}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10"
                    >
                      <Pencil className="h-3 w-3" /> Set quota
                    </button>
                  </div>
                </div>
              ))}
              {!balancesLoading && !balanceRows.length && <p className="rounded-xl border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400 dark:border-zinc-800 dark:text-zinc-500 sm:col-span-2">No employees match these filters.</p>}
            </div>
          </CardContent>
        </Card>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 animate-fade-in" onClick={() => setShowForm(false)}>
          <Card className="w-[95vw] sm:w-full max-w-md max-h-[90vh] overflow-y-auto animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="text-lg font-semibold">Apply for leave</h2>
              <button onClick={() => setShowForm(false)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent>
              <form onSubmit={(e) => { e.preventDefault(); setError(''); apply.mutate(); }} className="space-y-4">
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm">
                  <option value="casual">Casual leave</option>
                  <option value="sick">Sick leave</option>
                  <option value="earned">Earned leave</option>
                  <option value="unpaid">Unpaid leave</option>
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="mb-1 block text-xs text-gray-500 dark:text-zinc-400">From</label><DateTimePicker mode="date" value={form.startDate} onChange={(v) => setForm({ ...form, startDate: v })} /></div>
                  <div><label className="mb-1 block text-xs text-gray-500 dark:text-zinc-400">To</label><DateTimePicker mode="date" value={form.endDate} onChange={(v) => setForm({ ...form, endDate: v })} /></div>
                </div>
                <textarea value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason" rows={3} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                <div className="flex gap-3">
                  <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={() => setShowForm(false)}>Cancel</Button>
                  <Button type="submit" disabled={apply.isPending} className="flex-1 gradient-brand-btn text-white border-0 rounded-xl">{apply.isPending ? 'Submitting...' : 'Submit request'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {quotaEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 animate-fade-in" onClick={() => setQuotaEdit(null)}>
          <Card className="w-full max-w-sm animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="text-lg font-semibold">Set leave quota</h2>
              <button onClick={() => setQuotaEdit(null)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const days = Number(quotaEdit.value);
                  if (Number.isInteger(days) && days >= 0 && days <= 365) setQuota.mutate({ id: quotaEdit.id, days });
                }}
                className="space-y-4"
              >
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-zinc-200">{quotaEdit.name}</p>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">Remaining leave balance in days (0–365).</p>
                </div>
                <input
                  type="number"
                  min={0}
                  max={365}
                  step={1}
                  autoFocus
                  value={quotaEdit.value}
                  onChange={(e) => setQuotaEdit({ ...quotaEdit, value: e.target.value })}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm dark:border-zinc-800"
                />
                {setQuota.isError && <p className="text-xs text-rose-600 dark:text-rose-400">Could not update the leave balance.</p>}
                <div className="flex gap-3">
                  <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={() => setQuotaEdit(null)}>Cancel</Button>
                  <Button type="submit" disabled={setQuota.isPending} className="flex-1 gradient-brand-btn text-white border-0 rounded-xl">{setQuota.isPending ? 'Saving...' : 'Save'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
