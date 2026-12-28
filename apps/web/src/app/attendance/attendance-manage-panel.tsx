'use client';

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Image as ImageIcon, LogOut, Pencil, Plus, Search, Trash2, UserCheck, X } from 'lucide-react';
import api from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { UserAvatar } from '@/components/ui/user-avatar';
import { errorMessage, useToast } from '@/components/ui/toast';
import { ProtectedThumb } from './photo-thumb';

type ManageSession = {
  id: string;
  checkIn: string;
  checkOut: string | null;
  checkInPhotoUrl: string | null;
  checkOutPhotoUrl: string | null;
  source: string;
};

type ManageRow = {
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email?: string;
    avatar?: string | null;
    department?: { id: string; name: string } | null;
  };
  date: string;
  recordId: string | null;
  status: string;
  statusOverride: string | null;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  workingMinutes: number;
  lateMinutes: number;
  isOngoing: boolean;
  sessionsCount: number;
  sessions: ManageSession[];
  notes: string | null;
  flags: string[];
  monthStats?: { presentDays: number; halfDays: number; leaveDays: number; absentDays: number };
};

type ManageResponse = {
  date: string;
  today: string;
  timeZone: string;
  workingDay: boolean;
  summary: Record<string, number>;
  departments: { id: string; name: string }[];
  rows: ManageRow[];
};

type DraftSession = { id: string | null; checkIn: string; checkOut: string };
type EditorState = { userId: string; date: string; status: string; notes: string; sessions: DraftSession[] };
type EditorInitial = { userId: string; date: string; status?: string };

const STATUS_FILTERS = [
  ['', 'All'],
  ['present', 'Present'],
  ['working', 'Working'],
  ['absent', 'Absent'],
  ['late', 'Late'],
  ['half_day', 'Half Day'],
  ['on_leave', 'On Leave'],
] as const;

const OVERRIDE_OPTIONS = [
  ['auto', 'Auto (from punches)'],
  ['present', 'Present'],
  ['absent', 'Absent'],
  ['half_day', 'Half Day'],
  ['on_leave', 'On Leave'],
  ['late', 'Late'],
] as const;

const PILL: Record<string, { label: string; className: string }> = {
  present: { label: 'Present', className: 'bg-emerald-50 text-emerald-700 ring-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400' },
  working: { label: 'Working', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400' },
  absent: { label: 'Absent', className: 'bg-rose-50 text-rose-700 ring-rose-100 dark:bg-rose-500/10 dark:text-rose-400' },
  late: { label: 'Late', className: 'bg-amber-50 text-amber-700 ring-amber-100 dark:bg-amber-500/10 dark:text-amber-400' },
  half_day: { label: 'Half Day', className: 'bg-orange-50 text-orange-700 ring-orange-100 dark:bg-orange-500/10 dark:text-orange-400' },
  on_leave: { label: 'On Leave', className: 'bg-violet-50 text-violet-700 ring-violet-100 dark:bg-violet-500/10 dark:text-violet-300' },
  off: { label: 'Off day', className: 'bg-gray-100 text-gray-600 ring-gray-200 dark:bg-zinc-800 dark:text-zinc-400' },
};

const SOURCE_LABELS: Record<string, string> = {
  punch: 'Punch',
  manual: 'Edited by admin',
  auto_closed: 'Auto-closed (missed punch-out)',
  admin_closed: 'Force punched out',
};

const INPUT = 'h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 outline-none focus:border-brand-400 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200';

function StatusPill({ status }: { status: string }) {
  const pill = PILL[status] ?? { label: status.replaceAll('_', ' '), className: PILL.off.className };
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${pill.className}`}>
      {status === 'working' && (
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
      )}
      {pill.label}
    </span>
  );
}

function formatTime(value: string | null, timeZone: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value));
}

function timeInputValue(value: string | Date | null, timeZone: string) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.hour}:${fields.minute}`;
}

function formatDuration(minutes: number) {
  const safe = Math.max(0, Math.floor(minutes || 0));
  return `${Math.floor(safe / 60)}h ${String(safe % 60).padStart(2, '0')}m`;
}

function formatDateLabel(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

function MonthStats({ stats }: { stats?: ManageRow['monthStats'] }) {
  if (!stats) return <span className="text-xs text-gray-300 dark:text-zinc-600">—</span>;
  const items = [
    { key: 'present', label: 'Present', value: stats.presentDays, title: `${stats.presentDays} present days this month`, cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30' },
    { key: 'half', label: 'Half', value: stats.halfDays, title: `${stats.halfDays} half days this month`, cls: 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/10 dark:text-orange-400 dark:ring-orange-500/30' },
    { key: 'leave', label: 'Leave', value: stats.leaveDays, title: `${stats.leaveDays} approved leave days this month`, cls: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30' },
    { key: 'absent', label: 'Absent', value: stats.absentDays, title: `${stats.absentDays} absent days this month`, cls: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30' },
  ];
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((item) => (
        <span key={item.key} title={item.title} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${item.cls}`}>
          {item.label} <span className="tabular-nums">{item.value}</span>
        </span>
      ))}
    </div>
  );
}

function employeeName(row: Pick<ManageRow, 'user'>) {
  return `${row.user.firstName ?? ''} ${row.user.lastName ?? ''}`.trim() || row.user.email || 'Employee';
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#111113]" onClick={(event) => event.stopPropagation()}>
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 className="font-semibold text-gray-900 dark:text-zinc-100">{title}</h2>
            {subtitle && <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{subtitle}</p>}
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

function useManageDay(date: string) {
  return useQuery<ManageResponse>({
    queryKey: ['attendance-manage', date],
    queryFn: () => api.get('/attendance/manage', { params: date ? { date } : {} }).then((response) => response.data as ManageResponse),
    refetchInterval: 60_000,
  });
}

function AttendanceEditor({
  initial,
  lockEmployee,
  timeZone,
  maxDate,
  onClose,
  onSaved,
}: {
  initial: EditorInitial;
  lockEmployee: boolean;
  timeZone: string;
  maxDate: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<EditorState>({ ...initial, status: initial.status ?? 'auto', notes: '', sessions: [] });
  const [loadedKey, setLoadedKey] = useState('');
  const dayQuery = useManageDay(form.date);
  const employees = dayQuery.data?.rows ?? [];
  const row = employees.find((entry) => entry.user.id === form.userId) ?? null;
  const key = `${form.userId}|${form.date}`;

  // Prefill from the server whenever the employee/date pair changes so saving
  // never silently drops punches that already exist for that day.
  if (dayQuery.data && key !== loadedKey) {
    setLoadedKey(key);
    setForm((current) => ({
      ...current,
      status: row?.statusOverride ?? initial.status ?? 'auto',
      notes: row?.notes ?? '',
      sessions: (row?.sessions ?? []).map((session) => ({
        id: session.id,
        checkIn: timeInputValue(session.checkIn, timeZone),
        checkOut: timeInputValue(session.checkOut, timeZone),
      })),
    }));
  }

  const save = useMutation({
    mutationFn: () => api.put(`/attendance/manage/${form.userId}/${form.date}`, {
      status: form.status,
      notes: form.notes,
      sessions: form.sessions.map((session) => ({
        id: session.id,
        checkIn: session.checkIn,
        checkOut: session.checkOut || null,
      })),
    }),
    onSuccess: () => {
      toast.success('Attendance saved', 'The change was recorded in the audit log.');
      onSaved();
    },
    onError: (error) => toast.error('Could not save attendance', errorMessage(error)),
  });

  const updateSession = (index: number, patch: Partial<DraftSession>) =>
    setForm((current) => ({ ...current, sessions: current.sessions.map((session, i) => i === index ? { ...session, ...patch } : session) }));
  const ready = !!form.userId && !!form.date && loadedKey === key;
  const invalidSession = form.sessions.some((session) => !session.checkIn);

  return (
    <Modal
      title={lockEmployee ? `Edit attendance — ${row ? employeeName(row) : ''}` : 'Mark / add attendance'}
      subtitle={`Times are in ${timeZone}. Changes are saved to the audit log.`}
      onClose={onClose}
    >
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">
            Employee
            <select required disabled={lockEmployee} value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value })} className={`${INPUT} h-10 w-full disabled:opacity-70`}>
              <option value="">Select employee…</option>
              {employees.map((entry) => <option key={entry.user.id} value={entry.user.id}>{employeeName(entry)}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">
            Date
            <DateTimePicker mode="date" value={form.date} onChange={(value) => setForm({ ...form, date: value > maxDate ? maxDate : value })} disabled={lockEmployee} className="h-10" />
          </label>
        </div>

        <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">
          Status
          <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })} className={`${INPUT} h-10 w-full`}>
            {OVERRIDE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <span className="block text-[11px] font-normal text-gray-400 dark:text-zinc-500">Auto uses the punch times and attendance policy. Any other choice overrides it in dashboards and reports.</span>
        </label>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-gray-600 dark:text-zinc-400">Punch sessions</p>
            <Button type="button" size="sm" variant="outline" disabled={!ready} onClick={() => setForm({ ...form, sessions: [...form.sessions, { id: null, checkIn: '', checkOut: '' }] })}>
              <Plus className="h-3.5 w-3.5" />Add session
            </Button>
          </div>
          {!ready && form.userId && <p className="text-xs text-gray-400 dark:text-zinc-500">Loading existing punches…</p>}
          {ready && !form.sessions.length && <p className="rounded-lg border border-dashed border-gray-200 px-3 py-3 text-center text-xs text-gray-400 dark:border-zinc-800 dark:text-zinc-500">No punches for this day.</p>}
          {form.sessions.map((session, index) => (
            <div key={session.id ?? `new-${index}`} className="grid grid-cols-[auto_1fr_1fr_auto] items-end gap-2 rounded-lg bg-gray-50 p-2.5 dark:bg-[#1B1B1D]">
              <span className="pb-2 text-xs font-semibold text-gray-500 dark:text-zinc-400">#{index + 1}</span>
              <label className="space-y-1 text-[11px] text-gray-500 dark:text-zinc-400">Punch in
                <input type="time" required value={session.checkIn} onChange={(event) => updateSession(index, { checkIn: event.target.value })} className={`${INPUT} w-full`} />
              </label>
              <label className="space-y-1 text-[11px] text-gray-500 dark:text-zinc-400">Punch out
                <input type="time" value={session.checkOut} onChange={(event) => updateSession(index, { checkOut: event.target.value })} className={`${INPUT} w-full`} />
              </label>
              <Button type="button" variant="ghost" size="icon" aria-label={`Delete session ${index + 1}`} onClick={() => setForm({ ...form, sessions: form.sessions.filter((_, i) => i !== index) })}>
                <Trash2 className="h-4 w-4 text-rose-500" />
              </Button>
            </div>
          ))}
          <p className="text-[11px] text-gray-400 dark:text-zinc-500">Leave punch out empty only for an ongoing session today.</p>
        </div>

        <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">
          Admin reason / note
          <textarea value={form.notes} maxLength={1000} rows={3} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="e.g. Device issue — punched in at reception" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200" />
        </label>

        <div className="flex justify-end gap-2 border-t border-gray-100 pt-4 dark:border-zinc-800">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!ready || invalidSession || save.isPending} className="gradient-brand-btn text-white">
            {save.isPending ? 'Saving…' : 'Save attendance'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ForcePunchOutDialog({ row, timeZone, onClose, onDone }: { row: ManageRow; timeZone: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [time, setTime] = useState(() => timeInputValue(new Date(), timeZone));
  const [reason, setReason] = useState('');
  const open = row.sessions.find((session) => !session.checkOut);
  const submit = useMutation({
    mutationFn: () => api.post(`/attendance/manage/${row.user.id}/force-punch-out`, { time, reason }),
    onSuccess: () => {
      toast.success('Punched out', `${employeeName(row)}'s session was closed.`);
      onDone();
    },
    onError: (error) => toast.error('Could not punch out', errorMessage(error)),
  });
  return (
    <Modal title={`Force punch out — ${employeeName(row)}`} subtitle={open ? `Punched in at ${formatTime(open.checkIn, timeZone)}` : undefined} onClose={onClose}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit.mutate(); }}>
        <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">
          Punch-out time ({timeZone})
          <input type="time" required value={time} onChange={(event) => setTime(event.target.value)} className={`${INPUT} h-10 w-full`} />
        </label>
        <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">
          Reason (optional)
          <input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Forgot to punch out" className={`${INPUT} h-10 w-full`} />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!time || submit.isPending} className="bg-rose-600 text-white hover:bg-rose-700">
            <LogOut className="h-4 w-4" />{submit.isPending ? 'Punching out…' : 'Force punch out'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SessionsDialog({ row, timeZone, onClose, onSelectPhoto }: { row: ManageRow; timeZone: string; onClose: () => void; onSelectPhoto: (url: string) => void }) {
  const photo = (url: string | null, label: string) => url
    ? <button type="button" onClick={() => onSelectPhoto(url)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/10"><ImageIcon className="h-3.5 w-3.5" />{label}</button>
    : <span className="text-[11px] text-gray-300 dark:text-zinc-600">No photo</span>;
  return (
    <Modal title={`Sessions — ${employeeName(row)}`} subtitle={`${formatDateLabel(row.date)} · ${formatDuration(row.workingMinutes)} worked`} onClose={onClose}>
      <div className="space-y-2">
        {row.sessions.map((session, index) => (
          <div key={session.id} className="rounded-lg border border-gray-100 p-3 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Session {index + 1}</p>
              <span className="text-[11px] text-gray-400 dark:text-zinc-500">{SOURCE_LABELS[session.source] ?? session.source}</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm text-gray-600 dark:text-zinc-400">
              <div><p className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-zinc-500">Punch in</p><p className="font-medium text-gray-800 dark:text-zinc-200">{formatTime(session.checkIn, timeZone)}</p>{photo(session.checkInPhotoUrl, 'In photo')}</div>
              <div><p className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-zinc-500">Punch out</p><p className="font-medium text-gray-800 dark:text-zinc-200">{session.checkOut ? formatTime(session.checkOut, timeZone) : 'Ongoing'}</p>{photo(session.checkOutPhotoUrl, 'Out photo')}</div>
            </div>
          </div>
        ))}
        {!row.sessions.length && <p className="py-6 text-center text-sm text-gray-400 dark:text-zinc-500">No sessions recorded for this day.</p>}
        {row.notes && <p className="whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-[#1B1B1D] dark:text-zinc-400">{row.notes}</p>}
      </div>
    </Modal>
  );
}

export default function AttendanceManagePanel({
  timeZone,
  shiftLabel,
  title = 'Manage attendance',
  showDatePicker = true,
  onSelectPhoto,
  onChanged,
}: {
  timeZone: string;
  shiftLabel?: string;
  title?: string;
  showDatePicker?: boolean;
  onSelectPhoto: (url: string) => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState('');
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('');
  const [editor, setEditor] = useState<{ userId: string; date: string; lock: boolean; status?: string } | null>(null);
  const [forceRow, setForceRow] = useState<ManageRow | null>(null);
  const [sessionsRow, setSessionsRow] = useState<ManageRow | null>(null);
  const query = useManageDay(date);
  const data = query.data;
  const activeDate = date || data?.date || '';
  const zone = data?.timeZone ?? timeZone;

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (data?.rows ?? []).filter((row) =>
      (!needle || `${employeeName(row)} ${row.user.email ?? ''}`.toLowerCase().includes(needle)) &&
      (!departmentId || (departmentId === 'none' ? !row.user.department : row.user.department?.id === departmentId)) &&
      (!status || row.status === status),
    );
  }, [data?.rows, search, departmentId, status]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['attendance-manage'] });
    onChanged();
  };
  const summary = data?.summary ?? {};

  return (
    <Card className="card-premium min-w-0 max-w-full">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 pb-3">
        <div>
          <CardTitle>{title}</CardTitle>
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
            Every employee&apos;s punches for {activeDate ? formatDateLabel(activeDate) : 'today'} ({zone})
            {data && !data.workingDay && ' · non-working day'}
          </p>
        </div>
        <Button type="button" onClick={() => setEditor({ userId: '', date: activeDate, lock: false })} disabled={!activeDate} className="gradient-brand-btn text-white">
          <Plus className="h-4 w-4" />Manual Punch
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 p-0">
        <div className="flex flex-wrap items-center gap-2 px-5">
          {showDatePicker && <div className="w-40"><DateTimePicker mode="date" value={activeDate} onChange={(value) => setDate(data && value > data.today ? data.today : value)} className="h-9" /></div>}
          <label className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400 dark:text-zinc-500" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search Staff..." className={`${INPUT} w-52 pl-8`} />
          </label>
          <select aria-label="Filter by department" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className={INPUT}>
            <option value="">All departments</option>
            {(data?.departments ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            <option value="none">No department</option>
          </select>
          <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)} className={INPUT}>
            {STATUS_FILTERS.map(([value, label]) => (
              <option key={value} value={value}>{label}{value ? ` (${summary[value] ?? 0})` : ` (${summary.total ?? 0})`}</option>
            ))}
          </select>
        </div>

        {query.isError && <p role="alert" className="px-5 text-sm text-rose-600 dark:text-rose-400">Could not load attendance. {errorMessage(query.error)}</p>}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1250px] text-left">
            <thead>
              <tr className="border-y border-gray-100 bg-gray-50/60 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-zinc-800 dark:bg-[#1B1B1D]/60 dark:text-zinc-500">
                <th className="px-4 py-3">Employee</th><th className="px-4 py-3">Shift</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">First Punch</th><th className="px-4 py-3">Punch Out</th><th className="px-4 py-3">Verification Photo</th><th className="px-4 py-3">Hours</th><th className="px-4 py-3">This Month</th><th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {query.isPending && <tr><td colSpan={9} className="px-4 py-10 text-center text-sm text-gray-400 dark:text-zinc-500">Loading attendance…</td></tr>}
              {rows.map((row) => {
                const verifyUrl = [...row.sessions].reverse().find((s) => s.checkInPhotoUrl)?.checkInPhotoUrl
                  ?? [...row.sessions].reverse().find((s) => s.checkOutPhotoUrl)?.checkOutPhotoUrl
                  ?? null;
                return (
                <tr key={row.user.id} className="border-b border-gray-50 transition-colors hover:bg-gray-50/50 dark:border-zinc-800/60 dark:hover:bg-[#1B1B1D]/50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar user={row.user} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-800 dark:text-zinc-200">{employeeName(row)}</p>
                        <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.department?.name ?? 'No department'}</p>
                        {!!row.flags.length && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {row.flags.map((flag) => <span key={flag} className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-400">{flag}</span>)}
                          </div>
                        )}
                        {row.notes && <p className="mt-0.5 max-w-[200px] truncate text-[11px] text-gray-400 dark:text-zinc-500" title={row.notes}>{row.notes}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{shiftLabel ?? '—'}</td>
                  <td className="px-4 py-3"><StatusPill status={row.status} /></td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{formatTime(row.firstCheckIn, zone)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{row.isOngoing ? 'Ongoing' : formatTime(row.lastCheckOut, zone)}</td>
                  <td className="px-4 py-3">
                    <ProtectedThumb
                      url={verifyUrl}
                      onSelect={onSelectPhoto}
                      className="h-9 w-9 rounded-lg border border-gray-200 dark:border-zinc-700"
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-gray-700 dark:text-zinc-300">{row.sessionsCount ? formatDuration(row.workingMinutes) : '—'}</td>
                  <td className="px-4 py-3"><MonthStats stats={row.monthStats} /></td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      {!['present', 'working'].includes(row.status) && (
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditor({ userId: row.user.id, date: row.date, lock: true, status: 'present' })} className="border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-400">
                          <UserCheck className="h-3.5 w-3.5" />Mark Present
                        </Button>
                      )}
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditor({ userId: row.user.id, date: row.date, lock: true })}>
                        <Pencil className="h-3.5 w-3.5" />Edit
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={!row.sessionsCount} onClick={() => setSessionsRow(row)} aria-label={`History for ${employeeName(row)}`}>
                        <History className="h-3.5 w-3.5" />History
                      </Button>
                      {row.isOngoing && (
                        <Button type="button" size="sm" variant="outline" onClick={() => setForceRow(row)} className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400">
                          <LogOut className="h-3.5 w-3.5" />Force Out
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
              {!query.isPending && !rows.length && <tr><td colSpan={9} className="px-4 py-12 text-center text-sm text-gray-400 dark:text-zinc-500">No employees match these filters.</td></tr>}
            </tbody>
          </table>
        </div>

        {/* Mobile card list */}
        <div className="space-y-3 px-4 pb-4 md:hidden">
          {query.isPending && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">Loading attendance…</p>}
          {rows.map((row) => {
            const verifyUrl = [...row.sessions].reverse().find((s) => s.checkInPhotoUrl)?.checkInPhotoUrl
              ?? [...row.sessions].reverse().find((s) => s.checkOutPhotoUrl)?.checkOutPhotoUrl
              ?? null;
            return (
              <div key={row.user.id} className="rounded-xl border border-gray-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111827]">
                <div className="flex items-center gap-2.5">
                  <UserAvatar user={row.user} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-800 dark:text-zinc-200">{employeeName(row)}</p>
                    <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{row.user.department?.name ?? 'No department'}</p>
                  </div>
                  <StatusPill status={row.status} />
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-zinc-400">
                  <span>Punch in <b className="font-semibold text-gray-700 dark:text-zinc-200">{formatTime(row.firstCheckIn, zone)}</b></span>
                  <span>Punch out <b className="font-semibold text-gray-700 dark:text-zinc-200">{row.isOngoing ? 'Ongoing' : formatTime(row.lastCheckOut, zone)}</b></span>
                  <span>Hours <b className="font-semibold text-gray-700 dark:text-zinc-200">{row.sessionsCount ? formatDuration(row.workingMinutes) : '—'}</b></span>
                  <ProtectedThumb url={verifyUrl} onSelect={onSelectPhoto} className="ml-auto h-8 w-8 rounded-md border border-gray-200 dark:border-zinc-700" />
                </div>
                <div className="mt-2.5"><MonthStats stats={row.monthStats} /></div>
                {!!row.flags.length && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {row.flags.map((flag) => <span key={flag} className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-400">{flag}</span>)}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-3 dark:border-zinc-800">
                  {!['present', 'working'].includes(row.status) && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditor({ userId: row.user.id, date: row.date, lock: true, status: 'present' })} className="border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-400">
                      <UserCheck className="h-3.5 w-3.5" />Mark Present
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditor({ userId: row.user.id, date: row.date, lock: true })}>
                    <Pencil className="h-3.5 w-3.5" />Edit
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={!row.sessionsCount} onClick={() => setSessionsRow(row)} aria-label={`History for ${employeeName(row)}`}>
                    <History className="h-3.5 w-3.5" />History
                  </Button>
                  {row.isOngoing && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setForceRow(row)} className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400">
                      <LogOut className="h-3.5 w-3.5" />Force Out
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {!query.isPending && !rows.length && <p className="rounded-xl border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400 dark:border-zinc-800 dark:text-zinc-500">No employees match these filters.</p>}
        </div>
      </CardContent>

      {editor && (
        <AttendanceEditor
          initial={{ userId: editor.userId, date: editor.date }}
          lockEmployee={editor.lock}
          timeZone={zone}
          maxDate={data?.today ?? editor.date}
          onClose={() => setEditor(null)}
          onSaved={() => { setEditor(null); refresh(); }}
        />
      )}
      {forceRow && <ForcePunchOutDialog row={forceRow} timeZone={zone} onClose={() => setForceRow(null)} onDone={() => { setForceRow(null); refresh(); }} />}
      {sessionsRow && <SessionsDialog row={sessionsRow} timeZone={zone} onClose={() => setSessionsRow(null)} onSelectPhoto={onSelectPhoto} />}
    </Card>
  );
}
